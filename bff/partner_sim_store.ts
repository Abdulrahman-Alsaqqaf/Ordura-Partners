import { randomUUID } from "node:crypto";
import { PARTNER_BRANDS, type PartnerBrandKey } from "../shared/brands.ts";
import type {
  CanonicalOrderStatus,
  CatalogSyncPayload,
  InboundSyncAuditEntry,
  PartnerCatalogItem,
  PartnerOrderRecord,
  PartnerPromotion,
  PartnerRestaurant,
  PromotionSyncPayload,
  WebhookDeliveryLogEntry,
} from "../shared/models.ts";
import { cancel_ms_left, with_cancel_time } from "../shared/cancel_window.ts";
import { compute_cart_totals } from "../shared/pricing.ts";
import { is_service_city } from "../shared/service_area.ts";
import {
  create_seed_catalog,
  create_seed_promotions,
  create_seed_restaurants,
  type PartnerStoreIdOverrides,
} from "../shared/seed_catalog.ts";
import {
  build_partner_a_order_upsert_payload,
  build_partner_a_status_change_payload,
  build_partner_b_ticket_state_payload,
  build_partner_b_ticket_upsert_payload,
  map_status_for_partner,
} from "./ordura_payload_builders.ts";
import type { WebhookSigner } from "./ordura_signer.ts";

import { find_same_dish } from "./catalog_match.ts";
import { PartnerStoreError, replay_outcome, type CreateOrderInput, type PartnerBffStore, type PartnerStatusSummary } from "./partner_store_types.ts";

export type PartnerBffMode = "live" | "demo";

export interface ReceiptFetchResult {
  readonly ok: boolean;
  readonly httpStatus?: number;
  readonly derivedState: string | null;
  readonly finalReason?: string | null;
  readonly succeededJobsCount?: number | null;
  readonly rejectedJobsCount?: number | null;
  readonly cancelledJobsCount?: number | null;
  readonly errorMessage?: string | null;
}

export interface OutboundDeliveryTransport {
  send_webhook(params: {
    readonly brand: PartnerBrandKey;
    readonly tenantId?: string;
    readonly path: string;
    readonly deliveryId: string;
    readonly rawBody: Buffer;
  }): Promise<{
    readonly ok: boolean;
    readonly httpStatus: number;
    readonly rawEventId: string | null;
    readonly retryAfterSeconds: number | null;
    readonly errorMessage: string | null;
  }>;
  fetch_receipt?(params: {
    readonly brand: PartnerBrandKey;
    readonly tenantId?: string;
    readonly rawEventId: string;
  }): Promise<ReceiptFetchResult>;
}

export interface StoredOutboxAttempt {
  readonly brand: PartnerBrandKey;
  readonly orderRef: string;
  readonly deliveryId: string;
  readonly path: string;
  readonly rawBody: Buffer;
  readonly eventKind: "ORDER_UPSERT" | "STATUS_CHANGE";
  readonly canonicalStatus: CanonicalOrderStatus;
  readonly sourceStatusRaw: string;
}

interface PartnerState {
  readonly restaurants: PartnerRestaurant[];
  readonly catalogByTenant: Record<string, PartnerCatalogItem[]>;
  readonly promotionsByTenant: Record<string, PartnerPromotion[]>;
  readonly ordersByRef: Map<string, PartnerOrderRecord>;
  readonly orderRefByClientRequestId: Map<string, string>;
  readonly outboxByDeliveryId: Map<string, StoredOutboxAttempt>;
  /** Answer given to each idempotency key, so that a repeated request hears the truth again. */
  readonly syncOutcomes: Map<string, InboundSyncAuditEntry["outcome"]>;
  readonly syncAuditLog: InboundSyncAuditEntry[];
  readonly entitySyncVersions: Map<string, number>;
  orderSeq: number;
}

export type { CreateOrderInput } from "./partner_store_types.ts";

export class HttpOrduraDeliveryTransport implements OutboundDeliveryTransport {
  private readonly baseUrl: string;
  private readonly signers: Partial<Record<PartnerBrandKey, WebhookSigner>>;
  private readonly signersByTenant: Readonly<
    Record<string, Partial<Record<PartnerBrandKey, WebhookSigner>>>
  >;
  private readonly fetchImpl: typeof fetch;
  private readonly nowEpochSec: () => number;
  private readonly mode: PartnerBffMode;

  constructor(config: {
    readonly baseUrl: string;
    readonly signers: Partial<Record<PartnerBrandKey, WebhookSigner>>;
    readonly signersByTenant?: Readonly<
      Record<string, Partial<Record<PartnerBrandKey, WebhookSigner>>>
    >;
    readonly mode?: PartnerBffMode;
    readonly fetchImpl?: typeof fetch;
    readonly nowEpochSec?: () => number;
  }) {
    this.baseUrl = config.baseUrl.replace(/\/+$/, "");
    this.signers = config.signers;
    this.signersByTenant = config.signersByTenant ?? {};
    this.mode = config.mode ?? "live";
    this.fetchImpl = config.fetchImpl ?? globalThis.fetch.bind(globalThis);
    this.nowEpochSec = config.nowEpochSec ?? (() => Math.floor(Date.now() / 1000));
  }

