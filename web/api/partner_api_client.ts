import {
  PARTNER_BRANDS,
  resolve_partner_api_base_url,
  type PartnerBrandConfig,
  type PartnerBrandKey,
} from "../../shared/brands";
import {
  PARTNER_A_STATUS_BY_CANONICAL,
  PARTNER_B_STATUS_BY_CANONICAL,
  type CanonicalOrderStatus,
  type CartSelection,
  type CatalogSyncPayload,
  type InboundSyncAuditEntry,
  type PartnerAddressDTO,
  type PartnerAuthResponse,
  type PartnerCatalogItem,
  type PartnerCustomerDTO,
  type PartnerOrderRecord,
  type PartnerPromotion,
  type PartnerRestaurant,
  type PromotionSyncPayload,
  type WebhookDeliveryLogEntry,
} from "../../shared/models";
import { CUSTOMER_CANCEL_WINDOW_MS, with_cancel_time } from "../../shared/cancel_window";
import { compute_cart_totals } from "../../shared/pricing";
import { create_sanaa_showcase } from "./sanaa_demo";
import { is_service_city } from "../../shared/service_area";
import {
  create_seed_catalog,
  create_seed_promotions,
  create_seed_restaurants,
} from "../../shared/seed_catalog";

/**
 * Browser-safe Partner Apps API client.
 *
 * Security boundary:
 * - NEVER imports Node modules (`node:crypto`, `Buffer`) or webhook signing secrets.
 * - In `"bff"` mode, calls `/api/sim/:brand/*` on the Partner Simulator BFF, which performs
 *   server-side `ORDURA-DEV-AUTH-v1` HMAC signing and delivers webhooks to ORDURA.
 * - In `"local"` mode, runs a deterministic browser-only simulation for standalone previews
 *   and automated UI tests.
 */

export type PartnerClientMode = "bff" | "local";

export interface ClientCreateOrderInput {
  readonly tenantId: string;
  readonly branchId: string;
  readonly clientRequestId: string;
  readonly selections: readonly CartSelection[];
  readonly omitPartnerBNoticeId?: boolean;
  readonly customerName?: string;
  readonly customerPhone?: string;
  readonly deliveryAddress?: string;
}

export interface PartnerBootstrapPayload {
  readonly brand: PartnerBrandConfig;
  readonly mode?: "live" | "demo";
  readonly storage?: "postgresql" | "memory";
  readonly orduraConfigured?: boolean;
  readonly restaurants: readonly PartnerRestaurant[];
  readonly catalogs: Readonly<Record<string, readonly PartnerCatalogItem[]>>;
  readonly promotions: Readonly<Record<string, readonly PartnerPromotion[]>>;
  readonly orders: readonly PartnerOrderRecord[];
  readonly syncAuditLog: readonly InboundSyncAuditEntry[];
}

export interface PartnerApiClient {
  readonly mode: PartnerClientMode;
  bootstrap(brand: PartnerBrandKey): Promise<PartnerBootstrapPayload>;
  create_order(
    brand: PartnerBrandKey,
    input: ClientCreateOrderInput,
    sessionToken?: string | null,
  ): Promise<{ readonly order: PartnerOrderRecord; readonly isDuplicateClientRequest: boolean }>;
  register_customer?(
    brand: PartnerBrandKey,
    input: {
      readonly fullName: string;
      readonly phone: string;
      readonly password: string;
      readonly deliveryAddress?: string;
    },
  ): Promise<PartnerAuthResponse>;
  login_customer?(
    brand: PartnerBrandKey,
    input: { readonly phone: string; readonly password: string },
  ): Promise<PartnerAuthResponse>;
  logout_customer?(brand: PartnerBrandKey, sessionToken: string): Promise<void>;
  get_current_customer?(
    brand: PartnerBrandKey,
    sessionToken: string,
  ): Promise<PartnerCustomerDTO | null>;
  update_customer_profile?(
    brand: PartnerBrandKey,
    sessionToken: string,
    input: { readonly fullName?: string; readonly deliveryAddress?: string },
  ): Promise<PartnerCustomerDTO>;
  list_customer_addresses?(
    brand: PartnerBrandKey,
    sessionToken: string,
  ): Promise<readonly PartnerAddressDTO[]>;
  create_customer_address?(
    brand: PartnerBrandKey,
    sessionToken: string,
    input: {
      readonly label: string;
      readonly city: string;
      readonly area?: string;
      readonly streetAddress: string;
      readonly landmark?: string;
      readonly isDefault?: boolean;
    },
  ): Promise<PartnerAddressDTO>;
  update_customer_address?(
    brand: PartnerBrandKey,
    sessionToken: string,
    addressId: string,
    input: {
      readonly label?: string;
      readonly city?: string;
      readonly area?: string;
      readonly streetAddress?: string;
      readonly landmark?: string;
      readonly isDefault?: boolean;
    },
  ): Promise<PartnerAddressDTO>;
  delete_customer_address?(
    brand: PartnerBrandKey,
    sessionToken: string,
    addressId: string,
  ): Promise<void>;
  list_my_orders?(
    brand: PartnerBrandKey,
    sessionToken: string,
  ): Promise<readonly PartnerOrderRecord[]>;
  get_order_by_ref?(
    brand: PartnerBrandKey,
    orderRef: string,
    sessionToken?: string | null,
  ): Promise<PartnerOrderRecord | null>;
  update_order_status(
    brand: PartnerBrandKey,
    orderRef: string,
    status: CanonicalOrderStatus,
    options?: { readonly cancelReason?: string; readonly omitPartnerBNoticeId?: boolean },
    sessionToken?: string | null,
  ): Promise<PartnerOrderRecord>;
  replay_or_retry_delivery(
    brand: PartnerBrandKey,
    orderRef: string,
    deliveryId: string,
    isDuplicateReplay: boolean,
  ): Promise<PartnerOrderRecord>;
  refresh_receipts(brand: PartnerBrandKey, orderRef: string): Promise<PartnerOrderRecord>;
  push_catalog_sync(
    brand: PartnerBrandKey,
    payload: CatalogSyncPayload,
  ): Promise<{ readonly outcome: InboundSyncAuditEntry["outcome"]; readonly appliedCount: number }>;
  push_promotion_sync(
    brand: PartnerBrandKey,
    payload: PromotionSyncPayload,
  ): Promise<{ readonly outcome: InboundSyncAuditEntry["outcome"] }>;
}

