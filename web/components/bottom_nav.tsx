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
        className="relative flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px] font-bold transition"
        style={{ color: isActive ? "var(--p-primary)" : "var(--p-text-secondary)" }}
      >
        <Icon className="h-5 w-5" aria-hidden="true" />
        <span>{label}</span>
        {badge !== undefined && badge > 0 && (
          <span
            className="absolute top-1 left-1/2 -translate-x-4 rounded-full px-1.5 py-0.2 text-[10px] font-extrabold text-white"
            style={{ backgroundColor: "var(--p-primary)" }}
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
      className="fixed inset-x-0 bottom-0 z-30 flex items-center justify-around border-t bg-white/95 px-2 pb-[env(safe-area-inset-bottom)] backdrop-blur-md md:hidden"
      style={{ borderColor: "var(--p-border)" }}
    >
      {navBtn("home", "الرئيسية", Home)}
      {navBtn("search", "البحث", Search)}
      <button
        type="button"
        onClick={onOpenCart}
        aria-label="فتح السلة"
        className="relative -mt-4 flex flex-col items-center gap-0.5 rounded-2xl px-4 py-2 text-[11px] font-bold text-white shadow-lg"
        style={{ backgroundColor: "var(--p-primary)" }}
      >
        <ShoppingBag className="h-5 w-5" aria-hidden="true" />
        <span>السلة ({cartItemCount})</span>
      </button>
      {navBtn("orders", "طلباتي", Truck, orderCount)}
      {navBtn("profile", "حسابي", User)}
    </nav>
  );
}
