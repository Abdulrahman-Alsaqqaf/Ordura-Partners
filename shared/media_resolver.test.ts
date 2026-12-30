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
        nameAr: "داونتاون",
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

  it("gives each of the 43 Sanaa dishes a photo of its own", () => {
    const photos = sanaa_demo_catalog.flatMap((rest) =>
      rest.items.map((item) =>
        resolve_item_image({ imageUrl: null, nameAr: item.name, categoryAr: item.category }),
      ),
    );
    expect(photos).toHaveLength(43);
    expect(new Set(photos).size).toBe(43);
    for (const photo of photos) {
      expect(photo).toMatch(/^\/media\//);
      expect(existsSync(resolve(process.cwd(), "public", photo.slice(1))), `missing ${photo}`).toBe(true);
    }
  });

  it("gives each Sanaa restaurant its own cover and logo, and invents no logo", () => {
    const covers = new Set<string>();
    const withoutLogo: string[] = [];
    for (const rest of sanaa_demo_catalog) {
      const cover = resolve_restaurant_cover({ nameAr: rest.name, cuisineAr: rest.cuisine });
      covers.add(cover);
      expect(existsSync(resolve(process.cwd(), "public", cover.slice(1))), `missing ${cover}`).toBe(true);
      const logo = resolve_restaurant_logo({ nameAr: rest.name });
      if (logo === null) withoutLogo.push(rest.name);
      else expect(existsSync(resolve(process.cwd(), "public", logo.slice(1))), `missing ${logo}`).toBe(true);
    }
    expect(covers.size).toBe(7);
    expect(withoutLogo).toEqual(["داونتاون"]);
  });

  it("prefers the restaurant's own pictures to a stored generic placeholder", () => {
    expect(
      resolve_restaurant_cover({ coverImage: "/images/feast_cover.jpg", nameAr: "مطعم القلعة", cuisineAr: "" }),
    ).toBe("/media/sanaa-castle/cover.webp");
    expect(resolve_restaurant_logo({ logoImage: "/images/yemeni_mandi.jpg", nameAr: "مطعم غير معروف" })).toBeNull();
  });
});

test("menus show customers no simulation wording", () => {
  for (const item of sanaa_demo_catalog.flatMap((restaurant) => restaurant.items)) {
    expect(`${item.sku} ${item.name} ${item.category}`).not.toMatch(/DEMO|تجريبي/);
  }
});
