import type { PartnerBrandConfig } from "../../shared/brands";

/**
 * Isolated brand configuration for Partner B (لقمة / Luqmah).
 * Palette: Fresh Emerald Green & White with categories/restaurants first & compact cards.
 */
export const PARTNER_B_CONFIG: PartnerBrandConfig = {
  key: "partner_b",
  sourceCode: "mock_partner_b",
  nameAr: "لقمة",
  nameEn: "Luqmah",
  shortNameAr: "لقمة",
  taglineAr: "لقمتك الطازجة من مطاعم عدن وصنعاء وتعز",
  simulationDisclaimerAr: "",
  monogram: "لق",
  logoPath: "partners/partner_b/logo.svg",
  iconDir: "luqmah",
  colors: {
    canvas: "#f4fbf7",
    surface: "#ffffff",
    headerBg: "#047857",
    primary: "#059669",
    primaryHover: "#047857",
    promoBg: "#ecfdf5",
    promoBadge: "#047857",
    textPrimary: "#0f2419",
  },
  layout: {
    homeSectionsOrder: ["categories", "restaurants", "promo_banner", "offers"],
    restaurantCardVariant: "compact-horizontal",
    promoBannerTitleAr: "اختيارات لقمة المميزة",
    promoBannerSubtitleAr: "تصفّح المطاعم حسب منطقتك وقارن أوقات التوصيل بكل سهولة",
    promoBannerCtaAr: "تصفّح المطاعم",
    promoBannerCtaAction: "restaurants",
    secondaryBannerTitleAr: "طلب مريح ودفع عند الاستلام",
    secondaryBannerSubtitleAr: "احفظ عناوينك وتابع حالة طلبك مباشرةً من التحضير حتى التسليم",
  },
  api: {
    defaultBffBasePath: "/api/sim",
    bffBaseUrlEnvKey: "VITE_PARTNER_B_API_URL",
    orduraIngestPath: "/api/v1/ingest/mock_partner_b",
  },
  payloadFormatLabelAr: "Flat Local-Time Ticket · Asia/Aden · notice_id optional",
  timezone: "Asia/Aden",
  currency: "YER",
  themeClass: "brand-partner-b",
  capabilities: {
    catalogSyncMode: "FULL_MENU_PUSH",
    supportsPriceUpdate: true,
    supportsAvailabilityToggle: true,
    promotionsMode: "PRICE_OVERRIDE_FALLBACK",
    supportsScheduledPromos: false,
    maxBatchSize: 50,
    outboundRateLimitRpm: 60,
    supportsReconciliationPull: true,
  },
  statusLabelsAr: {
    "10_NEW": "تم استلام الطلب",
    "20_CONFIRMED": "تم تأكيد المطعم",
    "30_COOKING": "جاري التحضير",
    "40_PACKED": "جاهز للاستلام",
    "50_ON_WAY": "المندوب في الطريق",
    "60_DROPPED_OFF": "تم التسليم",
    "99_VOIDED": "ملغى",
  },
};
