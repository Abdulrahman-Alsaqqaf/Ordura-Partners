import { Activity, AlertTriangle, LogOut, MapPin, Truck, User } from "lucide-react";
import type { PartnerBrandConfig } from "../../shared/brands";
import type { PartnerCustomerDTO } from "../../shared/models";

interface ProfileViewProps {
  readonly brand: PartnerBrandConfig;
  readonly customer: PartnerCustomerDTO | null;
  readonly selectedCity: string;
  readonly selectedArea: string;
  readonly orderCount: number;
  readonly storage?: "postgresql" | "memory";
  readonly onOpenAuth: () => void;
  readonly onLogout: () => void;
  readonly onOpenLocation: () => void;
  readonly onOpenOrders: () => void;
  readonly onOpenOps: () => void;
}

export function ProfileView({
  brand,
  customer,
  selectedCity,
  selectedArea,
  orderCount,
  storage,
  onOpenAuth,
  onLogout,
  onOpenLocation,
  onOpenOrders,
  onOpenOps,
}: ProfileViewProps) {
  return (
    <section className="mx-auto max-w-2xl space-y-4" aria-label="الملف الشخصي">
      <div className="partner-surface rounded-3xl p-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div
              className="flex h-14 w-14 items-center justify-center rounded-2xl text-white"
              style={{ backgroundColor: "var(--p-primary)" }}
            >
              <User className="h-7 w-7" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-base font-extrabold">
                {customer ? customer.fullName : "مرحباً بك في " + brand.nameAr}
              </h2>
              <p className="text-xs" style={{ color: "var(--p-text-secondary)" }}>
                {customer
                  ? `${customer.phone} · ${customer.deliveryAddress || "لم يُحدَّد عنوان بعد"}`
                  : "سجّل دخولك أو أنشئ حساباً لحفظ عناوينك وطلباتك داخل قاعدة البيانات المستقلة."}
              </p>
            </div>
          </div>

          {customer ? (
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-300 bg-rose-50 px-3.5 py-2 text-xs font-bold text-rose-800 hover:bg-rose-100"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              <span>تسجيل الخروج</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onOpenAuth}
              className="partner-btn-primary rounded-xl px-4 py-2 text-xs font-bold"
            >
              دخول / إنشاء حساب
            </button>
          )}
        </div>
      </div>

      <div className="partner-surface divide-y rounded-3xl" style={{ borderColor: "var(--p-border)" }}>
        <button
          type="button"
          onClick={onOpenLocation}
          className="flex w-full items-center justify-between px-5 py-4 text-right text-sm hover:bg-black/[0.02]"
        >
          <span className="inline-flex items-center gap-3 font-bold">
            <MapPin className="h-5 w-5" style={{ color: "var(--p-primary)" }} aria-hidden="true" />
            <span>المدينة والمنطقة</span>
          </span>
          <span className="text-xs font-semibold" style={{ color: "var(--p-text-secondary)" }}>
            {selectedCity} · {selectedArea}
          </span>
        </button>

        <button
          type="button"
          onClick={onOpenOrders}
          className="flex w-full items-center justify-between px-5 py-4 text-right text-sm hover:bg-black/[0.02]"
        >
          <span className="inline-flex items-center gap-3 font-bold">
            <Truck className="h-5 w-5" style={{ color: "var(--p-primary)" }} aria-hidden="true" />
            <span>طلباتي وتتبع التوصيل</span>
          </span>
          <span className="tabular-nums rounded-full px-2.5 py-0.5 text-xs font-bold" style={{ backgroundColor: "var(--p-primary-soft)", color: "var(--p-primary-ink)" }}>
            {orderCount}
          </span>
        </button>

        <button
          type="button"
          onClick={onOpenOps}
          className="flex w-full items-center justify-between px-5 py-4 text-right text-sm hover:bg-black/[0.02]"
        >
          <span className="inline-flex items-center gap-3 font-bold">
            <Activity className="h-5 w-5" style={{ color: "var(--p-primary)" }} aria-hidden="true" />
            <span>لوحة عمليات الشريك ومزامنة ORDURA</span>
          </span>
          <span className="text-xs" style={{ color: "var(--p-text-secondary)" }}>
            {storage === "postgresql" ? "PostgreSQL مستقل" : "Demo"}
          </span>
        </button>
      </div>

      <div
        className="flex items-start gap-2.5 rounded-2xl border p-4 text-xs"
        style={{
          backgroundColor: "var(--p-disclaimer-bg)",
          borderColor: "var(--p-disclaimer-border)",
          color: "var(--p-disclaimer-text)",
        }}
      >
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <p className="leading-relaxed">
          {brand.simulationDisclaimerAr} جميع بيانات العملاء والطلبات معزولة تماماً داخل قاعدة بيانات{" "}
          <strong>{brand.nameAr}</strong> ولا تشارك مع التطبيق الآخر.
        </p>
      </div>
    </section>
  );
}
