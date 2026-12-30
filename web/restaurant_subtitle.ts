import type { PartnerRestaurant } from "../shared/models";

/**
 * The line under a restaurant's name. Imported demo catalogs carry an internal note as their
 * description ("كتالوج تجريبي ..."), so customers see the cuisine and the area instead.
 */
export function restaurant_subtitle(
  restaurant: Pick<PartnerRestaurant, "descriptionAr" | "cuisineAr" | "cityAr" | "areaAr">,
): string {
  const description = restaurant.descriptionAr?.trim();
  if (description && !description.startsWith("كتالوج تجريبي")) return description;
  const place = [restaurant.areaAr, restaurant.cityAr].filter(Boolean).join("، ");
  return place ? `${restaurant.cuisineAr} في ${place}` : restaurant.cuisineAr;
}