  private resolve_signer(brand: PartnerBrandKey, tenantId?: string): WebhookSigner | undefined {
    if (tenantId && this.signersByTenant[tenantId]?.[brand]) {
      return this.signersByTenant[tenantId]?.[brand];
    }
    return this.signers[brand];
  }

  has_signer(brand: PartnerBrandKey): boolean {
    if (this.signers[brand]) return true;
    return Object.values(this.signersByTenant).some((m) => Boolean(m[brand]));
  }

  async send_webhook(params: {
    readonly brand: PartnerBrandKey;
    readonly tenantId?: string;
    readonly path: string;
    readonly deliveryId: string;
    readonly rawBody: Buffer;
  }) {
    if (!this.baseUrl) {
      return this.mode === "demo"
        ? {
            ok: true,
            httpStatus: 202,
            rawEventId: null,
            retryAfterSeconds: null,
            errorMessage: "OFFLINE_SIMULATED_NO_SIGNER",
          }
        : {
            ok: false,
            httpStatus: 503,
            rawEventId: null,
            retryAfterSeconds: null,
            errorMessage: "LIVE_CONFIG_MISSING_ORDURA_URL",
          };
    }

    const signer = this.resolve_signer(params.brand, params.tenantId);
    if (!signer) {
      return this.mode === "demo"
        ? {
            ok: true,
            httpStatus: 202,
            rawEventId: null,
            retryAfterSeconds: null,
            errorMessage: "OFFLINE_SIMULATED_NO_SIGNER",
          }
        : {
            ok: false,
            httpStatus: 503,
            rawEventId: null,
            retryAfterSeconds: null,
            errorMessage: "LIVE_CONFIG_MISSING_SIGNER",
          };
    }

    const headers = signer.sign_headers({
      method: "POST",
      requestTarget: params.path,
      timestampSeconds: this.nowEpochSec(),
      deliveryId: params.deliveryId,
      rawBody: params.rawBody,
    });

    try {
      const response = await this.fetchImpl(`${this.baseUrl}${params.path}`, {
        signal: AbortSignal.timeout(10_000),
        method: "POST",
        headers,
        body: new Uint8Array(params.rawBody),
      });
      const retryAfterRaw = response.headers.get("retry-after");
      const retryAfterSeconds = retryAfterRaw ? Number.parseInt(retryAfterRaw, 10) : null;
      let parsedBody: Record<string, unknown> | null = null;
      try {
        parsedBody = (await response.json()) as Record<string, unknown>;
      } catch {
        parsedBody = null;
      }
      const rawEventId =
        parsedBody && typeof parsedBody.raw_event_id === "string"
          ? parsedBody.raw_event_id
          : null;

      return {
        ok: response.ok,
        httpStatus: response.status,
        rawEventId,
        retryAfterSeconds: Number.isFinite(retryAfterSeconds) ? retryAfterSeconds : null,
        errorMessage: response.ok
          ? null
          : String(parsedBody?.reason_code ?? `HTTP_${response.status}`),
      };
    } catch (err) {
      return {
        ok: false,
        httpStatus: 503,
        rawEventId: null,
        retryAfterSeconds: 2,
        errorMessage: err instanceof Error ? err.message : "NETWORK_ERROR",
      };
    }
  }

  async fetch_receipt(params: {
    readonly brand: PartnerBrandKey;
    readonly tenantId?: string;
    readonly rawEventId: string;
  }): Promise<ReceiptFetchResult> {
    if (!this.baseUrl) {
      return { ok: false, httpStatus: 503, derivedState: null, errorMessage: "MISSING_ORDURA_URL" };
    }
    const signer = this.resolve_signer(params.brand, params.tenantId);
    if (!signer) {
      return { ok: false, httpStatus: 503, derivedState: null, errorMessage: "MISSING_SIGNER" };
    }
    const path = `/api/v1/ingest/events/${params.rawEventId}`;
    const headers = signer.sign_headers({
      method: "GET",
      requestTarget: path,
      timestampSeconds: this.nowEpochSec(),
      deliveryId: `rcpt-${randomUUID()}`,
      rawBody: Buffer.alloc(0),
    });
    try {
      const response = await this.fetchImpl(`${this.baseUrl}${path}`, {
        signal: AbortSignal.timeout(8_000),
        method: "GET",
        headers,
      });
      const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
      if (!response.ok) {
        return {
          ok: false,
          httpStatus: response.status,
          derivedState: null,
          errorMessage:
            typeof body.reason_code === "string" ? body.reason_code : `HTTP_${response.status}`,
        };
      }
      return {
        ok: true,
        httpStatus: response.status,
        derivedState: typeof body.derived_state === "string" ? body.derived_state : null,
        finalReason: typeof body.final_reason === "string" ? body.final_reason : null,
        succeededJobsCount:
          typeof body.succeeded_jobs_count === "number" ? body.succeeded_jobs_count : null,
        rejectedJobsCount:
          typeof body.rejected_jobs_count === "number" ? body.rejected_jobs_count : null,
        cancelledJobsCount:
          typeof body.cancelled_jobs_count === "number" ? body.cancelled_jobs_count : null,
      };
    } catch (err) {
      return {
        ok: false,
        httpStatus: 503,
        derivedState: null,
        errorMessage: err instanceof Error ? err.message : "NETWORK_ERROR",
      };
    }
  }
}

