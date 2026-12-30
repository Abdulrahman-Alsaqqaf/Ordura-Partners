import { MapPin, Minus, Plus, Send, ShoppingBag, Trash2, WifiOff, X } from "lucide-react";
import type {
  CartSelection,
  PartnerAddressDTO,
  PartnerCatalogItem,
  PartnerCustomerDTO,
  PartnerPromotion,
} from "../../shared/models";
import { compute_cart_totals, format_yer_display } from "../../shared/pricing";

interface CartDrawerProps {
  readonly isOpen: boolean;
  readonly isOnline: boolean;
  readonly restaurantNameAr: string;
  readonly branchNameAr: string;
  readonly branchId: string;
  readonly deliveryFeeMinor: number;
  readonly customer?: PartnerCustomerDTO | null;
  readonly addresses: readonly PartnerAddressDTO[];
  readonly deliveryAddress: string;
  readonly onChangeDeliveryAddress: (val: string) => void;
  readonly selections: readonly CartSelection[];
  readonly catalog: readonly PartnerCatalogItem[];
  readonly promotions: readonly PartnerPromotion[];
  readonly isSubmitting: boolean;
  readonly onUpdateQuantity: (index: number, delta: number) => void;
  readonly onRemoveLine: (index: number) => void;
  readonly onSubmitOrder: () => void;
  readonly onClose: () => void;
}

