import type { PartnerCatalogItem, PartnerRestaurant } from "./models";

/**
 * Local illustrative food-photography resolver for Partner A (وصّلي) & Partner B (لقمة).
 *
 * Priority rule:
 * 1. Always return any non-empty image URL synced from ORDURA (`menu_item_display_metadata`) verbatim.
 * 2. When missing/null, fall back to a matching local `/images/*.jpg` illustrative food photo
 *    bundled in `public/images/` (ZERO external URLs, offline PWA-safe, NOT official brand logos).
 */

function normalize_ar(raw: string | null | undefined): string {
  return (raw ?? "")
    .trim()
    .toLowerCase()
    .replace(/[ـً-ٟ]/g, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه");
}

function clean_url(url: string | null | undefined): string | null {
  const trimmed = (url ?? "").trim();
  return trimmed.length > 0 ? trimmed : null;
}

const DEFAULT_FOOD_IMAGE = "/images/feast_cover.jpg";

export function resolve_restaurant_cover(
  restaurant: Pick<PartnerRestaurant, "nameAr" | "cuisineAr"> & {
    readonly coverImage?: string | null;
  },
): string {
  const explicit = clean_url(restaurant.coverImage);
  if (explicit) return explicit;

  const text = normalize_ar(`${restaurant.nameAr} ${restaurant.cuisineAr}`);
  if (text.includes("شوايه") || text.includes("مشوي") || text.includes("فحم")) {
    return "/images/arabic_grills.jpg";
  }
  if (text.includes("باستري") || text.includes("بيتزا") || text.includes("فطائر") || text.includes("معجنات")) {
    return "/images/artisan_pizza.jpg";
  }
  if (text.includes("حازم") || text.includes("شاورما") || text.includes("برجر")) {
    return "/images/gourmet_burger.jpg";
  }
  if (text.includes("داونتاون") || text.includes("عصائر") || text.includes("موهيتو") || text.includes("مشروبات")) {
    return "/images/fresh_juices.jpg";
  }
  if (text.includes("الشيباني") || text.includes("بروست")) {
    return "/images/crispy_chicken.jpg";
  }
  if (text.includes("المذاق") || text.includes("مضغوط") || text.includes("حنيذ")) {
    return "/images/yemeni_burmah.jpg";
  }
  if (text.includes("القلعه") || text.includes("زربيان") || text.includes("مندي") || text.includes("ارز")) {
    return "/images/yemeni_mandi.jpg";
  }
  if (text.includes("كافيه") || text.includes("قهوه") || text.includes("شاي")) {
    return "/images/adani_coffee.jpg";
  }
  if (text.includes("حلويات") || text.includes("بسبوسه") || text.includes("كنافه")) {
    return "/images/yemeni_sweets.jpg";
  }
  if (text.includes("شعبي") || text.includes("سلته") || text.includes("فطور")) {
    return "/images/yemeni_saltah.jpg";
  }
  return DEFAULT_FOOD_IMAGE;
}

export function resolve_restaurant_logo(
  restaurant: Pick<PartnerRestaurant, "nameAr" | "cuisineAr"> & {
    readonly logoImage?: string | null;
    readonly coverImage?: string | null;
  },
): string {
  const explicit = clean_url(restaurant.logoImage);
  if (explicit) return explicit;

  const text = normalize_ar(`${restaurant.nameAr} ${restaurant.cuisineAr}`);
  if (text.includes("داونتاون") || text.includes("عصائر") || text.includes("كافيه")) {
    return "/images/adani_coffee.jpg";
  }
  if (text.includes("باستري") || text.includes("بيتزا") || text.includes("الشيباني")) {
    return "/images/pasta_appetizers.jpg";
  }
  if (text.includes("شوايه") || text.includes("فحم")) {
    return "/images/yemeni_mandi.jpg";
  }
  if (text.includes("القلعه") || text.includes("زربيان")) {
    return "/images/yemeni_saltah.jpg";
  }
  if (text.includes("المذاق") || text.includes("حازم") || text.includes("شاورما")) {
    return "/images/crispy_chicken.jpg";
  }
  return resolve_restaurant_cover(restaurant);
}

export function resolve_item_image(
  item: Pick<PartnerCatalogItem, "nameAr" | "categoryAr"> & {
    readonly imageUrl?: string | null;
  },
): string {
  const explicit = clean_url(item.imageUrl);
  if (explicit) return explicit;

  const name = normalize_ar(item.nameAr);
  const category = normalize_ar(item.categoryAr);
  const text = `${name} ${category}`;

  // Order matters: match specific dish name cues before broader restaurant/bundle categories.
  if (text.includes("بيتزا") || text.includes("برجريتزا")) {
    return "/images/artisan_pizza.jpg";
  }
  if (text.includes("شاورما") || text.includes("برجر") || text.includes("تورتيلا") || text.includes("فاهيتا")) {
    return "/images/gourmet_burger.jpg";
  }
  if (text.includes("بروست") || text.includes("زنجر") || text.includes("سمك") || text.includes("تندر")) {
    return "/images/crispy_chicken.jpg";
  }
  if (text.includes("موهيتو") || text.includes("عصير") || text.includes("ايس تي") || text.includes("غازي") || text.includes("ماء") || text.includes("ليفت") || text.includes("مشروبات")) {
    return "/images/fresh_juices.jpg";
  }
  if (text.includes("قهوه") || text.includes("شاي") || text.includes("كافيه") || text.includes("لاتيه") || text.includes("موكا")) {
    return "/images/adani_coffee.jpg";
  }
  if (text.includes("شبس") || text.includes("بطاطس") || text.includes("ثوم") || text.includes("صوص") || text.includes("باستا") || text.includes("مقبلات")) {
    return "/images/pasta_appetizers.jpg";
  }
  if (text.includes("مضغوط") || text.includes("برمه") || text.includes("حنيذ")) {
    return "/images/yemeni_burmah.jpg";
  }
  if (text.includes("زربيان") || text.includes("مندي") || text.includes("رز") || text.includes("كبسه")) {
    return "/images/yemeni_mandi.jpg";
  }
  if (text.includes("شوايه") || text.includes("فحم") || text.includes("مشوي") || text.includes("تندوري") || text.includes("محمر") || text.includes("كباب")) {
    return "/images/arabic_grills.jpg";
  }
  if (text.includes("فته") || text.includes("سلته") || text.includes("فحسه") || text.includes("شعبي") || text.includes("فطور")) {
    return "/images/yemeni_saltah.jpg";
  }
  if (text.includes("بسبوسه") || text.includes("بقلاوه") || text.includes("كنافه") || text.includes("معصوب") || text.includes("عريكه") || text.includes("حلو")) {
    return "/images/yemeni_sweets.jpg";
  }
  return DEFAULT_FOOD_IMAGE;
}
