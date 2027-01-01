import { randomUUID } from "node:crypto";
import { PARTNER_BRANDS, type PartnerBrandKey } from "../shared/brands.ts";
import {
  CANONICAL_STATUS_SEQUENCE,
  type CanonicalOrderStatus,
  type CatalogSyncPayload,
  type InboundSyncAuditEntry,
  type OrduraOrderStatusSyncPayload,
  type PartnerAddressDTO,
  type PartnerAuthResponse,
  type PartnerBranchStore,
  type PartnerCatalogItem,
  type PartnerCustomerDTO,
  type PartnerOrderRecord,
  type PartnerPromotion,
  type PartnerRestaurant,
  type PromotionSyncPayload,
  type RestaurantSyncPayload,
  type WebhookDeliveryLogEntry,
} from "../shared/models.ts";
import { compute_cart_totals } from "../shared/pricing.ts";
import { is_service_city } from "../shared/service_area.ts";
import {
  generate_session_token,
  hash_password,
  hash_session_token,
  normalize_phone,
  verify_password,
} from "./auth_crypto.ts";
import type { PoolClient } from "pg";
import { cancel_ms_left, with_cancel_time } from "../shared/cancel_window.ts";
import { find_same_dish } from "./catalog_match.ts";
import type { PartnerPgPool } from "./db/pool_factory.ts";
import {
  build_partner_a_order_upsert_payload,
  build_partner_a_status_change_payload,
  build_partner_b_ticket_state_payload,
  build_partner_b_ticket_upsert_payload,
  map_status_for_partner,
} from "./ordura_payload_builders.ts";
import type { OutboundDeliveryTransport } from "./partner_sim_store.ts";
import {
  PartnerStoreError,
  replay_outcome,
  type CreateOrderInput,
  type LoginCustomerInput,
  type PartnerBffMode,
  type PartnerBffStore,
  type PartnerReconcileDigest,
  type PartnerStatusSummary,
  type RegisterCustomerInput,
} from "./partner_store_types.ts";

/**
 * Persistent PostgreSQL-backed store for `Ordura-Partners` (`S7`).
 *
 * Security & Isolation Guarantees:
 * - Separate `pg.Pool` (and separate database + role) for `partner_a` and `partner_b`.
 * - ZERO access to ORDURA's database — communicates with ORDURA strictly via signed HTTP APIs.
 * - Transactional idempotency (`client_request_id` & `idempotency_key`) + monotonic `sync_version`.
 * - Commits order + outbox row BEFORE sending HTTP webhook to ORDURA.
 * - All monetary values persisted strictly as integer minor units (`BIGINT`, 1000 = 1.000 YER).
 */

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

// Select the first unconfirmed revision, even when its retry time has not
// arrived yet. A terminal rejection blocks later events until operator review.
const OUTBOX_HEAD = `
  WITH heads AS (
    SELECT DISTINCT ON (o.order_ref) o.delivery_id, d.updated_at_iso AS last_attempt,
      (d.state IS NULL
       OR (d.state='PENDING' AND d.updated_at_iso::timestamptz < now()-interval '2 minutes')
       OR (d.state='RETRYING' AND d.updated_at_iso::timestamptz < now() -
          make_interval(secs => GREATEST(60, substring(d.last_error from '^retry-after=([0-9]{1,8});')::int)))) AS ready
    FROM partner_webhook_outbox o
    LEFT JOIN LATERAL (
      SELECT state, updated_at_iso, last_error FROM partner_webhook_deliveries
      WHERE order_ref=o.order_ref AND delivery_id=o.delivery_id AND NOT is_duplicate_replay
      ORDER BY id DESC LIMIT 1
    ) d ON true
    WHERE o.brand_key=$1 AND ($2::text IS NULL OR o.order_ref=$2)
      AND (d.state IS NULL OR d.state IN ('PENDING','RETRYING','FAILED'))
    ORDER BY o.order_ref, (o.event_kind='ORDER_UPSERT') DESC,
      substring(o.delivery_id from '-r([0-9]+)-')::bigint, o.created_at, o.delivery_id
  )`;

interface OutboxRow {
  readonly delivery_id: string;
  readonly order_ref: string;
  readonly brand_key: PartnerBrandKey;
  readonly tenant_id?: string;
  readonly path: string;
  readonly raw_body_utf8: string;
  readonly event_kind: "ORDER_UPSERT" | "STATUS_CHANGE";
  readonly canonical_status: CanonicalOrderStatus;
  readonly source_status_raw: string;
}

function to_num(val: unknown): number {
  const n = typeof val === "number" ? val : Number(val);
  if (!Number.isFinite(n)) {
    throw new Error(`Invalid numeric DB value: ${String(val)}`);
  }
  return n;
}

function map_catalog_row(row: Record<string, unknown>): PartnerCatalogItem {
  return {
    canonicalMenuItemId: String(row.canonical_menu_item_id),
    internalSku: String(row.internal_sku),
    externalItemId: row.external_item_id === null ? null : String(row.external_item_id),
    nameAr: String(row.name_ar),
    descriptionAr: row.description_ar === null ? null : String(row.description_ar),
    categoryAr: String(row.category_ar),
    imageUrl: row.image_url === null || row.image_url === undefined ? null : String(row.image_url),
    isPopular: Boolean(row.is_popular),
    basePriceMinor: to_num(row.base_price_minor),
    channelPriceMinor: row.channel_price_minor === null ? null : to_num(row.channel_price_minor),
    isPublished: Boolean(row.is_published),
    isAvailable: Boolean(row.is_available),
    branchIds: Array.isArray(row.branch_ids_json) ? (row.branch_ids_json as string[]) : [],
    modifiers: Array.isArray(row.modifiers_json)
      ? (row.modifiers_json as PartnerCatalogItem["modifiers"])
      : [],
    syncVersion: to_num(row.sync_version),
  };
}

function map_promo_row(row: Record<string, unknown>): PartnerPromotion {
  return {
    promotionId: String(row.promotion_id),
    nameAr: String(row.name_ar),
    badgeAr: String(row.badge_ar),
    discountType: String(row.discount_type) as PartnerPromotion["discountType"],
    discountValue: to_num(row.discount_value),
    targetItemIds: Array.isArray(row.target_item_ids_json)
      ? (row.target_item_ids_json as string[])
      : [],
    targetBranchIds: Array.isArray(row.target_branch_ids_json)
      ? (row.target_branch_ids_json as string[])
      : [],
    startsAtIso: String(row.starts_at_iso),
    endsAtIso: String(row.ends_at_iso),
    isActive: Boolean(row.is_active),
    syncVersion: to_num(row.sync_version),
  };
}

function map_delivery_row(row: Record<string, unknown>): WebhookDeliveryLogEntry {
  return {
    deliveryId: String(row.delivery_id),
    eventKind: String(row.event_kind) as WebhookDeliveryLogEntry["eventKind"],
    canonicalStatus: String(row.canonical_status) as CanonicalOrderStatus,
    sourceStatusRaw: String(row.source_status_raw),
    attempts: to_num(row.attempts),
    state: String(row.state) as WebhookDeliveryLogEntry["state"],
    httpStatus: row.http_status === null ? null : to_num(row.http_status),
    orduraRawEventId: row.ordura_raw_event_id === null ? null : String(row.ordura_raw_event_id),
    orduraDerivedState: row.ordura_derived_state === null ? null : String(row.ordura_derived_state),
    orduraFinalReason: row.ordura_final_reason === null ? null : String(row.ordura_final_reason),
    orduraSucceededJobsCount:
      row.ordura_succeeded_jobs_count === null ? null : to_num(row.ordura_succeeded_jobs_count),
    orduraRejectedJobsCount:
      row.ordura_rejected_jobs_count === null ? null : to_num(row.ordura_rejected_jobs_count),
    orduraCancelledJobsCount:
      row.ordura_cancelled_jobs_count === null ? null : to_num(row.ordura_cancelled_jobs_count),
    lastError: row.last_error === null ? null : String(row.last_error),
    isDuplicateReplay: Boolean(row.is_duplicate_replay),
    updatedAtIso: String(row.updated_at_iso),
  };
}

function map_order_row(
  row: Record<string, unknown>,
  deliveries: readonly WebhookDeliveryLogEntry[],
): PartnerOrderRecord {
  return {
    orderRef: String(row.order_ref),
    brand: String(row.brand_key) as PartnerBrandKey,
    tenantId: String(row.tenant_id),
    restaurantNameAr: String(row.restaurant_name_ar),
    branchId: String(row.branch_id),
    branchNameAr: String(row.branch_name_ar),
    externalStoreId: String(row.external_store_id),
    customerId: row.customer_id === null ? null : String(row.customer_id),
    customerName: row.customer_name === null ? null : String(row.customer_name),
    customerPhone: row.customer_phone === null ? null : String(row.customer_phone),
    deliveryAddress: row.delivery_address === null ? null : String(row.delivery_address),
    orduraOperationalStatus:
      row.ordura_operational_status === null || row.ordura_operational_status === undefined
        ? null
        : String(row.ordura_operational_status),
    orduraRejectReason:
      row.ordura_reject_reason === null || row.ordura_reject_reason === undefined
        ? null
        : String(row.ordura_reject_reason),
    clientRequestId: String(row.client_request_id),
    revisionSeq: to_num(row.revision_seq),
    status: String(row.status) as CanonicalOrderStatus,
    sourceStatusRaw: String(row.source_status_raw),
    currency: "YER",
    subtotalMinor: to_num(row.subtotal_minor),
    discountMinor: to_num(row.discount_minor),
    deliveryFeeMinor: to_num(row.delivery_fee_minor),
    totalMinor: to_num(row.total_minor),
    lines: Array.isArray(row.lines_json) ? (row.lines_json as PartnerOrderRecord["lines"]) : [],
    placedAtIso: String(row.placed_at_iso),
    updatedAtIso: String(row.updated_at_iso),
    statusTimeline: Array.isArray(row.status_timeline_json)
      ? (row.status_timeline_json as PartnerOrderRecord["statusTimeline"])
      : [],
    deliveries,
  };
}

function map_customer_row(row: Record<string, unknown>): PartnerCustomerDTO {
  return {
    customerId: String(row.customer_id),
    brand: String(row.brand_key) as PartnerBrandKey,
    fullName: String(row.full_name),
    phone: String(row.phone),
    deliveryAddress: String(row.delivery_address ?? ""),
    createdAtIso:
      row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
  };
}

function map_address_row(row: Record<string, unknown>): PartnerAddressDTO {
  return {
    addressId: String(row.address_id),
    brand: String(row.brand_key) as PartnerBrandKey,
    customerId: String(row.customer_id),
    label: String(row.label),
    city: String(row.city),
    area: String(row.area ?? ""),
    streetAddress: String(row.street_address),
    landmark: String(row.landmark ?? ""),
    isDefault: Boolean(row.is_default),
    createdAtIso:
      row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
  };
}

const ORDURA_OPS_TO_CANONICAL: Readonly<
  Record<OrduraOrderStatusSyncPayload["operationalStatus"], CanonicalOrderStatus>
