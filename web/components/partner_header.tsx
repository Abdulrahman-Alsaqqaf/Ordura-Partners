import {
  Download,
  Home,
  LogOut,
  MapPin,
  Search,
  ShoppingBag,
  Truck,
  User,
  WifiOff,
} from "lucide-react";
import type { PartnerBrandConfig } from "../../shared/brands";
import type { PartnerCustomerDTO } from "../../shared/models";
import { format_yer_display } from "../../shared/pricing";
import type { AppScreenKey } from "./bottom_nav";
import { PartnerLogo } from "./partner_logo";

interface PartnerHeaderProps {
  readonly brand: PartnerBrandConfig;
  readonly isOnline: boolean;
  readonly canInstall?: boolean;
  readonly onInstall?: () => void;
  readonly customer?: PartnerCustomerDTO | null;
  readonly selectedCity: string;
  readonly selectedArea: string;
  readonly activeScreen: AppScreenKey;
  readonly onNavigate: (screen: AppScreenKey) => void;
  readonly onOpenLocation: () => void;
  readonly onOpenAuth?: () => void;
  readonly onLogout?: () => void;
  readonly cartItemCount: number;
  readonly cartTotalMinor: number;
  readonly orderCount: number;
  readonly onOpenCart: () => void;
}

export function PartnerHeader({
  brand,
  isOnline,
  canInstall,
  onInstall,
  customer,
  selectedCity,
  selectedArea,
  activeScreen,
  onNavigate,
  onOpenLocation,
  onOpenAuth,
  onLogout,
  cartItemCount,
  cartTotalMinor,
  orderCount,
  onOpenCart,
}: PartnerHeaderProps) {
  const navBtn = (key: AppScreenKey, label: string, Icon: typeof Home) => {
    const active =
      activeScreen === key || (key === "home" && activeScreen === "restaurant");
    return (
      <button
        type="button"
        onClick={() => onNavigate(key)}
        aria-current={active ? "page" : undefined}
        className={`inline-flex min-h-11 items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition ${
          active ? "bg-white text-slate-900 shadow-xs" : "text-white/90 hover:bg-white/15"
        }`}
      >
        <Icon className="h-3.5 w-3.5" aria-hidden="true" />
        <span>{label}</span>
      </button>
    );
  };

  return (
    <header className="sticky top-0 z-30 shadow-sm">
      {!isOnline && (
        <div
          role="status"
          className="flex items-center justify-center gap-2 bg-slate-900 px-3 py-1.5 text-xs font-bold text-white"
        >
          <WifiOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>أنت غير متصل بالإنترنت — تتصفح القوائم المحفوظة مؤقتاً ولا يمكن تأكيد طلبات جديدة الآن.</span>
        </div>
      )}

      <div
        style={{
          backgroundColor: "var(--p-header-bg)",
          color: "var(--p-header-text)",
        }}
        className="px-4 py-3"
      >
        <div className="mx-auto flex max-w-[70rem] flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => onNavigate("home")}
            className="flex items-center gap-2.5 text-right"
          >
            <PartnerLogo brandKey={brand.key} alt={`شعار ${brand.nameAr}`} />
            <div>
              <h1 className="text-lg font-black tracking-tight">{brand.nameAr}</h1>
              <p className="hidden text-[11px] sm:block lg:hidden xl:block" style={{ color: "var(--p-header-muted)" }}>
                {brand.taglineAr}
              </p>
            </div>
          </button>

          <nav
            aria-label="أقسام التطبيق"
            className="order-last hidden w-full items-center gap-1 border-t border-white/20 pt-2.5 md:flex lg:order-none lg:w-auto lg:border-0 lg:pt-0"
          >
            {navBtn("home", "المطاعم", Home)}
            {navBtn("search", "البحث", Search)}
            {navBtn("orders", orderCount > 0 ? `طلباتي (${orderCount})` : "طلباتي", Truck)}
            {navBtn("profile", "حسابي والعناوين", User)}
          </nav>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onOpenLocation}
              className="hidden items-center gap-1 min-h-11 rounded-xl bg-black/15 px-2.5 py-1.5 text-xs font-bold text-white hover:bg-black/25 lg:inline-flex"
            >
              <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{selectedCity} · {selectedArea}</span>
            </button>

            {canInstall && onInstall && (
              <button
                type="button"
                onClick={onInstall}
                aria-label="تثبيت التطبيق"
                title="تثبيت التطبيق"
                className="inline-flex min-h-11 min-w-11 justify-center items-center gap-1 rounded-xl border border-white/35 bg-white/15 px-2.5 py-1.5 text-xs font-bold text-white hover:bg-black/25"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">تثبيت التطبيق</span>
              </button>
            )}

            {customer ? (
              <div className="inline-flex items-center gap-1.5 min-h-11 rounded-xl bg-black/15 px-2.5 py-1.5 text-xs font-bold text-white">
                <User className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="max-w-20 truncate sm:max-w-44" title={customer.fullName}>{customer.fullName}</span>
                {onLogout && (
                  <button
                    type="button"
                    onClick={onLogout}
                    aria-label="تسجيل الخروج"
                    className="grid size-10 place-items-center rounded-lg hover:bg-white/20"
                  >
                    <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
            ) : (
              onOpenAuth && (
                <button
                  type="button"
                  onClick={onOpenAuth}
                  className="inline-flex items-center gap-1.5 min-h-11 rounded-xl bg-black/15 px-2.5 py-1.5 text-xs font-bold text-white hover:bg-black/25"
                >
                  <User className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>تسجيل الدخول</span>
                </button>
              )
            )}

            <button
              type="button"
              onClick={onOpenCart}
              aria-label="فتح سلة المشتريات"
              className="hidden min-h-11 items-center gap-1.5 rounded-xl bg-white px-3 py-1.5 text-xs font-extrabold shadow-sm md:inline-flex"
              style={{ color: "var(--p-primary-ink)" }}
            >
              <ShoppingBag className="h-4 w-4" aria-hidden="true" />
              <span key={cartItemCount} className="partner-bump">السلة ({cartItemCount})</span>
              {cartTotalMinor > 0 && (
                <span className="tabular-nums">· {format_yer_display(cartTotalMinor)}</span>
              )}
            </button>
          </div>
        </div>
      </div>
    </header>
  );
}
