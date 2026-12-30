import { Home, Search, ShoppingBag, Truck, User } from "lucide-react";

export type AppScreenKey =
  | "home"
  | "search"
  | "restaurants"
  | "restaurant"
  | "orders"
  | "profile"
  | "ops";

interface BottomNavProps {
  readonly activeScreen: AppScreenKey;
  readonly cartItemCount: number;
  readonly orderCount: number;
  readonly onNavigate: (screen: AppScreenKey) => void;
  readonly onOpenCart: () => void;
}

export function BottomNav({
  activeScreen,
  cartItemCount,
  orderCount,
  onNavigate,
  onOpenCart,
}: BottomNavProps) {
  const navBtn = (key: AppScreenKey, label: string, Icon: typeof Home, badge?: number) => {
    const isActive =
      activeScreen === key || (key === "home" && activeScreen === "restaurant");
    return (
      <button
        type="button"
        onClick={() => onNavigate(key)}
        aria-current={isActive ? "page" : undefined}
        className="partner-nav-item relative flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 text-xs font-bold"
        style={{ color: isActive ? "var(--p-action)" : "var(--p-text-secondary)" }}
      >
        <span className="partner-nav-icon grid h-7 w-12 place-items-center rounded-full">
          <Icon className="size-5" aria-hidden="true" />
        </span>
        <span>{label}</span>
        {badge !== undefined && badge > 0 && (
          <span
            className="absolute top-1 left-1/2 -translate-x-4 rounded-full px-1.5 py-0.5 text-[10px] font-extrabold text-white"
            style={{ backgroundColor: "var(--p-action)" }}
          >
            {badge}
          </span>
        )}
      </button>
    );
  };

  return (
    <nav
      aria-label="التنقل السفلي"
      className="fixed inset-x-0 bottom-0 z-30 flex items-center justify-around border-t bg-white/95 px-2 pt-1 pb-[env(safe-area-inset-bottom)] backdrop-blur-md md:hidden"
      style={{ borderColor: "var(--p-border)" }}
    >
      {navBtn("home", "الرئيسية", Home)}
      {navBtn("search", "البحث", Search)}
      <button
        type="button"
        onClick={onOpenCart}
        aria-label="فتح السلة"
        aria-describedby="cart-count"
        className="relative -mt-4 flex flex-col items-center gap-0.5 rounded-2xl px-4 py-2 text-[11px] font-bold text-white shadow-lg"
        style={{ backgroundColor: "var(--p-action)" }}
      >
        <ShoppingBag key={cartItemCount} className="partner-bump h-5 w-5" aria-hidden="true" />
        <span id="cart-count" aria-live="polite">السلة ({cartItemCount})</span>
      </button>
      {navBtn("orders", "طلباتي", Truck, orderCount)}
      {navBtn("profile", "حسابي", User)}
    </nav>
  );
}
