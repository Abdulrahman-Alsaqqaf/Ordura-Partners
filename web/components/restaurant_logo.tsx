import { resolve_restaurant_logo } from "../../shared/media_resolver";
import type { PartnerRestaurant } from "../../shared/models";

interface RestaurantLogoProps {
  readonly restaurant: Pick<PartnerRestaurant, "nameAr" | "logoImage">;
  readonly className: string;
}

/** The restaurant's own logo. Shows nothing for a restaurant whose logo we do not have. */
export function RestaurantLogo({ restaurant, className }: RestaurantLogoProps) {
  const logo = resolve_restaurant_logo(restaurant);
  if (!logo) return null;
  return (
    <img
      src={logo}
      // The name is always written beside it.
      alt=""
      data-testid="restaurant-logo"
      className={`shrink-0 border bg-white object-contain ${className}`}
      style={{ borderColor: "var(--p-border)" }}
    />
  );
}
