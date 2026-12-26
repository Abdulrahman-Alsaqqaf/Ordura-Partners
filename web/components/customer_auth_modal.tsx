import { useState, type FormEvent } from "react";
import { LogIn, UserPlus, X } from "lucide-react";
import type { PartnerBrandConfig } from "../../shared/brands";

interface CustomerAuthModalProps {
  readonly isOpen: boolean;
  readonly brand: PartnerBrandConfig;
  readonly isBusy: boolean;
  readonly errorMessage: string | null;
  readonly onLogin: (input: { readonly phone: string; readonly password: string }) => void;
  readonly onRegister: (input: {
    readonly fullName: string;
    readonly phone: string;
    readonly password: string;
    readonly deliveryAddress: string;
  }) => void;
  readonly onClose: () => void;
}

export function CustomerAuthModal({
  isOpen,
  brand,
  isBusy,
  errorMessage,
  onLogin,
  onRegister,
  onClose,
}: CustomerAuthModalProps) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [deliveryAddress, setDeliveryAddress] = useState("");
  const [password, setPassword] = useState("");

  if (!isOpen) {
    return null;
  }

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (mode === "login") {
      onLogin({ phone, password });
      return;
    }
    onRegister({ fullName, phone, password, deliveryAddress });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`حسابي في ${brand.nameAr}`}
    >
      <div
        className="max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-3xl p-5 sm:p-7 shadow-2xl"
        style={{ backgroundColor: "var(--p-surface)", color: "var(--p-text-primary)" }}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-extrabold">أهلاً بك في {brand.nameAr}</h2>
            <p className="mt-0.5 text-xs" style={{ color: "var(--p-text-secondary)" }}>
              سجّل دخولك أو أنشئ حساباً لحفظ عناوينك ومتابعة جميع طلباتك.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق نافذة الحساب"
            className="grid size-11 shrink-0 place-items-center rounded-lg hover:bg-black/5"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2 rounded-xl p-1" style={{ backgroundColor: "var(--p-surface-subtle)" }}>
          <button
            type="button"
            onClick={() => setMode("login")}
            className={`inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-bold transition ${
              mode === "login" ? "bg-white shadow-xs" : "opacity-75"
            }`}
          >
            <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
            <span>تسجيل الدخول</span>
          </button>
          <button
            type="button"
            onClick={() => setMode("register")}
            className={`inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-bold transition ${
              mode === "register" ? "bg-white shadow-xs" : "opacity-75"
            }`}
          >
            <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>حساب جديد</span>
          </button>
        </div>

        {errorMessage && (
          <div
            role="alert"
            className="mt-3 rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-900"
          >
            {errorMessage}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-4 space-y-4 text-sm">
          {mode === "register" && (
            <label className="block space-y-1">
              <span className="font-bold">الاسم الكامل</span>
              <input
                type="text"
                required
                minLength={2}
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="أدخل اسمك الكامل"
                className="min-h-12 w-full rounded-xl border px-3 text-base sm:text-sm py-2.5 outline-none"
                style={{ borderColor: "var(--p-border)" }}
              />
            </label>
          )}

          <label className="block space-y-1">
            <span className="font-bold">رقم الجوال</span>
            <input
              type="tel"
              required
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="7XXXXXXXX"
              dir="ltr"
              className="min-h-12 w-full rounded-xl border px-3 text-base sm:text-sm py-2.5 text-right outline-none"
              style={{ borderColor: "var(--p-border)" }}
            />
          </label>

          {mode === "register" && (
            <label className="block space-y-1">
              <span className="font-bold">عنوان التوصيل الافتراضي</span>
              <input
                type="text"
                value={deliveryAddress}
                onChange={(e) => setDeliveryAddress(e.target.value)}
                placeholder="المدينة — المنطقة — اسم الشارع"
                className="min-h-12 w-full rounded-xl border px-3 text-base sm:text-sm py-2.5 outline-none"
                style={{ borderColor: "var(--p-border)" }}
              />
            </label>
          )}

          <label className="block space-y-1">
            <span className="font-bold">كلمة المرور</span>
            <input
              type="password"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="8 أحرف على الأقل"
              className="min-h-12 w-full rounded-xl border px-3 text-base sm:text-sm py-2.5 outline-none"
              style={{ borderColor: "var(--p-border)" }}
            />
          </label>

          <button
            type="submit"
            disabled={isBusy}
            className="partner-btn-primary mt-2 w-full rounded-xl px-4 py-3 text-sm font-bold"
          >
            {isBusy
              ? "جاري المعالجة..."
              : mode === "register"
                ? "إنشاء الحساب والمتابعة"
                : "دخول إلى حسابي"}
          </button>
        </form>
      </div>
    </div>
  );
}
