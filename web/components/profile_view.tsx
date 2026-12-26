import { useState, type FormEvent } from "react";
import {
  Check,
  Download,
  Home,
  LogOut,
  MapPin,
  Plus,
  Trash2,
  Truck,
  User,
} from "lucide-react";
import type { PartnerBrandConfig } from "../../shared/brands";
import type { PartnerAddressDTO, PartnerCustomerDTO } from "../../shared/models";
import { YEMEN_CITIES_AND_AREAS } from "../../shared/seed_catalog";

interface ProfileViewProps {
  readonly brand: PartnerBrandConfig;
  readonly customer: PartnerCustomerDTO | null;
  readonly addresses: readonly PartnerAddressDTO[];
  readonly selectedCity: string;
  readonly selectedArea: string;
  readonly orderCount: number;
  readonly isOnline: boolean;
  readonly canInstall: boolean;
  readonly isInstalled: boolean;
  readonly onInstall: () => void;
  readonly onOpenAuth: () => void;
  readonly onLogout: () => void;
  readonly onUpdateProfile: (fullName: string) => Promise<void>;
  readonly onCreateAddress: (input: {
    readonly label: string;
    readonly city: string;
    readonly area: string;
    readonly streetAddress: string;
    readonly landmark: string;
    readonly isDefault: boolean;
  }) => Promise<void>;
  readonly onSetDefaultAddress: (addressId: string) => Promise<void>;
  readonly onDeleteAddress: (addressId: string) => Promise<void>;
  readonly onOpenLocation: () => void;
  readonly onOpenOrders: () => void;
}

