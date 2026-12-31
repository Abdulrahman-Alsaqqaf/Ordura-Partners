import type { PartnerBrandKey } from "../shared/brands.ts";
import type {
  CanonicalOrderStatus,
  CartSelection,
  CatalogSyncPayload,
  InboundSyncAuditEntry,
  OrduraOrderStatusSyncPayload,
  PartnerAddressDTO,
  PartnerAuthResponse,
  PartnerCatalogItem,
  PartnerCustomerDTO,
  PartnerOrderRecord,
  PartnerPromotion,
  PartnerRestaurant,
  PromotionSyncPayload,
  RestaurantSyncPayload,
} from "../shared/models.ts";

export type PartnerBffMode = "live" | "demo";
export type PartnerStorageKind = "postgresql" | "memory";

export class PartnerStoreError extends Error {
  readonly statusCode: number;
  readonly code: string;

  constructor(code: string, statusCode: number, message?: string) {
    super(message ?? code);
    this.code = code;
    this.statusCode = statusCode;
  }
}

/**
 * Answer for a repeated idempotency key. A refused update stays refused: "duplicate" means that the
 * first copy took effect, and ORDURA records the version as live in the app when it hears it.
 */
export function replay_outcome(earlier: string): InboundSyncAuditEntry["outcome"] {
  return earlier === "STALE_VERSION_IGNORED" ? "STALE_VERSION_IGNORED" : "DUPLICATE_IGNORED";
}

export interface CreateOrderInput {
  readonly tenantId: string;
  readonly branchId: string;
  readonly clientRequestId: string;
  readonly selections: readonly CartSelection[];
  readonly omitPartnerBNoticeId?: boolean;
  readonly customerId?: string | null;
  readonly customerName?: string | null;
  readonly customerPhone?: string | null;
  readonly deliveryAddress?: string | null;
}

export interface RegisterCustomerInput {
  readonly fullName: string;
  readonly phone: string;
  readonly password: string;
  readonly deliveryAddress?: string;
}

export interface LoginCustomerInput {
  readonly phone: string;
  readonly password: string;
}

export interface PartnerStatusSummary {
  readonly mode: PartnerBffMode;
  readonly storage: PartnerStorageKind;
  readonly orduraConfigured: Readonly<Record<PartnerBrandKey, boolean>>;
  readonly databases: Readonly<Record<PartnerBrandKey, "postgresql" | "memory">>;
}

export interface PartnerReconcileDigest {
  readonly brand: PartnerBrandKey;
  readonly sourceCode: string;
  readonly capabilities: unknown;
  readonly tenantId: string;
  readonly items: readonly unknown[];
  readonly promotions: readonly unknown[];
}

export type MaybePromise<T> = T | Promise<T>;

export interface PartnerBffStore {
  readonly mode: PartnerBffMode;
  readonly storage: PartnerStorageKind;
  get_status_summary(): PartnerStatusSummary;
  get_restaurants(brand: PartnerBrandKey): MaybePromise<readonly PartnerRestaurant[]>;
  get_catalog(brand: PartnerBrandKey, tenantId: string): MaybePromise<readonly PartnerCatalogItem[]>;
  get_promotions(brand: PartnerBrandKey, tenantId: string): MaybePromise<readonly PartnerPromotion[]>;
  list_orders(
    brand: PartnerBrandKey,
    options?: { readonly customerId?: string },
  ): MaybePromise<readonly PartnerOrderRecord[]>;
  get_order(brand: PartnerBrandKey, orderRef: string): MaybePromise<PartnerOrderRecord | null>;
  get_sync_audit_log(brand: PartnerBrandKey): MaybePromise<readonly InboundSyncAuditEntry[]>;
  get_reconcile_digest(brand: PartnerBrandKey, tenantId: string): MaybePromise<PartnerReconcileDigest>;
  apply_restaurant_sync?(
    brand: PartnerBrandKey,
    payload: RestaurantSyncPayload,
  ): MaybePromise<{ readonly outcome: InboundSyncAuditEntry["outcome"] }>;
  apply_catalog_sync(
    brand: PartnerBrandKey,
    payload: CatalogSyncPayload,
  ): MaybePromise<{ readonly outcome: InboundSyncAuditEntry["outcome"]; readonly appliedCount: number }>;
  apply_promotion_sync(
    brand: PartnerBrandKey,
    payload: PromotionSyncPayload,
  ): MaybePromise<{ readonly outcome: InboundSyncAuditEntry["outcome"] }>;
  create_order(
    brand: PartnerBrandKey,
    input: CreateOrderInput,
  ): Promise<{ readonly order: PartnerOrderRecord; readonly isDuplicateClientRequest: boolean }>;
  update_order_status(
    brand: PartnerBrandKey,
    orderRef: string,
    nextStatus: CanonicalOrderStatus,
    options?: {
      readonly cancelReason?: string;
      readonly omitPartnerBNoticeId?: boolean;
      readonly actorCustomerId?: string;
    },
  ): Promise<PartnerOrderRecord>;
  replay_or_retry_delivery(
    brand: PartnerBrandKey,
    orderRef: string,
    deliveryId: string,
    isDuplicateReplay: boolean,
  ): Promise<PartnerOrderRecord>;
  refresh_order_receipts(brand: PartnerBrandKey, orderRef: string): Promise<PartnerOrderRecord>;
  register_customer?(
    brand: PartnerBrandKey,
    input: RegisterCustomerInput,
  ): Promise<PartnerAuthResponse>;
  login_customer?(brand: PartnerBrandKey, input: LoginCustomerInput): Promise<PartnerAuthResponse>;
  logout_customer?(brand: PartnerBrandKey, sessionToken: string): Promise<void>;
  get_customer_by_token?(
    brand: PartnerBrandKey,
    sessionToken: string,
  ): Promise<PartnerCustomerDTO | null>;
  update_customer_profile?(
    brand: PartnerBrandKey,
    customerId: string,
    input: { readonly fullName?: string; readonly deliveryAddress?: string },
  ): Promise<PartnerCustomerDTO>;
  list_customer_addresses?(
    brand: PartnerBrandKey,
    customerId: string,
  ): Promise<readonly PartnerAddressDTO[]>;
  create_customer_address?(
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
  ): Promise<PartnerAddressDTO>;
  update_customer_address?(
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
  ): Promise<PartnerAddressDTO>;
  delete_customer_address?(
    brand: PartnerBrandKey,
    customerId: string,
    addressId: string,
  ): Promise<void>;
  apply_ordura_order_status_sync?(
    brand: PartnerBrandKey,
    payload: OrduraOrderStatusSyncPayload,
  ): Promise<{ readonly outcome: InboundSyncAuditEntry["outcome"]; readonly orderRef: string | null }>;
  health_check?(): Promise<{ readonly partner_a: boolean; readonly partner_b: boolean }>;
  close?(): Promise<void>;
}