function map_status_browser(brand: PartnerBrandKey, status: CanonicalOrderStatus): string {
  return brand === "partner_a"
    ? PARTNER_A_STATUS_BY_CANONICAL[status]
    : PARTNER_B_STATUS_BY_CANONICAL[status];
}

interface LocalCustomerRecord {
  readonly customer: PartnerCustomerDTO;
  readonly password: string;
}

interface LocalBrandState {
  readonly restaurants: PartnerRestaurant[];
  readonly catalogByTenant: Record<string, PartnerCatalogItem[]>;
  readonly promotionsByTenant: Record<string, PartnerPromotion[]>;
  readonly ordersByRef: Map<string, PartnerOrderRecord>;
  readonly orderRefByClientRequestId: Map<string, string>;
  readonly customersByPhone: Map<string, LocalCustomerRecord>;
  readonly addressesByCustomer: Map<string, PartnerAddressDTO[]>;
  readonly sessionsByToken: Map<string, PartnerCustomerDTO>;
  readonly appliedSyncKeys: Set<string>;
  readonly entitySyncVersions: Map<string, number>;
  readonly syncAuditLog: InboundSyncAuditEntry[];
  orderSeq: number;
}

export class LocalBrowserPartnerApiClient implements PartnerApiClient {
  readonly mode: PartnerClientMode = "local";
  private readonly states: Record<PartnerBrandKey, LocalBrandState>;
  private readonly nowFn: () => Date;

  constructor(options?: { readonly nowFn?: () => Date }) {
    this.nowFn = options?.nowFn ?? (() => new Date());
    this.states = {
      partner_a: this.init_state("partner_a"),
      partner_b: this.init_state("partner_b"),
    };
  }

  private init_state(brand: PartnerBrandKey): LocalBrandState {
    const showcase = import.meta.env.PROD ? create_sanaa_showcase(brand) : null;
    return {
      restaurants: showcase?.restaurants ?? create_seed_restaurants(brand),
      catalogByTenant: showcase?.catalogByTenant ?? create_seed_catalog(brand),
      promotionsByTenant: showcase ? {} : create_seed_promotions(),
      ordersByRef: new Map(),
      orderRefByClientRequestId: new Map(),
      customersByPhone: new Map(),
      addressesByCustomer: new Map(),
      sessionsByToken: new Map(),
      appliedSyncKeys: new Set(),
      entitySyncVersions: new Map(),
      syncAuditLog: [],
      orderSeq: 1000,
    };
  }

  async bootstrap(brand: PartnerBrandKey): Promise<PartnerBootstrapPayload> {
    const state = this.states[brand];
    const catalogs: Record<string, readonly PartnerCatalogItem[]> = {};
    const promotions: Record<string, readonly PartnerPromotion[]> = {};
    for (const r of state.restaurants) {
      catalogs[r.tenantId] = [...(state.catalogByTenant[r.tenantId] ?? [])];
      promotions[r.tenantId] = [...(state.promotionsByTenant[r.tenantId] ?? [])];
    }
    const orders = [...state.ordersByRef.values()].sort((a, b) =>
      b.placedAtIso.localeCompare(a.placedAtIso),
    );
    return {
      brand: PARTNER_BRANDS[brand],
      restaurants: state.restaurants,
      catalogs,
      promotions,
      orders,
      syncAuditLog: [...state.syncAuditLog],
    };
  }

