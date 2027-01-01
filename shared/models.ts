import type { PartnerBrandKey } from "./brands";

export type CanonicalOrderStatus =
  | "NEW"
  | "PENDING_CONFIRMATION"
  | "PREPARING"
  | "READY"
  | "OUT_FOR_DELIVERY"
  | "DELIVERED"
  | "CANCELLED";

export const CANONICAL_STATUS_SEQUENCE: readonly CanonicalOrderStatus[] = [
  "NEW",
  "PENDING_CONFIRMATION",
  "PREPARING",
  "READY",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
];

export const PARTNER_A_STATUS_BY_CANONICAL: Readonly<Record<CanonicalOrderStatus, string>> = {
  NEW: "ORDER_CREATED",
  PENDING_CONFIRMATION: "STORE_ACCEPTED",
  PREPARING: "KITCHEN_PREPARING",
  READY: "READY_FOR_COURIER",
  OUT_FOR_DELIVERY: "COURIER_PICKED_UP",
  DELIVERED: "DELIVERED_TO_CUSTOMER",
  CANCELLED: "ORDER_CANCELLED",
};

export const PARTNER_B_STATUS_BY_CANONICAL: Readonly<Record<CanonicalOrderStatus, string>> = {
  NEW: "10_NEW",
  PENDING_CONFIRMATION: "20_CONFIRMED",
  PREPARING: "30_COOKING",
  READY: "40_PACKED",
  OUT_FOR_DELIVERY: "50_ON_WAY",
  DELIVERED: "60_DROPPED_OFF",
  CANCELLED: "99_VOIDED",
};

export interface PartnerBranchStore {
  readonly branchId: string;
  readonly branchCode: string;
  readonly branchNameAr: string;
  readonly cityAr: string;
  readonly districtAr: string;
  readonly externalStoreId: string;
  readonly isActive: boolean;
}

export interface PartnerRestaurant {
  readonly tenantId: string;
  readonly nameAr: string;
  readonly cuisineAr: string;
  readonly descriptionAr?: string;
  readonly coverImage?: string;
  readonly logoImage?: string;
  readonly cityAr?: string;
  readonly areaAr?: string;
  readonly ratingDemo?: number;
  readonly ratingCountDemo?: number;
  readonly isOpen?: boolean;
  readonly isDemoUnofficial?: boolean;
  readonly promoTagAr?: string | null;
  readonly deliveryFeeMinor: number; // 1000 minor units = 1.000 YER (exact NUMERIC(14,3))
  readonly estimatedMinutes: number;
  readonly branches: readonly PartnerBranchStore[];
}

export interface MenuModifierOption {
  readonly id: string;
  readonly nameAr: string;
  readonly priceDeltaMinor: number;
  readonly group?: "size" | "extra";
}

export interface PartnerCatalogItem {
  readonly canonicalMenuItemId: string;
  readonly internalSku: string;
  /** External item ID on this partner (null tests NORMALIZED_NAME matching in ORDURA). */
  readonly externalItemId: string | null;
  readonly nameAr: string;
  readonly descriptionAr: string | null;
  readonly categoryAr: string;
  readonly imageUrl?: string | null;
  readonly isPopular?: boolean;
  readonly basePriceMinor: number;
  /** Optional channel-specific override price in minor units (1000 = 1.000 YER). */
  readonly channelPriceMinor: number | null;
  readonly isPublished: boolean;
  readonly isAvailable: boolean;
  readonly branchIds: readonly string[];
  readonly modifiers: readonly MenuModifierOption[];
  readonly syncVersion: number;
}

export type PromotionDiscountType = "PERCENTAGE" | "FIXED_AMOUNT" | "FIXED_PRICE";

export interface PartnerPromotion {
  readonly promotionId: string;
  readonly nameAr: string;
  readonly badgeAr: string;
  readonly discountType: PromotionDiscountType;
  /** For PERCENTAGE: 1..90 integer percentage. For FIXED_*: minor units (1000 = 1.000 YER). */
  readonly discountValue: number;
  readonly targetItemIds: readonly string[];
  /** Empty means all branches of the restaurant. */
  readonly targetBranchIds: readonly string[];
  readonly startsAtIso: string;
  readonly endsAtIso: string;
  readonly isActive: boolean;
  readonly syncVersion: number;
}

export interface EffectiveItemPricing {
  readonly originalPriceMinor: number;
  readonly effectivePriceMinor: number;
  readonly discountMinor: number;
  readonly activePromotion: PartnerPromotion | null;
}

export interface CartSelection {
  readonly canonicalMenuItemId: string;
  readonly quantity: number;
  readonly modifierIds: readonly string[];
}

export interface OrderLineSnapshot {
  readonly lineNo: number;
  readonly canonicalMenuItemId: string;
  readonly externalItemId: string | null;
  readonly itemNameAr: string;
  readonly itemDescriptionAr: string | null;
  readonly unitPriceMinor: number;
  readonly originalUnitPriceMinor: number;
  readonly quantity: number;
  readonly lineTotalMinor: number;
  readonly promotionId: string | null;
  readonly modifiers: readonly {
    readonly nameAr: string;
    readonly priceDeltaMinor: number;
    readonly quantity: number;
  }[];
}

