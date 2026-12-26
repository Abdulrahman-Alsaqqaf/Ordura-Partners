import type { PartnerBrandConfig } from "../../shared/brands";

/**
 * Isolated brand configuration for Partner B (سفرة عدن التجريبي / Sufrah Aden Demo).
 * Palette: Fresh Green & White with distinct section ordering & compact horizontal restaurant cards.
 * ZERO secrets or commercial trademarks.
 */
export const PARTNER_B_CONFIG: PartnerBrandConfig = {
  key: "partner_b",
  sourceCode: "mock_partner_b",
  nameAr: "سفرة عدن التجريبي",
  nameEn: "Sufrah Aden Demo",
  taglineAr: "سفرتك من أفضل مطاعم عدن وصنعاء وتعز",
  simulationDisclaimerAr:
    "تطبيق توصيل تجريبي (Partner B) — الأسماء والصور والأسعار توضيحية غير رسمية لمحاكاة التكامل مع ORDURA.",
  monogram: "سف",
  logoPath: "partners/partner_b/logo.svg",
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
    promoBannerTitleAr: "اختيارات سفرة عدن الطازجة",
    promoBannerSubtitleAr: "تصفّح المطاعم المحلية حسب المنطقة وقارن أوقات التوصيل التجريبية",
    promoBannerCtaAr: "تصفّح المطاعم",
    secondaryBannerTitleAr: "تجربة طلب سلسة وآمنة",
    secondaryBannerSubtitleAr: "بيانات حسابك وطلباتك معزولة كلياً داخل قاعدة بيانات سفرة عدن",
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
    "10_NEW": "طلب جديد",
    "20_CONFIRMED": "تم تأكيد المطعم",
    "30_COOKING": "جاري الطهي",
    "40_PACKED": "تم التغليف والجاهزية",
    "50_ON_WAY": "المندوب في الطريق",
    "60_DROPPED_OFF": "تم التسليم",
    "99_VOIDED": "ملغى",
  },
};
