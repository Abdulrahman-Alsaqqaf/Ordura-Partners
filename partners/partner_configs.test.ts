import { describe, expect, it } from "vitest";
import { PARTNER_BRANDS, resolve_partner_api_base_url } from "../shared/brands";

describe("Per-Partner Isolated Brand Configurations", () => {
  it("separates Partner A and Partner B logos, colors, names, source codes, and API URL keys", () => {
    const a = PARTNER_BRANDS.partner_a;
    const b = PARTNER_BRANDS.partner_b;

    expect(a.nameAr).not.toBe(b.nameAr);
    expect(a.nameEn).not.toBe(b.nameEn);
    expect(a.sourceCode).toBe("mock_partner_a");
    expect(b.sourceCode).toBe("mock_partner_b");
    expect(a.logoPath).toBe("partners/partner_a/logo.svg");
    expect(b.logoPath).toBe("partners/partner_b/logo.svg");
    expect(a.logoPath).not.toBe(b.logoPath);
    expect(a.colors.primary).not.toBe(b.colors.primary);
    expect(a.colors.headerBg).not.toBe(b.colors.headerBg);
    expect(a.api.bffBaseUrlEnvKey).toBe("VITE_PARTNER_A_API_URL");
    expect(b.api.bffBaseUrlEnvKey).toBe("VITE_PARTNER_B_API_URL");
    expect(a.api.orduraIngestPath).toBe("/api/v1/ingest/mock_partner_a");
    expect(b.api.orduraIngestPath).toBe("/api/v1/ingest/mock_partner_b");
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
