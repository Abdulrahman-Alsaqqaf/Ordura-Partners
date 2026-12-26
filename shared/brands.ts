/**
 * Central brand registry aggregating isolated per-partner configurations.
 *
 * Each partner maintains its own directory under `partners/<partner_key>/`:
 * - `config.ts`: name, sourceCode, colors metadata, logo path, capabilities, and API URL config.
 * - `theme.css`: isolated CSS custom property palette.
 * - `logo.svg`: standalone brand logo asset.
 *
 * Both channels are explicitly marked as simulated integration partners (API-only with ORDURA;
 * ZERO direct database access).
 */

import { PARTNER_A_CONFIG } from "../partners/partner_a/config.ts";
import { PARTNER_B_CONFIG } from "../partners/partner_b/config.ts";

export type PartnerBrandKey = "partner_a" | "partner_b";

export type CatalogSyncMode = "ITEM_DELTA" | "FULL_MENU_PUSH" | "UNSUPPORTED";
export type PromotionsSyncMode = "NATIVE_PROMO_API" | "PRICE_OVERRIDE_FALLBACK" | "UNSUPPORTED";

export interface PartnerCapabilityProfile {
  readonly catalogSyncMode: CatalogSyncMode;
  readonly supportsPriceUpdate: boolean;
  readonly supportsAvailabilityToggle: boolean;
  readonly promotionsMode: PromotionsSyncMode;
  readonly supportsScheduledPromos: boolean;
  readonly maxBatchSize: number;
  readonly outboundRateLimitRpm: number;
  readonly supportsReconciliationPull: boolean;
}

export interface PartnerColorTokens {
  readonly canvas: string;
  readonly surface: string;
  readonly headerBg: string;
  readonly primary: string;
  readonly primaryHover: string;
  readonly promoBg: string;
  readonly promoBadge: string;
  readonly textPrimary: string;
}

export interface PartnerApiConfig {
  readonly defaultBffBasePath: string;
  readonly bffBaseUrlEnvKey: "VITE_PARTNER_A_API_URL" | "VITE_PARTNER_B_API_URL";
  readonly orduraIngestPath: string;
}

export interface PartnerLayoutConfig {
  readonly homeSectionsOrder: readonly ("promo_banner" | "categories" | "offers" | "restaurants")[];
  readonly restaurantCardVariant: "hero-large" | "compact-horizontal";
  readonly promoBannerTitleAr: string;
  readonly promoBannerSubtitleAr: string;
  readonly promoBannerCtaAr: string;
  readonly promoBannerCtaAction: "restaurants" | "offers";
  readonly secondaryBannerTitleAr: string;
  readonly secondaryBannerSubtitleAr: string;
}

export interface PartnerBrandConfig {
  readonly key: PartnerBrandKey;
  readonly sourceCode: "mock_partner_a" | "mock_partner_b";
  readonly nameAr: string;
  readonly nameEn: string;
  readonly shortNameAr: string;
  readonly taglineAr: string;
  readonly simulationDisclaimerAr: string;
  readonly monogram: string;
  readonly logoPath: string;
  readonly iconDir: "wassily" | "luqmah";
  readonly colors: PartnerColorTokens;
  readonly layout: PartnerLayoutConfig;
  readonly api: PartnerApiConfig;
  readonly payloadFormatLabelAr: string;
  readonly timezone: "Asia/Aden";
  readonly currency: "YER";
  readonly themeClass: "brand-partner-a" | "brand-partner-b";
  readonly capabilities: PartnerCapabilityProfile;
  readonly statusLabelsAr: Readonly<Record<string, string>>;
}

export const PARTNER_BRANDS: Readonly<Record<PartnerBrandKey, PartnerBrandConfig>> = {
  partner_a: PARTNER_A_CONFIG,
  partner_b: PARTNER_B_CONFIG,
};

export function is_partner_brand_key(value: string | undefined): value is PartnerBrandKey {
  return value === "partner_a" || value === "partner_b";
}

export function resolve_partner_api_base_url(
  brand: PartnerBrandKey,
  env: Readonly<Record<string, string | undefined>> = {},
): string {
  const cfg = PARTNER_BRANDS[brand];
  const partnerSpecific = env[cfg.api.bffBaseUrlEnvKey]?.trim();
  const sharedFallback = env.VITE_PARTNER_BFF_BASE_URL?.trim();
  const raw = partnerSpecific || sharedFallback || cfg.api.defaultBffBasePath;
  return raw.replace(/\/+$/, "");
}