  async register_customer(
    brand: PartnerBrandKey,
    input: {
      readonly fullName: string;
      readonly phone: string;
      readonly password: string;
      readonly deliveryAddress?: string;
    },
  ): Promise<PartnerAuthResponse> {
    const state = this.states[brand];
    const phone = input.phone.trim();
    if (state.customersByPhone.has(phone)) {
      throw new Error("رقم الجوال مسجل مسبقاً في هذا التطبيق.");
    }
    const customer: PartnerCustomerDTO = {
      customerId: `cust-${brand}-${Date.now()}`,
      brand,
      fullName: input.fullName.trim(),
      phone,
      deliveryAddress: (input.deliveryAddress ?? "").trim(),
      createdAtIso: this.nowFn().toISOString(),
    };
    const token = `demo-tok-${brand}-${Date.now()}`;
    state.customersByPhone.set(phone, { customer, password: input.password });
    state.sessionsByToken.set(token, customer);
    return {
      customer,
      sessionToken: token,
      expiresAtIso: new Date(this.nowFn().getTime() + 86_400_000).toISOString(),
    };
  }

  async login_customer(
    brand: PartnerBrandKey,
    input: { readonly phone: string; readonly password: string },
  ): Promise<PartnerAuthResponse> {
    const state = this.states[brand];
    const rec = state.customersByPhone.get(input.phone.trim());
    if (!rec || rec.password !== input.password) {
      throw new Error("بيانات الدخول غير صحيحة.");
    }
    const token = `demo-tok-${brand}-${Date.now()}`;
    state.sessionsByToken.set(token, rec.customer);
    return {
      customer: rec.customer,
      sessionToken: token,
      expiresAtIso: new Date(this.nowFn().getTime() + 86_400_000).toISOString(),
    };
  }

  async logout_customer(brand: PartnerBrandKey, sessionToken: string): Promise<void> {
    this.states[brand].sessionsByToken.delete(sessionToken);
  }

  async get_current_customer(
    brand: PartnerBrandKey,
    sessionToken: string,
  ): Promise<PartnerCustomerDTO | null> {
    return this.states[brand].sessionsByToken.get(sessionToken) ?? null;
  }

  async update_customer_profile(
    brand: PartnerBrandKey,
    sessionToken: string,
    input: { readonly fullName?: string; readonly deliveryAddress?: string },
  ): Promise<PartnerCustomerDTO> {
    const state = this.states[brand];
    const current = state.sessionsByToken.get(sessionToken);
    if (!current) throw new Error("جلسة العميل غير صالحة.");
    const updated: PartnerCustomerDTO = {
      ...current,
      fullName: input.fullName?.trim() || current.fullName,
      deliveryAddress: input.deliveryAddress?.trim() ?? current.deliveryAddress,
    };
    state.sessionsByToken.set(sessionToken, updated);
    const rec = state.customersByPhone.get(current.phone);
    if (rec) state.customersByPhone.set(current.phone, { ...rec, customer: updated });
    return updated;
  }

  async list_customer_addresses(
    brand: PartnerBrandKey,
    sessionToken: string,
  ): Promise<readonly PartnerAddressDTO[]> {
    const state = this.states[brand];
    const current = state.sessionsByToken.get(sessionToken);
    if (!current) return [];
    return [...(state.addressesByCustomer.get(current.customerId) ?? [])];
  }

  async create_customer_address(
    brand: PartnerBrandKey,
    sessionToken: string,
    input: {
      readonly label: string;
      readonly city: string;
      readonly area?: string;
      readonly streetAddress: string;
      readonly landmark?: string;
      readonly isDefault?: boolean;
    },
  ): Promise<PartnerAddressDTO> {
    const state = this.states[brand];
    const current = state.sessionsByToken.get(sessionToken);
    if (!current) throw new Error("يرجى تسجيل الدخول أولاً.");
    const list = state.addressesByCustomer.get(current.customerId) ?? [];
    const makeDefault = Boolean(input.isDefault) || list.length === 0;
    const nextList = makeDefault ? list.map((a) => ({ ...a, isDefault: false })) : [...list];
    const addr: PartnerAddressDTO = {
      addressId: `addr-${Date.now()}-${nextList.length}`,
      brand,
      customerId: current.customerId,
      label: input.label.trim(),
      city: input.city.trim(),
      area: (input.area ?? "").trim(),
      streetAddress: input.streetAddress.trim(),
      landmark: (input.landmark ?? "").trim(),
      isDefault: makeDefault,
      createdAtIso: this.nowFn().toISOString(),
    };
    nextList.unshift(addr);
    state.addressesByCustomer.set(current.customerId, nextList);
    return addr;
  }