> = {
  PENDING_RESTAURANT: "NEW",
  ACCEPTED: "PENDING_CONFIRMATION",
  PREPARING: "PREPARING",
  READY_FOR_PICKUP: "READY",
  HANDED_TO_COURIER: "OUT_FOR_DELIVERY",
  REJECTED: "CANCELLED",
  CANCELLED_EXCEPTION: "CANCELLED",
};

export class PgPartnerStore implements PartnerBffStore {
  readonly mode: PartnerBffMode;
  readonly storage = "postgresql" as const;
  private readonly pools: Readonly<Record<PartnerBrandKey, PartnerPgPool>>;
  private readonly transport: OutboundDeliveryTransport | null;
  private readonly configuredSigners: Readonly<Record<PartnerBrandKey, boolean>>;
  private readonly nowFn: () => Date;
  private readonly maxAutoRetries: number;
  private readonly sleepFn: (ms: number) => Promise<void>;
  private readonly cancelWindowMs: number;

  constructor(options: {
    readonly pools: Readonly<Record<PartnerBrandKey, PartnerPgPool>>;
    readonly transport?: OutboundDeliveryTransport | null;
    readonly mode?: PartnerBffMode;
    readonly configuredSigners?: Partial<Record<PartnerBrandKey, boolean>>;
    readonly nowFn?: () => Date;
    readonly maxAutoRetries?: number;
    readonly sleepFn?: (ms: number) => Promise<void>;
    /** Holds a new order this long before sending it. Zero sends at once and leaves no time to cancel. */
    readonly cancelWindowMs?: number;
  }) {
    this.pools = options.pools;
    this.transport = options.transport ?? null;
    this.mode = options.mode ?? (this.transport ? "live" : "demo");
    this.configuredSigners = {
      partner_a: options.configuredSigners?.partner_a ?? Boolean(this.transport),
      partner_b: options.configuredSigners?.partner_b ?? Boolean(this.transport),
    };
    this.nowFn = options.nowFn ?? (() => new Date());
    this.cancelWindowMs = options.cancelWindowMs ?? 0;
    this.maxAutoRetries = options.maxAutoRetries ?? 3;
    this.sleepFn = options.sleepFn ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  }

  get_status_summary(): PartnerStatusSummary {
    return {
      mode: this.mode,
      storage: "postgresql",
      orduraConfigured: this.configuredSigners,
      databases: { partner_a: "postgresql", partner_b: "postgresql" },
    };
  }

  async health_check(): Promise<{ readonly partner_a: boolean; readonly partner_b: boolean }> {
    const check = async (pool: PartnerPgPool): Promise<boolean> => {
      try {
        await pool.query("SELECT 1");
        return true;
      } catch {
        return false;
      }
    };
    const [partner_a, partner_b] = await Promise.all([
      check(this.pools.partner_a),
      check(this.pools.partner_b),
    ]);
    return { partner_a, partner_b };
  }

  async close(): Promise<void> {
    this.stopping = true;
    clearInterval(this.timer);
    // A held order stays in the outbox, and the next start sends it.
    for (const held of this.held) clearTimeout(held);
    await this.sweep;
    await Promise.all(this.background);
    await Promise.all([this.pools.partner_a.end(), this.pools.partner_b.end()]);
  }

  async get_restaurants(brand: PartnerBrandKey): Promise<readonly PartnerRestaurant[]> {
    const pool = this.pools[brand];
    const [restRes, branchRes] = await Promise.all([
      pool.query(
        `SELECT tenant_id, name_ar, cuisine_ar, description_ar, cover_image, logo_image,
                city_ar, area_ar, rating_demo, rating_count_demo, is_open,
                is_demo_unofficial, promo_tag_ar, delivery_fee_minor, estimated_minutes
         FROM partner_restaurants
         WHERE brand_key = $1
         ORDER BY name_ar ASC`,
        [brand],
      ),
      pool.query(
        `SELECT branch_id, tenant_id, branch_code, branch_name_ar, city_ar, district_ar,
                external_store_id, is_active
         FROM partner_branches
         WHERE brand_key = $1
         ORDER BY branch_code ASC`,
        [brand],
      ),
    ]);

    const branchesByTenant = new Map<string, PartnerBranchStore[]>();
    for (const row of branchRes.rows) {
      const tId = String(row.tenant_id);
      const list = branchesByTenant.get(tId) ?? [];
      list.push({
        branchId: String(row.branch_id),
        branchCode: String(row.branch_code),
        branchNameAr: String(row.branch_name_ar),
        cityAr: String(row.city_ar),
        districtAr: String(row.district_ar),
        externalStoreId: String(row.external_store_id),
        isActive: Boolean(row.is_active),
      });
      branchesByTenant.set(tId, list);
    }

    return restRes.rows.map((row) => {
      const tenantId = String(row.tenant_id);
      return {
        tenantId,
        nameAr: String(row.name_ar),
        cuisineAr: String(row.cuisine_ar),
        descriptionAr: row.description_ar ? String(row.description_ar) : undefined,
        coverImage: row.cover_image ? String(row.cover_image) : undefined,
        logoImage: row.logo_image ? String(row.logo_image) : undefined,
        cityAr: row.city_ar ? String(row.city_ar) : undefined,
        areaAr: row.area_ar ? String(row.area_ar) : undefined,
        ratingDemo: row.rating_demo !== null && row.rating_demo !== undefined ? to_num(row.rating_demo) : undefined,
        ratingCountDemo:
          row.rating_count_demo !== null && row.rating_count_demo !== undefined
            ? to_num(row.rating_count_demo)
            : undefined,
        isOpen: row.is_open === null || row.is_open === undefined ? true : Boolean(row.is_open),
        isDemoUnofficial:
          row.is_demo_unofficial === null || row.is_demo_unofficial === undefined
            ? true
            : Boolean(row.is_demo_unofficial),
        promoTagAr: row.promo_tag_ar ? String(row.promo_tag_ar) : null,
        deliveryFeeMinor: to_num(row.delivery_fee_minor),
        estimatedMinutes: to_num(row.estimated_minutes),
        branches: branchesByTenant.get(tenantId) ?? [],
      };
    });
  }

  async get_catalog(
    brand: PartnerBrandKey,
    tenantId: string,
  ): Promise<readonly PartnerCatalogItem[]> {
    const res = await this.pools[brand].query(
      `SELECT *
       FROM partner_catalog_items
       WHERE brand_key = $1 AND tenant_id = $2
       ORDER BY category_ar ASC, name_ar ASC`,
      [brand, tenantId],
    );
    return res.rows.map(map_catalog_row);
  }

  async get_promotions(
    brand: PartnerBrandKey,
    tenantId: string,
  ): Promise<readonly PartnerPromotion[]> {
    const res = await this.pools[brand].query(
      `SELECT *
       FROM partner_promotions
       WHERE brand_key = $1 AND tenant_id = $2
       ORDER BY starts_at_iso DESC`,
      [brand, tenantId],
    );
    return res.rows.map(map_promo_row);
  }

  async list_orders(
    brand: PartnerBrandKey,
    options?: { readonly customerId?: string },
  ): Promise<readonly PartnerOrderRecord[]> {
    const pool = this.pools[brand];
    const ordersRes = options?.customerId
      ? await pool.query(
          `SELECT * FROM partner_orders
           WHERE brand_key = $1 AND customer_id = $2
           ORDER BY placed_at_iso DESC`,
          [brand, options.customerId],
        )
      : await pool.query(
          `SELECT * FROM partner_orders
           WHERE brand_key = $1
           ORDER BY placed_at_iso DESC`,
          [brand],
        );

    if (ordersRes.rows.length === 0) {
      return [];
    }
    const orderRefs = ordersRes.rows.map((r) => String(r.order_ref));
    const dlvRes = await pool.query(
      `SELECT * FROM partner_webhook_deliveries
       WHERE order_ref = ANY($1::text[])
       ORDER BY id ASC`,
      [orderRefs],
    );
    const dlvByRef = new Map<string, WebhookDeliveryLogEntry[]>();
    for (const row of dlvRes.rows) {
      const ref = String(row.order_ref);
      const list = dlvByRef.get(ref) ?? [];
      list.push(map_delivery_row(row));
      dlvByRef.set(ref, list);
    }
    return ordersRes.rows.map((row) =>
      this.with_cancel_time(map_order_row(row, dlvByRef.get(String(row.order_ref)) ?? [])));
  }

  async get_order(brand: PartnerBrandKey, orderRef: string): Promise<PartnerOrderRecord | null> {
    const pool = this.pools[brand];
    const res = await pool.query(
      `SELECT * FROM partner_orders WHERE brand_key = $1 AND order_ref = $2`,
      [brand, orderRef],
    );
    const row = res.rows[0];
    if (!row) {
      return null;
    }
    const dlvRes = await pool.query(
      `SELECT * FROM partner_webhook_deliveries WHERE order_ref = $1 ORDER BY id ASC`,
      [orderRef],
    );
    return this.with_cancel_time(map_order_row(row, dlvRes.rows.map(map_delivery_row)));
  }

  private with_cancel_time(order: PartnerOrderRecord): PartnerOrderRecord {
    return with_cancel_time(order, this.nowFn().getTime(), this.cancelWindowMs);
  }

  private is_held(placedAtIso: unknown): boolean {
    return cancel_ms_left(String(placedAtIso), this.nowFn().getTime(), this.cancelWindowMs) > 0;
  }

  async get_sync_audit_log(brand: PartnerBrandKey): Promise<readonly InboundSyncAuditEntry[]> {
    const res = await this.pools[brand].query(
      `SELECT idempotency_key, received_at_iso, brand_key, entity_type, entity_id,
              sync_version, outcome, summary_ar
       FROM partner_sync_audit_log
       WHERE brand_key = $1
       ORDER BY id DESC
       LIMIT 200`,
      [brand],
    );
    return res.rows.map((row) => ({
      idempotencyKey: String(row.idempotency_key),
      receivedAtIso: String(row.received_at_iso),
      brand: String(row.brand_key) as PartnerBrandKey,
      entityType: String(row.entity_type) as InboundSyncAuditEntry["entityType"],
      entityId: String(row.entity_id),
      syncVersion: to_num(row.sync_version),
      outcome: String(row.outcome) as InboundSyncAuditEntry["outcome"],
      summaryAr: String(row.summary_ar),
    }));
  }

  async get_reconcile_digest(
    brand: PartnerBrandKey,
    tenantId: string,
  ): Promise<PartnerReconcileDigest> {
    const [items, promos] = await Promise.all([
      this.get_catalog(brand, tenantId),
      this.get_promotions(brand, tenantId),
    ]);
    return {
      brand,
      sourceCode: PARTNER_BRANDS[brand].sourceCode,
      capabilities: PARTNER_BRANDS[brand].capabilities,
      tenantId,
      items: items.map((item) => ({
        canonicalMenuItemId: item.canonicalMenuItemId,
        externalItemId: item.externalItemId,
        imageUrl: item.imageUrl ?? null,
        isPopular: Boolean(item.isPopular),
        modifiersCount: item.modifiers.length,
        basePriceMinor: item.basePriceMinor,
        channelPriceMinor: item.channelPriceMinor,
        isPublished: item.isPublished,
        isAvailable: item.isAvailable,
        syncVersion: item.syncVersion,
      })),
      promotions: promos.map((p) => ({
        promotionId: p.promotionId,
        isActive: p.isActive,
        syncVersion: p.syncVersion,
        startsAtIso: p.startsAtIso,
        endsAtIso: p.endsAtIso,
      })),
    };
  }

