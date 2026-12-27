import { describe, expect, it } from "vitest";
import { PARTNER_BRANDS, resolve_partner_api_base_url } from "../shared/brands";
import { create_seed_catalog, create_seed_restaurants } from "../shared/seed_catalog";

describe("Wassily (Partner A) & Luqmah (Partner B) Production Brand Configurations & Catalog", () => {
  it("separates Wassily and Luqmah names, icons, colors, layouts, source codes, and API URL keys", () => {
    const a = PARTNER_BRANDS.partner_a;
    const b = PARTNER_BRANDS.partner_b;

    expect(a.nameAr).toBe("وصّلي");
    expect(a.nameEn).toBe("Wassily");
    expect(b.nameAr).toBe("لقمة");
    expect(b.nameEn).toBe("Luqmah");
    expect(a.iconDir).toBe("wassily");
    expect(b.iconDir).toBe("luqmah");
    expect(a.sourceCode).toBe("mock_partner_a");
    expect(b.sourceCode).toBe("mock_partner_b");
    expect(a.colors.primary).toBe("#ea580c");
    expect(b.colors.primary).toBe("#059669");
    expect(a.layout.restaurantCardVariant).toBe("hero-large");
    expect(b.layout.restaurantCardVariant).toBe("compact-horizontal");
    expect(a.layout.homeSectionsOrder).not.toEqual(b.layout.homeSectionsOrder);
    expect(a.api.bffBaseUrlEnvKey).toBe("VITE_PARTNER_A_API_URL");
    expect(b.api.bffBaseUrlEnvKey).toBe("VITE_PARTNER_B_API_URL");
  });

  it("provides 8 original Yemeni virtual restaurants and 82 identical items with strictly local image paths and zero demo flags", () => {
    const restsA = create_seed_restaurants("partner_a");
    const restsB = create_seed_restaurants("partner_b");
    const catA = create_seed_catalog("partner_a");
    const catB = create_seed_catalog("partner_b");

    expect(restsA).toHaveLength(8);
    expect(restsB).toHaveLength(8);
    expect(restsA.map((r) => r.nameAr)).toEqual(restsB.map((r) => r.nameAr));
    expect(restsA.every((r) => r.isDemoUnofficial === false)).toBe(true);
    expect(restsA.every((r) => !r.nameAr.includes("تجريبي"))).toBe(true);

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

  it("resolves independent per-partner API URLs with clean fallback", () => {
    const env = {
      VITE_PARTNER_A_API_URL: "https://wassily-api.example/",
      VITE_PARTNER_B_API_URL: "https://luqmah-api.example///",
      VITE_PARTNER_BFF_BASE_URL: "https://shared-bff.example",
    };
    expect(resolve_partner_api_base_url("partner_a", env)).toBe("https://wassily-api.example");
    expect(resolve_partner_api_base_url("partner_b", env)).toBe("https://luqmah-api.example");
    expect(resolve_partner_api_base_url("partner_a", {})).toBe("/api/sim");
    expect(resolve_partner_api_base_url("partner_b", {})).toBe("/api/sim");
  });
});