export function ProfileView({
  brand,
  customer,
  addresses,
  selectedCity,
  selectedArea,
  orderCount,
  isOnline,
  canInstall,
  isInstalled,
  onInstall,
  onOpenAuth,
  onLogout,
  onUpdateProfile,
  onCreateAddress,
  onSetDefaultAddress,
  onDeleteAddress,
  onOpenLocation,
  onOpenOrders,
}: ProfileViewProps) {
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState(customer?.fullName ?? "");
  const [showAddAddress, setShowAddAddress] = useState(false);
  const [label, setLabel] = useState("المنزل");
  const [city, setCity] = useState(
    selectedCity !== "كل المدن" ? selectedCity : "عدن",
  );
  const [area, setArea] = useState("");
  const [streetAddress, setStreetAddress] = useState("");
  const [landmark, setLandmark] = useState("");
  const [isDefault, setIsDefault] = useState(true);
  const [busy, setBusy] = useState(false);

  const cityAreas =
    YEMEN_CITIES_AND_AREAS.find((c) => c.city === city)?.areas.filter((a) => a !== "كل المناطق") ?? [];

  const handleSaveName = async (e: FormEvent) => {
    e.preventDefault();
    if (!nameDraft.trim()) return;
    setBusy(true);
    try {
      await onUpdateProfile(nameDraft.trim());
      setEditingName(false);
    } finally {
      setBusy(false);
    }
  };

  const handleAddAddress = async (e: FormEvent) => {
    e.preventDefault();
    if (!streetAddress.trim()) return;
    setBusy(true);
    try {
      await onCreateAddress({
        label: label.trim() || "عنوان",
        city,
        area: area || cityAreas[0] || "",
        streetAddress: streetAddress.trim(),
        landmark: landmark.trim(),
        isDefault,
      });
      setStreetAddress("");
      setLandmark("");
      setShowAddAddress(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="mx-auto max-w-2xl space-y-4" aria-label="حسابي والعناوين">
      {/* Account Summary */}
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
                {customer ? customer.fullName : `حسابك في ${brand.nameAr}`}
              </h2>
              <p className="text-xs" style={{ color: "var(--p-text-secondary)" }}>
                {customer
                  ? customer.phone
                  : "سجّل دخولك لحفظ عناوين التوصيل ومتابعة جميع طلباتك بسهولة."}
              </p>
            </div>
          </div>

          {customer ? (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={!isOnline}
                onClick={() => {
                  setNameDraft(customer.fullName);
                  setEditingName((v) => !v);
                }}
                className="rounded-xl border px-3 py-2 text-xs font-bold hover:bg-black/5 disabled:opacity-50"
                style={{ borderColor: "var(--p-border)" }}
              >
                تعديل الاسم
              </button>
              <button
                type="button"
                onClick={onLogout}
                className="inline-flex items-center gap-1.5 rounded-xl border border-rose-300 bg-rose-50 px-3.5 py-2 text-xs font-bold text-rose-800 hover:bg-rose-100"
              >
                <LogOut className="h-4 w-4" aria-hidden="true" />
                <span>خروج</span>
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={onOpenAuth}
              className="partner-btn-primary rounded-xl px-4 py-2.5 text-xs font-bold"
            >
              دخول / إنشاء حساب
            </button>
          )}
        </div>

        {customer && editingName && (
          <form onSubmit={(e) => void handleSaveName(e)} className="mt-4 flex gap-2 border-t pt-4" style={{ borderColor: "var(--p-border)" }}>
            <input
              type="text"
              required
              minLength={2}
              value={nameDraft}
              onChange={(e) => setNameDraft(e.target.value)}
              className="flex-1 rounded-xl border px-3 py-2 text-xs outline-none"
              style={{ borderColor: "var(--p-border)" }}
            />
            <button type="submit" disabled={busy || !isOnline} className="partner-btn-primary rounded-xl px-4 py-2 text-xs font-bold">
              حفظ
            </button>
          </form>
        )}
      </div>

      {/* Saved Addresses (real PostgreSQL CRUD!) */}
      {customer && (
        <div className="partner-surface space-y-3 rounded-3xl p-5 shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <h3 className="inline-flex items-center gap-2 text-sm font-extrabold">
              <Home className="h-4 w-4" style={{ color: "var(--p-primary)" }} aria-hidden="true" />
              <span>عناوين التوصيل المحفوظة ({addresses.length})</span>
            </h3>
            <button
              type="button"
              disabled={!isOnline}
              onClick={() => setShowAddAddress((v) => !v)}
              className="partner-btn-primary inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-bold"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>إضافة عنوان</span>
            </button>
          </div>

          {showAddAddress && (
            <form
              onSubmit={(e) => void handleAddAddress(e)}
              className="space-y-2.5 rounded-2xl p-4 text-xs"
              style={{ backgroundColor: "var(--p-surface-subtle)" }}
            >
              <div className="grid gap-2 sm:grid-cols-2">
                <label className="space-y-1">
                  <span className="font-bold">اسم العنوان</span>
                  <input
                    type="text"
                    required
                    value={label}
                    onChange={(e) => setLabel(e.target.value)}
                    placeholder="المنزل / العمل"
                    className="w-full rounded-xl border bg-white px-3 py-2 outline-none"
                    style={{ borderColor: "var(--p-border)" }}
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-bold">المدينة</span>
                  <select
                    value={city}
                    onChange={(e) => {
                      setCity(e.target.value);
                      setArea("");
                    }}
                    className="w-full rounded-xl border bg-white px-3 py-2 outline-none"
                    style={{ borderColor: "var(--p-border)" }}
                  >
                    {YEMEN_CITIES_AND_AREAS.map((c) => (
                      <option key={c.city} value={c.city}>
                        {c.city}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="grid gap-2 sm:grid-cols-2">
                <label className="space-y-1">
                  <span className="font-bold">المنطقة</span>
                  <select
                    value={area || cityAreas[0] || ""}
                    onChange={(e) => setArea(e.target.value)}
                    className="w-full rounded-xl border bg-white px-3 py-2 outline-none"
                    style={{ borderColor: "var(--p-border)" }}
                  >
                    {cityAreas.map((a) => (
                      <option key={a} value={a}>
                        {a}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="font-bold">الشارع / رقم المبنى</span>
                  <input
                    type="text"
                    required
                    minLength={2}
                    value={streetAddress}
                    onChange={(e) => setStreetAddress(e.target.value)}
                    placeholder="مثال: شارع الملكة أروى — عمارة 12"
                    className="w-full rounded-xl border bg-white px-3 py-2 outline-none"
                    style={{ borderColor: "var(--p-border)" }}
                  />
                </label>
              </div>

              <label className="block space-y-1">
                <span className="font-bold">علامة مميزة (اختياري)</span>
                <input
                  type="text"
                  value={landmark}
                  onChange={(e) => setLandmark(e.target.value)}
                  placeholder="مثال: بجوار مسجد النور"
                  className="w-full rounded-xl border bg-white px-3 py-2 outline-none"
                  style={{ borderColor: "var(--p-border)" }}
                />
              </label>

              <label className="flex cursor-pointer items-center gap-2 font-semibold">
                <input
                  type="checkbox"
                  checked={isDefault}
                  onChange={(e) => setIsDefault(e.target.checked)}
                />
                <span>تعيين كعنوان افتراضي</span>
              </label>

              <div className="flex gap-2">
                <button type="submit" disabled={busy || !isOnline} className="partner-btn-primary rounded-xl px-4 py-2 font-bold">
                  حفظ العنوان
                </button>
                <button
                  type="button"
                  onClick={() => setShowAddAddress(false)}
                  className="rounded-xl border bg-white px-4 py-2 font-bold"
                  style={{ borderColor: "var(--p-border)" }}
                >
                  إلغاء
                </button>
              </div>
            </form>
          )}

          {addresses.length === 0 ? (
            <p className="text-xs" style={{ color: "var(--p-text-secondary)" }}>
              لم تضف عناوين محفوظة بعد. أضف عنوانك الأول لتسريع إتمام الطلب.
            </p>
          ) : (
            <ul className="space-y-2">
              {addresses.map((addr) => (
                <li
                  key={addr.addressId}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border p-3 text-xs"
                  style={{
                    borderColor: addr.isDefault ? "var(--p-primary)" : "var(--p-border)",
                    backgroundColor: addr.isDefault ? "var(--p-primary-soft)" : "var(--p-surface)",
                  }}
                >
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span className="font-extrabold">{addr.label}</span>
                      {addr.isDefault && (
                        <span
                          className="rounded-full px-2 py-0.5 text-[10px] font-bold text-white"
                          style={{ backgroundColor: "var(--p-primary)" }}
                        >
                          افتراضي
                        </span>
                      )}
                    </div>
                    <p style={{ color: "var(--p-text-secondary)" }}>
                      {addr.city}
                      {addr.area ? ` — ${addr.area}` : ""} — {addr.streetAddress}
                      {addr.landmark ? ` (${addr.landmark})` : ""}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {!addr.isDefault && (
                      <button
                        type="button"
                        disabled={!isOnline}
                        onClick={() => void onSetDefaultAddress(addr.addressId)}
                        className="inline-flex items-center gap-1 rounded-lg border bg-white px-2.5 py-1 text-[11px] font-bold"
                        style={{ borderColor: "var(--p-border)" }}
                      >
                        <Check className="h-3 w-3" aria-hidden="true" />
                        <span>افتراضي</span>
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={!isOnline}
                      aria-label={`حذف عنوان ${addr.label}`}
                      onClick={() => void onDeleteAddress(addr.addressId)}
                      className="rounded-lg border border-rose-200 bg-rose-50 p-1.5 text-rose-700 hover:bg-rose-100"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Quick Actions */}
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
          <span
            className="tabular-nums rounded-full px-2.5 py-0.5 text-xs font-bold"
            style={{ backgroundColor: "var(--p-primary-soft)", color: "var(--p-primary-ink)" }}
          >
            {orderCount}
          </span>
        </button>

        <button
          type="button"
          onClick={onInstall}
          disabled={isInstalled && !canInstall}
          className="flex w-full items-center justify-between px-5 py-4 text-right text-sm hover:bg-black/[0.02] disabled:opacity-60"
        >
          <span className="inline-flex items-center gap-3 font-bold">
            <Download className="h-5 w-5" style={{ color: "var(--p-primary)" }} aria-hidden="true" />
            <span>{isInstalled ? `تطبيق ${brand.nameAr} مثبّت على جهازك` : `تثبيت تطبيق ${brand.nameAr}`}</span>
          </span>
          <span className="text-xs font-semibold" style={{ color: "var(--p-primary)" }}>
            {isInstalled ? "جاهز" : "إضافة للشاشة الرئيسية"}
          </span>
        </button>
      </div>
    </section>
  );
}
