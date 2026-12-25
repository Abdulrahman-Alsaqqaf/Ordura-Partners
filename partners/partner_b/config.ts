import type { PartnerBrandConfig } from "../../shared/brands";

/**
 * Isolated brand configuration for Partner B (سفرة عدن التجريبي / Sufrah Aden Demo).
 *
 * Security boundary:
 * - Contains ONLY public display identity, color metadata, non-secret capability profile,
 *   and public API endpoint paths/env-key names.
 * - NEVER add webhook signing secrets or credentials to this file.
 */
export const PARTNER_B_CONFIG: PartnerBrandConfig = {
  key: "partner_b",
  sourceCode: "mock_partner_b",
  nameAr: "سفرة عدن التجريبي",
  nameEn: "Sufrah Aden Demo",
  taglineAr: "أشهى المأكولات المحلية إلى بابك — قناة Partner B المحاكاة",
  simulationDisclaimerAr:
    "تطبيق توصيل تجريبي لمحاكاة التكامل مع ORDURA (Partner B) — لا يمثل شركة توصيل تجارية قائمة.",
  monogram: "سف",
  logoPath: "partners/partner_b/logo.svg",
  colors: {
    canvas: "#fdfaf6",
    surface: "#ffffff",
    headerBg: "#581228",
    primary: "#9f1239",
    primaryHover: "#881337",
    promoBg: "#fffbeb",
    promoBadge: "#b45309",
    textPrimary: "#29141b",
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
