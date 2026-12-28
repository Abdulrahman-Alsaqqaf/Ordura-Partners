import type { PartnerRestaurant } from "./models";

export const SERVICE_CITY = "صنعاء";
export const ALL_SERVICE_DISTRICTS = "كل المناطق";
export const SERVICE_DISTRICTS = ["حي حدة", "الأصبحي", "التحرير", "السبعين", "سعوان", "شارع الزبيري", "جولة الرويشان", "شارع الخمسين"] as const;

export function is_service_city(city: string): boolean {
  const normalized = city.trim().toLowerCase();
  return normalized === SERVICE_CITY || normalized === "sanaa" ||
    normalized === "sana'a" || normalized === "sana’a";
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