  async update_customer_address(
    brand: PartnerBrandKey,
    sessionToken: string,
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
    const state = this.states[brand];
    const current = state.sessionsByToken.get(sessionToken);
    if (!current) throw new Error("يرجى تسجيل الدخول أولاً.");
    const list = state.addressesByCustomer.get(current.customerId) ?? [];
    const idx = list.findIndex((a) => a.addressId === addressId);
    if (idx < 0 || !list[idx]) throw new Error("العنوان غير موجود.");
    const prev = list[idx]!;
    const updated: PartnerAddressDTO = {
      ...prev,
      label: input.label?.trim() || prev.label,
      city: input.city?.trim() || prev.city,
      area: input.area?.trim() ?? prev.area,
      streetAddress: input.streetAddress?.trim() || prev.streetAddress,
      landmark: input.landmark?.trim() ?? prev.landmark,
      isDefault: input.isDefault ?? prev.isDefault,
    };
    const nextList = list.map((a, i) =>
      i === idx ? updated : updated.isDefault ? { ...a, isDefault: false } : a,
    );
    state.addressesByCustomer.set(current.customerId, nextList);
    return updated;
  }

  async delete_customer_address(
    brand: PartnerBrandKey,
    sessionToken: string,
    addressId: string,
  ): Promise<void> {
    const state = this.states[brand];
    const current = state.sessionsByToken.get(sessionToken);
    if (!current) return;
    const list = state.addressesByCustomer.get(current.customerId) ?? [];
    state.addressesByCustomer.set(
      current.customerId,
      list.filter((a) => a.addressId !== addressId),
    );
  }

  async list_my_orders(
    brand: PartnerBrandKey,
    sessionToken: string,
  ): Promise<readonly PartnerOrderRecord[]> {
    const state = this.states[brand];
    const current = state.sessionsByToken.get(sessionToken);
    if (!current) return [];
    return [...state.ordersByRef.values()]
      .filter((o) => o.customerId === current.customerId)
      .sort((a, b) => b.placedAtIso.localeCompare(a.placedAtIso))
      .map((o) => this.with_cancel_time(o));
  }

  async get_order_by_ref(
    brand: PartnerBrandKey,
    orderRef: string,
  ): Promise<PartnerOrderRecord | null> {
    const order = this.states[brand].ordersByRef.get(orderRef);
    return order ? this.with_cancel_time(order) : null;
  }

  private with_cancel_time(order: PartnerOrderRecord): PartnerOrderRecord {
    return with_cancel_time(order, this.nowFn().getTime(), CUSTOMER_CANCEL_WINDOW_MS);
  }

  async create_order(
    brand: PartnerBrandKey,
    input: ClientCreateOrderInput,
    sessionToken?: string | null,
  ): Promise<{ readonly order: PartnerOrderRecord; readonly isDuplicateClientRequest: boolean }> {
    const state = this.states[brand];
    const existingRef = state.orderRefByClientRequestId.get(input.clientRequestId);
    if (existingRef) {
      const existing = state.ordersByRef.get(existingRef);
      if (existing) {
        return { order: existing, isDuplicateClientRequest: true };
      }
    }

    const restaurant = state.restaurants.find((r) => r.tenantId === input.tenantId);
    if (!restaurant) {
      throw new Error("المطعم غير موجود في دليل هذا الشريك.");
    }
    const branch = restaurant.branches.find((b) => b.branchId === input.branchId);
    if (!branch || !branch.isActive) {
      throw new Error("الفرع المختار غير نشط حالياً.");
    }
    if (!is_service_city(branch.cityAr)) {
      throw new Error("التوصيل متاح لفروع صنعاء فقط.");
    }
    if (restaurant.isOpen === false) {
      throw new Error("المطعم مغلق حالياً.");
    }

    const nowDate = this.nowFn();
    const nowIso = nowDate.toISOString();
    const catalog = state.catalogByTenant[input.tenantId] ?? [];
    const promotions = state.promotionsByTenant[input.tenantId] ?? [];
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
    const sourceStatusRaw = map_status_browser(brand, "NEW");
    const deliveryId = `dlv-${brand}-${orderRef}-v1`;

    const delivery: WebhookDeliveryLogEntry = {
      deliveryId,
      eventKind: "ORDER_UPSERT",
      canonicalStatus: "NEW",
      sourceStatusRaw,
      attempts: 1,
      state: "SIMULATED_LOCAL",
      httpStatus: 202,
      orduraRawEventId: `sim-${deliveryId}`,
      orduraDerivedState: "SETTLED",
      lastError: null,
      isDuplicateReplay: false,
      updatedAtIso: nowIso,
    };

    const sessionCustomer = sessionToken
      ? state.sessionsByToken.get(sessionToken) ?? null
      : null;

    const order: PartnerOrderRecord = {
      orderRef,
      brand,
      tenantId: restaurant.tenantId,
      restaurantNameAr: restaurant.nameAr,
      branchId: branch.branchId,
      branchNameAr: branch.branchNameAr,
      externalStoreId: branch.externalStoreId,
      customerId: sessionCustomer?.customerId ?? null,
      customerName: sessionCustomer?.fullName ?? input.customerName ?? null,
      customerPhone: sessionCustomer?.phone ?? input.customerPhone ?? null,
      deliveryAddress: input.deliveryAddress?.trim() || sessionCustomer?.deliveryAddress || null,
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
      statusTimeline: [{ status: "NEW", sourceStatusRaw, atIso: nowIso }],
      deliveries: [delivery],
    };

    state.ordersByRef.set(orderRef, order);
    state.orderRefByClientRequestId.set(input.clientRequestId, orderRef);
    return { order: this.with_cancel_time(order), isDuplicateClientRequest: false };
  }