  // --- Customer Registration, Login & Brand-Isolated Sessions ---
  async register_customer(
    brand: PartnerBrandKey,
    input: RegisterCustomerInput,
  ): Promise<PartnerAuthResponse> {
    const fullName = input.fullName.trim();
    if (fullName.length < 2) {
      throw new PartnerStoreError("INVALID_FULL_NAME", 422, "الاسم الكامل يجب أن لا يقل عن حرفين.");
    }
    let phone: string;
    try {
      phone = normalize_phone(input.phone);
    } catch {
      throw new PartnerStoreError("INVALID_PHONE", 422, "رقم الجوال غير صالح.");
    }
    let passwordHash: string;
    try {
      passwordHash = hash_password(input.password);
    } catch {
      throw new PartnerStoreError(
        "PASSWORD_TOO_SHORT",
        422,
        "كلمة المرور يجب أن تتكون من 8 أحرف على الأقل.",
      );
    }
    const deliveryAddress = (input.deliveryAddress ?? "").trim();
    const customerId = randomUUID();
    const sessionToken = generate_session_token();
    const tokenHash = hash_session_token(sessionToken);
    const expiresAt = new Date(this.nowFn().getTime() + SESSION_TTL_MS);

    const client = await this.pools[brand].connect();
    try {
      await client.query("BEGIN");
      const custRes = await client.query(
        `INSERT INTO partner_customers (
           customer_id, brand_key, full_name, phone, password_hash, delivery_address
         ) VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (brand_key, phone) DO NOTHING
         RETURNING customer_id, brand_key, full_name, phone, delivery_address, created_at`,
        [customerId, brand, fullName, phone, passwordHash, deliveryAddress],
      );
      const custRow = custRes.rows[0];
      if (!custRow) {
        await client.query("ROLLBACK");
        throw new PartnerStoreError(
          "PHONE_ALREADY_REGISTERED",
          409,
          "رقم الجوال مسجل مسبقاً في هذا التطبيق.",
        );
      }
      await client.query(
        `INSERT INTO partner_customer_sessions (token_hash, customer_id, brand_key, expires_at)
         VALUES ($1, $2, $3, $4)`,
        [tokenHash, customerId, brand, expiresAt.toISOString()],
      );
      await client.query("COMMIT");
      return {
        customer: map_customer_row(custRow),
        sessionToken,
        expiresAtIso: expiresAt.toISOString(),
      };
    } catch (err) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
  }

  async login_customer(
    brand: PartnerBrandKey,
    input: LoginCustomerInput,
  ): Promise<PartnerAuthResponse> {
    let phone: string;
    try {
      phone = normalize_phone(input.phone);
    } catch {
      throw new PartnerStoreError("INVALID_CREDENTIALS", 401, "بيانات الدخول غير صحيحة.");
    }
    const pool = this.pools[brand];
    const custRes = await pool.query(
      `SELECT customer_id, brand_key, full_name, phone, password_hash, delivery_address, created_at
       FROM partner_customers
       WHERE brand_key = $1 AND phone = $2`,
      [brand, phone],
    );
    const custRow = custRes.rows[0];
    if (!custRow || !verify_password(input.password, String(custRow.password_hash))) {
      throw new PartnerStoreError("INVALID_CREDENTIALS", 401, "بيانات الدخول غير صحيحة.");
    }

    const sessionToken = generate_session_token();
    const tokenHash = hash_session_token(sessionToken);
    const expiresAt = new Date(this.nowFn().getTime() + SESSION_TTL_MS);
    await pool.query(
      `INSERT INTO partner_customer_sessions (token_hash, customer_id, brand_key, expires_at)
       VALUES ($1, $2, $3, $4)`,
      [tokenHash, String(custRow.customer_id), brand, expiresAt.toISOString()],
    );
    return {
      customer: map_customer_row(custRow),
      sessionToken,
      expiresAtIso: expiresAt.toISOString(),
    };
  }

  async logout_customer(brand: PartnerBrandKey, sessionToken: string): Promise<void> {
    const tokenHash = hash_session_token(sessionToken);
    await this.pools[brand].query(
      `DELETE FROM partner_customer_sessions WHERE brand_key = $1 AND token_hash = $2`,
      [brand, tokenHash],
    );
  }

  async get_customer_by_token(
    brand: PartnerBrandKey,
    sessionToken: string,
  ): Promise<PartnerCustomerDTO | null> {
    if (!sessionToken.trim()) {
      return null;
    }
    const tokenHash = hash_session_token(sessionToken.trim());
    const res = await this.pools[brand].query(
      `SELECT c.customer_id, c.brand_key, c.full_name, c.phone, c.delivery_address, c.created_at
       FROM partner_customer_sessions s
       JOIN partner_customers c
         ON c.customer_id = s.customer_id AND c.brand_key = s.brand_key
       WHERE s.brand_key = $1 AND s.token_hash = $2 AND s.expires_at > $3`,
      [brand, tokenHash, this.nowFn().toISOString()],
    );
    const row = res.rows[0];
    return row ? map_customer_row(row) : null;
  }

  async update_customer_profile(
    brand: PartnerBrandKey,
    customerId: string,
    input: { readonly fullName?: string; readonly deliveryAddress?: string },
  ): Promise<PartnerCustomerDTO> {
    const sets: string[] = ["updated_at = NOW()"];
    const vals: unknown[] = [brand, customerId];
    if (typeof input.fullName === "string") {
      const cleaned = input.fullName.trim();
      if (cleaned.length < 2) {
        throw new PartnerStoreError("INVALID_NAME", 422, "الاسم يجب أن يكون حرفين على الأقل.");
      }
      vals.push(cleaned);
      sets.push(`full_name = $${vals.length}`);
    }
    if (typeof input.deliveryAddress === "string") {
      vals.push(input.deliveryAddress.trim());
      sets.push(`delivery_address = $${vals.length}`);
    }
    const res = await this.pools[brand].query(
      `UPDATE partner_customers
       SET ${sets.join(", ")}
       WHERE brand_key = $1 AND customer_id = $2
       RETURNING customer_id, brand_key, full_name, phone, delivery_address, created_at`,
      vals,
    );
    const row = res.rows[0];
    if (!row) {
      throw new PartnerStoreError("CUSTOMER_NOT_FOUND", 404, "الحساب غير موجود.");
    }
    return map_customer_row(row);
  }

  async list_customer_addresses(
    brand: PartnerBrandKey,
    customerId: string,
  ): Promise<readonly PartnerAddressDTO[]> {
    const res = await this.pools[brand].query(
      `SELECT * FROM partner_customer_addresses
       WHERE brand_key = $1 AND customer_id = $2
       ORDER BY is_default DESC, created_at DESC`,
      [brand, customerId],
    );
    return res.rows.map(map_address_row);
  }

  async create_customer_address(
    brand: PartnerBrandKey,
    customerId: string,
    input: {
      readonly label: string;
      readonly city: string;
      readonly area?: string;
      readonly streetAddress: string;
      readonly landmark?: string;
      readonly isDefault?: boolean;
    },
  ): Promise<PartnerAddressDTO> {
    const label = (input.label ?? "").trim();
    const city = (input.city ?? "").trim();
    const area = (input.area ?? "").trim();
    const streetAddress = (input.streetAddress ?? "").trim();
    const landmark = (input.landmark ?? "").trim();
    if (!label || !city || streetAddress.length < 2) {
      throw new PartnerStoreError(
        "INVALID_ADDRESS",
        422,
        "يرجى إدخال اسم العنوان والمدينة وتفاصيل الشارع.",
      );
    }
    const client = await this.pools[brand].connect();
    try {
      await client.query("BEGIN");
      const countRes = await client.query(
        `SELECT COUNT(*)::int AS cnt FROM partner_customer_addresses
         WHERE brand_key = $1 AND customer_id = $2`,
        [brand, customerId],
      );
      const makeDefault = Boolean(input.isDefault) || to_num(countRes.rows[0]?.cnt ?? 0) === 0;
      if (makeDefault) {
        await client.query(
          `UPDATE partner_customer_addresses SET is_default = FALSE
           WHERE brand_key = $1 AND customer_id = $2`,
          [brand, customerId],
        );
      }
      const addressId = randomUUID();
      const ins = await client.query(
        `INSERT INTO partner_customer_addresses (
           address_id, brand_key, customer_id, label, city, area,
           street_address, landmark, is_default
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
         RETURNING *`,
        [addressId, brand, customerId, label, city, area, streetAddress, landmark, makeDefault],
      );
      if (makeDefault) {
        const formatted = [city, area, streetAddress].filter(Boolean).join(" — ");
        await client.query(
          `UPDATE partner_customers SET delivery_address = $3, updated_at = NOW()
           WHERE brand_key = $1 AND customer_id = $2`,
          [brand, customerId, formatted],
        );
      }
      await client.query("COMMIT");
      return map_address_row(ins.rows[0]);
    } catch (err) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
  }

  async update_customer_address(
    brand: PartnerBrandKey,
    customerId: string,
    addressId: string,
    input: {
      readonly label?: string;
      readonly city?: string;
      readonly area?: string;
      readonly streetAddress?: string;
      readonly landmark?: string;
      readonly isDefault?: boolean;
    },
  ): Promise<PartnerAddressDTO> {
    const client = await this.pools[brand].connect();
    try {
      await client.query("BEGIN");
      const existingRes = await client.query(
        `SELECT * FROM partner_customer_addresses
         WHERE brand_key = $1 AND customer_id = $2 AND address_id = $3
         FOR UPDATE`,
        [brand, customerId, addressId],
      );
      const existing = existingRes.rows[0];
      if (!existing) {
        throw new PartnerStoreError("ADDRESS_NOT_FOUND", 404, "العنوان غير موجود.");
      }
      const label = (input.label ?? String(existing.label)).trim();
      const city = (input.city ?? String(existing.city)).trim();
      const area = (input.area ?? String(existing.area ?? "")).trim();
      const streetAddress = (input.streetAddress ?? String(existing.street_address)).trim();
      const landmark = (input.landmark ?? String(existing.landmark ?? "")).trim();
      const isDefault =
        input.isDefault !== undefined ? Boolean(input.isDefault) : Boolean(existing.is_default);
      if (isDefault) {
        await client.query(
          `UPDATE partner_customer_addresses SET is_default = FALSE
           WHERE brand_key = $1 AND customer_id = $2 AND address_id <> $3`,
          [brand, customerId, addressId],
        );
      }
      const upd = await client.query(
        `UPDATE partner_customer_addresses
         SET label = $4, city = $5, area = $6, street_address = $7,
             landmark = $8, is_default = $9, updated_at = NOW()
         WHERE brand_key = $1 AND customer_id = $2 AND address_id = $3
         RETURNING *`,
        [brand, customerId, addressId, label, city, area, streetAddress, landmark, isDefault],
      );
      if (isDefault) {
        const formatted = [city, area, streetAddress].filter(Boolean).join(" — ");
        await client.query(
          `UPDATE partner_customers SET delivery_address = $3, updated_at = NOW()
           WHERE brand_key = $1 AND customer_id = $2`,
          [brand, customerId, formatted],
        );
      }
      await client.query("COMMIT");
      return map_address_row(upd.rows[0]);
    } catch (err) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
  }