/**
 * Stateful multi-partner simulator engine powering BOTH Partner A and Partner B from one codebase:
 * - Maintains isolated per-partner catalog, channel availability, and targeted promotions.
 * - Enforces idempotency + monotonic `sync_version` ordering on inbound catalog/promotion sync.
 * - Creates orders with client idempotency, builds exact ORDURA MockPartnerA/B payloads,
 *   delivers webhooks with stable `X-Ordura-Delivery-Id` (`IDM-5`), and supports safe retries &
 *   duplicate delivery testing.
 */
export class PartnerSimulatorStore implements PartnerBffStore {
  readonly mode: PartnerBffMode;
  readonly storage = "memory" as const;
  private readonly states: Record<PartnerBrandKey, PartnerState>;
  private readonly transport: OutboundDeliveryTransport | null;
  private readonly nowFn: () => Date;
  private readonly cancelWindowMs: number;
  private readonly maxAutoRetries: number;
  private readonly sleepFn: (ms: number) => Promise<void>;
  private readonly configuredSigners: Readonly<Record<PartnerBrandKey, boolean>>;

  constructor(options?: {
    readonly transport?: OutboundDeliveryTransport | null;
    readonly mode?: PartnerBffMode;
    readonly configuredSigners?: Partial<Record<PartnerBrandKey, boolean>>;
    readonly storeIdOverrides?: Partial<Record<PartnerBrandKey, PartnerStoreIdOverrides>>;
    readonly nowFn?: () => Date;
    readonly maxAutoRetries?: number;
    readonly sleepFn?: (ms: number) => Promise<void>;
    /** Holds a new order this long before sending it. Zero sends at once and leaves no time to cancel. */
    readonly cancelWindowMs?: number;
  }) {
    this.transport = options?.transport ?? null;
    this.mode = options?.mode ?? (this.transport ? "live" : "demo");
    this.configuredSigners = {
      partner_a:
        options?.configuredSigners?.partner_a ??
        (this.transport instanceof HttpOrduraDeliveryTransport
          ? this.transport.has_signer("partner_a")
          : Boolean(this.transport)),
      partner_b:
        options?.configuredSigners?.partner_b ??
        (this.transport instanceof HttpOrduraDeliveryTransport
          ? this.transport.has_signer("partner_b")
          : Boolean(this.transport)),
    };
    this.nowFn = options?.nowFn ?? (() => new Date());
    this.cancelWindowMs = options?.cancelWindowMs ?? 0;
    this.maxAutoRetries = options?.maxAutoRetries ?? 3;
    this.sleepFn = options?.sleepFn ?? (() => Promise.resolve());
    this.states = {
      partner_a: this.create_initial_state("partner_a", options?.storeIdOverrides?.partner_a),
      partner_b: this.create_initial_state("partner_b", options?.storeIdOverrides?.partner_b),
    };
  }

  get_status_summary(): PartnerStatusSummary {
    return {
      mode: this.mode,
      storage: "memory",
      orduraConfigured: this.configuredSigners,
      databases: { partner_a: "memory", partner_b: "memory" },
    };
  }

  private create_initial_state(
    brand: PartnerBrandKey,
    storeIdOverrides?: PartnerStoreIdOverrides,
  ): PartnerState {
    return {
      restaurants: create_seed_restaurants(brand, storeIdOverrides),
      catalogByTenant: create_seed_catalog(brand),
      promotionsByTenant: create_seed_promotions(),
      ordersByRef: new Map(),
      orderRefByClientRequestId: new Map(),
      outboxByDeliveryId: new Map(),
      syncOutcomes: new Map(),
      syncAuditLog: [],
      entitySyncVersions: new Map(),
      orderSeq: 1000,
    };
  }

  get_restaurants(brand: PartnerBrandKey): readonly PartnerRestaurant[] {
    return this.states[brand].restaurants;
  }

  get_catalog(brand: PartnerBrandKey, tenantId: string): readonly PartnerCatalogItem[] {
    return this.states[brand].catalogByTenant[tenantId] ?? [];
  }

  get_promotions(brand: PartnerBrandKey, tenantId: string): readonly PartnerPromotion[] {
    return this.states[brand].promotionsByTenant[tenantId] ?? [];
  }

