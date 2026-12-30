import { describe, expect, it } from "vitest";
import { restaurant_subtitle } from "./restaurant_subtitle";

describe("restaurant_subtitle", () => {
  const base = { cuisineAr: "شاورما", cityAr: "صنعاء", areaAr: "حدة" };

  it("replaces the internal catalog note with the cuisine and place", () => {
    expect(restaurant_subtitle({ ...base, descriptionAr: "كتالوج تجريبي لمطعم من صنعاء" })).toBe(
      "شاورما في حدة، صنعاء",
    );
    expect(restaurant_subtitle({ cuisineAr: "شاورما", descriptionAr: "كتالوج تجريبي" })).toBe("شاورما");
  });

  it("keeps a real description", () => {
    expect(restaurant_subtitle({ ...base, descriptionAr: "مشويات على الفحم" })).toBe("مشويات على الفحم");
  });
});