  async delete_customer_address(
    brand: PartnerBrandKey,
    customerId: string,
    addressId: string,
  ): Promise<void> {
    const res = await this.pools[brand].query(
      `DELETE FROM partner_customer_addresses
       WHERE brand_key = $1 AND customer_id = $2 AND address_id = $3`,
      [brand, customerId, addressId],
    );
    if ((res.rowCount ?? 0) === 0) {
      throw new PartnerStoreError("ADDRESS_NOT_FOUND", 404, "العنوان غير موجود.");
    }
  }

  async apply_ordura_order_status_sync(
    brand: PartnerBrandKey,
    payload: OrduraOrderStatusSyncPayload,
  ): Promise<{ readonly outcome: InboundSyncAuditEntry["outcome"]; readonly orderRef: string | null }> {
    let report: OutboxRow | null = null;
    const client = await this.pools[brand].connect();
    try {
      await client.query("BEGIN");
      const claim = await client.query(
        `INSERT INTO partner_sync_idempotency_keys (
           brand_key, idempotency_key, entity_type, tenant_id, sync_version, outcome
         ) VALUES ($1, $2, 'ORDER_STATUS', $3, $4, 'PENDING')
         ON CONFLICT (brand_key, idempotency_key) DO NOTHING
         RETURNING idempotency_key`,
        [brand, payload.idempotencyKey, payload.orduraOrderId, payload.version],
      );
      if ((claim.rowCount ?? 0) === 0) {
        const outcome = await this.outcome_of_key(client, brand, payload.idempotencyKey);
        await client.query("COMMIT");
        return { outcome, orderRef: payload.externalOrderId };
      }

      const orderRes = await client.query(
        `SELECT * FROM partner_orders
         WHERE brand_key = $1 AND order_ref = $2
         FOR UPDATE`,
        [brand, payload.externalOrderId],
      );
      const orderRow = orderRes.rows[0];
      if (!orderRow) {
        throw new PartnerStoreError("ORDER_NOT_FOUND", 404, `الطلب غير موجود: ${payload.externalOrderId}`);
      }

      const entityKey = `order_ops:${payload.externalOrderId}`;
      await client.query(
        `INSERT INTO partner_entity_sync_versions (brand_key, entity_key, sync_version)
         VALUES ($1, $2, 0)
         ON CONFLICT (brand_key, entity_key) DO NOTHING`,
        [brand, entityKey],
      );
      const verRes = await client.query(
        `SELECT sync_version FROM partner_entity_sync_versions
         WHERE brand_key = $1 AND entity_key = $2
         FOR UPDATE`,
        [brand, entityKey],
      );
      const currentStatus = String(orderRow.status) as CanonicalOrderStatus;
      const nextStatus = ORDURA_OPS_TO_CANONICAL[payload.operationalStatus];
      const isFinal = currentStatus === "CANCELLED" || currentStatus === "DELIVERED";
      const goesBack = nextStatus !== currentStatus && (isFinal
        || nextStatus !== "CANCELLED"
          && CANONICAL_STATUS_SEQUENCE.indexOf(nextStatus) < CANONICAL_STATUS_SEQUENCE.indexOf(currentStatus));
      if (payload.version < to_num(verRes.rows[0]?.sync_version ?? 0) || goesBack) {
        await client.query(
          `UPDATE partner_sync_idempotency_keys SET outcome = 'STALE_VERSION_IGNORED'
           WHERE brand_key = $1 AND idempotency_key = $2`,
          [brand, payload.idempotencyKey],
        );
        await client.query("COMMIT");
        return { outcome: "STALE_VERSION_IGNORED", orderRef: payload.externalOrderId };
      }

      if (nextStatus !== currentStatus) {
        report = (await this.write_status_change(client, brand, orderRow, nextStatus, {
          cancelReason: payload.reason ?? undefined,
        })).outboxRow;
        await client.query(
          `UPDATE partner_orders SET ordura_reject_reason = $3 WHERE brand_key = $1 AND order_ref = $2`,
          [brand, payload.externalOrderId, payload.reason ?? null],
        );
      }
      await client.query(
        `UPDATE partner_orders SET ordura_operational_status = $3 WHERE brand_key = $1 AND order_ref = $2`,
        [brand, payload.externalOrderId, payload.operationalStatus],
      );
      await client.query(
        `UPDATE partner_entity_sync_versions
         SET sync_version = $3, updated_at = NOW()
         WHERE brand_key = $1 AND entity_key = $2`,
        [brand, entityKey, payload.version],
      );
      await client.query(
        `UPDATE partner_sync_idempotency_keys SET outcome = 'APPLIED'
         WHERE brand_key = $1 AND idempotency_key = $2`,
        [brand, payload.idempotencyKey],
      );
      await client.query("COMMIT");
    } catch (err) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
    if (report) this.dispatch_later(report);
    return { outcome: "APPLIED", orderRef: payload.externalOrderId };
  }

  // --- Atomic Inbound Sync Receivers (`ORDURA -> Partner`) ---
  async apply_restaurant_sync(
    brand: PartnerBrandKey,
    payload: RestaurantSyncPayload,
  ): Promise<{ readonly outcome: InboundSyncAuditEntry["outcome"] }> {
    const r = payload.restaurant;
    const client = await this.pools[brand].connect();
    try {
      await client.query("BEGIN");
      await client.query(
        `INSERT INTO partner_restaurants (
           brand_key, tenant_id, name_ar, cuisine_ar, description_ar,
           cover_image, logo_image, city_ar, area_ar, rating_demo,
           rating_count_demo, is_open, is_demo_unofficial, promo_tag_ar,
           delivery_fee_minor, estimated_minutes, updated_at
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,NOW())
         ON CONFLICT (brand_key, tenant_id) DO UPDATE SET
           name_ar = EXCLUDED.name_ar,
           cuisine_ar = EXCLUDED.cuisine_ar,
           description_ar = EXCLUDED.description_ar,
           cover_image = COALESCE(EXCLUDED.cover_image, partner_restaurants.cover_image),
           logo_image = COALESCE(EXCLUDED.logo_image, partner_restaurants.logo_image),
           city_ar = COALESCE(EXCLUDED.city_ar, partner_restaurants.city_ar),
           area_ar = COALESCE(EXCLUDED.area_ar, partner_restaurants.area_ar),
           rating_demo = COALESCE(EXCLUDED.rating_demo, partner_restaurants.rating_demo),
           rating_count_demo = COALESCE(EXCLUDED.rating_count_demo, partner_restaurants.rating_count_demo),
           is_open = EXCLUDED.is_open,
           is_demo_unofficial = EXCLUDED.is_demo_unofficial,
           promo_tag_ar = EXCLUDED.promo_tag_ar,
           delivery_fee_minor = EXCLUDED.delivery_fee_minor,
           estimated_minutes = EXCLUDED.estimated_minutes,
           updated_at = NOW()`,
        [
          brand,
          r.tenantId,
          r.nameAr,
          r.cuisineAr,
          r.descriptionAr ?? null,
          r.coverImage ?? null,
          r.logoImage ?? null,
          r.cityAr ?? null,
          r.areaAr ?? null,
          r.ratingDemo ?? null,
          r.ratingCountDemo ?? null,
          r.isOpen ?? true,
          r.isDemoUnofficial ?? false,
          r.promoTagAr ?? null,
          r.deliveryFeeMinor,
          r.estimatedMinutes,
        ],
      );
      for (const b of r.branches) {
        const result = await client.query(
          `INSERT INTO partner_branches (
             brand_key, branch_id, tenant_id, branch_code, branch_name_ar,
             city_ar, district_ar, external_store_id, is_active, updated_at
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,NOW())
           ON CONFLICT (brand_key, branch_id) DO UPDATE SET
             branch_code = EXCLUDED.branch_code,
             branch_name_ar = EXCLUDED.branch_name_ar,
             city_ar = EXCLUDED.city_ar,
             district_ar = EXCLUDED.district_ar,
             external_store_id = EXCLUDED.external_store_id,
             is_active = EXCLUDED.is_active,
             updated_at = NOW()
           WHERE partner_branches.tenant_id = EXCLUDED.tenant_id`,
          [
            brand,
            b.branchId,
            r.tenantId,
            b.branchCode,
            b.branchNameAr,
            b.cityAr,
            b.districtAr,
            b.externalStoreId,
            b.isActive,
          ],
        );
        if (result.rowCount !== 1) {
          throw new PartnerStoreError("BRANCH_TENANT_MISMATCH", 409, "Branch belongs to another restaurant.");
        }
      }
      await client.query("COMMIT");
      return { outcome: "APPLIED" };
    } catch (err) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
  }

  private async outcome_of_key(client: PoolClient, brand: PartnerBrandKey, key: string) {
    const res = await client.query(
      `SELECT outcome FROM partner_sync_idempotency_keys WHERE brand_key = $1 AND idempotency_key = $2`,
      [brand, key],
    );
    return replay_outcome(String(res.rows[0]?.outcome ?? ""));
  }

  /** Leaves one row for the dish being written, and moves offers that name them to its ID. */
  private async merge_same_dish(
    client: PoolClient,
    brand: PartnerBrandKey,
    tenantId: string,
    incoming: PartnerCatalogItem,
    idsInRequest: ReadonlySet<string>,
  ): Promise<void> {
    const menu = await client.query(
      `SELECT canonical_menu_item_id, external_item_id, name_ar FROM partner_catalog_items
       WHERE brand_key = $1 AND tenant_id = $2`,
      [brand, tenantId],
    );
    const sameDish = find_same_dish(
      menu.rows.map((row) => ({
        canonicalMenuItemId: String(row.canonical_menu_item_id),
        externalItemId: row.external_item_id === null ? null : String(row.external_item_id),
        nameAr: String(row.name_ar),
      })),
      incoming,
      idsInRequest,
    );
    if (sameDish.length === 0) return;
    // The app's own row takes the new ID, so that it keeps its photo; any further copy goes.
    if (!menu.rows.some((row) => String(row.canonical_menu_item_id) === incoming.canonicalMenuItemId)) {
      await client.query(
        `UPDATE partner_catalog_items SET canonical_menu_item_id = $4
         WHERE brand_key = $1 AND tenant_id = $2 AND canonical_menu_item_id = $3`,
        [brand, tenantId, sameDish[0], incoming.canonicalMenuItemId],
      );
    }
    await client.query(
      `DELETE FROM partner_catalog_items
       WHERE brand_key = $1 AND tenant_id = $2 AND canonical_menu_item_id = ANY($3::text[])`,
      [brand, tenantId, sameDish],
    );
    await client.query(
      `UPDATE partner_promotions p
       SET target_item_ids_json = (
             SELECT jsonb_agg(DISTINCT CASE WHEN id = ANY($3::text[]) THEN $4 ELSE id END)
             FROM jsonb_array_elements_text(p.target_item_ids_json) AS id),
           updated_at = NOW()
       WHERE brand_key = $1 AND tenant_id = $2 AND target_item_ids_json ?| $3::text[]`,
      [brand, tenantId, sameDish, incoming.canonicalMenuItemId],
    );
  }