export type WebhookDeliveryState =
  | "SIMULATED_LOCAL"
  | "PENDING"
  | "ACCEPTED"
  | "SETTLED"
  | "RETRYING"
  | "FAILED";

export interface WebhookDeliveryLogEntry {
  readonly deliveryId: string;
  readonly eventKind: "ORDER_UPSERT" | "STATUS_CHANGE";
  readonly canonicalStatus: CanonicalOrderStatus;
  readonly sourceStatusRaw: string;
  readonly attempts: number;
  readonly state: WebhookDeliveryState;
  readonly httpStatus: number | null;
  readonly orduraRawEventId: string | null;
  readonly orduraDerivedState: string | null;
  readonly orduraFinalReason?: string | null;
  readonly orduraSucceededJobsCount?: number | null;
  readonly orduraRejectedJobsCount?: number | null;
  readonly orduraCancelledJobsCount?: number | null;
  readonly lastError: string | null;
  readonly isDuplicateReplay: boolean;
  readonly updatedAtIso: string;
}

export interface PartnerCustomerDTO {
  readonly customerId: string;
  readonly brand: PartnerBrandKey;
  readonly fullName: string;
  readonly phone: string;
  readonly deliveryAddress: string;
  readonly createdAtIso: string;
}

export interface PartnerAuthResponse {
  readonly customer: PartnerCustomerDTO;
  readonly sessionToken: string;
  readonly expiresAtIso: string;
}

export interface PartnerAddressDTO {
  readonly addressId: string;
  readonly brand: PartnerBrandKey;
  readonly customerId: string;
  readonly label: string;
  readonly city: string;
  readonly area: string;
  readonly streetAddress: string;
  readonly landmark: string;
  readonly isDefault: boolean;
  readonly createdAtIso: string;
}

export interface OrduraOrderStatusSyncPayload {
  readonly idempotencyKey: string;
  readonly externalOrderId: string;
  readonly orduraOrderId: string;
  readonly operationalStatus:
    | "PENDING_RESTAURANT"
    | "ACCEPTED"
    | "PREPARING"
    | "READY_FOR_PICKUP"
    | "HANDED_TO_COURIER"
    | "REJECTED"
    | "CANCELLED_EXCEPTION";
  readonly version: number;
  readonly reason?: string | null;
  readonly occurredAtIso: string;
}

export interface PartnerOrderRecord {
  readonly orderRef: string;
  readonly brand: PartnerBrandKey;
  readonly tenantId: string;
  readonly restaurantNameAr: string;
  readonly branchId: string;
  readonly branchNameAr: string;
  readonly externalStoreId: string;
  readonly customerId?: string | null;
  readonly customerName?: string | null;
  readonly customerPhone?: string | null;
  readonly deliveryAddress?: string | null;
  readonly notes?: string | null;
  readonly orduraOperationalStatus?: string | null;
  readonly orduraRejectReason?: string | null;
  readonly clientRequestId: string;
  readonly revisionSeq: number;
  readonly status: CanonicalOrderStatus;
  readonly sourceStatusRaw: string;
  readonly currency: "YER";
  readonly subtotalMinor: number;
  readonly discountMinor: number;
  readonly deliveryFeeMinor: number;
  readonly totalMinor: number;
  readonly lines: readonly OrderLineSnapshot[];
  readonly placedAtIso: string;
  readonly updatedAtIso: string;
  /** Time left for the customer to cancel. The restaurant gets the order when it reaches zero. */
  readonly cancelMsLeft?: number;
  readonly statusTimeline: readonly {
    readonly status: CanonicalOrderStatus;
    readonly sourceStatusRaw: string;
    readonly atIso: string;
  }[];
  readonly deliveries: readonly WebhookDeliveryLogEntry[];
}

export interface InboundSyncAuditEntry {
  readonly idempotencyKey: string;
  readonly receivedAtIso: string;
  readonly brand: PartnerBrandKey;
  readonly entityType: "CATALOG_ITEM" | "AVAILABILITY" | "PROMOTION" | "PROMOTION_EXPIRE" | "RECONCILE";
  readonly entityId: string;
  readonly syncVersion: number;
  readonly outcome: "APPLIED" | "DUPLICATE_IGNORED" | "STALE_VERSION_IGNORED";
  readonly summaryAr: string;
}

export interface RestaurantSyncPayload {
  readonly idempotencyKey: string;
  readonly restaurant: PartnerRestaurant;
}

export interface CatalogSyncPayload {
  readonly idempotencyKey: string;
  readonly syncVersion: number;
  readonly tenantId: string;
  readonly items: readonly PartnerCatalogItem[];
}

export interface PromotionSyncPayload {
  readonly idempotencyKey: string;
  readonly syncVersion: number;
  readonly tenantId: string;
  readonly action: "UPSERT" | "EXPIRE";
  readonly promotion: PartnerPromotion;
}