  list_orders(
    brand: PartnerBrandKey,
    options?: { readonly customerId?: string },
  ): readonly PartnerOrderRecord[] {
    const all = [...this.states[brand].ordersByRef.values()];
    const filtered = options?.customerId
      ? all.filter((o) => o.customerId === options.customerId)
      : all;
    return filtered
      .sort((a, b) => b.placedAtIso.localeCompare(a.placedAtIso))
      .map((order) => this.with_cancel_time(order));
  }

  get_order(brand: PartnerBrandKey, orderRef: string): PartnerOrderRecord | null {
    const order = this.states[brand].ordersByRef.get(orderRef);
    return order ? this.with_cancel_time(order) : null;
  }

  private with_cancel_time(order: PartnerOrderRecord): PartnerOrderRecord {
    return with_cancel_time(order, this.nowFn().getTime(), this.cancelWindowMs);
  }

  get_sync_audit_log(brand: PartnerBrandKey): readonly InboundSyncAuditEntry[] {
    return this.states[brand].syncAuditLog;
  }

  get_reconcile_digest(brand: PartnerBrandKey, tenantId: string) {
    const items = this.get_catalog(brand, tenantId).map((item) => ({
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
    }));
    const promotions = this.get_promotions(brand, tenantId).map((p) => ({
      promotionId: p.promotionId,
      isActive: p.isActive,
      syncVersion: p.syncVersion,
      startsAtIso: p.startsAtIso,
      endsAtIso: p.endsAtIso,
    }));
    return {
      brand,
      sourceCode: PARTNER_BRANDS[brand].sourceCode,
      capabilities: PARTNER_BRANDS[brand].capabilities,
      tenantId,
      items,
      promotions,
    };
  }

  /**
   * Inbound Catalog Sync Receiver (ORDURA -> Partner Sync -> Partner App).
   * Enforces idempotency (`idempotencyKey`) and monotonic `syncVersion` per entity.
   */
  apply_catalog_sync(
    brand: PartnerBrandKey,
    payload: CatalogSyncPayload,
  ): { readonly outcome: InboundSyncAuditEntry["outcome"]; readonly appliedCount: number } {
    const state = this.states[brand];
    const nowIso = this.nowFn().toISOString();

    const earlier = state.syncOutcomes.get(payload.idempotencyKey);
    if (earlier) {
      const outcome = replay_outcome(earlier);
      const entry: InboundSyncAuditEntry = {
        idempotencyKey: payload.idempotencyKey,
        receivedAtIso: nowIso,
        brand,
        entityType: "CATALOG_ITEM",
        entityId: payload.tenantId,
        syncVersion: payload.syncVersion,
        outcome,
        summaryAr: `تجاهل مزامنة كتالوج مكررة (${payload.idempotencyKey})`,
      };
      state.syncAuditLog.unshift(entry);
      return { outcome, appliedCount: 0 };
    }

    let existingList = [...(state.catalogByTenant[payload.tenantId] ?? [])];
    const idsInRequest = new Set(payload.items.map((i) => i.canonicalMenuItemId));
    let appliedCount = 0;

    for (const incoming of payload.items) {
      const entityKey = `item:${payload.tenantId}:${incoming.canonicalMenuItemId}`;
      const prevVersion = state.entitySyncVersions.get(entityKey) ?? 0;
      const incomingVersion = Math.max(incoming.syncVersion, payload.syncVersion);
      if (incomingVersion < prevVersion) {
        state.syncAuditLog.unshift({
          idempotencyKey: payload.idempotencyKey,
          receivedAtIso: nowIso,
          brand,
          entityType: "CATALOG_ITEM",
          entityId: incoming.canonicalMenuItemId,
          syncVersion: incomingVersion,
          outcome: "STALE_VERSION_IGNORED",
          summaryAr: `تجاهل نسخة قديمة (${incomingVersion} < ${prevVersion}) للصنف ${incoming.nameAr}`,
        });
        continue;
      }

      const sameDish = find_same_dish(existingList, incoming, idsInRequest);
      const known = existingList.find((i) => i.canonicalMenuItemId === incoming.canonicalMenuItemId)
        ?? existingList.find((i) => sameDish.includes(i.canonicalMenuItemId));
      if (sameDish.length > 0) {
        existingList = existingList.filter((i) => !sameDish.includes(i.canonicalMenuItemId));
        state.promotionsByTenant[payload.tenantId] = (state.promotionsByTenant[payload.tenantId] ?? []).map((p) => ({
          ...p,
          targetItemIds: [...new Set(p.targetItemIds.map((id) => (sameDish.includes(id) ? incoming.canonicalMenuItemId : id)))],
        }));
      }
      const idx = existingList.findIndex(
        (i) => i.canonicalMenuItemId === incoming.canonicalMenuItemId,
      );
      const updatedItem: PartnerCatalogItem = {
        ...(known && { imageUrl: known.imageUrl, isPopular: known.isPopular }),
        ...incoming,
        syncVersion: incomingVersion,
      };
      if (idx >= 0) {
        existingList[idx] = updatedItem;
      } else {
        existingList.push(updatedItem);
      }
      state.entitySyncVersions.set(entityKey, incomingVersion);
      appliedCount += 1;
    }

    state.catalogByTenant[payload.tenantId] = existingList;

    const outcome: InboundSyncAuditEntry["outcome"] =
      appliedCount > 0 ? "APPLIED" : "STALE_VERSION_IGNORED";
    state.syncOutcomes.set(payload.idempotencyKey, outcome);
    state.syncAuditLog.unshift({
      idempotencyKey: payload.idempotencyKey,
      receivedAtIso: nowIso,
      brand,
      entityType: "CATALOG_ITEM",
      entityId: payload.tenantId,
      syncVersion: payload.syncVersion,
      outcome,
      summaryAr:
        appliedCount > 0
          ? `تم تحديث ${appliedCount} صنف في ${PARTNER_BRANDS[brand].nameAr} (نسخة ${payload.syncVersion})`
          : `لم تُطبَّق تحديثات (نسخ قديمة)`,
    });
    return { outcome, appliedCount };
  }

