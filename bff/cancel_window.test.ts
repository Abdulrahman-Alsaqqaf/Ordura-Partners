import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import type { PartnerBrandKey } from "../shared/brands.ts";
import { CUSTOMER_CANCEL_WINDOW_MS } from "../shared/cancel_window.ts";
import { SHARED_ORDURA_IDS } from "../shared/seed_catalog.ts";
import { migrate_and_seed_partner_db } from "./db/migrate.ts";
import { create_partner_pg_pool } from "./db/pool_factory.ts";
import { PartnerSimulatorStore, type OutboundDeliveryTransport } from "./partner_sim_store.ts";
import type { PartnerBffStore } from "./partner_store_types.ts";
import { PgPartnerStore } from "./pg_partner_store.ts";

/** A confirmed order waits in the app first. The customer can cancel it only then, and the restaurant never sees it. */
const URL_A = process.env.PARTNER_A_DATABASE_URL?.trim() ?? "";
const URL_B = process.env.PARTNER_B_DATABASE_URL?.trim() ?? "";
const hasPg = Boolean(URL_A && URL_B && !URL_A.startsWith("REPLACE_WITH_") && !URL_B.startsWith("REPLACE_WITH_"));
const BRANDS: readonly PartnerBrandKey[] = ["partner_a", "partner_b"];
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function open_store(kind: string, cancelWindowMs: number) {
  const sent: string[] = [];
  const transport: OutboundDeliveryTransport = {
    async send_webhook(msg) {
      sent.push(msg.deliveryId);
      return { ok: true, httpStatus: 202, rawEventId: null, errorMessage: null, retryAfterSeconds: null };
    },
  };
  if (kind === "memory") {
    return { sent, store: new PartnerSimulatorStore({ transport, mode: "live", cancelWindowMs }) as PartnerBffStore, close: async () => undefined };
  }
  const pools = {
    partner_a: create_partner_pg_pool({ connectionString: URL_A }),
    partner_b: create_partner_pg_pool({ connectionString: URL_B }),
  };
  await migrate_and_seed_partner_db(pools.partner_a, "partner_a");
  await migrate_and_seed_partner_db(pools.partner_b, "partner_b");
  const store = new PgPartnerStore({
    pools, transport, mode: "live", cancelWindowMs, configuredSigners: { partner_a: true, partner_b: true },
  });
  return { sent, store: store as PartnerBffStore, close: () => store.close() };
}

// The PostgreSQL store only lets the signed-in owner cancel, and orders refer to a saved customer.
async function place(store: PartnerBffStore, brand: PartnerBrandKey) {
  const customerId = store.register_customer
    ? (await store.register_customer(brand, {
        fullName: "عميل تجربة", phone: `77${String(Math.random()).slice(2, 9)}`, password: "Local-pass-12345", deliveryAddress: "صنعاء",
      })).customer.customerId
    : "customer-1";
  const { order } = await store.create_order(brand, {
    tenantId: SHARED_ORDURA_IDS.tenantRaydan, branchId: SHARED_ORDURA_IDS.branchSanaaHadda, clientRequestId: randomUUID(), customerId,
    selections: [{ canonicalMenuItemId: SHARED_ORDURA_IDS.itemAdaniTea, quantity: 1, modifierIds: [] }],
  });
  return { order, cancel: () => store.update_order_status(brand, order.orderRef, "CANCELLED", { actorCustomerId: customerId }) };
}

describe("customer cancel window", () => {
  it("lasts fifteen seconds", () => expect(CUSTOMER_CANCEL_WINDOW_MS).toBe(15_000));
});

describe.each([{ kind: "memory", enabled: true }, { kind: "postgresql", enabled: hasPg }])(
  "cancel window in the $kind store",
  ({ kind, enabled }) => {
    it.skipIf(!enabled).each(BRANDS)("never sends an order cancelled in time (%s)", async (brand) => {
      const { sent, store, close } = await open_store(kind, 600);
      try {
        const { order, cancel } = await place(store, brand);
        expect(order.cancelMsLeft).toBeGreaterThan(0);
        expect(sent).toEqual([]);
        expect(await cancel()).toMatchObject({ status: "CANCELLED", cancelMsLeft: 0 });
        await wait(900);
        expect(sent).toEqual([]);
      } finally {
        await close();
      }
    });

    it.skipIf(!enabled).each(BRANDS)("sends the order once the time is over and then refuses to cancel (%s)", async (brand) => {
      const { sent, store, close } = await open_store(kind, 400);
      try {
        const { order, cancel } = await place(store, brand);
        expect(sent).toEqual([]);
        await vi.waitFor(() => expect(sent).toEqual([`dlv-${brand}-${order.orderRef}-v1`]), { timeout: 3_000 });
        await expect(cancel()).rejects.toMatchObject({ code: "CUSTOMER_CANCELLATION_CLOSED", statusCode: 409 });
        expect(await store.get_order(brand, order.orderRef)).toMatchObject({ status: "NEW", cancelMsLeft: 0 });
        expect(sent).toHaveLength(1);
      } finally {
        await close();
      }
    });
  },
);

describe.skipIf(!hasPg)("held orders across a restart", () => {
  it("keeps a held order from the recovery sweep, and a new process sends it when the time is over", async () => {
    const first = await open_store("postgresql", 1_500);
    const { order } = await place(first.store, "partner_a");
    const deliveryId = `dlv-partner_a-${order.orderRef}-v1`;
    await (first.store as PgPartnerStore).recover_pending("partner_a");
    expect(first.sent).not.toContain(deliveryId);
    await first.close();

    const second = await open_store("postgresql", 1_500);
    try {
      await wait(1_600);
      await vi.waitFor(async () => {
        await (second.store as PgPartnerStore).recover_pending("partner_a");
        expect(second.sent).toContain(deliveryId);
      }, { timeout: 3_000 });
      expect(first.sent).not.toContain(deliveryId);
    } finally {
      await second.close();
    }
  });
});