  async update_order_status(
    brand: PartnerBrandKey,
    orderRef: string,
    status: CanonicalOrderStatus,
  ): Promise<PartnerOrderRecord> {
    const state = this.states[brand];
    const current = state.ordersByRef.get(orderRef);
    if (!current) {
      throw new Error(`الطلب غير موجود: ${orderRef}`);
    }

    const nowIso = this.nowFn().toISOString();
    const sourceStatusRaw = map_status_browser(brand, status);
    const nextRevision = current.revisionSeq + 1;
    const deliveryId = `dlv-${brand}-${orderRef}-r${nextRevision}-${status.toLowerCase()}`;

    const delivery: WebhookDeliveryLogEntry = {
      deliveryId,
      eventKind: "STATUS_CHANGE",
      canonicalStatus: status,
      sourceStatusRaw,
      attempts: 1,
      state: "SIMULATED_LOCAL",
      httpStatus: 202,
      orduraRawEventId: `sim-${deliveryId}`,
      orduraDerivedState: "SETTLED",
      lastError: null,
      isDuplicateReplay: false,
      updatedAtIso: nowIso,
    };

    const updated: PartnerOrderRecord = {
      ...current,
      revisionSeq: nextRevision,
      status,
      sourceStatusRaw,
      updatedAtIso: nowIso,
      statusTimeline: [...current.statusTimeline, { status, sourceStatusRaw, atIso: nowIso }],
      deliveries: [...current.deliveries, delivery],
    };
    state.ordersByRef.set(orderRef, updated);
    return updated;
  }

  async refresh_receipts(brand: PartnerBrandKey, orderRef: string): Promise<PartnerOrderRecord> {
    const order = this.states[brand].ordersByRef.get(orderRef);
    if (!order) {
      throw new Error(`الطلب غير موجود: ${orderRef}`);
    }
    return order;
  }

  async replay_or_retry_delivery(
    brand: PartnerBrandKey,
    orderRef: string,
    deliveryId: string,
    isDuplicateReplay: boolean,
  ): Promise<PartnerOrderRecord> {
    const state = this.states[brand];
    const current = state.ordersByRef.get(orderRef);
    if (!current) {
      throw new Error(`الطلب غير موجود: ${orderRef}`);
    }
    const baseDelivery = current.deliveries.find((d) => d.deliveryId === deliveryId);
    if (!baseDelivery) {
      throw new Error(`معرّف الإرسال غير موجود: ${deliveryId}`);
    }

    const nowIso = this.nowFn().toISOString();
    const replayed: WebhookDeliveryLogEntry = {
      ...baseDelivery,
      attempts: baseDelivery.attempts + 1,
      state: "SIMULATED_LOCAL",
      httpStatus: 202,
      isDuplicateReplay,
      orduraDerivedState: isDuplicateReplay ? "DUPLICATE_NOOP" : "SETTLED",
      updatedAtIso: nowIso,
    };

    const updated: PartnerOrderRecord = {
      ...current,
      deliveries: [...current.deliveries, replayed],
    };
    state.ordersByRef.set(orderRef, updated);
    return updated;
  }