  /**
   * Inbound Promotion Sync Receiver (ORDURA -> Partner Sync -> Partner App).
   * Applies targeted promotions ONLY to the partner receiving the sync call, preserving
   * normal pricing on non-targeted partners (e.g., Partner A promo leaves Partner B untouched).
   */
  apply_promotion_sync(
    brand: PartnerBrandKey,
    payload: PromotionSyncPayload,
  ): { readonly outcome: InboundSyncAuditEntry["outcome"] } {
    const state = this.states[brand];
    const nowIso = this.nowFn().toISOString();

    const earlier = state.syncOutcomes.get(payload.idempotencyKey);
    if (earlier) {
      const outcome = replay_outcome(earlier);
      state.syncAuditLog.unshift({
        idempotencyKey: payload.idempotencyKey,
        receivedAtIso: nowIso,
        brand,
        entityType: payload.action === "EXPIRE" ? "PROMOTION_EXPIRE" : "PROMOTION",
        entityId: payload.promotion.promotionId,
        syncVersion: payload.syncVersion,
        outcome,
        summaryAr: `تجاهل مزامنة عرض مكررة (${payload.promotion.nameAr})`,
      });
      return { outcome };
    }

    const entityKey = `promo:${payload.tenantId}:${payload.promotion.promotionId}`;
    const prevVersion = state.entitySyncVersions.get(entityKey) ?? 0;
    const incomingVersion = Math.max(payload.promotion.syncVersion, payload.syncVersion);
    if (incomingVersion < prevVersion) {
      state.syncAuditLog.unshift({
        idempotencyKey: payload.idempotencyKey,
        receivedAtIso: nowIso,
        brand,
        entityType: payload.action === "EXPIRE" ? "PROMOTION_EXPIRE" : "PROMOTION",
        entityId: payload.promotion.promotionId,
        syncVersion: incomingVersion,
        outcome: "STALE_VERSION_IGNORED",
        summaryAr: `تجاهل نسخة عرض قديمة (${incomingVersion} < ${prevVersion})`,
      });
      state.syncOutcomes.set(payload.idempotencyKey, "STALE_VERSION_IGNORED");
      return { outcome: "STALE_VERSION_IGNORED" };
    }

    const promos = [...(state.promotionsByTenant[payload.tenantId] ?? [])];
    const updatedPromo: PartnerPromotion = {
      ...payload.promotion,
      isActive: payload.action === "EXPIRE" ? false : payload.promotion.isActive,
      syncVersion: incomingVersion,
    };

    const idx = promos.findIndex((p) => p.promotionId === updatedPromo.promotionId);
    if (idx >= 0) {
      promos[idx] = updatedPromo;
    } else {
      promos.push(updatedPromo);
    }

    state.promotionsByTenant[payload.tenantId] = promos;
    state.entitySyncVersions.set(entityKey, incomingVersion);
    state.syncOutcomes.set(payload.idempotencyKey, "APPLIED");

    state.syncAuditLog.unshift({
      idempotencyKey: payload.idempotencyKey,
      receivedAtIso: nowIso,
      brand,
      entityType: payload.action === "EXPIRE" ? "PROMOTION_EXPIRE" : "PROMOTION",
      entityId: updatedPromo.promotionId,
      syncVersion: incomingVersion,
      outcome: "APPLIED",
      summaryAr:
        payload.action === "EXPIRE"
          ? `انتهى العرض «${updatedPromo.nameAr}» في ${PARTNER_BRANDS[brand].nameAr} وعادت الأسعار الطبيعية`
          : `تم تفعيل العرض «${updatedPromo.nameAr}» (${updatedPromo.badgeAr}) في ${PARTNER_BRANDS[brand].nameAr}`,
    });

    return { outcome: "APPLIED" };
  }

