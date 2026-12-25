import type { PartnerBrandConfig } from "../../shared/brands";

/**
 * Isolated brand configuration for Partner A (وصّلي التجريبي / Wasli Demo).
 *
 * Security boundary:
 * - Contains ONLY public display identity, color metadata, non-secret capability profile,
 *   and public API endpoint paths/env-key names.
 * - NEVER add webhook signing secrets or credentials to this file.
 */
export const PARTNER_A_CONFIG: PartnerBrandConfig = {
  key: "partner_a",
  sourceCode: "mock_partner_a",
  nameAr: "وصّلي التجريبي",
  nameEn: "Wasli Demo",
  taglineAr: "توصيل سريع للمطاعم اليمنية — قناة Partner A المحاكاة",
  simulationDisclaimerAr:
    "تطبيق توصيل تجريبي لمحاكاة التكامل مع ORDURA (Partner A) — لا يمثل شركة توصيل تجارية قائمة.",
  monogram: "وص",
  logoPath: "partners/partner_a/logo.svg",
  colors: {
    canvas: "#f5faf7",
    surface: "#ffffff",
    headerBg: "#064e3b",
    primary: "#047857",
    primaryHover: "#065f46",
    promoBg: "#fff1f2",
    promoBadge: "#be123c",
    textPrimary: "#10241c",
  },
  api: {
    defaultBffBasePath: "/api/sim",
    bffBaseUrlEnvKey: "VITE_PARTNER_A_API_URL",
    orduraIngestPath: "/api/v1/ingest/mock_partner_a",
  },
  payloadFormatLabelAr: "Nested Rich Envelope · UTC · revision_seq",
  timezone: "Asia/Aden",
  currency: "YER",
  themeClass: "brand-partner-a",
  capabilities: {
    catalogSyncMode: "ITEM_DELTA",
    supportsPriceUpdate: true,
    supportsAvailabilityToggle: true,
    promotionsMode: "NATIVE_PROMO_API",
    supportsScheduledPromos: true,
    maxBatchSize: 100,
    outboundRateLimitRpm: 120,
    supportsReconciliationPull: true,
  },
  statusLabelsAr: {
    ORDER_CREATED: "تم استلام الطلب",
    STORE_ACCEPTED: "قبِل المطعم الطلب",
    KITCHEN_PREPARING: "قيد التحضير في المطبخ",
    READY_FOR_COURIER: "جاهز لاستلام المندوب",
    COURIER_PICKED_UP: "في الطريق إليك",
    DELIVERED_TO_CUSTOMER: "تم التوصيل",
    ORDER_CANCELLED: "تم إلغاء الطلب",
  },
};
