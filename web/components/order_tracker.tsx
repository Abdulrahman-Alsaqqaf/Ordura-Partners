import { CheckCircle2, CopyCheck, RefreshCw, Truck, XCircle } from "lucide-react";
import type { PartnerBrandConfig } from "../../shared/brands";
import {
  CANONICAL_STATUS_SEQUENCE,
  type CanonicalOrderStatus,
  type PartnerOrderRecord,
} from "../../shared/models";
import { format_yer_display } from "../../shared/pricing";

interface OrderTrackerProps {
  readonly brand: PartnerBrandConfig;
  readonly orders: readonly PartnerOrderRecord[];
  readonly busyOrderRef: string | null;
  readonly onAdvanceStatus: (orderRef: string, nextStatus: CanonicalOrderStatus) => void;
  readonly onCancelOrder: (orderRef: string) => void;
  readonly onReplayDuplicate: (orderRef: string, deliveryId: string) => void;
  readonly onRetryDelivery: (orderRef: string, deliveryId: string) => void;
  readonly onRefreshReceipts?: (orderRef: string) => void;
}

const CANONICAL_AR_LABELS: Readonly<Record<CanonicalOrderStatus, string>> = {
  NEW: "جديد",
  PENDING_CONFIRMATION: "بانتظار التأكيد",
  PREPARING: "قيد التحضير",
  READY: "جاهز للاستلام",
  OUT_FOR_DELIVERY: "في الطريق",
  DELIVERED: "تم التسليم",
  CANCELLED: "ملغى",
};

function get_next_status(current: CanonicalOrderStatus): CanonicalOrderStatus | null {
  if (current === "CANCELLED" || current === "DELIVERED") {
    return null;
  }
  const idx = CANONICAL_STATUS_SEQUENCE.indexOf(current);
  if (idx < 0 || idx >= CANONICAL_STATUS_SEQUENCE.length - 1) {
    return null;
  }
  return CANONICAL_STATUS_SEQUENCE[idx + 1] ?? null;
}