  async push_catalog_sync(
    brand: PartnerBrandKey,
    payload: CatalogSyncPayload,
  ): Promise<{ readonly outcome: InboundSyncAuditEntry["outcome"]; readonly appliedCount: number }> {
    const state = this.states[brand];
    const nowIso = this.nowFn().toISOString();

    if (state.appliedSyncKeys.has(payload.idempotencyKey)) {
      state.syncAuditLog.unshift({
        idempotencyKey: payload.idempotencyKey,
        receivedAtIso: nowIso,
        brand,
        entityType: "CATALOG_ITEM",
        entityId: payload.tenantId,
        syncVersion: payload.syncVersion,
        outcome: "DUPLICATE_IGNORED",
        summaryAr: `تجاهل مزامنة كتالوج مكررة (${payload.idempotencyKey})`,
      });
      return { outcome: "DUPLICATE_IGNORED", appliedCount: 0 };
    }

    const list = [...(state.catalogByTenant[payload.tenantId] ?? [])];
    let appliedCount = 0;

    for (const item of payload.items) {
      const entityKey = `item:${payload.tenantId}:${item.canonicalMenuItemId}`;
      const prevVersion = state.entitySyncVersions.get(entityKey) ?? 0;
      const incomingVersion = Math.max(item.syncVersion, payload.syncVersion);
      if (incomingVersion < prevVersion) {
        state.syncAuditLog.unshift({
          idempotencyKey: payload.idempotencyKey,
          receivedAtIso: nowIso,
          brand,
          entityType: "CATALOG_ITEM",
          entityId: item.canonicalMenuItemId,
          syncVersion: incomingVersion,
          outcome: "STALE_VERSION_IGNORED",
          summaryAr: `تجاهل نسخة قديمة (${incomingVersion} < ${prevVersion}) للصنف ${item.nameAr}`,
        });
        continue;
      }

      const idx = list.findIndex((x) => x.canonicalMenuItemId === item.canonicalMenuItemId);
      const updated = { ...item, syncVersion: incomingVersion };
      if (idx >= 0) {
        list[idx] = updated;
      } else {
        list.push(updated);
      }
      state.entitySyncVersions.set(entityKey, incomingVersion);
      appliedCount += 1;
    }

    state.catalogByTenant[payload.tenantId] = list;
    state.appliedSyncKeys.add(payload.idempotencyKey);

    const outcome: InboundSyncAuditEntry["outcome"] =
      appliedCount > 0 ? "APPLIED" : "STALE_VERSION_IGNORED";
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
          : "تم تجاهل التحديث بسبب نسخة أقدم",
    });

    return { outcome, appliedCount };
  }

  async push_promotion_sync(
    brand: PartnerBrandKey,
    payload: PromotionSyncPayload,
  ): Promise<{ readonly outcome: InboundSyncAuditEntry["outcome"] }> {
    const state = this.states[brand];
    const nowIso = this.nowFn().toISOString();

    if (state.appliedSyncKeys.has(payload.idempotencyKey)) {
      state.syncAuditLog.unshift({
        idempotencyKey: payload.idempotencyKey,
        receivedAtIso: nowIso,
        brand,
        entityType: payload.action === "EXPIRE" ? "PROMOTION_EXPIRE" : "PROMOTION",
        entityId: payload.promotion.promotionId,
        syncVersion: payload.syncVersion,
        outcome: "DUPLICATE_IGNORED",
        summaryAr: `تجاهل مزامنة عرض مكررة (${payload.promotion.nameAr})`,
      });
      return { outcome: "DUPLICATE_IGNORED" };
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
      return { outcome: "STALE_VERSION_IGNORED" };
    }

    const list = [...(state.promotionsByTenant[payload.tenantId] ?? [])];
    const nextPromo: PartnerPromotion = {
      ...payload.promotion,
      isActive: payload.action === "EXPIRE" ? false : payload.promotion.isActive,
      syncVersion: incomingVersion,
    };
    const idx = list.findIndex((p) => p.promotionId === nextPromo.promotionId);
    if (idx >= 0) {
      list[idx] = nextPromo;
    } else {
      list.push(nextPromo);
    }

    state.promotionsByTenant[payload.tenantId] = list;
    state.entitySyncVersions.set(entityKey, incomingVersion);
    state.appliedSyncKeys.add(payload.idempotencyKey);

    state.syncAuditLog.unshift({
      idempotencyKey: payload.idempotencyKey,
      receivedAtIso: nowIso,
      brand,
      entityType: payload.action === "EXPIRE" ? "PROMOTION_EXPIRE" : "PROMOTION",
      entityId: nextPromo.promotionId,
      syncVersion: incomingVersion,
      outcome: "APPLIED",
      summaryAr:
        payload.action === "EXPIRE"
          ? `انتهى العرض «${nextPromo.nameAr}» في ${PARTNER_BRANDS[brand].nameAr} وعادت الأسعار الطبيعية`
          : `تم تفعيل العرض «${nextPromo.nameAr}» (${nextPromo.badgeAr}) في ${PARTNER_BRANDS[brand].nameAr}`,
    });

    return { outcome: "APPLIED" };
  }
}

export class BffHttpPartnerApiClient implements PartnerApiClient {
  readonly mode: PartnerClientMode = "bff";
  private readonly baseUrlByBrand: Readonly<Record<PartnerBrandKey, string>>;
  private readonly syncToken?: string;

  constructor(options?: {
    readonly basePath?: string;
    readonly baseUrlByBrand?: Partial<Record<PartnerBrandKey, string>>;
    readonly syncToken?: string;
  }) {
    const fallbackBase = (options?.basePath ?? "/api/sim").replace(/\/+$/, "");
    this.baseUrlByBrand = {
      partner_a: (options?.baseUrlByBrand?.partner_a ?? fallbackBase).replace(/\/+$/, ""),
      partner_b: (options?.baseUrlByBrand?.partner_b ?? fallbackBase).replace(/\/+$/, ""),
    };
    this.syncToken = options?.syncToken;
  }

