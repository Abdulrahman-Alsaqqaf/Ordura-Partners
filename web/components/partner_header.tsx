import {
  Activity,
  AlertTriangle,
  ArrowLeftRight,
  LogOut,
  ShoppingBag,
  Store,
  Truck,
  User,
} from "lucide-react";
import type { PartnerBrandConfig, PartnerBrandKey } from "../../shared/brands";
import type { PartnerCustomerDTO } from "../../shared/models";
import { format_yer_display } from "../../shared/pricing";
import type { PartnerClientMode } from "../api/partner_api_client";
import { OrduraBrandBadge } from "./ordura_brand_badge";
import { PartnerLogo } from "./partner_logo";

export type PartnerTabKey = "menu" | "orders" | "ops";

interface PartnerHeaderProps {
  readonly brand: PartnerBrandConfig;
  readonly clientMode: PartnerClientMode;
  readonly bffMode?: "live" | "demo";
  readonly storage?: "postgresql" | "memory";
  readonly customer?: PartnerCustomerDTO | null;
  readonly onOpenAuth?: () => void;
  readonly onLogout?: () => void;
  readonly activeTab: PartnerTabKey;
  readonly onSelectTab: (tab: PartnerTabKey) => void;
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
  onOpenAuth,
  onLogout,
  activeTab,
  onSelectTab,
  allowBrandSwitch,
  onSwitchBrand,
  cartItemCount,
  cartTotalMinor,
  orderCount,
  onOpenCart,
}: PartnerHeaderProps) {
  const otherBrand: PartnerBrandKey = brand.key === "partner_a" ? "partner_b" : "partner_a";
  const otherBrandLabel =
    brand.key === "partner_a" ? "سفرة عدن التجريبي (Partner B)" : "وصّلي التجريبي (Partner A)";

  return (
    <header className="sticky top-0 z-30 shadow-sm">
      {/* Permanent simulation disclaimer — never claims real commercial partner API */}
      <div
        role="note"
        aria-label="تنبيه تطبيق محاكاة"
        style={{
          backgroundColor: "var(--p-disclaimer-bg)",
          borderBottom: "1px solid var(--p-disclaimer-border)",
          color: "var(--p-disclaimer-text)",
        }}
        className="px-4 py-1.5 text-xs font-medium"
      >
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2">
          <span className="inline-flex flex-wrap items-center gap-1.5">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{brand.simulationDisclaimerAr}</span>
            <OrduraBrandBadge tone="light" compact />
          </span>
          <span className="rounded-full bg-white/75 px-2.5 py-0.5 text-[11px] font-semibold">
            {clientMode === "bff"
              ? bffMode === "live"
                ? storage === "postgresql"
                  ? "متصل بـ ORDURA · PostgreSQL مستقل"
                  : "متصل فعلياً بـ ORDURA عبر Partner BFF (توقيع خادمي)"
                : storage === "postgresql"
                  ? "Partner BFF · PostgreSQL مستقل (وضع Demo)"
                  : "متصل بـ Partner BFF (وضع Demo — غير مربوط بـ Backend حي)"
              : "وضع المحاكاة المحلي في المتصفح (Demo)"}
          </span>
        </div>
      </div>

      {/* Main brand header */}
      <div
        style={{
          backgroundColor: "var(--p-header-bg)",
          color: "var(--p-header-text)",
        }}
        className="px-4 py-3.5"
      >
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <PartnerLogo brandKey={brand.key} alt={`شعار ${brand.nameAr}`} />
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-lg font-bold tracking-tight">{brand.nameAr}</h1>
                <span
                  className="rounded-md px-2 py-0.5 text-[11px] font-semibold"
                  style={{
                    backgroundColor: "rgba(255,255,255,0.14)",
                    color: "var(--p-header-muted)",
                  }}
                >
                  {brand.sourceCode}
                </span>
              </div>
              <p className="text-xs" style={{ color: "var(--p-header-muted)" }}>
                {brand.taglineAr}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {customer ? (
              <div className="inline-flex items-center gap-1.5 rounded-lg border border-white/25 bg-white/10 px-3 py-1.5 text-xs font-semibold text-white">
                <User className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{customer.fullName}</span>
                {onLogout && (
                  <button
                    type="button"
                    onClick={onLogout}
                    aria-label="تسجيل الخروج"
                    className="mr-1 rounded p-0.5 hover:bg-white/20"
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
                  className="inline-flex items-center gap-1.5 rounded-lg border border-white/25 bg-white/10 px-3 py-2 text-xs font-semibold text-white transition hover:bg-white/20"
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
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/25 bg-white/10 px-3 py-2 text-xs font-semibold text-white transition hover:bg-white/20"
              >
                <ArrowLeftRight className="h-3.5 w-3.5" aria-hidden="true" />
                <span>التبديل إلى {otherBrandLabel}</span>
              </button>
            )}

            <button
              type="button"
              onClick={onOpenCart}
              aria-label="فتح سلة المشتريات"
              className="inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-bold shadow-sm transition"
              style={{
                backgroundColor: "var(--p-surface)",
                color: "var(--p-primary-ink)",
              }}
            >
              <ShoppingBag className="h-4 w-4" aria-hidden="true" />
              <span>السلة ({cartItemCount})</span>
              {cartTotalMinor > 0 && (
                <span className="tabular-nums font-extrabold">
                  · {format_yer_display(cartTotalMinor)}
                </span>
              )}
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <nav
          aria-label="أقسام تطبيق الشريك"
          className="mx-auto mt-3 flex max-w-6xl flex-wrap items-center gap-2 border-t border-white/15 pt-3"
        >
          <button
            type="button"
            onClick={() => onSelectTab("menu")}
            aria-current={activeTab === "menu" ? "page" : undefined}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              activeTab === "menu"
                ? "bg-white text-slate-900 shadow-sm"
                : "text-white/85 hover:bg-white/10"
            }`}
          >
            <Store className="h-3.5 w-3.5" aria-hidden="true" />
            <span>المطاعم والقائمة</span>
          </button>

          <button
            type="button"
            onClick={() => onSelectTab("orders")}
            aria-current={activeTab === "orders" ? "page" : undefined}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              activeTab === "orders"
                ? "bg-white text-slate-900 shadow-sm"
                : "text-white/85 hover:bg-white/10"
            }`}
          >
            <Truck className="h-3.5 w-3.5" aria-hidden="true" />
            <span>متابعة الطلبات ({orderCount})</span>
          </button>

          <button
            type="button"
            onClick={() => onSelectTab("ops")}
            aria-current={activeTab === "ops" ? "page" : undefined}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              activeTab === "ops"
                ? "bg-white text-slate-900 shadow-sm"
                : "text-white/85 hover:bg-white/10"
            }`}
          >
            <Activity className="h-3.5 w-3.5" aria-hidden="true" />
            <span>عمليات الشريك والمزامنة</span>
          </button>
        </nav>
      </div>
    </header>
  );
}
