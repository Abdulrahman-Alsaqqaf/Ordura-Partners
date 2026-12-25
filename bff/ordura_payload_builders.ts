import type { CanonicalOrderStatus, PartnerOrderRecord } from "../shared/models.ts";
import {
  PARTNER_A_STATUS_BY_CANONICAL,
  PARTNER_B_STATUS_BY_CANONICAL,
} from "../shared/models.ts";
import { format_minor_to_decimal_3 } from "../shared/pricing.ts";

/**
 * Exact ORDURA partner payload builders matching:
 * - `backend/app/adapters/partner_a.py` (`MockPartnerAAdapter`, `mock_partner_a v1.0.0`)
 * - `backend/app/adapters/partner_b.py` (`MockPartnerBAdapter`, `mock_partner_b v1.0.0`)
 */

/** Formats an ISO UTC timestamp as local naive `Asia/Aden` (`UTC+03:00`) for Partner B. */
export function format_aden_local_timestamp(isoUtc: string): string {
  const utcMs = Date.parse(isoUtc);
  const adenMs = utcMs + 3 * 60 * 60 * 1000;
  const d = new Date(adenMs);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(
    d.getUTCHours(),
  )}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
}

export function map_status_for_partner(
  brand: "partner_a" | "partner_b",
  status: CanonicalOrderStatus,
): string {
  return brand === "partner_a"
    ? PARTNER_A_STATUS_BY_CANONICAL[status]
    : PARTNER_B_STATUS_BY_CANONICAL[status];
}

export function build_partner_a_order_upsert_payload(params: {
  readonly order: PartnerOrderRecord;
  readonly eventId: string;
  readonly occurredAtIso: string;
}): Record<string, unknown> {
  const { order } = params;
  return {
    envelope: {
      event_id: params.eventId,
      event_type: order.revisionSeq > 1 ? "ORDER_UPDATED" : "ORDER_CREATED",
      occurred_at: params.occurredAtIso,
      channel: "delivery_app",
      locale: "ar-YE",
    },
    merchant: {
      store_id: order.externalStoreId,
      brand_tag: "WASLI_DEMO",
      platform_region: "YE",
    },
    order: {
      order_ref: order.orderRef,
      revision_seq: order.revisionSeq,
      placed_at: order.placedAtIso,
      status: order.sourceStatusRaw,
      currency: order.currency,
      totals: {
        total: format_minor_to_decimal_3(order.totalMinor),
        subtotal: format_minor_to_decimal_3(order.subtotalMinor),
        discount: format_minor_to_decimal_3(order.discountMinor),
        delivery_fee: format_minor_to_decimal_3(order.deliveryFeeMinor),
        tax: "0.000",
      },
      lines: order.lines.map((line) => ({
        line_no: line.lineNo,
        ...(line.externalItemId !== null ? { external_item_id: line.externalItemId } : {}),
        item_name: line.itemNameAr,
        ...(line.itemDescriptionAr !== null ? { item_description: line.itemDescriptionAr } : {}),
        unit_price: format_minor_to_decimal_3(line.unitPriceMinor),
        quantity: line.quantity,
        line_total: format_minor_to_decimal_3(line.lineTotalMinor),
        ...(line.modifiers.length > 0
          ? {
              modifiers: line.modifiers.map((m) => ({
                name: m.nameAr,
                price_delta: format_minor_to_decimal_3(m.priceDeltaMinor),
                quantity: m.quantity,
              })),
            }
          : {}),
      })),
      fulfillment_mode: "DELIVERY",
      is_scheduled: false,
    },
  };
}

export function build_partner_a_status_change_payload(params: {
  readonly order: PartnerOrderRecord;
  readonly eventId: string;
  readonly occurredAtIso: string;
  readonly cancelReason?: string;
}): Record<string, unknown> {
  const { order } = params;
  const isCancelled = order.status === "CANCELLED";
  return {
    envelope: {
      event_id: params.eventId,
      event_type: isCancelled ? "ORDER_CANCELLED" : "ORDER_STATUS_CHANGED",
      occurred_at: params.occurredAtIso,
      channel: "delivery_app",
    },
    merchant: {
      store_id: order.externalStoreId,
    },
    order: {
      order_ref: order.orderRef,
      revision_seq: order.revisionSeq,
      status: order.sourceStatusRaw,
      ...(isCancelled
        ? {
            cancelled_at: params.occurredAtIso,
            cancel_reason: params.cancelReason ?? "CANCELLED_BY_SIMULATOR",
          }
        : {}),
    },
  };
}

export function build_partner_b_ticket_upsert_payload(params: {
  readonly order: PartnerOrderRecord;
  readonly noticeId?: string | null;
  readonly occurredAtIso: string;
}): Record<string, unknown> {
  const { order } = params;
  const createdLocal = format_aden_local_timestamp(order.placedAtIso);
  const modifiedLocal = format_aden_local_timestamp(params.occurredAtIso);
  const payload: Record<string, unknown> = {
    notice_kind: order.revisionSeq > 1 ? "TICKET_UPDATE" : "TICKET_CREATE",
    vendor_outlet_code: order.externalStoreId,
    ticket_no: order.orderRef,
    state_code: order.sourceStatusRaw,
    created_local_time: createdLocal,
    last_modified_local_time: modifiedLocal,
    currency_code: order.currency,
    grand_total: format_minor_to_decimal_3(order.totalMinor),
    items_subtotal: format_minor_to_decimal_3(order.subtotalMinor),
    promo_discount: format_minor_to_decimal_3(order.discountMinor),
    shipping_fee: format_minor_to_decimal_3(order.deliveryFeeMinor),
    vat_amount: "0.000",
    basket: order.lines.map((line) => ({
      pos: line.lineNo,
      ...(line.externalItemId !== null ? { sku: line.externalItemId } : {}),
      title: line.itemNameAr,
      ...(line.itemDescriptionAr !== null ? { desc: line.itemDescriptionAr } : {}),
      unit_cost: format_minor_to_decimal_3(line.unitPriceMinor),
      qty: line.quantity,
      line_total: format_minor_to_decimal_3(line.lineTotalMinor),
      ...(line.modifiers.length > 0
        ? {
            addons: line.modifiers.map((m) => ({
              label: m.nameAr,
              extra_cost: format_minor_to_decimal_3(m.priceDeltaMinor),
              count: m.quantity,
            })),
          }
        : {}),
    })),
    service_channel: "SUFRAH_ADEN_DEMO",
    pos_terminal_type: "CLOUD_SIM",
  };
  if (params.noticeId) {
    payload.notice_id = params.noticeId;
  }
  return payload;
}

export function build_partner_b_ticket_state_payload(params: {
  readonly order: PartnerOrderRecord;
  readonly noticeId?: string | null;
  readonly occurredAtIso: string;
  readonly cancelReason?: string;
}): Record<string, unknown> {
  const { order } = params;
  const isCancelled = order.status === "CANCELLED";
  const eventLocal = format_aden_local_timestamp(params.occurredAtIso);
  const payload: Record<string, unknown> = {
    notice_kind: isCancelled ? "TICKET_VOID" : "TICKET_STATE",
    vendor_outlet_code: order.externalStoreId,
    ticket_no: order.orderRef,
    state_code: order.sourceStatusRaw,
    event_local_time: eventLocal,
    ...(isCancelled
      ? {
          voided_local_time: eventLocal,
          void_reason: params.cancelReason ?? "VOIDED_BY_SIMULATOR",
        }
      : {}),
  };
  if (params.noticeId) {
    payload.notice_id = params.noticeId;
  }
  return payload;
}
