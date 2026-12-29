import type { PartnerRestaurant } from "./models";

export const SERVICE_CITY = "صنعاء";
export const ALL_SERVICE_DISTRICTS = "كل المناطق";
export const SERVICE_DISTRICTS = ["حي حدة", "الأصبحي", "التحرير", "السبعين", "سعوان", "شارع الزبيري", "جولة الرويشان", "شارع الخمسين"] as const;

export function is_service_city(city: string): boolean {
  const normalized = city.trim().toLowerCase();
  return normalized === SERVICE_CITY || normalized === "sanaa" ||
    normalized === "sana'a" || normalized === "sana’a";
}

export function normalize_service_district(district: string | null | undefined): string {
  const trimmed = (district ?? "").trim();
  if (!trimmed) return "";
  if (trimmed === "حي حدة" || trimmed.startsWith("حدة")) {
    return "حي حدة";
  }
  return trimmed;
}

export function matches_service_district(
  branchDistrict: string | null | undefined,
  selectedArea: string,
): boolean {
  if (selectedArea === ALL_SERVICE_DISTRICTS) {
    return true;
  }
  return normalize_service_district(branchDistrict) === normalize_service_district(selectedArea);
}

const QUICK_CATEGORY_ALIASES: Readonly<Record<string, readonly string[]>> = {
  "يمني ومندي": ["يمني ومندي", "الأرز", "الوجبات الرئيسية", "أطباق يمنية", "مندي", "زربيان"],
  "برجر ووجبات": ["برجر ووجبات", "البروست", "الشاورما", "الساندويش", "الوجبات السريعة", "برجر"],
  "بيتزا": ["بيتزا", "البيتزا", "فطائر وبيتزا"],
  "شعبي وفطور": ["شعبي وفطور", "الأطباق الشعبية", "فطور"],
  "مشويات": ["مشويات", "الدجاج المشوي", "الدجاج على الفحم", "شواية"],
  "كافيه وعصائر": ["كافيه وعصائر", "المشروبات", "العصائر", "القهوة"],
  "حلويات": ["حلويات", "الحلويات"],
};

export function matches_quick_category(selectedCategory: string, cuisineAr: string): boolean {
  if (selectedCategory === "الكل") {
    return true;
  }
  const normalized = cuisineAr.trim();
  if (normalized === selectedCategory) {
    return true;
  }
  const aliases = QUICK_CATEGORY_ALIASES[selectedCategory];
  return Boolean(aliases?.includes(normalized));
}

export function get_service_restaurants(restaurants: readonly PartnerRestaurant[]): PartnerRestaurant[] {
  return restaurants.flatMap((restaurant) => {
    const branches = restaurant.branches
      .filter((branch) => is_service_city(branch.cityAr))
      .map((branch) => ({ ...branch, cityAr: SERVICE_CITY }));
    const main = branches.find((branch) => branch.isActive);
    return main
      ? [{ ...restaurant, cityAr: SERVICE_CITY, areaAr: main.districtAr || undefined, branches }]
      : [];
  });
}
