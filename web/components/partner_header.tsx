import {
  Activity,
  AlertTriangle,
  ArrowLeftRight,
  Home,
  LogOut,
  MapPin,
  Search,
  ShoppingBag,
  Truck,
  User,
} from "lucide-react";
import type { PartnerBrandConfig, PartnerBrandKey } from "../../shared/brands";
import type { PartnerCustomerDTO } from "../../shared/models";
import { format_yer_display } from "../../shared/pricing";
import type { PartnerClientMode } from "../api/partner_api_client";
import type { AppScreenKey } from "./bottom_nav";
import { OrduraBrandBadge } from "./ordura_brand_badge";
import { PartnerLogo } from "./partner_logo";

interface PartnerHeaderProps {
  readonly brand: PartnerBrandConfig;
  readonly clientMode: PartnerClientMode;
  readonly bffMode?: "live" | "demo";
  readonly storage?: "postgresql" | "memory";
  readonly customer?: PartnerCustomerDTO | null;
  readonly selectedCity: string;
  readonly selectedArea: string;
  readonly activeScreen: AppScreenKey;
  readonly onNavigate: (screen: AppScreenKey) => void;
  readonly onOpenLocation: () => void;
  readonly onOpenAuth?: () => void;
  readonly onLogout?: () => void;
  readonly allowBrandSwitch: boolean;
  readonly onSwitchBrand: (nextBrand: PartnerBrandKey) => void;
  readonly cartItemCount: number;
  readonly cartTotalMinor: number;
  readonly orderCount: number;
  readonly onOpenCart: () => void;
}

export function PartnerHeader({
  brand,
  clientMode,
  bffMode,
  storage,
  customer,
  selectedCity,
  selectedArea,
  activeScreen,
  onNavigate,
  onOpenLocation,
  onOpenAuth,
  onLogout,
  allowBrandSwitch,
  onSwitchBrand,
  cartItemCount,
  cartTotalMinor,
  orderCount,
  onOpenCart,
}: PartnerHeaderProps) {
  const otherBrand: PartnerBrandKey = brand.key === "partner_a" ? "partner_b" : "partner_a";
  const otherBrandLabel =
    brand.key === "partner_a" ? "سفرة عدن (Partner B)" : "وصّلي (Partner A)";

  const navBtn = (key: AppScreenKey, label: string, Icon: typeof Home) => {
    const active =
      activeScreen === key || (key === "home" && activeScreen === "restaurant");
    return (
      <button
        type="button"
        onClick={() => onNavigate(key)}
        aria-current={active ? "page" : undefined}
        className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition ${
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
      <div
        role="note"
        aria-label="تنبيه تطبيق تجريبي"
        style={{
          backgroundColor: "var(--p-disclaimer-bg)",
          borderBottom: "1px solid var(--p-disclaimer-border)",
          color: "var(--p-disclaimer-text)",
        }}
        className="px-3 py-1 text-[11px] font-medium"
      >
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2">
          <span className="inline-flex flex-wrap items-center gap-1.5">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{brand.simulationDisclaimerAr}</span>
            <OrduraBrandBadge tone="light" compact />
          </span>
          <span className="hidden rounded-full bg-white/80 px-2 py-0.5 text-[10px] font-bold sm:inline-block">
            {clientMode === "bff"
              ? bffMode === "live"
                ? storage === "postgresql"
                  ? "متصل بـ ORDURA · PostgreSQL مستقل"
                  : "متصل فعلياً بـ ORDURA عبر BFF"
                : storage === "postgresql"
                  ? "PostgreSQL مستقل (Demo)"
                  : "BFF Demo"
              : "Demo محلي في المتصفح"}
          </span>
        </div>
      </div>

      <div
        style={{
          backgroundColor: "var(--p-header-bg)",
          color: "var(--p-header-text)",
        }}
        className="px-4 py-3"
      >
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => onNavigate("home")}
            className="flex items-center gap-2.5 text-right"
          >
            <PartnerLogo brandKey={brand.key} alt={`شعار ${brand.nameAr}`} />
            <div>
              <div className="flex flex-wrap items-center gap-1.5">
                <h1 className="text-base font-black tracking-tight sm:text-lg">{brand.nameAr}</h1>
                <span className="rounded-md bg-white/15 px-1.5 py-0.5 text-[10px] font-semibold">
                  {brand.sourceCode}
                </span>
              </div>
              <p className="hidden text-[11px] sm:block" style={{ color: "var(--p-header-muted)" }}>
                {brand.taglineAr}
              </p>
            </div>
          </button>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onOpenLocation}
              className="hidden items-center gap-1 rounded-xl bg-white/15 px-2.5 py-1.5 text-xs font-bold text-white hover:bg-white/25 lg:inline-flex"
            >
              <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{selectedCity} · {selectedArea}</span>
            </button>

            {customer ? (
              <div className="inline-flex items-center gap-1.5 rounded-xl bg-white/15 px-2.5 py-1.5 text-xs font-bold text-white">
                <User className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{customer.fullName}</span>
                {onLogout && (
                  <button
                    type="button"
                    onClick={onLogout}
                    aria-label="تسجيل الخروج"
                    className="mr-0.5 rounded p-0.5 hover:bg-white/20"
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
                  className="inline-flex items-center gap-1.5 rounded-xl bg-white/15 px-2.5 py-1.5 text-xs font-bold text-white hover:bg-white/25"
                >
                  <User className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>حساب العميل</span>
                </button>
              )
            )}

            {allowBrandSwitch && (
              <button
                type="button"
                onClick={() => onSwitchBrand(otherBrand)}
                className="inline-flex items-center gap-1 rounded-xl border border-white/30 bg-white/10 px-2.5 py-1.5 text-xs font-bold text-white hover:bg-white/20"
              >
                <ArrowLeftRight className="h-3.5 w-3.5" aria-hidden="true" />
                <span>التبديل إلى {otherBrandLabel}</span>
              </button>
            )}

            <button
              type="button"
              onClick={onOpenCart}
              aria-label="فتح سلة المشتريات"
              className="hidden items-center gap-1.5 rounded-xl bg-white px-3 py-1.5 text-xs font-extrabold shadow-sm md:inline-flex"
              style={{ color: "var(--p-primary-ink)" }}
            >
              <ShoppingBag className="h-4 w-4" aria-hidden="true" />
              <span>السلة ({cartItemCount})</span>
              {cartTotalMinor > 0 && (
                <span className="tabular-nums">· {format_yer_display(cartTotalMinor)}</span>
              )}
            </button>
          </div>
        </div>

        <nav
          aria-label="أقسام تطبيق الشريك"
          className="mx-auto mt-2.5 hidden max-w-6xl flex-wrap items-center gap-1.5 border-t border-white/20 pt-2.5 md:flex"
        >
          {navBtn("home", "المطاعم والقائمة", Home)}
          {navBtn("search", "البحث", Search)}
          {navBtn("orders", `متابعة الطلبات (${orderCount})`, Truck)}
          {navBtn("profile", "حسابي", User)}
          {navBtn("ops", "عمليات الشريك والمزامنة", Activity)}
        </nav>
      </div>
    </header>
  );
}