export function OrderTracker({
  brand,
  orders,
  busyOrderRef,
  onAdvanceStatus,
  onCancelOrder,
  onReplayDuplicate,
  onRetryDelivery,
  onRefreshReceipts,
}: OrderTrackerProps) {
  if (orders.length === 0) {
    return (
      <section className="partner-surface rounded-2xl p-8 text-center">
        <Truck className="mx-auto h-10 w-10 opacity-40" aria-hidden="true" />
        <h2 className="mt-3 text-base font-bold">لا توجد طلبات بعد في {brand.nameAr}</h2>
        <p className="mt-1 text-xs" style={{ color: "var(--p-text-secondary)" }}>
          اختر أصنافاً من القائمة وأنشئ طلباً لمشاهدة دورة الحالات الـ 7 وسجل إرسال الـ Webhooks نحو ORDURA.
        </p>
      </section>
    );
  }

  return (
    <section className="space-y-5" aria-label="سجل ومتابعة الطلبات">
      {orders.map((order) => {
        const nextStatus = get_next_status(order.status);
        const isBusy = busyOrderRef === order.orderRef;
        const latestDelivery = order.deliveries[order.deliveries.length - 1];
        const partnerLabel = brand.statusLabelsAr[order.sourceStatusRaw] ?? order.sourceStatusRaw;

        return (
          <article
            key={order.orderRef}
            data-testid={`order-card-${order.orderRef}`}
            className="partner-surface space-y-4 rounded-2xl p-5 shadow-xs"
          >
            {/* Header */}
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-mono text-base font-extrabold">{order.orderRef}</h3>
                  <span
                    className="rounded-full px-2.5 py-0.5 text-xs font-bold"
                    style={
                      order.status === "CANCELLED"
                        ? { backgroundColor: "#ffe4e6", color: "#9f1239" }
                        : { backgroundColor: "var(--p-primary-soft)", color: "var(--p-primary-ink)" }
                    }
                  >
                    {partnerLabel} ({order.status})
                  </span>
                  <span className="font-mono text-[11px]" style={{ color: "var(--p-text-secondary)" }}>
                    rev #{order.revisionSeq}
                  </span>
                </div>
                <p className="mt-1 text-xs" style={{ color: "var(--p-text-secondary)" }}>
                  {order.restaurantNameAr} · {order.branchNameAr} ·{" "}
                  <span className="font-mono">{order.externalStoreId}</span>
                </p>
                {(order.customerName || order.deliveryAddress) && (
                  <p className="mt-0.5 text-[11px]" style={{ color: "var(--p-text-secondary)" }}>
                    {order.customerName ? `العميل: ${order.customerName}` : ""}
                    {order.customerPhone ? ` (${order.customerPhone})` : ""}
                    {order.deliveryAddress ? ` · العنوان: ${order.deliveryAddress}` : ""}
                  </p>
                )}
              </div>

              <div className="text-left">
                <p className="tabular-nums text-base font-extrabold">
                  {format_yer_display(order.totalMinor)}
                </p>
                {order.discountMinor > 0 && (
                  <p className="tabular-nums text-xs font-bold" style={{ color: "var(--p-promo-badge)" }}>
                    توفير {format_yer_display(order.discountMinor)}
                  </p>
                )}
              </div>
            </div>

            {/* 7-Status Timeline */}
            <ol
              aria-label="مسار حالات الطلب"
              className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6"
            >
              {CANONICAL_STATUS_SEQUENCE.map((step) => {
                const reached = order.statusTimeline.some((entry) => entry.status === step);
                const isCurrent = order.status === step;
                return (
                  <li
                    key={step}
                    className="rounded-xl border px-3 py-2 text-xs"
                    style={
                      isCurrent
                        ? {
                            backgroundColor: "var(--p-primary)",
                            borderColor: "var(--p-primary)",
                            color: "#ffffff",
                          }
                        : reached
                          ? {
                              backgroundColor: "var(--p-primary-soft)",
                              borderColor: "var(--p-primary)",
                              color: "var(--p-primary-ink)",
                            }
                          : {
                              backgroundColor: "var(--p-surface-subtle)",
                              borderColor: "var(--p-border)",
                              color: "var(--p-text-secondary)",
                            }
                    }
                  >
                    <div className="flex items-center gap-1 font-bold">
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>{CANONICAL_AR_LABELS[step]}</span>
                    </div>
                  </li>
                );
              })}
            </ol>

            {/* Partner Status Actions */}
            <div className="flex flex-wrap items-center gap-2">
              {nextStatus && (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => onAdvanceStatus(order.orderRef, nextStatus)}
                  className="partner-btn-primary inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold"
                >
                  <span>
                    تحديث الحالة إلى: {CANONICAL_AR_LABELS[nextStatus]} ({nextStatus})
                  </span>
                </button>
              )}

              {order.status !== "DELIVERED" && order.status !== "CANCELLED" && (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => onCancelOrder(order.orderRef)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-800 hover:bg-rose-100 disabled:opacity-50"
                >
                  <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>إلغاء الطلب</span>
                </button>
              )}

              {latestDelivery && (
                <>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => onReplayDuplicate(order.orderRef, latestDelivery.deliveryId)}
                    className="inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold hover:bg-black/5 disabled:opacity-50"
                    style={{ borderColor: "var(--p-border)" }}
                  >
                    <CopyCheck className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>اختبار تكرار IDM-5</span>
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => onRetryDelivery(order.orderRef, latestDelivery.deliveryId)}
                    className="inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold hover:bg-black/5 disabled:opacity-50"
                    style={{ borderColor: "var(--p-border)" }}
                  >
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>إعادة الإرسال الآمن</span>
                  </button>
                  {onRefreshReceipts && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => onRefreshReceipts(order.orderRef)}
                      className="inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold hover:bg-black/5 disabled:opacity-50"
                      style={{ borderColor: "var(--p-border)" }}
                    >
                      <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>تحديث الإيصالات من ORDURA</span>
                    </button>
                  )}
                </>
              )}
            </div>

            {/* Webhook Delivery Log */}
            <div className="overflow-x-auto rounded-xl border" style={{ borderColor: "var(--p-border)" }}>
              <table className="w-full text-right text-xs">
                <thead style={{ backgroundColor: "var(--p-surface-subtle)" }}>
                  <tr>
                    <th className="px-3 py-2 font-bold">معرّف الإرسال (Delivery ID)</th>
                    <th className="px-3 py-2 font-bold">الحدث</th>
                    <th className="px-3 py-2 font-bold">الحالة لدى ORDURA</th>
                    <th className="px-3 py-2 font-bold">المحاولات</th>
                    <th className="px-3 py-2 font-bold">HTTP</th>
                  </tr>
                </thead>
                <tbody>
                  {order.deliveries.map((dlv, idx) => (
                    <tr
                      key={`${dlv.deliveryId}-${idx}`}
                      className="border-t"
                      style={{ borderColor: "var(--p-border)" }}
                    >
                      <td className="px-3 py-2 font-mono text-[11px]">
                        {dlv.deliveryId}
                        {dlv.isDuplicateReplay && (
                          <span className="mr-1.5 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-900">
                            مكرر IDM-5
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2">
                        {dlv.eventKind} · <span className="font-mono">{dlv.sourceStatusRaw}</span>
                      </td>
                      <td className="px-3 py-2 font-semibold">
                        {dlv.state}
                        {dlv.orduraDerivedState ? ` (${dlv.orduraDerivedState})` : ""}
                        {dlv.lastError && (
                          <span className="mt-0.5 block font-mono text-[10px] font-normal text-rose-700">
                            {dlv.lastError}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2 tabular-nums">{dlv.attempts}</td>
                      <td className="px-3 py-2 font-mono">{dlv.httpStatus ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </article>
        );
      })}
    </section>
  );
}
