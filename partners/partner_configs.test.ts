import { describe, expect, it } from "vitest";
import { PARTNER_BRANDS, resolve_partner_api_base_url } from "../shared/brands";
import { create_seed_catalog, create_seed_restaurants } from "../shared/seed_catalog";

describe("Per-Partner Isolated Brand Configurations & Shared Yemeni Catalog", () => {
  it("separates Partner A and Partner B logos, colors, layouts, names, source codes, and API URL keys", () => {
    const a = PARTNER_BRANDS.partner_a;
    const b = PARTNER_BRANDS.partner_b;

    expect(a.nameAr).not.toBe(b.nameAr);
    expect(a.nameEn).not.toBe(b.nameEn);
    expect(a.sourceCode).toBe("mock_partner_a");
    expect(b.sourceCode).toBe("mock_partner_b");
    expect(a.logoPath).toBe("partners/partner_a/logo.svg");
    expect(b.logoPath).toBe("partners/partner_b/logo.svg");
    expect(a.logoPath).not.toBe(b.logoPath);
    expect(a.colors.primary).toBe("#ea580c");
    expect(b.colors.primary).toBe("#059669");
    expect(a.colors.primary).not.toBe(b.colors.primary);
    expect(a.colors.headerBg).not.toBe(b.colors.headerBg);
    expect(a.layout.restaurantCardVariant).toBe("hero-large");
    expect(b.layout.restaurantCardVariant).toBe("compact-horizontal");
    expect(a.layout.homeSectionsOrder).not.toEqual(b.layout.homeSectionsOrder);
    expect(a.api.bffBaseUrlEnvKey).toBe("VITE_PARTNER_A_API_URL");
    expect(b.api.bffBaseUrlEnvKey).toBe("VITE_PARTNER_B_API_URL");
    expect(a.api.orduraIngestPath).toBe("/api/v1/ingest/mock_partner_a");
    expect(b.api.orduraIngestPath).toBe("/api/v1/ingest/mock_partner_b");
  });

  it("provides 8 identical Yemeni demo restaurants and 82 items with strictly local image paths", () => {
    const restsA = create_seed_restaurants("partner_a");
    const restsB = create_seed_restaurants("partner_b");
    const catA = create_seed_catalog("partner_a");
    const catB = create_seed_catalog("partner_b");

    expect(restsA).toHaveLength(8);
    expect(restsB).toHaveLength(8);
    expect(restsA.map((r) => r.nameAr)).toEqual(restsB.map((r) => r.nameAr));
    expect(restsA.every((r) => r.isDemoUnofficial === true)).toBe(true);

    const totalItemsA = Object.values(catA).reduce((sum, items) => sum + items.length, 0);
    const totalItemsB = Object.values(catB).reduce((sum, items) => sum + items.length, 0);
    expect(totalItemsA).toBe(82);
    expect(totalItemsB).toBe(82);

    for (const r of restsA) {
      expect(r.coverImage?.startsWith("/images/")).toBe(true);
      expect(r.logoImage?.startsWith("/images/")).toBe(true);
      for (const item of catA[r.tenantId] ?? []) {
        expect(item.imageUrl?.startsWith("/images/")).toBe(true);
        expect(item.imageUrl?.startsWith("http")).toBe(false);
      }
    }
  });

  it("resolves independent per-partner API URLs with clean fallback to shared BFF URL", () => {
    const env = {
      VITE_PARTNER_A_API_URL: "https://partner-a-api.example/",
      VITE_PARTNER_B_API_URL: "https://partner-b-api.example///",
      VITE_PARTNER_BFF_BASE_URL: "https://shared-bff.example",
    };
    expect(resolve_partner_api_base_url("partner_a", env)).toBe("https://partner-a-api.example");
    expect(resolve_partner_api_base_url("partner_b", env)).toBe("https://partner-b-api.example");

    const sharedOnly = { VITE_PARTNER_BFF_BASE_URL: "https://shared-bff.example/" };
    expect(resolve_partner_api_base_url("partner_a", sharedOnly)).toBe("https://shared-bff.example");
    expect(resolve_partner_api_base_url("partner_b", sharedOnly)).toBe("https://shared-bff.example");

    expect(resolve_partner_api_base_url("partner_a", {})).toBe("/api/sim");
    expect(resolve_partner_api_base_url("partner_b", {})).toBe("/api/sim");
  });
});
