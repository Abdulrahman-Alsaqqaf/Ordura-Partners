import type { PartnerOrderRecord } from "./models.ts";

/** How long an app keeps a confirmed order before it goes to the restaurant. Only then can the customer cancel. */
export const CUSTOMER_CANCEL_WINDOW_MS = 15_000;

export function cancel_ms_left(placedAtIso: string, nowMs: number, windowMs: number): number {
  return Math.min(windowMs, Math.max(0, Date.parse(placedAtIso) + windowMs - nowMs));
}

/** Tells the customer's screen how much time is left, without trusting the clock of their device. */
export function with_cancel_time(order: PartnerOrderRecord, nowMs: number, windowMs: number): PartnerOrderRecord {
  return {
    ...order,
    cancelMsLeft: order.status === "NEW" ? cancel_ms_left(order.placedAtIso, nowMs, windowMs) : 0,
  };
}