  private async request_json<T>(
    brand: PartnerBrandKey,
    path: string,
    init?: RequestInit,
  ): Promise<T> {
    const res = await fetch(`${this.baseUrlByBrand[brand]}${path}`, {
      ...init,
      credentials: "same-origin",
      headers: {
        "Content-Type": "application/json",
        "X-Partner-Customer-Request": "1",
        ...(init?.headers ?? {}),
      },
    });
    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      throw new Error(
        typeof body.detail === "string"
          ? body.detail
          : typeof body.error === "string"
            ? body.error
            : res.status >= 500
              ? "الخدمة لا تستجيب حالياً. انتظر نصف دقيقة ثم أعد المحاولة."
              : "تعذّر تنفيذ الطلب. أعد المحاولة.",
      );
    }
    return body as T;
  }

  bootstrap(brand: PartnerBrandKey): Promise<PartnerBootstrapPayload> {
    return this.request_json<PartnerBootstrapPayload>(brand, `/${brand}/bootstrap`);
  }

  register_customer(
    brand: PartnerBrandKey,
    input: {
      readonly fullName: string;
      readonly phone: string;
      readonly password: string;
      readonly deliveryAddress?: string;
    },
  ): Promise<PartnerAuthResponse> {
    return this.request_json<Omit<PartnerAuthResponse, "sessionToken">>(brand, `/${brand}/customers/register`, {
      method: "POST",
      body: JSON.stringify(input),
    }).then((auth) => ({ ...auth, sessionToken: crypto.randomUUID() }));
  }

  login_customer(
    brand: PartnerBrandKey,
    input: { readonly phone: string; readonly password: string },
  ): Promise<PartnerAuthResponse> {
    return this.request_json<Omit<PartnerAuthResponse, "sessionToken">>(brand, `/${brand}/customers/login`, {
      method: "POST",
      body: JSON.stringify(input),
    }).then((auth) => ({ ...auth, sessionToken: crypto.randomUUID() }));
  }

  async logout_customer(brand: PartnerBrandKey, _sessionToken: string): Promise<void> {
    await this.request_json<{ readonly ok: boolean }>(brand, `/${brand}/customers/logout`, {
      method: "POST",

    });
  }

  async get_current_customer(
    brand: PartnerBrandKey,
    _sessionToken: string,
  ): Promise<PartnerCustomerDTO | null> {
    try {
      const res = await this.request_json<{ readonly customer: PartnerCustomerDTO }>(
        brand,
        `/${brand}/customers/me`,
      );
      return res.customer;
    } catch {
      return null;
    }
  }

  async update_customer_profile(
    brand: PartnerBrandKey,
    _sessionToken: string,
    input: { readonly fullName?: string; readonly deliveryAddress?: string },
  ): Promise<PartnerCustomerDTO> {
    const res = await this.request_json<{ readonly customer: PartnerCustomerDTO }>(
      brand,
      `/${brand}/customers/me`,
      {
        method: "PATCH",

        body: JSON.stringify(input),
      },
    );
    return res.customer;
  }

  async list_customer_addresses(
    brand: PartnerBrandKey,
    _sessionToken: string,
  ): Promise<readonly PartnerAddressDTO[]> {
    const res = await this.request_json<{ readonly addresses: readonly PartnerAddressDTO[] }>(
      brand,
      `/${brand}/customers/me/addresses`,
    );
    return res.addresses;
  }

  async create_customer_address(
    brand: PartnerBrandKey,
    _sessionToken: string,
    input: {
      readonly label: string;
      readonly city: string;
      readonly area?: string;
      readonly streetAddress: string;
      readonly landmark?: string;
      readonly isDefault?: boolean;
    },
  ): Promise<PartnerAddressDTO> {
    const res = await this.request_json<{ readonly address: PartnerAddressDTO }>(
      brand,
      `/${brand}/customers/me/addresses`,
      {
        method: "POST",

        body: JSON.stringify(input),
      },
    );
    return res.address;
  }

  async update_customer_address(
    brand: PartnerBrandKey,
    _sessionToken: string,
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
    const res = await this.request_json<{ readonly address: PartnerAddressDTO }>(
      brand,
      `/${brand}/customers/me/addresses/${encodeURIComponent(addressId)}`,
      {
        method: "PATCH",

        body: JSON.stringify(input),
      },
    );
    return res.address;
  }

  async delete_customer_address(
    brand: PartnerBrandKey,
    _sessionToken: string,
    addressId: string,
  ): Promise<void> {
    await this.request_json<{ readonly ok: boolean }>(
      brand,
      `/${brand}/customers/me/addresses/${encodeURIComponent(addressId)}`,
      {
        method: "DELETE",

      },
    );
  }

  async list_my_orders(
    brand: PartnerBrandKey,
    _sessionToken: string,
  ): Promise<readonly PartnerOrderRecord[]> {
    const res = await this.request_json<{ readonly orders: readonly PartnerOrderRecord[] }>(
      brand,
      `/${brand}/customers/me/orders`,
    );
    return res.orders;
  }

  async get_order_by_ref(
    brand: PartnerBrandKey,
    orderRef: string,
    _sessionToken?: string | null,
  ): Promise<PartnerOrderRecord | null> {
    try {
      const res = await this.request_json<{ readonly order: PartnerOrderRecord }>(
        brand,
        `/${brand}/orders/${encodeURIComponent(orderRef)}`,
      );
      return res.order;
    } catch {
      return null;
    }
  }

  create_order(
    brand: PartnerBrandKey,
    input: ClientCreateOrderInput,
    _sessionToken?: string | null,
  ) {
    return this.request_json<{
      readonly order: PartnerOrderRecord;
      readonly isDuplicateClientRequest: boolean;
    }>(brand, `/${brand}/orders`, {
      method: "POST",

      body: JSON.stringify(input),
    });
  }

  async update_order_status(
    brand: PartnerBrandKey,
    orderRef: string,
    status: CanonicalOrderStatus,
    options?: { readonly cancelReason?: string; readonly omitPartnerBNoticeId?: boolean },
    _sessionToken?: string | null,
  ): Promise<PartnerOrderRecord> {
    const res = await this.request_json<{ readonly order: PartnerOrderRecord }>(
      brand,
      `/${brand}/orders/${encodeURIComponent(orderRef)}/status`,
      {
        method: "POST",

        body: JSON.stringify({ status, ...options }),
      },
    );
    return res.order;
  }

  async replay_or_retry_delivery(
    brand: PartnerBrandKey,
    orderRef: string,
    deliveryId: string,
    isDuplicateReplay: boolean,
  ): Promise<PartnerOrderRecord> {
    const action = isDuplicateReplay ? "duplicate" : "retry";
    const res = await this.request_json<{ readonly order: PartnerOrderRecord }>(
      brand,
      `/${brand}/orders/${encodeURIComponent(orderRef)}/${action}`,
      {
        method: "POST",
        body: JSON.stringify({ deliveryId }),
      },
    );
    return res.order;
  }

  async refresh_receipts(brand: PartnerBrandKey, orderRef: string): Promise<PartnerOrderRecord> {
    const res = await this.request_json<{ readonly order: PartnerOrderRecord }>(
      brand,
      `/${brand}/orders/${encodeURIComponent(orderRef)}/receipts/refresh`,
      { method: "POST" },
    );
    return res.order;
  }

  push_catalog_sync(brand: PartnerBrandKey, payload: CatalogSyncPayload) {
    return this.request_json<{
      readonly outcome: InboundSyncAuditEntry["outcome"];
      readonly appliedCount: number;
    }>(brand, `/${brand}/sync/catalog`, {
      method: "POST",
      headers: this.syncToken ? { "X-Partner-Sync-Token": this.syncToken } : undefined,
      body: JSON.stringify(payload),
    });
  }

  push_promotion_sync(brand: PartnerBrandKey, payload: PromotionSyncPayload) {
    return this.request_json<{ readonly outcome: InboundSyncAuditEntry["outcome"] }>(
      brand,
      `/${brand}/sync/promotions`,
      {
        method: "POST",
        headers: this.syncToken ? { "X-Partner-Sync-Token": this.syncToken } : undefined,
        body: JSON.stringify(payload),
      },
    );
  }
}

