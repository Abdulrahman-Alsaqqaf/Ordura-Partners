import { useEffect, useState } from "react";
import { CheckCircle2, Clock, RefreshCw, Truck, XCircle } from "lucide-react";
import type { PartnerBrandConfig } from "../../shared/brands";
import { CUSTOMER_CANCEL_WINDOW_MS } from "../../shared/cancel_window";
import {
  type CanonicalOrderStatus,
  type PartnerOrderRecord,
} from "../../shared/models";
import { format_yer_display } from "../../shared/pricing";

interface OrderTrackerProps {
  readonly brand: PartnerBrandConfig;
  readonly orders: readonly PartnerOrderRecord[];
  readonly busyOrderRef: string | null;
  readonly isOnline: boolean;
  readonly onRefreshOrders: () => void;
  readonly onCancelOrder: (orderRef: string) => void;
}

const progress = ["NEW", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"] as const;
function customerStage(status: CanonicalOrderStatus) {
  if (status === "PENDING_CONFIRMATION") return "NEW";
  if (status === "READY") return "PREPARING";
  return status;
}

const CANONICAL_AR_LABELS: Readonly<Record<CanonicalOrderStatus, string>> = {
  NEW: "تم استلام الطلب",
  PENDING_CONFIRMATION: "تم استلام الطلب",
  PREPARING: "قيد التحضير",
  READY: "قيد التحضير",
  OUT_FOR_DELIVERY: "في الطريق إليك",
  DELIVERED: "تم التسليم",
  CANCELLED: "ملغى",
};

function format_order_time(iso: string): string {
  try {
    return new Intl.DateTimeFormat("ar-YE-u-nu-latn", {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

/** Counts down the time left to cancel. Each answer from the server corrects it. */
function CancelWindow({
  order,
  isBusy,
  isOnline,
  onCancel,
}: {
  readonly order: PartnerOrderRecord;
  readonly isBusy: boolean;
  readonly isOnline: boolean;
  readonly onCancel: () => void;
}) {
  const [msLeft, setMsLeft] = useState(order.cancelMsLeft ?? 0);
  useEffect(() => {
    const endsAt = performance.now() + (order.cancelMsLeft ?? 0);
    const tick = () => setMsLeft(Math.max(0, endsAt - performance.now()));
    tick();
    const timer = window.setInterval(() => {
      tick();
      if (performance.now() >= endsAt) window.clearInterval(timer);
    }, 250);
    return () => window.clearInterval(timer);
  }, [order]);

  if (msLeft <= 0) {
    return (
      <p className="m-0 text-xs" style={{ color: "var(--p-text-secondary)" }}>
        أرسلنا طلبك إلى المطعم، ولا يمكن إلغاؤه الآن.
      </p>
    );
  }
  const seconds = Math.ceil(msLeft / 1000);
  return (
    <div
      data-testid={`cancel-window-${order.orderRef}`}
      className="space-y-2.5 rounded-2xl border p-3"
      style={{ borderColor: "var(--p-border)" }}
    >
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <p className="m-0 text-sm font-bold">
          نرسل طلبك إلى المطعم بعد <span className="inline-block min-w-5 text-center tabular-nums">{seconds}</span> ث
        </p>
        <button
          type="button"
          disabled={isBusy || !isOnline}
          onClick={onCancel}
          className="ms-auto inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-rose-300 bg-rose-50 px-4 py-2 text-sm font-bold text-rose-800 hover:bg-rose-100 disabled:opacity-50"
        >
          <XCircle className="h-4 w-4" aria-hidden="true" />
          <span>إلغاء الطلب</span>
        </button>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full" style={{ backgroundColor: "var(--p-surface-subtle)" }} aria-hidden="true">
        <div
          className="h-full rounded-full transition-[width] duration-300 ease-linear motion-reduce:transition-none"
          style={{
            width: `${Math.min(100, (msLeft / CUSTOMER_CANCEL_WINDOW_MS) * 100)}%`,
            backgroundColor: "var(--p-primary)",
          }}
        />
      </div>
    </div>
  );
}

export function OrderTracker({
  brand,
  orders,
  busyOrderRef,
  isOnline,
  onRefreshOrders,
  onCancelOrder,
}: OrderTrackerProps) {
  return (
    <section className="space-y-4" aria-label="طلباتي ومتابعة التوصيل">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-bold">طلباتي</h2>
          <p className="text-xs" style={{ color: "var(--p-text-secondary)" }}>
            تُحدّث حالة طلباتك تلقائياً مباشرةً من المطعم
          </p>
        </div>
        <button
          type="button"
          disabled={!isOnline}
          onClick={onRefreshOrders}
          className="partner-surface inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold hover:bg-black/[0.02] disabled:opacity-50"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          <span>تحديث الحالة</span>
        </button>
      </div>

      {orders.length === 0 ? (
        <div className="partner-surface rounded-3xl p-10 text-center">
          <Truck className="mx-auto size-14 rounded-2xl bg-[var(--p-primary-soft)] p-3 text-[var(--p-action)]" aria-hidden="true" />
          <h3 className="mt-3 text-base font-bold">لا توجد طلبات حتى الآن</h3>
          <p className="mt-1 text-xs" style={{ color: "var(--p-text-secondary)" }}>
            عند إتمام أول طلب من {brand.nameAr} ستظهر هنا حالة التجهيز والتوصيل خطوةً بخطوة.
          </p>
        </div>
      ) : (
        orders.map((order) => {
          const isBusy = busyOrderRef === order.orderRef;
          const stage = customerStage(order.status);
          const currentLabel = CANONICAL_AR_LABELS[stage];

          return (
            <article
              key={order.orderRef}
              data-testid={`order-card-${order.orderRef}`}
              className="partner-surface space-y-4 rounded-3xl p-5 shadow-xs"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="break-all font-mono text-base font-bold">{order.orderRef}</h3>
                    <span
                      className="rounded-xl px-3 py-0.5 text-xs font-bold"
                      style={
                        order.status === "CANCELLED"
                          ? { backgroundColor: "#ffe4e6", color: "#9f1239" }
                          : {
                              backgroundColor: "var(--p-primary-soft)",
                              color: "var(--p-primary-ink)",
                            }
                      }
                    >
                      {currentLabel}
                    </span>
                  </div>
                  <p className="text-xs font-semibold" style={{ color: "var(--p-text-secondary)" }}>
                    {order.restaurantNameAr}، {order.branchNameAr}
                  </p>
                  <p className="inline-flex items-center gap-1 text-[11px]" style={{ color: "var(--p-text-secondary)" }}>
                    <Clock className="h-3 w-3" aria-hidden="true" />
                    <span>{format_order_time(order.placedAtIso)}</span>
                    {order.deliveryAddress ? `، ${order.deliveryAddress}` : ""}
                  </p>
                </div>

                <div className="text-left">
                  <p className="tabular-nums text-base font-bold">
                    {format_yer_display(order.totalMinor)}
                  </p>
                  <p className="text-[11px]" style={{ color: "var(--p-text-secondary)" }}>
                    الدفع عند الاستلام
                  </p>
                  {order.discountMinor > 0 && (
                    <p
                      className="tabular-nums text-[11px] font-bold"
                      style={{ color: "var(--p-promo-badge)" }}
                    >
                      وفّرت {format_yer_display(order.discountMinor)}
                    </p>
                  )}
                </div>
              </div>

              {order.status === "CANCELLED" && order.orduraRejectReason && (
                <div className="rounded-2xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-900">
                  <strong>سبب الإلغاء:</strong> {order.orduraRejectReason}
                </div>
              )}

              {order.status === "NEW" && (
                <CancelWindow
                  order={order}
                  isBusy={isBusy}
                  isOnline={isOnline}
                  onCancel={() => onCancelOrder(order.orderRef)}
                />
              )}

              {order.status !== "CANCELLED" && (
                <ol
                  aria-label="مسار حالات الطلب"
                  className="grid grid-cols-2 gap-2 sm:grid-cols-4"
                >
                  {progress.map((step, index) => {
                    const reached = progress.findIndex(s => s === stage) >= index;
                    const isCurrent = stage === step;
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
              )}

              <div
                className="space-y-1.5 rounded-2xl p-3 text-xs"
                style={{ backgroundColor: "var(--p-surface-subtle)" }}
              >
                {order.lines.map((line) => (
                  <div
                    key={`${order.orderRef}-${line.lineNo}`}
                    className="flex items-center justify-between gap-2"
                  >
                    <span className="font-semibold">
                      {line.quantity} × {line.itemNameAr}
                      {line.modifiers.length > 0 && (
                        <span className="font-normal opacity-75">
                          {" "}
                          ({line.modifiers.map((m) => m.nameAr).join("، ")})
                        </span>
                      )}
                    </span>
                    <span className="tabular-nums font-bold">
                      {format_yer_display(line.lineTotalMinor)}
                    </span>
                  </div>
                ))}
              </div>
            </article>
          );
        })
      )}
    </section>
  );
}