  async apply_catalog_sync(
    brand: PartnerBrandKey,
    payload: CatalogSyncPayload,
  ): Promise<{ readonly outcome: InboundSyncAuditEntry["outcome"]; readonly appliedCount: number }> {
    const nowIso = this.nowFn().toISOString();
    const idsInRequest = new Set(payload.items.map((i) => i.canonicalMenuItemId));
    const client = await this.pools[brand].connect();
    try {
      await client.query("BEGIN");
      const claim = await client.query(
        `INSERT INTO partner_sync_idempotency_keys (
           brand_key, idempotency_key, entity_type, tenant_id, sync_version, outcome
         ) VALUES ($1, $2, 'CATALOG_ITEM', $3, $4, 'PENDING')
         ON CONFLICT (brand_key, idempotency_key) DO NOTHING
         RETURNING idempotency_key`,
        [brand, payload.idempotencyKey, payload.tenantId, payload.syncVersion],
      );

      if ((claim.rowCount ?? 0) === 0) {
        const outcome = await this.outcome_of_key(client, brand, payload.idempotencyKey);
        await client.query(
          `INSERT INTO partner_sync_audit_log (
             brand_key, idempotency_key, received_at_iso, entity_type, entity_id,
             sync_version, outcome, summary_ar
           ) VALUES ($1, $2, $3, 'CATALOG_ITEM', $4, $5, $7, $6)`,
          [
            brand,
            payload.idempotencyKey,
            nowIso,
            payload.tenantId,
            payload.syncVersion,
            `تجاهل مزامنة كتالوج مكررة (${payload.idempotencyKey})`,
            outcome,
          ],
        );
        await client.query("COMMIT");
        return { outcome, appliedCount: 0 };
      }

      let appliedCount = 0;
      for (const incoming of payload.items) {
        const entityKey = `item:${payload.tenantId}:${incoming.canonicalMenuItemId}`;
        await client.query(
          `INSERT INTO partner_entity_sync_versions (brand_key, entity_key, sync_version)
           VALUES ($1, $2, 0)
           ON CONFLICT (brand_key, entity_key) DO NOTHING`,
          [brand, entityKey],
        );
        const verRes = await client.query(
          `SELECT sync_version FROM partner_entity_sync_versions
           WHERE brand_key = $1 AND entity_key = $2
           FOR UPDATE`,
          [brand, entityKey],
        );
        const prevVersion = to_num(verRes.rows[0]?.sync_version ?? 0);
        const incomingVersion = Math.max(incoming.syncVersion, payload.syncVersion);

        if (incomingVersion < prevVersion) {
          await client.query(
            `INSERT INTO partner_sync_audit_log (
               brand_key, idempotency_key, received_at_iso, entity_type, entity_id,
               sync_version, outcome, summary_ar
             ) VALUES ($1, $2, $3, 'CATALOG_ITEM', $4, $5, 'STALE_VERSION_IGNORED', $6)`,
            [
              brand,
              payload.idempotencyKey,
              nowIso,
              incoming.canonicalMenuItemId,
              incomingVersion,
              `تجاهل نسخة قديمة (${incomingVersion} < ${prevVersion}) للصنف ${incoming.nameAr}`,
            ],
          );
          continue;
        }

        await this.merge_same_dish(client, brand, payload.tenantId, incoming, idsInRequest);
        const hasImageUrl = Object.prototype.hasOwnProperty.call(incoming, "imageUrl");
        const hasIsPopular = Object.prototype.hasOwnProperty.call(incoming, "isPopular");
        await client.query(
          `INSERT INTO partner_catalog_items (
             brand_key, tenant_id, canonical_menu_item_id, internal_sku, external_item_id,
             name_ar, description_ar, category_ar, image_url, is_popular,
             base_price_minor, channel_price_minor,
             is_published, is_available, branch_ids_json, modifiers_json, sync_version, updated_at
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15::jsonb,$16::jsonb,$17,NOW())
           ON CONFLICT (brand_key, tenant_id, canonical_menu_item_id) DO UPDATE SET
             internal_sku = EXCLUDED.internal_sku,
             external_item_id = EXCLUDED.external_item_id,
             name_ar = EXCLUDED.name_ar,
             description_ar = EXCLUDED.description_ar,
             category_ar = EXCLUDED.category_ar,
             image_url = CASE WHEN $18::boolean THEN EXCLUDED.image_url ELSE partner_catalog_items.image_url END,
             is_popular = CASE WHEN $19::boolean THEN EXCLUDED.is_popular ELSE partner_catalog_items.is_popular END,
             base_price_minor = EXCLUDED.base_price_minor,
             channel_price_minor = EXCLUDED.channel_price_minor,
             is_published = EXCLUDED.is_published,
             is_available = EXCLUDED.is_available,
             branch_ids_json = EXCLUDED.branch_ids_json,
             modifiers_json = EXCLUDED.modifiers_json,
             sync_version = EXCLUDED.sync_version,
             updated_at = NOW()`,
          [
            brand,
            payload.tenantId,
            incoming.canonicalMenuItemId,
            incoming.internalSku,
            incoming.externalItemId,
            incoming.nameAr,
            incoming.descriptionAr,
            incoming.categoryAr,
            incoming.imageUrl ?? null,
            incoming.isPopular ?? false,
            incoming.basePriceMinor,
            incoming.channelPriceMinor,
            incoming.isPublished,
            incoming.isAvailable,
            JSON.stringify(incoming.branchIds),
            JSON.stringify(incoming.modifiers),
            incomingVersion,
            hasImageUrl,
            hasIsPopular,
          ],
        );
        await client.query(
          `UPDATE partner_entity_sync_versions
           SET sync_version = $3, updated_at = NOW()
           WHERE brand_key = $1 AND entity_key = $2`,
          [brand, entityKey, incomingVersion],
        );
        appliedCount += 1;
      }

      const outcome: InboundSyncAuditEntry["outcome"] =
        appliedCount > 0 ? "APPLIED" : "STALE_VERSION_IGNORED";
      await client.query(
        `UPDATE partner_sync_idempotency_keys
         SET outcome = $3
         WHERE brand_key = $1 AND idempotency_key = $2`,
        [brand, payload.idempotencyKey, outcome],
      );
      await client.query(
        `INSERT INTO partner_sync_audit_log (
           brand_key, idempotency_key, received_at_iso, entity_type, entity_id,
           sync_version, outcome, summary_ar
         ) VALUES ($1, $2, $3, 'CATALOG_ITEM', $4, $5, $6, $7)`,
        [
          brand,
          payload.idempotencyKey,
          nowIso,
          payload.tenantId,
          payload.syncVersion,
          outcome,
          appliedCount > 0
            ? `تم تحديث ${appliedCount} صنف في ${PARTNER_BRANDS[brand].nameAr} (نسخة ${payload.syncVersion})`
            : "لم تُطبَّق تحديثات (نسخ قديمة)",
        ],
      );

      await client.query("COMMIT");
      return { outcome, appliedCount };
    } catch (err) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
  }

  async apply_promotion_sync(
    brand: PartnerBrandKey,
    payload: PromotionSyncPayload,
  ): Promise<{ readonly outcome: InboundSyncAuditEntry["outcome"] }> {
    const nowIso = this.nowFn().toISOString();
    const auditType = payload.action === "EXPIRE" ? "PROMOTION_EXPIRE" : "PROMOTION";
    const client = await this.pools[brand].connect();
    try {
      await client.query("BEGIN");
      const claim = await client.query(
        `INSERT INTO partner_sync_idempotency_keys (
           brand_key, idempotency_key, entity_type, tenant_id, sync_version, outcome
         ) VALUES ($1, $2, $3, $4, $5, 'PENDING')
         ON CONFLICT (brand_key, idempotency_key) DO NOTHING
         RETURNING idempotency_key`,
        [brand, payload.idempotencyKey, auditType, payload.tenantId, payload.syncVersion],
      );

      if ((claim.rowCount ?? 0) === 0) {
        const outcome = await this.outcome_of_key(client, brand, payload.idempotencyKey);
        await client.query(
          `INSERT INTO partner_sync_audit_log (
             brand_key, idempotency_key, received_at_iso, entity_type, entity_id,
             sync_version, outcome, summary_ar
           ) VALUES ($1, $2, $3, $4, $5, $6, $8, $7)`,
          [
            brand,
            payload.idempotencyKey,
            nowIso,
            auditType,
            payload.promotion.promotionId,
            payload.syncVersion,
            `تجاهل مزامنة عرض مكررة (${payload.promotion.nameAr})`,
            outcome,
          ],
        );
        await client.query("COMMIT");
        return { outcome };
      }

      const entityKey = `promo:${payload.tenantId}:${payload.promotion.promotionId}`;
      await client.query(
        `INSERT INTO partner_entity_sync_versions (brand_key, entity_key, sync_version)
         VALUES ($1, $2, 0)
         ON CONFLICT (brand_key, entity_key) DO NOTHING`,
        [brand, entityKey],
      );
      const verRes = await client.query(
        `SELECT sync_version FROM partner_entity_sync_versions
         WHERE brand_key = $1 AND entity_key = $2
         FOR UPDATE`,
        [brand, entityKey],
      );
      const prevVersion = to_num(verRes.rows[0]?.sync_version ?? 0);
      const incomingVersion = Math.max(payload.promotion.syncVersion, payload.syncVersion);

      if (incomingVersion < prevVersion) {
        await client.query(
          `UPDATE partner_sync_idempotency_keys
           SET outcome = 'STALE_VERSION_IGNORED'
           WHERE brand_key = $1 AND idempotency_key = $2`,
          [brand, payload.idempotencyKey],
        );
        await client.query(
          `INSERT INTO partner_sync_audit_log (
             brand_key, idempotency_key, received_at_iso, entity_type, entity_id,
             sync_version, outcome, summary_ar
           ) VALUES ($1, $2, $3, $4, $5, $6, 'STALE_VERSION_IGNORED', $7)`,
          [
            brand,
            payload.idempotencyKey,
            nowIso,
            auditType,
            payload.promotion.promotionId,
            incomingVersion,
            `تجاهل نسخة عرض قديمة (${incomingVersion} < ${prevVersion})`,
          ],
        );
        await client.query("COMMIT");
        return { outcome: "STALE_VERSION_IGNORED" };
      }

      const isActive = payload.action === "EXPIRE" ? false : payload.promotion.isActive;
      await client.query(
        `INSERT INTO partner_promotions (
           brand_key, tenant_id, promotion_id, name_ar, badge_ar, discount_type,
           discount_value, target_item_ids_json, target_branch_ids_json,
           starts_at_iso, ends_at_iso, is_active, sync_version, updated_at
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9::jsonb,$10,$11,$12,$13,NOW())
         ON CONFLICT (brand_key, tenant_id, promotion_id) DO UPDATE SET
           name_ar = EXCLUDED.name_ar,
           badge_ar = EXCLUDED.badge_ar,
           discount_type = EXCLUDED.discount_type,
           discount_value = EXCLUDED.discount_value,
           target_item_ids_json = EXCLUDED.target_item_ids_json,
           target_branch_ids_json = EXCLUDED.target_branch_ids_json,
           starts_at_iso = EXCLUDED.starts_at_iso,
           ends_at_iso = EXCLUDED.ends_at_iso,
           is_active = EXCLUDED.is_active,
           sync_version = EXCLUDED.sync_version,
           updated_at = NOW()`,
        [
          brand,
          payload.tenantId,
          payload.promotion.promotionId,
          payload.promotion.nameAr,
          payload.promotion.badgeAr,
          payload.promotion.discountType,
          payload.promotion.discountValue,
          JSON.stringify(payload.promotion.targetItemIds),
          JSON.stringify(payload.promotion.targetBranchIds),
          payload.promotion.startsAtIso,
          payload.promotion.endsAtIso,
          isActive,
          incomingVersion,
        ],
      );
      await client.query(
        `UPDATE partner_entity_sync_versions
         SET sync_version = $3, updated_at = NOW()
         WHERE brand_key = $1 AND entity_key = $2`,
        [brand, entityKey, incomingVersion],
      );
      await client.query(
        `UPDATE partner_sync_idempotency_keys
         SET outcome = 'APPLIED'
         WHERE brand_key = $1 AND idempotency_key = $2`,
        [brand, payload.idempotencyKey],
      );
      await client.query(
        `INSERT INTO partner_sync_audit_log (
           brand_key, idempotency_key, received_at_iso, entity_type, entity_id,
           sync_version, outcome, summary_ar
         ) VALUES ($1, $2, $3, $4, $5, $6, 'APPLIED', $7)`,
        [
          brand,
          payload.idempotencyKey,
          nowIso,
          auditType,
          payload.promotion.promotionId,
          incomingVersion,
          payload.action === "EXPIRE"
            ? `انتهى العرض «${payload.promotion.nameAr}» في ${PARTNER_BRANDS[brand].nameAr} وعادت الأسعار الطبيعية`
            : `تم تفعيل العرض «${payload.promotion.nameAr}» (${payload.promotion.badgeAr}) في ${PARTNER_BRANDS[brand].nameAr}`,
        ],
      );
      await client.query("COMMIT");
      return { outcome: "APPLIED" };
    } catch (err) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
  }