  /**
   * Creates an order from cart selections (idempotent via `clientRequestId`),
   * constructs the exact ORDURA partner webhook payload, and delivers it safely.
   */
  async create_order(
    brand: PartnerBrandKey,
    input: CreateOrderInput,
  ): Promise<{ readonly order: PartnerOrderRecord; readonly isDuplicateClientRequest: boolean }> {
    const state = this.states[brand];
    const existingRef = state.orderRefByClientRequestId.get(input.clientRequestId);
    if (existingRef) {
      const existingOrder = state.ordersByRef.get(existingRef);
      if (existingOrder) {
        if ((existingOrder.customerId ?? null) !== (input.customerId ?? null)) {
          throw new PartnerStoreError("ORDER_REQUEST_CONFLICT", 409, "معرّف الطلب مستخدم بالفعل.");
        }
        return { order: existingOrder, isDuplicateClientRequest: true };
      }
    }

    const restaurant = state.restaurants.find((r) => r.tenantId === input.tenantId);
    if (!restaurant) {
      throw new Error(`المطعم غير موجود: ${input.tenantId}`);
    }
    const branch = restaurant.branches.find((b) => b.branchId === input.branchId);
    if (!branch || !branch.isActive) {
      throw new Error("الفرع غير نشط أو غير مرتبط حالياً.");
    }
    if (!is_service_city(branch.cityAr)) {
      throw new PartnerStoreError("OUTSIDE_SERVICE_AREA", 422, "التوصيل متاح لفروع صنعاء فقط.");
    }
    if (restaurant.isOpen === false) {
      throw new PartnerStoreError("RESTAURANT_CLOSED", 409, "المطعم مغلق حالياً.");
    }

    const nowDate = this.nowFn();
    const nowIso = nowDate.toISOString();
    const catalog = this.get_catalog(brand, input.tenantId);
    const promotions = this.get_promotions(brand, input.tenantId);

    const totals = compute_cart_totals({
      selections: input.selections,
      catalog,
      promotions,
      branchId: branch.branchId,
      deliveryFeeMinor: restaurant.deliveryFeeMinor,
      nowMs: nowDate.getTime(),
    });

    state.orderSeq += 1;
    const prefix = brand === "partner_a" ? "WSL" : "SFR";
    const orderRef = `${prefix}-2026-${state.orderSeq}`;
    const sourceStatusRaw = map_status_for_partner(brand, "NEW");

    const order: PartnerOrderRecord = {
      orderRef,
      brand,
      tenantId: restaurant.tenantId,
      restaurantNameAr: restaurant.nameAr,
      branchId: branch.branchId,
      branchNameAr: branch.branchNameAr,
      externalStoreId: branch.externalStoreId,
      customerId: input.customerId ?? null,
      customerName: input.customerName ?? null,
      customerPhone: input.customerPhone ?? null,
      deliveryAddress: input.deliveryAddress ?? null,
      clientRequestId: input.clientRequestId,
      revisionSeq: 1,
      status: "NEW",
      sourceStatusRaw,
      currency: "YER",
      subtotalMinor: totals.subtotalMinor,
      discountMinor: totals.discountMinor,
      deliveryFeeMinor: totals.deliveryFeeMinor,
      totalMinor: totals.totalMinor,
      lines: totals.lines,
      placedAtIso: nowIso,
      updatedAtIso: nowIso,
      statusTimeline: [
        {
          status: "NEW",
          sourceStatusRaw,
          atIso: nowIso,
        },
      ],
      deliveries: [],
    };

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

    const rawBody = Buffer.from(JSON.stringify(payloadObj), "utf-8");
    const path = `/api/v1/ingest/${PARTNER_BRANDS[brand].sourceCode}`;
    const outboxEntry: StoredOutboxAttempt = {
      brand,
      orderRef,
      deliveryId,
      path,
      rawBody,
      eventKind: "ORDER_UPSERT",
      canonicalStatus: "NEW",
      sourceStatusRaw,
    };

    state.ordersByRef.set(orderRef, order);
    state.orderRefByClientRequestId.set(input.clientRequestId, orderRef);
    state.outboxByDeliveryId.set(deliveryId, outboxEntry);

    if (this.cancelWindowMs > 0) {
      setTimeout(() => void this.send_held_order(outboxEntry), this.cancelWindowMs + 50).unref();
      return { order: this.with_cancel_time(order), isDuplicateClientRequest: false };
    }
    const deliveryLog = await this.deliver_outbox_entry(outboxEntry, false);
    const updatedOrder: PartnerOrderRecord = {
      ...order,
      deliveries: [deliveryLog],
    };
    state.ordersByRef.set(orderRef, updatedOrder);
    return { order: updatedOrder, isDuplicateClientRequest: false };
  }

