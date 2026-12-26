import type { PartnerBrandConfig } from "../../shared/brands";

/**
 * Isolated brand configuration for Partner A (وصّلي / Wassily).
 * Palette: Energetic Orange & White with prominent daily banners & hero restaurant cards.
 */
export const PARTNER_A_CONFIG: PartnerBrandConfig = {
  key: "partner_a",
  sourceCode: "mock_partner_a",
  nameAr: "وصّلي",
  nameEn: "Wassily",
  shortNameAr: "وصّلي",
  taglineAr: "أسرع توصيل لمطاعمك المفضلة في اليمن",
  simulationDisclaimerAr: "",
  monogram: "وص",
  logoPath: "partners/partner_a/logo.svg",
  iconDir: "wassily",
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
    promoBannerSubtitleAr: "توصيل سريع وخصومات يومية حصرية من أشهر المطابخ اليمنية",
    promoBannerCtaAr: "اكتشف العروض",
    promoBannerCtaAction: "offers",
    secondaryBannerTitleAr: "وجبتك تصل ساخنة لباب بيتك",
    secondaryBannerSubtitleAr: "اطلب الآن وتابع تجهيز طلبك خطوةً بخطوة لحظياً",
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
    ORDER_CREATED: "تم استلام طلبك",
    STORE_ACCEPTED: "قبل المطعم طلبك",
    KITCHEN_PREPARING: "قيد التحضير في المطبخ",
    READY_FOR_COURIER: "جاهز للاستلام",
    COURIER_PICKED_UP: "في الطريق إليك",
    DELIVERED_TO_CUSTOMER: "تم التوصيل",
    ORDER_CANCELLED: "تم إلغاء الطلب",
  },
};
