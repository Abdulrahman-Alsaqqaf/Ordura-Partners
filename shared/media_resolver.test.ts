import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  resolve_item_image,
  resolve_restaurant_cover,
  resolve_restaurant_logo,
} from "./media_resolver";
import { sanaa_demo_catalog } from "./sanaa_demo_catalog";

describe("Partner media_resolver", () => {
  it("prioritizes explicit ORDURA-synced image URLs verbatim", () => {
    expect(
      resolve_restaurant_cover({
        coverImage: "https://cdn.example.com/custom-cover.webp",
        nameAr: "مطعم القلعة",
        cuisineAr: "يمني ومندي",
      }),
    ).toBe("https://cdn.example.com/custom-cover.webp");
    expect(
      resolve_restaurant_logo({
        logoImage: "/custom/logo.png",
        coverImage: null,
        nameAr: "داونتاون",
        cuisineAr: "كافيه وعصائر",
      }),
    ).toBe("/custom/logo.png");
    expect(
      resolve_item_image({
        imageUrl: "https://cdn.example.com/dish.jpg",
        nameAr: "بروست دجاج",
        categoryAr: "البروست",
      }),
    ).toBe("https://cdn.example.com/dish.jpg");
  });

  it("assigns distinct existing local photos to all 7 Sanaa restaurants and matching photos to all 43 items", () => {
    const publicDir = resolve(process.cwd(), "public");
    const covers = new Set<string>();
    let totalItems = 0;

    for (const rest of sanaa_demo_catalog) {
      const cover = resolve_restaurant_cover({
        coverImage: null,
        nameAr: rest.name,
        cuisineAr: rest.cuisine,
      });
      const logo = resolve_restaurant_logo({
        logoImage: null,
        coverImage: null,
        nameAr: rest.name,
        cuisineAr: rest.cuisine,
      });
      covers.add(cover);
      expect(cover).not.toBe("/images/feast_cover.jpg");
      expect(existsSync(resolve(publicDir, cover.slice(1)))).toBe(true);
      expect(existsSync(resolve(publicDir, logo.slice(1)))).toBe(true);

      for (const item of rest.items) {
        totalItems += 1;
        const img = resolve_item_image({
          imageUrl: null,
          nameAr: item.name,
          categoryAr: item.category,
        });
        expect(img, `item ${rest.slug}/${item.sku} should map to a specific food photo`).not.toBe(
          "/images/feast_cover.jpg",
        );
        expect(existsSync(resolve(publicDir, img.slice(1))), `missing asset ${img}`).toBe(true);
      }
    }

    expect(sanaa_demo_catalog).toHaveLength(7);
    expect(covers.size).toBe(7);
    expect(totalItems).toBe(43);
  });
});

test("menus show customers no simulation wording", () => {
  for (const item of sanaa_demo_catalog.flatMap((restaurant) => restaurant.items)) {
    expect(`${item.sku} ${item.name} ${item.category}`).not.toMatch(/DEMO|تجريبي/);
  }
});