  private async send_held_order(entry: StoredOutboxAttempt): Promise<void> {
    const state = this.states[entry.brand];
    // A cancellation in time removes the entry.
    if (!state.outboxByDeliveryId.has(entry.deliveryId)) return;
    const deliveryLog = await this.deliver_outbox_entry(entry, false);
    const order = state.ordersByRef.get(entry.orderRef)!;
    state.ordersByRef.set(entry.orderRef, { ...order, deliveries: [deliveryLog, ...order.deliveries] });
  }

  /**
   * Advances or cancels a partner order and pushes a signed `STATUS_CHANGE` webhook to ORDURA.
   */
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
    const state = this.states[brand];
    const current = state.ordersByRef.get(orderRef);
    if (!current) {
      throw new Error(`الطلب غير موجود: ${orderRef}`);
    }

    if (options?.actorCustomerId) {
      if (current.customerId !== options.actorCustomerId) {
        throw new PartnerStoreError("ORDER_NOT_FOUND", 404, "الطلب غير موجود.");
      }
      if (nextStatus !== "CANCELLED") {
        throw new PartnerStoreError("FORBIDDEN_STATUS_ACTION", 403, "يمكن للعميل إلغاء طلبه فقط.");
      }
    }
    const isHeld = cancel_ms_left(current.placedAtIso, this.nowFn().getTime(), this.cancelWindowMs) > 0;
    if (options?.actorCustomerId && (current.status !== "NEW" || !isHeld)) {
      throw new PartnerStoreError("CUSTOMER_CANCELLATION_CLOSED", 409, "انتهت مهلة إلغاء الطلب من التطبيق.");
    }
    if (current.status === "DELIVERED" || current.status === "CANCELLED") {
      throw new PartnerStoreError("INVALID_ORDER_TRANSITION", 409, "الطلب في حالة نهائية.");
    }

    const nowIso = this.nowFn().toISOString();
    const sourceStatusRaw = map_status_for_partner(brand, nextStatus);
    const nextRevision = current.revisionSeq + 1;

    const updatedBase: PartnerOrderRecord = {
      ...current,
      revisionSeq: nextRevision,
      status: nextStatus,
      sourceStatusRaw,
      updatedAtIso: nowIso,
      statusTimeline: [
        ...current.statusTimeline,
        {
          status: nextStatus,
          sourceStatusRaw,
          atIso: nowIso,
        },
      ],
    };

    if (isHeld && nextStatus === "CANCELLED") {
      // The restaurant never saw this order, so there is nothing to send.
      state.outboxByDeliveryId.delete(`dlv-${brand}-${orderRef}-v1`);
      state.ordersByRef.set(orderRef, updatedBase);
      return this.with_cancel_time(updatedBase);
    }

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

    const rawBody = Buffer.from(JSON.stringify(payloadObj), "utf-8");
    const path = `/api/v1/ingest/${PARTNER_BRANDS[brand].sourceCode}`;
    const outboxEntry: StoredOutboxAttempt = {
      brand,
      orderRef,
      deliveryId,
      path,
      rawBody,
      eventKind: "STATUS_CHANGE",
      canonicalStatus: nextStatus,
      sourceStatusRaw,
    };
    state.outboxByDeliveryId.set(deliveryId, outboxEntry);

