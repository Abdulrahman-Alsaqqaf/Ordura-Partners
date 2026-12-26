import type { PartnerBrandConfig } from "../../shared/brands";

/**
 * Isolated brand configuration for Partner A (وصّلي التجريبي / Wasli Demo).
 * Palette: Energetic Orange & White with large hero restaurant cards & prominent promo banners.
 * ZERO secrets or commercial trademarks.
 */
export const PARTNER_A_CONFIG: PartnerBrandConfig = {
  key: "partner_a",
  sourceCode: "mock_partner_a",
  nameAr: "وصّلي التجريبي",
  nameEn: "Wasli Demo",
  taglineAr: "أسرع توصيل لمطاعمك المفضلة في اليمن",
  simulationDisclaimerAr:
    "تطبيق توصيل تجريبي (Partner A) — الأسماء والصور والأسعار توضيحية غير رسمية لمحاكاة التكامل مع ORDURA.",
  monogram: "وص",
  logoPath: "partners/partner_a/logo.svg",
  colors: {
    canvas: "#fffaf5",
    surface: "#ffffff",
    headerBg: "#ea580c",
    primary: "#ea580c",
    primaryHover: "#c2410c",
    promoBg: "#fff7ed",
    promoBadge: "#dc2626",
    textPrimary: "#1f140d",
  },
  layout: {
    homeSectionsOrder: ["promo_banner", "categories", "offers", "restaurants"],
    restaurantCardVariant: "hero-large",
    promoBannerTitleAr: "عروض وصّلي اليومية",
    promoBannerSubtitleAr: "خصومات تجريبية حصرية تصل إلى 20% على المراسيم والمطاعم المختارة",
    promoBannerCtaAr: "اكتشف العروض",
    secondaryBannerTitleAr: "توصيل سريع لباب بيتك",
    secondaryBannerSubtitleAr: "متابعة فورية للطلب مرتبطة مباشرةً بـ ORDURA Cashier",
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