  // --- Transactional Order Persistence + API-only ORDURA Webhook Delivery ---
  async create_order(
    brand: PartnerBrandKey,
    input: CreateOrderInput,
  ): Promise<{ readonly order: PartnerOrderRecord; readonly isDuplicateClientRequest: boolean }> {
    const pool = this.pools[brand];
    const existingPre = await pool.query(
      `SELECT order_ref FROM partner_orders WHERE brand_key = $1 AND client_request_id = $2`,
      [brand, input.clientRequestId],
    );
    if (existingPre.rows[0]) {
      const existingOrder = await this.get_order(brand, String(existingPre.rows[0].order_ref));
      if (existingOrder) {
        if ((existingOrder.customerId ?? null) !== (input.customerId ?? null)) {
          throw new PartnerStoreError("ORDER_REQUEST_CONFLICT", 409, "معرّف الطلب مستخدم بالفعل.");
        }
        return { order: existingOrder, isDuplicateClientRequest: true };
      }
    }

    const client = await pool.connect();
    let order: PartnerOrderRecord;
    let outboxRow: OutboxRow;
    let wasDuplicate = false;

    try {
      await client.query("BEGIN");
      const restRes = await client.query(
        `SELECT tenant_id, name_ar, delivery_fee_minor, is_open
         FROM partner_restaurants
         WHERE brand_key = $1 AND tenant_id = $2`,
        [brand, input.tenantId],
      );
      const restRow = restRes.rows[0];
      if (!restRow) {
        throw new PartnerStoreError("RESTAURANT_NOT_FOUND", 404, `المطعم غير موجود: ${input.tenantId}`);
      }
      const branchRes = await client.query(
        `SELECT branch_id, branch_name_ar, external_store_id, is_active, city_ar
         FROM partner_branches
         WHERE brand_key = $1 AND tenant_id = $2 AND branch_id = $3`,
        [brand, input.tenantId, input.branchId],
      );
      const branchRow = branchRes.rows[0];
      if (!branchRow || !branchRow.is_active) {
        throw new PartnerStoreError("BRANCH_INACTIVE", 422, "الفرع غير نشط أو غير مرتبط حالياً.");
      }

      if (!is_service_city(String(branchRow.city_ar))) {
        throw new PartnerStoreError("OUTSIDE_SERVICE_AREA", 422, "التوصيل متاح لفروع صنعاء فقط.");
      }
      if (!restRow.is_open) {
        throw new PartnerStoreError("RESTAURANT_CLOSED", 409, "المطعم مغلق حالياً.");
      }

      const [catRes, promoRes] = await Promise.all([
        client.query(
          `SELECT * FROM partner_catalog_items WHERE brand_key = $1 AND tenant_id = $2`,
          [brand, input.tenantId],
        ),
        client.query(
          `SELECT * FROM partner_promotions WHERE brand_key = $1 AND tenant_id = $2`,
          [brand, input.tenantId],
        ),
      ]);
      const nowDate = this.nowFn();
      const nowIso = nowDate.toISOString();
      const totals = compute_cart_totals({
        selections: input.selections,
        catalog: catRes.rows.map(map_catalog_row),
        promotions: promoRes.rows.map(map_promo_row),
        branchId: String(branchRow.branch_id),
        deliveryFeeMinor: to_num(restRow.delivery_fee_minor),
        nowMs: nowDate.getTime(),
      });

      const seqRes = await client.query(`SELECT nextval('partner_order_seq') AS seq`);
      const prefix = brand === "partner_a" ? "WSL" : "SFR";
      const orderRef = `${prefix}-2026-${to_num(seqRes.rows[0].seq)}`;
      const sourceStatusRaw = map_status_for_partner(brand, "NEW");
      const statusTimeline = [{ status: "NEW" as const, sourceStatusRaw, atIso: nowIso }];

      const insRes = await client.query(
        `INSERT INTO partner_orders (
           order_ref, brand_key, tenant_id, restaurant_name_ar, branch_id, branch_name_ar,
           external_store_id, customer_id, customer_name, customer_phone, delivery_address,
           client_request_id, revision_seq, status, source_status_raw, currency,
           subtotal_minor, discount_minor, delivery_fee_minor, total_minor,
           lines_json, status_timeline_json, placed_at_iso, updated_at_iso
         ) VALUES (
           $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,1,'NEW',$13,'YER',
           $14,$15,$16,$17,$18::jsonb,$19::jsonb,$20,$21
         )
         ON CONFLICT (brand_key, client_request_id) DO NOTHING
         RETURNING *`,
        [
          orderRef,
          brand,
          String(restRow.tenant_id),
          String(restRow.name_ar),
          String(branchRow.branch_id),
          String(branchRow.branch_name_ar),
          String(branchRow.external_store_id),
          input.customerId ?? null,
          input.customerName ?? null,
          input.customerPhone ?? null,
          input.deliveryAddress ?? null,
          input.clientRequestId,
          sourceStatusRaw,
          totals.subtotalMinor,
          totals.discountMinor,
          totals.deliveryFeeMinor,
          totals.totalMinor,
          JSON.stringify(totals.lines),
          JSON.stringify(statusTimeline),
          nowIso,
          nowIso,
        ],
      );

      if (!insRes.rows[0]) {
        wasDuplicate = true;
        await client.query("COMMIT");
        const winnerRes = await pool.query(
          `SELECT order_ref FROM partner_orders WHERE brand_key = $1 AND client_request_id = $2`,
          [brand, input.clientRequestId],
        );
        const winner = await this.get_order(brand, String(winnerRes.rows[0]?.order_ref));
        if (!winner) {
          throw new PartnerStoreError("ORDER_RACE_NOT_FOUND", 409, "تعذر قراءة الطلب المكرر.");
        }
        if ((winner.customerId ?? null) !== (input.customerId ?? null)) {
          throw new PartnerStoreError("ORDER_REQUEST_CONFLICT", 409, "معرّف الطلب مستخدم بالفعل.");
        }
        return { order: winner, isDuplicateClientRequest: true };
      }

      order = map_order_row(insRes.rows[0], []);
      const deliveryId = `dlv-${brand}-${orderRef}-v1`;
      const payloadObj =
        brand === "partner_a"
          ? build_partner_a_order_upsert_payload({
              order,
              eventId: `evt-${brand}-${orderRef}-new`,
              occurredAtIso: nowIso,
            })
          : build_partner_b_ticket_upsert_payload({
              order,
              noticeId: input.omitPartnerBNoticeId ? null : `ntc-${brand}-${orderRef}-new`,
              occurredAtIso: nowIso,
            });
      const rawBodyUtf8 = JSON.stringify(payloadObj);
      const path = `/api/v1/ingest/${PARTNER_BRANDS[brand].sourceCode}`;
      outboxRow = {
        delivery_id: deliveryId,
        order_ref: orderRef,
        brand_key: brand,
        tenant_id: order.tenantId,
        path,
        raw_body_utf8: rawBodyUtf8,
        event_kind: "ORDER_UPSERT",
        canonical_status: "NEW",
        source_status_raw: sourceStatusRaw,
      };
      await client.query(
        `INSERT INTO partner_webhook_outbox (
           delivery_id, order_ref, brand_key, path, raw_body_utf8,
           event_kind, canonical_status, source_status_raw
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [
          outboxRow.delivery_id,
          outboxRow.order_ref,
          outboxRow.brand_key,
          outboxRow.path,
          outboxRow.raw_body_utf8,
          outboxRow.event_kind,
          outboxRow.canonical_status,
          outboxRow.source_status_raw,
        ],
      );
      await client.query("COMMIT");
    } catch (err) {
      if (!wasDuplicate) {
        await client.query("ROLLBACK").catch(() => undefined);
      }
      throw err;
    } finally {
      client.release();
    }

    // Deliver webhook to ORDURA strictly OUTSIDE the DB transaction!
    if (this.cancelWindowMs > 0) {
      this.dispatch_after_window(outboxRow);
      return { order: this.with_cancel_time(order), isDuplicateClientRequest: false };
    }
    const deliveryLog = await this.dispatch(outboxRow);
    const updated = await this.get_order(brand, order.orderRef);
    return {
      order: updated ?? { ...order, deliveries: deliveryLog ? [deliveryLog] : [] },
      isDuplicateClientRequest: false,
    };
  }

  /** Moves an order one step and queues the event that tells ORDURA, in the caller's transaction. */
  private async write_status_change(
    client: PoolClient,
    brand: PartnerBrandKey,
    orderRow: Record<string, unknown>,
    nextStatus: CanonicalOrderStatus,
    options?: { readonly cancelReason?: string; readonly omitPartnerBNoticeId?: boolean },
  ): Promise<{ readonly updatedBase: PartnerOrderRecord; readonly outboxRow: OutboxRow }> {
    const orderRef = String(orderRow.order_ref);
    const nowIso = this.nowFn().toISOString();
    const sourceStatusRaw = map_status_for_partner(brand, nextStatus);
    const nextRevision = to_num(orderRow.revision_seq) + 1;
    const curTimeline = Array.isArray(orderRow.status_timeline_json)
      ? (orderRow.status_timeline_json as PartnerOrderRecord["statusTimeline"])
      : [];
    const nextTimeline = [...curTimeline, { status: nextStatus, sourceStatusRaw, atIso: nowIso }];

    const updRes = await client.query(
      `UPDATE partner_orders
       SET revision_seq = $3,
           status = $4,
           source_status_raw = $5,
           status_timeline_json = $6::jsonb,
           updated_at_iso = $7
       WHERE brand_key = $1 AND order_ref = $2
       RETURNING *`,
      [
        brand,
        orderRef,
        nextRevision,
        nextStatus,
        sourceStatusRaw,
        JSON.stringify(nextTimeline),
        nowIso,
      ],
    );
    const updatedBase = map_order_row(updRes.rows[0], []);

    const deliveryId = `dlv-${brand}-${orderRef}-r${nextRevision}-${nextStatus.toLowerCase()}`;
    const payloadObj =
      brand === "partner_a"
        ? build_partner_a_status_change_payload({
            order: updatedBase,
            eventId: `evt-${brand}-${orderRef}-r${nextRevision}`,
            occurredAtIso: nowIso,
            cancelReason: options?.cancelReason,
          })
        : build_partner_b_ticket_state_payload({
            order: updatedBase,
            noticeId: options?.omitPartnerBNoticeId
              ? null
              : `ntc-${brand}-${orderRef}-r${nextRevision}`,
            occurredAtIso: nowIso,
            cancelReason: options?.cancelReason,
          });
    const outboxRow: OutboxRow = {
      delivery_id: deliveryId,
      order_ref: orderRef,
      brand_key: brand,
      tenant_id: updatedBase.tenantId,
      path: `/api/v1/ingest/${PARTNER_BRANDS[brand].sourceCode}`,
      raw_body_utf8: JSON.stringify(payloadObj),
      event_kind: "STATUS_CHANGE",
      canonical_status: nextStatus,
      source_status_raw: sourceStatusRaw,
    };
    await client.query(
      `INSERT INTO partner_webhook_outbox (
         delivery_id, order_ref, brand_key, path, raw_body_utf8,
         event_kind, canonical_status, source_status_raw
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [
        outboxRow.delivery_id,
        outboxRow.order_ref,
        outboxRow.brand_key,
        outboxRow.path,
        outboxRow.raw_body_utf8,
        outboxRow.event_kind,
        outboxRow.canonical_status,
        outboxRow.source_status_raw,
      ],
    );
    return { updatedBase, outboxRow };
  }

  private dispatch_after_window(entry: OutboxRow): void {
    const timer = setTimeout(() => {
      this.held.delete(timer);
      const task = this.dispatch(entry)
        .then(() => undefined, () => console.error("Partner delivery deferred", entry.brand_key))
        .finally(() => this.background.delete(task));
      this.background.add(task);
    }, this.cancelWindowMs + 50);
    this.held.add(timer);
  }

  /** Sends after the reply. The outbox row is already saved, so the sweep covers any failure. */
  private dispatch_later(entry: OutboxRow): void {
    const task = this.dispatch(entry, { background: true })
      .then(() => undefined, () => console.error("Partner delivery deferred", entry.brand_key))
      .finally(() => this.background.delete(task));
    this.background.add(task);
  }

  async update_order_status(
    brand: PartnerBrandKey,
    orderRef: string,
    nextStatus: CanonicalOrderStatus,
    options?: {
      readonly cancelReason?: string;
      readonly omitPartnerBNoticeId?: boolean;
      readonly actorCustomerId?: string;
    },
  ): Promise<PartnerOrderRecord> {
    const pool = this.pools[brand];
    const client = await pool.connect();
    let updatedBase: PartnerOrderRecord;
    let outboxRow: OutboxRow;
    let isUnsent = false;

    try {
      await client.query("BEGIN");
      const curRes = await client.query(
        `SELECT * FROM partner_orders WHERE brand_key = $1 AND order_ref = $2 FOR UPDATE`,
        [brand, orderRef],
      );
      const curRow = curRes.rows[0];
      if (!curRow) {
        throw new PartnerStoreError("ORDER_NOT_FOUND", 404, `الطلب غير موجود: ${orderRef}`);
      }
      if (options?.actorCustomerId) {
        if (!curRow.customer_id || String(curRow.customer_id) !== options.actorCustomerId) {
          throw new PartnerStoreError(
            "ORDER_NOT_FOUND",
            404,
            "الطلب غير موجود.",
          );
        }
        if (nextStatus !== "CANCELLED") {
          throw new PartnerStoreError(
            "FORBIDDEN_STATUS_ACTION",
            403,
            "يمكن للعميل إلغاء الطلب فقط.",
          );
        }
      }

      const currentStatus = String(curRow.status) as CanonicalOrderStatus;
      isUnsent = this.is_held(curRow.placed_at_iso);
      if (options?.actorCustomerId && (currentStatus !== "NEW" || !isUnsent)) {
        throw new PartnerStoreError("CUSTOMER_CANCELLATION_CLOSED", 409, "انتهت مهلة إلغاء الطلب من التطبيق.");
      }
      if (currentStatus === "DELIVERED" || currentStatus === "CANCELLED") {
        throw new PartnerStoreError(
          "INVALID_ORDER_TRANSITION",
          409,
          `لا يمكن تغيير حالة طلب نهائي (${currentStatus}).`,
        );
      }
      if (nextStatus !== "CANCELLED") {
        const curIdx = CANONICAL_STATUS_SEQUENCE.indexOf(currentStatus);
        const nxtIdx = CANONICAL_STATUS_SEQUENCE.indexOf(nextStatus);
        if (nxtIdx <= curIdx) {
          throw new PartnerStoreError(
            "INVALID_ORDER_TRANSITION",
            409,
            `انتقال حالة غير صالح: ${currentStatus} -> ${nextStatus}.`,
          );
        }
      }

      ({ updatedBase, outboxRow } = await this.write_status_change(client, brand, curRow, nextStatus, options));
      isUnsent &&= nextStatus === "CANCELLED";
      if (isUnsent) {
        // The restaurant never saw this order, so there is nothing to send.
        await client.query(`DELETE FROM partner_webhook_outbox WHERE brand_key = $1 AND order_ref = $2`, [brand, orderRef]);
      }
      await client.query("COMMIT");
    } catch (err) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }

    if (!isUnsent) await this.dispatch(outboxRow);
    const finalOrder = await this.get_order(brand, orderRef);
    return finalOrder ?? updatedBase;
  }

  async replay_or_retry_delivery(
    brand: PartnerBrandKey,
    orderRef: string,
    deliveryId: string,
    isDuplicateReplay: boolean,
  ): Promise<PartnerOrderRecord> {
    const outboxRes = await this.pools[brand].query(
      `SELECT o.delivery_id, o.order_ref, o.brand_key, p.tenant_id, o.path, o.raw_body_utf8,
              o.event_kind, o.canonical_status, o.source_status_raw
       FROM partner_webhook_outbox o
       JOIN partner_orders p ON p.order_ref = o.order_ref
       WHERE o.brand_key = $1 AND o.order_ref = $2 AND o.delivery_id = $3`,
      [brand, orderRef, deliveryId],
    );
    const row = outboxRes.rows[0] as OutboxRow | undefined;
    if (!row) {
      throw new PartnerStoreError("DELIVERY_NOT_FOUND", 404, `تعذر العثور على سجل الإرسال: ${deliveryId}`);
    }
    if (!await this.dispatch(row, { manual: true, duplicate: isDuplicateReplay })) {
      throw new PartnerStoreError("DELIVERY_BUSY", 409, "الإرسال قيد المعالجة أو ينتظر حدثًا سابقًا.");
    }
    const updated = await this.get_order(brand, orderRef);
    if (!updated) {
      throw new PartnerStoreError("ORDER_NOT_FOUND", 404, `الطلب غير موجود: ${orderRef}`);
    }
    return updated;
  }

  async refresh_order_receipts(
    brand: PartnerBrandKey,
    orderRef: string,
  ): Promise<PartnerOrderRecord> {
    const pool = this.pools[brand];
    const order = await this.get_order(brand, orderRef);
    if (!order) {
      throw new PartnerStoreError("ORDER_NOT_FOUND", 404, `الطلب غير موجود: ${orderRef}`);
    }
    if (!this.transport?.fetch_receipt) {
      return order;
    }

    const dlvRes = await pool.query(
      `SELECT * FROM partner_webhook_deliveries WHERE order_ref = $1 ORDER BY id ASC`,
      [orderRef],
    );
    for (const row of dlvRes.rows) {
      const rawEventId = row.ordura_raw_event_id === null ? null : String(row.ordura_raw_event_id);
      if (!rawEventId || rawEventId.startsWith("sim-")) {
        continue;
      }
      const receipt = await this.transport.fetch_receipt({
        brand,
        tenantId: order.tenantId,
        rawEventId,
      });
      const nowIso = this.nowFn().toISOString();
      if (!receipt.ok) {
        await pool.query(
          `UPDATE partner_webhook_deliveries SET last_error = $2, updated_at_iso = $3 WHERE id = $1`,
          [row.id, receipt.errorMessage ?? row.last_error, nowIso],
        );
        continue;
      }
      const derived = receipt.derivedState ?? (row.ordura_derived_state as string | null);
      const mappedState: WebhookDeliveryLogEntry["state"] =
        derived === "SETTLED"
          ? "SETTLED"
          : derived === "REJECTED" || derived === "FAILED"
            ? "FAILED"
            : "ACCEPTED";
      await pool.query(
        `UPDATE partner_webhook_deliveries
         SET state = $2,
             ordura_derived_state = $3,
             ordura_final_reason = $4,
             ordura_succeeded_jobs_count = $5,
             ordura_rejected_jobs_count = $6,
             ordura_cancelled_jobs_count = $7,
             last_error = $4,
             updated_at_iso = $8
         WHERE id = $1`,
        [
          row.id,
          mappedState,
          derived,
          receipt.finalReason ?? null,
          receipt.succeededJobsCount ?? null,
          receipt.rejectedJobsCount ?? null,
          receipt.cancelledJobsCount ?? null,
          nowIso,
        ],
      );
    }

    return (await this.get_order(brand, orderRef)) ?? order;
  }

  // At most one active claim per order. Never hold a pool connection during HTTP.
  private async claim(entry: OutboxRow, manual: boolean, duplicate: boolean): Promise<string | null> {
    const db = await this.pools[entry.brand_key].connect();
    try {
      await db.query("BEGIN");
      const key = [entry.brand_key, entry.order_ref];
      const locked = await db.query(
        `SELECT placed_at_iso FROM partner_orders WHERE brand_key=$1 AND order_ref=$2
         FOR UPDATE SKIP LOCKED`, key,
      );
      // The lock also settles a cancellation that arrives in the last moment.
      if (!locked.rowCount || (entry.event_kind === "ORDER_UPSERT" && this.is_held(locked.rows[0].placed_at_iso))) {
        await db.query("ROLLBACK");
        return null;
      }
      // Read again after locking: a different process may have won the scan.
      const due = await db.query(
        `${OUTBOX_HEAD}
         SELECT delivery_id FROM heads WHERE delivery_id=$3 AND ready`,
        [...key, entry.delivery_id],
      );
      if (!due.rowCount && !manual) {
        await db.query("ROLLBACK");
        return null;
      }
      if (manual && !due.rowCount) {
        const state = await db.query(
          `SELECT state FROM partner_webhook_deliveries
           WHERE order_ref=$1 AND delivery_id=$2 ORDER BY id DESC LIMIT 1`,
          [entry.order_ref, entry.delivery_id],
        );
        if (!state.rowCount || state.rows[0].state === "PENDING") {
          await db.query("ROLLBACK");
          return null;
        }
      }
      const claim = await db.query(
        `INSERT INTO partner_webhook_deliveries
          (order_ref,delivery_id,event_kind,canonical_status,source_status_raw,
           attempts,state,is_duplicate_replay,updated_at_iso)
         VALUES ($1,$2,$3,$4,$5,1,'PENDING',$6,to_char(clock_timestamp() AT TIME ZONE 'UTC',
           'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')) RETURNING id`,
        [entry.order_ref, entry.delivery_id, entry.event_kind, entry.canonical_status,
         entry.source_status_raw, duplicate],
      );
      await db.query("COMMIT");
      return String(claim.rows[0].id);
    } catch (err) {
      await db.query("ROLLBACK").catch(() => undefined);
      throw err;
    } finally {
      db.release();
    }
  }

  private async dispatch(entry: OutboxRow, options: { manual?: boolean; duplicate?: boolean; background?: boolean } = {}) {
    const { manual = false, duplicate = false, background = false } = options;
    const id = await this.claim(entry, manual, duplicate);
    if (!id) return null;
    const log = await this.deliver_outbox_entry(entry, duplicate, background ? 0 : this.maxAutoRetries);
    await this.pools[entry.brand_key].query(
      `UPDATE partner_webhook_deliveries SET attempts=$2,state=$3,http_status=$4,
         ordura_raw_event_id=$5,ordura_derived_state=$6,ordura_final_reason=$7,
         ordura_succeeded_jobs_count=$8,ordura_rejected_jobs_count=$9,
         ordura_cancelled_jobs_count=$10,last_error=$11,updated_at_iso=$12
       WHERE id=$1 AND state='PENDING'`,
      [id, log.attempts, log.state, log.httpStatus, log.orduraRawEventId, log.orduraDerivedState,
       log.orduraFinalReason ?? null, log.orduraSucceededJobsCount ?? null,
       log.orduraRejectedJobsCount ?? null, log.orduraCancelledJobsCount ?? null,
       log.lastError, log.updatedAtIso],
    );
    return log;
  }

  private timer?: ReturnType<typeof setInterval>;
  private sweep?: Promise<void>;
  private stopping = false;
  private readonly background = new Set<Promise<void>>();
  private readonly held = new Set<ReturnType<typeof setTimeout>>();

  start_recovery(): void {
    if (this.timer || this.mode !== "live" || !this.transport || this.stopping) return;
    const tick = () => {
      if (this.sweep || this.stopping) return;
      this.sweep = Promise.all((["partner_a", "partner_b"] as const).map(async brand => {
        try {
          await this.recover_pending(brand);
        } catch {
          console.error("Partner outbox recovery failed", brand);
        }
      })).then(() => { this.sweep = undefined; });
    };
    this.timer = setInterval(tick, 30_000);
    this.timer.unref?.();
    tick();
  }

  async recover_pending(brand: PartnerBrandKey): Promise<number> {
    if (this.stopping || this.mode !== "live" || !this.transport || !this.configuredSigners[brand]) return 0;
    const result = await this.pools[brand].query(
      `${OUTBOX_HEAD}
       SELECT o.*,p.tenant_id FROM heads h
       JOIN partner_webhook_outbox o USING(delivery_id)
       JOIN partner_orders p ON p.order_ref=o.order_ref AND p.brand_key=o.brand_key
       WHERE h.ready ORDER BY h.last_attempt NULLS FIRST, o.created_at LIMIT 10`,
      [brand, null],
    );
    let sent = 0;
    for (const entry of result.rows as OutboxRow[]) {
      if (this.stopping) break;
      try {
        if (await this.dispatch(entry, { background: true })) sent++;
      } catch {
        // A malformed record or transport failure must not starve other orders.
        console.error("Partner delivery deferred", brand);
      }
    }
    return sent;
  }

  private async deliver_outbox_entry(
    entry: OutboxRow,
    isDuplicateReplay: boolean,
    retries: number,
  ): Promise<WebhookDeliveryLogEntry> {
    const nowIso = this.nowFn().toISOString();
    const rawBody = Buffer.from(entry.raw_body_utf8, "utf-8");

    if (!this.transport) {
      if (this.mode === "live") {
        return {
          deliveryId: entry.delivery_id,
          eventKind: entry.event_kind,
          canonicalStatus: entry.canonical_status,
          sourceStatusRaw: entry.source_status_raw,
          attempts: 1,
          state: "FAILED",
          httpStatus: 503,
          orduraRawEventId: null,
          orduraDerivedState: null,
          lastError: "LIVE_CONFIG_MISSING_ORDURA_TRANSPORT",
          isDuplicateReplay,
          updatedAtIso: nowIso,
        };
      }
      return {
        deliveryId: entry.delivery_id,
        eventKind: entry.event_kind,
        canonicalStatus: entry.canonical_status,
        sourceStatusRaw: entry.source_status_raw,
        attempts: 1,
        state: "SIMULATED_LOCAL",
        httpStatus: 202,
        orduraRawEventId: `sim-${entry.delivery_id}`,
        orduraDerivedState: "SETTLED",
        lastError: null,
        isDuplicateReplay,
        updatedAtIso: nowIso,
      };
    }

    let attempts = 0;
    let lastHttpStatus: number | null = null;
    let lastError: string | null = null;
    let rawEventId: string | null = null;

    while (attempts <= retries) {
      attempts += 1;
      const result = await this.transport.send_webhook({
        brand: entry.brand_key,
        tenantId: entry.tenant_id,
        path: entry.path,
        deliveryId: entry.delivery_id,
        rawBody,
      });
      lastHttpStatus = result.httpStatus;
      rawEventId = result.rawEventId;

      if (result.errorMessage === "OFFLINE_SIMULATED_NO_SIGNER" && this.mode === "demo") {
        return {
          deliveryId: entry.delivery_id,
          eventKind: entry.event_kind,
          canonicalStatus: entry.canonical_status,
          sourceStatusRaw: entry.source_status_raw,
          attempts,
          state: "SIMULATED_LOCAL",
          httpStatus: 202,
          orduraRawEventId: `sim-${entry.delivery_id}`,
          orduraDerivedState: "SETTLED",
          lastError: null,
          isDuplicateReplay,
          updatedAtIso: this.nowFn().toISOString(),
        };
      }

      if (result.ok) {
        let derivedState: string | null = "RECEIVED";
        let finalReason: string | null = null;
        let succeededJobsCount: number | null = null;
        let rejectedJobsCount: number | null = null;
        let cancelledJobsCount: number | null = null;
        if (rawEventId && this.transport.fetch_receipt) {
          const receipt = await this.transport.fetch_receipt({
            brand: entry.brand_key,
            tenantId: entry.tenant_id,
            rawEventId,
          });
          if (receipt.ok) {
            if (receipt.derivedState) {
              derivedState = receipt.derivedState;
            }
            finalReason = receipt.finalReason ?? null;
            succeededJobsCount = receipt.succeededJobsCount ?? null;
            rejectedJobsCount = receipt.rejectedJobsCount ?? null;
            cancelledJobsCount = receipt.cancelledJobsCount ?? null;
          }
        }
        return {
          deliveryId: entry.delivery_id,
          eventKind: entry.event_kind,
          canonicalStatus: entry.canonical_status,
          sourceStatusRaw: entry.source_status_raw,
          attempts,
          state:
            derivedState === "SETTLED"
              ? "SETTLED"
              : derivedState === "REJECTED" || derivedState === "FAILED"
                ? "FAILED"
                : "ACCEPTED",
          httpStatus: result.httpStatus,
          orduraRawEventId: rawEventId,
          orduraDerivedState: derivedState,
          orduraFinalReason: finalReason,
          orduraSucceededJobsCount: succeededJobsCount,
          orduraRejectedJobsCount: rejectedJobsCount,
          orduraCancelledJobsCount: cancelledJobsCount,
          lastError: finalReason,
          isDuplicateReplay,
          updatedAtIso: this.nowFn().toISOString(),
        };
      }

      lastError = result.errorMessage ?? `HTTP_${result.httpStatus}`;
      const isNonRetryableConfig = lastError.startsWith("LIVE_CONFIG_MISSING_");
      const isRetryable = !isNonRetryableConfig && (result.httpStatus === 429 || result.httpStatus >= 500);
      if (!isRetryable || attempts > retries || (result.retryAfterSeconds ?? 0) > 10) {
        return {
          deliveryId: entry.delivery_id,
          eventKind: entry.event_kind,
          canonicalStatus: entry.canonical_status,
          sourceStatusRaw: entry.source_status_raw,
          attempts,
          state: isRetryable ? "RETRYING" : "FAILED",
          httpStatus: lastHttpStatus,
          orduraRawEventId: rawEventId,
          orduraDerivedState: null,
          lastError: isRetryable && result.retryAfterSeconds && result.retryAfterSeconds > 60
            ? `retry-after=${Math.min(result.retryAfterSeconds, 86400)};${lastError}`
            : lastError,
          isDuplicateReplay,
          updatedAtIso: this.nowFn().toISOString(),
        };
      }
      const waitSec = result.retryAfterSeconds ?? Math.min(10, 2 ** (attempts - 1));
      await this.sleepFn(Math.min(10, Math.max(0, waitSec)) * 1000);
    }

    return {
      deliveryId: entry.delivery_id,
      eventKind: entry.event_kind,
      canonicalStatus: entry.canonical_status,
      sourceStatusRaw: entry.source_status_raw,
      attempts,
      state: "FAILED",
      httpStatus: lastHttpStatus,
      orduraRawEventId: rawEventId,
      orduraDerivedState: null,
      lastError,
      isDuplicateReplay,
      updatedAtIso: this.nowFn().toISOString(),
    };
  }
}