export function CartDrawer({
  isOpen,
  isOnline,
  restaurantNameAr,
  branchNameAr,
  branchId,
  deliveryFeeMinor,
  customer,
  addresses,
  deliveryAddress,
  onChangeDeliveryAddress,
  selections,
  catalog,
  promotions,
  isSubmitting,
  onUpdateQuantity,
  onRemoveLine,
  onSubmitOrder,
  onClose,
}: CartDrawerProps) {
  if (!isOpen) {
    return null;
  }

  let computedTotals = null;
  let computationError: string | null = null;
  if (selections.length > 0) {
    try {
      computedTotals = compute_cart_totals({
        selections,
        catalog,
        promotions,
        branchId,
        deliveryFeeMinor,
      });
    } catch (err) {
      computationError = err instanceof Error ? err.message : "تعذر حساب السلة.";
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/45"
      role="dialog"
      aria-modal="true"
      aria-label="سلة المشتريات"
    >
      <div
        className="partner-drawer flex h-full w-full max-w-md flex-col justify-between overflow-y-auto shadow-2xl"
        style={{ backgroundColor: "var(--p-surface)", color: "var(--p-text-primary)" }}
      >
        <div
          className="flex items-center justify-between border-b px-5 py-4"
          style={{ borderColor: "var(--p-border)" }}
        >
          <div className="flex items-center gap-2">
            <ShoppingBag className="h-5 w-5" style={{ color: "var(--p-action)" }} aria-hidden="true" />
            <div>
              <h2 className="text-base font-bold">السلة وإتمام الطلب</h2>
              <p className="text-xs" style={{ color: "var(--p-text-secondary)" }}>
                {restaurantNameAr} · {branchNameAr}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق السلة"
            className="grid size-11 place-items-center rounded-lg hover:bg-black/5"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="min-h-32 flex-1 space-y-3 overflow-y-auto p-5">
          {selections.length === 0 ? (
            <div className="partner-surface-subtle rounded-2xl p-6 text-center text-sm">
              <p className="font-semibold">سلتك فارغة حالياً</p>
              <p className="mt-1 text-xs" style={{ color: "var(--p-text-secondary)" }}>
                تصفّح المطاعم وأضف وجباتك المفضلة لإتمام الطلب بكل سهولة.
              </p>
            </div>
          ) : computationError ? (
            <div className="rounded-xl border border-rose-300 bg-rose-50 p-4 text-xs text-rose-800">
              {computationError}
            </div>
          ) : (
            computedTotals?.lines.map((line, index) => (
              <div
                key={`${line.canonicalMenuItemId}-${index}`}
                className="partner-surface rounded-xl p-3.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-bold">{line.itemNameAr}</p>
                    {line.modifiers.length > 0 && (
                      <p className="text-[11px]" style={{ color: "var(--p-text-secondary)" }}>
                        إضافات: {line.modifiers.map((m) => m.nameAr).join("، ")}
                      </p>
                    )}
                    {line.promotionId && (
                      <span className="partner-promo-badge mt-1 inline-block rounded-full px-2 py-0.5 text-[10px] font-bold">
                        سعر عرض
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => onRemoveLine(index)}
                    aria-label={`حذف ${line.itemNameAr}`}
                    className="grid size-11 place-items-center rounded-lg text-rose-700 hover:bg-rose-50"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>

                <div className="mt-3 flex items-center justify-between">
                  <div className="inline-flex items-center gap-1 rounded-xl border" style={{ borderColor: "var(--p-border)" }}>
                    <button
                      type="button"
                      onClick={() => onUpdateQuantity(index, -1)}
                      aria-label="تقليل الكمية"
                      className="grid size-11 place-items-center rounded-lg text-[var(--p-action)] hover:bg-[var(--p-primary-soft)]"
                    >
                      <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <span className="tabular-nums text-xs font-bold">{line.quantity}</span>
                    <button
                      type="button"
                      onClick={() => onUpdateQuantity(index, 1)}
                      aria-label="زيادة الكمية"
                      className="grid size-11 place-items-center rounded-lg text-[var(--p-action)] hover:bg-[var(--p-primary-soft)]"
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                  <span className="tabular-nums text-sm font-extrabold">
                    {format_yer_display(line.lineTotalMinor)}
                  </span>
                </div>
              </div>
            ))
          )}
        </div>

        <div
          className="space-y-3 border-t p-5"
          style={{ borderColor: "var(--p-border)", backgroundColor: "var(--p-surface-subtle)" }}
        >
          {!isOnline && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-950"
            >
              <WifiOff className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>لا يوجد اتصال بالإنترنت — لا يمكن تأكيد الطلب حتى يعود الاتصال.</span>
            </div>
          )}

          <div className="space-y-2 text-xs">
            {customer && (
              <p className="font-semibold">
                المستلم: <strong>{customer.fullName}</strong> ({customer.phone})
              </p>
            )}

            {addresses.length > 0 && (
              <div className="space-y-1">
                <span className="font-semibold">اختر من عناوينك المحفوظة:</span>
                <div className="flex flex-wrap gap-1.5">
                  {addresses.map((addr) => {
                    const formatted = [addr.city, addr.area, addr.streetAddress]
                      .filter(Boolean)
                      .join(" — ");
                    const selected = deliveryAddress === formatted;
                    return (
                      <button
                        key={addr.addressId}
                        type="button"
                        onClick={() => onChangeDeliveryAddress(formatted)}
                        className="inline-flex min-h-11 items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-bold transition"
                        style={
                          selected
                            ? {
                                backgroundColor: "var(--p-action)",
                                borderColor: "var(--p-action)",
                                color: "#fff",
                              }
                            : { backgroundColor: "#fff", borderColor: "var(--p-border)" }
                        }
                      >
                        <MapPin className="h-3 w-3" aria-hidden="true" />
                        <span>{addr.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <label className="block space-y-1">
              <span className="font-semibold">عنوان التوصيل</span>
              <input
                type="text"
                value={deliveryAddress}
                onChange={(e) => onChangeDeliveryAddress(e.target.value)}
                placeholder="المدينة — المنطقة — اسم الشارع أو رقم المبنى"
                className="min-h-12 w-full rounded-xl border bg-white px-3 py-2 text-base sm:text-sm outline-none"
                style={{ borderColor: "var(--p-border)" }}
              />
            </label>

            <div
              className="flex items-center justify-between rounded-lg border bg-white px-3 py-2 text-xs"
              style={{ borderColor: "var(--p-border)" }}
            >
              <span className="font-semibold">طريقة الدفع</span>
              <span className="font-bold" style={{ color: "var(--p-action)" }}>
                الدفع عند الاستلام
              </span>
            </div>
          </div>

          {computedTotals && (
            <dl className="space-y-1.5 text-xs">
              <div className="flex justify-between">
                <dt>المجموع الفرعي</dt>
                <dd className="tabular-nums font-semibold">
                  {format_yer_display(computedTotals.subtotalMinor)}
                </dd>
              </div>
              {computedTotals.discountMinor > 0 && (
                <div className="flex justify-between font-bold" style={{ color: "var(--p-promo-badge)" }}>
                  <dt>الخصم</dt>
                  <dd className="tabular-nums">-{format_yer_display(computedTotals.discountMinor)}</dd>
                </div>
              )}
              <div className="flex justify-between">
                <dt>رسوم التوصيل</dt>
                <dd className="tabular-nums font-semibold">
                  {format_yer_display(computedTotals.deliveryFeeMinor)}
                </dd>
              </div>
              <div
                className="flex justify-between border-t pt-2 text-sm font-extrabold"
                style={{ borderColor: "var(--p-border)" }}
              >
                <dt>الإجمالي النهائي</dt>
                <dd data-testid="cart-grand-total" className="tabular-nums">
                  {format_yer_display(computedTotals.totalMinor)}
                </dd>
              </div>
            </dl>
          )}

          <button
            type="button"
            disabled={!computedTotals || isSubmitting || !isOnline}
            onClick={onSubmitOrder}
            className="partner-btn-primary inline-flex w-full items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-bold"
          >
            <Send className="h-4 w-4" aria-hidden="true" />
            <span>
              {!isOnline
                ? "بانتظار عودة الاتصال بالإنترنت"
                : isSubmitting
                  ? "جاري إرسال طلبك..."
                  : "تأكيد وإرسال الطلب"}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