    const deliveryLog = await this.deliver_outbox_entry(outboxEntry, false);
    const finalOrder: PartnerOrderRecord = {
      ...updatedBase,
      deliveries: [...current.deliveries, deliveryLog],
    };
    state.ordersByRef.set(orderRef, finalOrder);
    return finalOrder;
  }

  /**
   * Re-transmits the EXACT same `deliveryId` and `rawBody` bytes (fresh timestamp/signature)
   * to prove ORDURA `IDM-5` duplicate idempotency or recover a previously failed delivery.
   */
  async replay_or_retry_delivery(
    brand: PartnerBrandKey,
    orderRef: string,
    deliveryId: string,
    isDuplicateReplay: boolean,
  ): Promise<PartnerOrderRecord> {
    const state = this.states[brand];
    const order = state.ordersByRef.get(orderRef);
    const outboxEntry = state.outboxByDeliveryId.get(deliveryId);
    if (!order || !outboxEntry) {
      throw new Error(`تعذر العثور على سجل الإرسال: ${deliveryId}`);
    }

    const logEntry = await this.deliver_outbox_entry(outboxEntry, isDuplicateReplay);
    const updatedOrder: PartnerOrderRecord = {
      ...order,
      deliveries: [...order.deliveries, logEntry],
    };
    state.ordersByRef.set(orderRef, updatedOrder);
    return updatedOrder;
  }

  /**
   * Re-polls `GET /api/v1/ingest/events/{raw_event_id}` for every persisted ORDURA delivery
   * belonging to `orderRef` so partners can observe worker settlement transitions (`RECEIVED` -> `SETTLED`/`REJECTED`).
   */
  async refresh_order_receipts(
    brand: PartnerBrandKey,
    orderRef: string,
  ): Promise<PartnerOrderRecord> {
    const state = this.states[brand];
    const order = state.ordersByRef.get(orderRef);
    if (!order) {
      throw new Error(`الطلب غير موجود: ${orderRef}`);
    }
    if (!this.transport?.fetch_receipt) {
      return order;
    }

    const updatedDeliveries: WebhookDeliveryLogEntry[] = [];
    for (const dlv of order.deliveries) {
      if (!dlv.orduraRawEventId || dlv.orduraRawEventId.startsWith("sim-")) {
        updatedDeliveries.push(dlv);
        continue;
      }
      const receipt = await this.transport.fetch_receipt({
        brand,
        rawEventId: dlv.orduraRawEventId,
      });
      if (!receipt.ok) {
        updatedDeliveries.push({
          ...dlv,
          lastError: receipt.errorMessage ?? dlv.lastError,
          updatedAtIso: this.nowFn().toISOString(),
        });
        continue;
      }
      const derived = receipt.derivedState ?? dlv.orduraDerivedState;
      const mappedState: WebhookDeliveryLogEntry["state"] =
        derived === "SETTLED"
          ? "SETTLED"
          : derived === "REJECTED" || derived === "FAILED"
            ? "FAILED"
            : "ACCEPTED";
      updatedDeliveries.push({
        ...dlv,
        state: mappedState,
        orduraDerivedState: derived,
        orduraFinalReason: receipt.finalReason ?? null,
        orduraSucceededJobsCount: receipt.succeededJobsCount ?? null,
        orduraRejectedJobsCount: receipt.rejectedJobsCount ?? null,
        orduraCancelledJobsCount: receipt.cancelledJobsCount ?? null,
        lastError: receipt.finalReason ?? null,
        updatedAtIso: this.nowFn().toISOString(),
      });
    }

    const updatedOrder: PartnerOrderRecord = {
      ...order,
      deliveries: updatedDeliveries,
    };
    state.ordersByRef.set(orderRef, updatedOrder);
    return updatedOrder;
  }

  private async deliver_outbox_entry(
    entry: StoredOutboxAttempt,
    isDuplicateReplay: boolean,
  ): Promise<WebhookDeliveryLogEntry> {
    const nowIso = this.nowFn().toISOString();

    if (!this.transport) {
      if (this.mode === "live") {
        return {
          deliveryId: entry.deliveryId,
          eventKind: entry.eventKind,
          canonicalStatus: entry.canonicalStatus,
          sourceStatusRaw: entry.sourceStatusRaw,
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
        deliveryId: entry.deliveryId,
        eventKind: entry.eventKind,
        canonicalStatus: entry.canonicalStatus,
        sourceStatusRaw: entry.sourceStatusRaw,
        attempts: 1,
        state: "SIMULATED_LOCAL",
        httpStatus: 202,
        orduraRawEventId: `sim-${entry.deliveryId}`,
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

    while (attempts <= this.maxAutoRetries) {
      attempts += 1;
      const result = await this.transport.send_webhook({
        brand: entry.brand,
        path: entry.path,
        deliveryId: entry.deliveryId,
        rawBody: entry.rawBody,
      });

      lastHttpStatus = result.httpStatus;
      rawEventId = result.rawEventId;

      if (result.errorMessage === "OFFLINE_SIMULATED_NO_SIGNER" && this.mode === "demo") {
        return {
          deliveryId: entry.deliveryId,
          eventKind: entry.eventKind,
          canonicalStatus: entry.canonicalStatus,
          sourceStatusRaw: entry.sourceStatusRaw,
          attempts,
          state: "SIMULATED_LOCAL",
          httpStatus: 202,
          orduraRawEventId: `sim-${entry.deliveryId}`,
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
            brand: entry.brand,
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
          deliveryId: entry.deliveryId,
          eventKind: entry.eventKind,
          canonicalStatus: entry.canonicalStatus,
          sourceStatusRaw: entry.sourceStatusRaw,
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
      if (!isRetryable || attempts > this.maxAutoRetries) {
        return {
          deliveryId: entry.deliveryId,
          eventKind: entry.eventKind,
          canonicalStatus: entry.canonicalStatus,
          sourceStatusRaw: entry.sourceStatusRaw,
          attempts,
          state: isRetryable ? "RETRYING" : "FAILED",
          httpStatus: lastHttpStatus,
          orduraRawEventId: rawEventId,
          orduraDerivedState: null,
          lastError,
          isDuplicateReplay,
          updatedAtIso: this.nowFn().toISOString(),
        };
      }

      const waitSec = result.retryAfterSeconds ?? Math.min(10, 2 ** (attempts - 1));
      await this.sleepFn(waitSec * 1000);
    }

    return {
      deliveryId: entry.deliveryId,
      eventKind: entry.eventKind,
      canonicalStatus: entry.canonicalStatus,
      sourceStatusRaw: entry.sourceStatusRaw,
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