export async function resolve_partner_api_client(
  activeBrand?: PartnerBrandKey,
): Promise<PartnerApiClient> {
  const configuredMode = (import.meta.env.VITE_PARTNER_DATA_MODE as string | undefined)
    ?.trim()
    .toLowerCase();
  const envMap: Record<string, string | undefined> = {
    VITE_PARTNER_A_API_URL: import.meta.env.VITE_PARTNER_A_API_URL as string | undefined,
    VITE_PARTNER_B_API_URL: import.meta.env.VITE_PARTNER_B_API_URL as string | undefined,
    VITE_PARTNER_BFF_BASE_URL: import.meta.env.VITE_PARTNER_BFF_BASE_URL as string | undefined,
  };
  const baseUrlByBrand: Record<PartnerBrandKey, string> = {
    partner_a: resolve_partner_api_base_url("partner_a", envMap),
    partner_b: resolve_partner_api_base_url("partner_b", envMap),
  };
  const probeBrand: PartnerBrandKey = activeBrand ?? "partner_a";
  const healthProbeBase = baseUrlByBrand[probeBrand];
  const syncToken = (import.meta.env.VITE_PARTNER_SIM_SYNC_TOKEN as string | undefined)?.trim();

  if (configuredMode === "local") {
    return new LocalBrowserPartnerApiClient();
  }
  // Default strictly to the real BFF HTTP client — NEVER fall back silently to mock data!
  void activeBrand;
  void healthProbeBase;
  return new BffHttpPartnerApiClient({ baseUrlByBrand, syncToken });
}
