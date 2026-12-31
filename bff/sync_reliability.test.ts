import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CatalogSyncPayload, OrduraOrderStatusSyncPayload } from "../shared/models.ts";
import { SHARED_ORDURA_IDS } from "../shared/seed_catalog.ts";
import { migrate_and_seed_partner_db } from "./db/migrate.ts";
import { create_partner_pg_pool, type PartnerPgPool } from "./db/pool_factory.ts";
import { PartnerSimulatorStore, type OutboundDeliveryTransport } from "./partner_sim_store.ts";
import type { PartnerBffStore } from "./partner_store_types.ts";
import { PgPartnerStore } from "./pg_partner_store.ts";
import { create_partner_sim_server } from "./server.ts";

/**
 * How the partner apps receive changes from ORDURA: one dish per app number, honest answers to
 * repeated requests, and order status that never goes backwards. The PostgreSQL half runs when
 * `PARTNER_A_DATABASE_URL` and `PARTNER_B_DATABASE_URL` are set.
 */
const URL_A = process.env.PARTNER_A_DATABASE_URL?.trim() ?? "";
const URL_B = process.env.PARTNER_B_DATABASE_URL?.trim() ?? "";
const hasPg = Boolean(URL_A && URL_B && !URL_A.startsWith("REPLACE_WITH_") && !URL_B.startsWith("REPLACE_WITH_"));

let poolA: PartnerPgPool;
let poolB: PartnerPgPool;

beforeAll(async () => {
  if (!hasPg) return;
  poolA = create_partner_pg_pool({ connectionString: URL_A });
  poolB = create_partner_pg_pool({ connectionString: URL_B });
  await migrate_and_seed_partner_db(poolA, "partner_a");
  await migrate_and_seed_partner_db(poolB, "partner_b");
});
afterAll(async () => {
  if (hasPg) await Promise.all([poolA.end(), poolB.end()]);
});

function catalog(tenantId: string, id: string, version: number, over: Partial<CatalogSyncPayload["items"][number]> = {}): CatalogSyncPayload {
  return {
    idempotencyKey: randomUUID(),
    syncVersion: version,
    tenantId,
    items: [{
      canonicalMenuItemId: id, internalSku: `SKU-${id}`, externalItemId: "W-501", nameAr: "شاورما صاج دجاج",
      descriptionAr: null, categoryAr: "الشاورما", basePriceMinor: 1_200_000, channelPriceMinor: null,
      isPublished: true, isAvailable: true, branchIds: [], modifiers: [], syncVersion: version, ...over,
    }],
  };
}

describe.each([
  { kind: "memory", enabled: true, make: (): PartnerBffStore => new PartnerSimulatorStore() },
  {
    kind: "postgresql", enabled: hasPg,
    make: (): PartnerBffStore => new PgPartnerStore({ pools: { partner_a: poolA, partner_b: poolB }, mode: "demo" }),
  },
])("catalog sync into the $kind store", ({ enabled, make }) => {
  it.skipIf(!enabled)("updates the dish the app already sells under that number instead of adding a second one", async () => {
    const store = make();
    const tenant = randomUUID();
    await store.apply_catalog_sync("partner_a", catalog(tenant, "app-dish", 1));
    await store.apply_promotion_sync("partner_a", {
      idempotencyKey: randomUUID(), syncVersion: 1, tenantId: tenant, action: "UPSERT",
      promotion: {
        promotionId: randomUUID(), nameAr: "عرض", badgeAr: "خصم 10%", discountType: "PERCENTAGE", discountValue: 10,
        targetItemIds: ["app-dish"], targetBranchIds: [], startsAtIso: "2026-01-01T00:00:00Z",
        endsAtIso: "2030-01-01T00:00:00Z", isActive: true, syncVersion: 1,
      },
    });
    expect(await store.apply_catalog_sync("partner_a", catalog(tenant, "ordura-dish", 1, { basePriceMinor: 1_500_000 })))
      .toMatchObject({ outcome: "APPLIED" });

    const menu = await store.get_catalog("partner_a", tenant);
    expect(menu.map((i) => [i.canonicalMenuItemId, i.externalItemId, i.basePriceMinor])).toEqual([["ordura-dish", "W-501", 1_500_000]]);
    expect((await store.get_promotions("partner_a", tenant))[0]?.targetItemIds).toEqual(["ordura-dish"]);
  });

  it.skipIf(!enabled)("keeps the app's own photo of a dish that ORDURA links without one", async () => {
    const store = make();
    const tenant = randomUUID();
    await store.apply_catalog_sync("partner_a", catalog(tenant, "app-dish", 1, { imageUrl: "/images/own.webp", isPopular: true }));
    await store.apply_catalog_sync("partner_a", catalog(tenant, "ordura-dish", 1));
    expect((await store.get_catalog("partner_a", tenant))[0])
      .toMatchObject({ canonicalMenuItemId: "ordura-dish", imageUrl: "/images/own.webp", isPopular: true });
  });

  it.skipIf(!enabled)("removes a second copy left by an earlier link", async () => {
    const store = make();
    const tenant = randomUUID();
    await store.apply_catalog_sync("partner_a", catalog(tenant, "ordura-dish", 1, { externalItemId: null }));
    await store.apply_catalog_sync("partner_a", catalog(tenant, "app-dish", 1));
    expect(await store.get_catalog("partner_a", tenant)).toHaveLength(2);
    await store.apply_catalog_sync("partner_a", catalog(tenant, "ordura-dish", 2));
    expect((await store.get_catalog("partner_a", tenant)).map((i) => i.canonicalMenuItemId)).toEqual(["ordura-dish"]);
  });

  it.skipIf(!enabled)("matches by exact name only when neither side has a number, and never guesses between two", async () => {
    const store = make();
    const byName = { externalItemId: null };
    const one = randomUUID();
    await store.apply_catalog_sync("partner_b", catalog(one, "app-dish", 1, byName));
    await store.apply_catalog_sync("partner_b", catalog(one, "ordura-dish", 1, { ...byName, nameAr: "  شاورما  صاج دجاج " }));
    expect((await store.get_catalog("partner_b", one)).map((i) => i.canonicalMenuItemId)).toEqual(["ordura-dish"]);

    const two = randomUUID();
    const pair = catalog(two, "app-1", 1, byName);
    await store.apply_catalog_sync("partner_b", { ...pair, items: [pair.items[0]!, { ...pair.items[0]!, canonicalMenuItemId: "app-2" }] });
    await store.apply_catalog_sync("partner_b", catalog(two, "ordura-dish", 1, byName));
    expect(await store.get_catalog("partner_b", two)).toHaveLength(3);
  });

  it.skipIf(!enabled)("keeps two dishes of one restaurant apart when their numbers differ", async () => {
    const store = make();
    const tenant = randomUUID();
    await store.apply_catalog_sync("partner_a", catalog(tenant, "dish-1", 1));
    await store.apply_catalog_sync("partner_a", catalog(tenant, "dish-2", 1, { externalItemId: "W-502" }));
    expect(await store.get_catalog("partner_a", tenant)).toHaveLength(2);
  });

  it.skipIf(!enabled)("repeats 'older version' when a refused update is sent again", async () => {
    const store = make();
    const tenant = randomUUID();
    await store.apply_catalog_sync("partner_a", catalog(tenant, "dish", 5));
    const late = catalog(tenant, "dish", 4);
    expect(await store.apply_catalog_sync("partner_a", late)).toMatchObject({ outcome: "STALE_VERSION_IGNORED" });
    // ORDURA lost the first answer. "Duplicate" would make it record version 4 as live in the app.
    expect(await store.apply_catalog_sync("partner_a", late)).toMatchObject({ outcome: "STALE_VERSION_IGNORED" });
  });
});

describe.skipIf(!hasPg)("starting the app again", () => {
  it("does not bring back the first copy of a sample dish that ORDURA has since linked", async () => {
    const store = new PgPartnerStore({ pools: { partner_a: poolA, partner_b: poolB }, mode: "demo" });
    const tenant = SHARED_ORDURA_IDS.tenantRaydan;
    const sample = (await store.get_catalog("partner_a", tenant)).find((i) => i.canonicalMenuItemId === SHARED_ORDURA_IDS.itemAdaniTea)!;
    const others = async () => (await store.get_catalog("partner_a", tenant))
      .filter((i) => i.nameAr === sample.nameAr).map((i) => i.canonicalMenuItemId);
    try {
      await store.apply_catalog_sync("partner_a", catalog(tenant, "linked-tea", 1, { ...sample, canonicalMenuItemId: "linked-tea" }));
      await migrate_and_seed_partner_db(poolA, "partner_a");
      expect(await others()).toEqual(["linked-tea"]);
    } finally {
      await poolA.query("DELETE FROM partner_catalog_items WHERE canonical_menu_item_id = 'linked-tea'");
      await poolA.query("DELETE FROM partner_entity_sync_versions WHERE entity_key LIKE '%linked-tea'");
      await migrate_and_seed_partner_db(poolA, "partner_a");
    }
  });
});

describe.skipIf(!hasPg)("order status sync into the PostgreSQL store", () => {
  type Sent = { deliveryId: string; body: string };
  function open_store(send?: () => Promise<number>) {
    const sent: Sent[] = [];
    const transport: OutboundDeliveryTransport = {
      async send_webhook(msg) {
        sent.push({ deliveryId: msg.deliveryId, body: msg.rawBody.toString("utf-8") });
        const httpStatus = send && sent.length > 1 ? await send() : 202;
        return { ok: httpStatus === 202, httpStatus, rawEventId: null, errorMessage: null, retryAfterSeconds: null };
      },
    };
    // Closing this store must not close the pools that the other tests share.
    const pools = {
      partner_a: create_partner_pg_pool({ connectionString: URL_A }),
      partner_b: create_partner_pg_pool({ connectionString: URL_B }),
    };
    return { sent, store: new PgPartnerStore({ pools, transport, mode: "live", maxAutoRetries: 0 }) };
  }
  const new_order = async (store: PgPartnerStore) => (await store.create_order("partner_a", {
    tenantId: SHARED_ORDURA_IDS.tenantRaydan, branchId: SHARED_ORDURA_IDS.branchSanaaHadda, clientRequestId: randomUUID(),
    selections: [{ canonicalMenuItemId: SHARED_ORDURA_IDS.itemAdaniTea, quantity: 1, modifierIds: [] }],
  })).order.orderRef;
  const status = (
    ref: string, operationalStatus: OrduraOrderStatusSyncPayload["operationalStatus"], version: number, reason: string | null = null,
  ): OrduraOrderStatusSyncPayload => ({
    idempotencyKey: randomUUID(), externalOrderId: ref, orduraOrderId: randomUUID(), operationalStatus, version, reason,
    occurredAtIso: "2026-12-31T10:00:00.000Z",
  });

  it("does not bring a cancelled order back when a late acceptance arrives", async () => {
    const { store } = open_store();
    try {
      const ref = await new_order(store);
      await store.update_order_status("partner_a", ref, "CANCELLED", { cancelReason: "الزبون ألغى" });
      const late = status(ref, "PREPARING", 2);
      expect(await store.apply_ordura_order_status_sync("partner_a", late)).toMatchObject({ outcome: "STALE_VERSION_IGNORED" });
      expect(await store.apply_ordura_order_status_sync("partner_a", late)).toMatchObject({ outcome: "STALE_VERSION_IGNORED" });
      expect((await store.get_order("partner_a", ref))?.status).toBe("CANCELLED");
    } finally {
      await store.close();
    }
  });

  it("does not move an order back to an earlier step", async () => {
    const { store } = open_store();
    try {
      const ref = await new_order(store);
      await store.update_order_status("partner_a", ref, "OUT_FOR_DELIVERY");
      expect(await store.apply_ordura_order_status_sync("partner_a", status(ref, "PREPARING", 2)))
        .toMatchObject({ outcome: "STALE_VERSION_IGNORED" });
      expect((await store.get_order("partner_a", ref))?.status).toBe("OUT_FOR_DELIVERY");
    } finally {
      await store.close();
    }
  });

  it("records the kitchen's confirmation of a customer cancellation without a second step or a new reason", async () => {
    const { store, sent } = open_store();
    try {
      const ref = await new_order(store);
      await store.update_order_status("partner_a", ref, "CANCELLED");
      const before = await store.get_order("partner_a", ref);
      expect(await store.apply_ordura_order_status_sync("partner_a", status(ref, "REJECTED", 2, "نفد الصنف")))
        .toMatchObject({ outcome: "APPLIED" });
      const after = await store.get_order("partner_a", ref);
      expect(after).toMatchObject({ orduraOperationalStatus: "REJECTED", orduraRejectReason: null, revisionSeq: before!.revisionSeq });
      expect(after!.statusTimeline).toEqual(before!.statusTimeline);
      expect(sent).toHaveLength(2);
    } finally {
      await store.close();
    }
  });

  it("answers at once, then reports the new status back to ORDURA with its own clock", async () => {
    let release = () => {};
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const { store, sent } = open_store(async () => { await gate; return 202; });
    const ref = await new_order(store);
    expect(await store.apply_ordura_order_status_sync("partner_a", status(ref, "PREPARING", 2))).toMatchObject({ outcome: "APPLIED" });
    release();
    await store.close();

    expect(sent.map((m) => m.deliveryId)).toEqual([`dlv-partner_a-${ref}-v1`, `dlv-partner_a-${ref}-r2-preparing`]);
    const event = JSON.parse(sent[1]!.body) as { envelope: { occurred_at: string }; order: { status: string } };
    expect(event.order.status).toBe("KITCHEN_PREPARING");
    expect(event.envelope.occurred_at).not.toContain("2026-12-31T10:00:00");
    const saved = await poolA.query("SELECT state FROM partner_webhook_deliveries WHERE delivery_id=$1", [sent[1]!.deliveryId]);
    expect(saved.rows).toEqual([{ state: "ACCEPTED" }]);
  });

  it("keeps the report for the retry sweep when ORDURA is down", async () => {
    const { store, sent } = open_store(async () => 503);
    const ref = await new_order(store);
    await store.apply_ordura_order_status_sync("partner_a", status(ref, "REJECTED", 2, "مغلق"));
    await store.close();
    expect(sent).toHaveLength(2);
    const saved = await poolA.query("SELECT state FROM partner_webhook_deliveries WHERE delivery_id=$1", [`dlv-partner_a-${ref}-r2-cancelled`]);
    expect(saved.rows).toEqual([{ state: "RETRYING" }]);
    // Left behind, it would be picked up by the recovery scans of the other tests.
    await poolA.query("UPDATE partner_webhook_deliveries SET state = 'SETTLED' WHERE delivery_id = $1", [`dlv-partner_a-${ref}-r2-cancelled`]);
  });

  it("answers 404 for an order it does not have", async () => {
    const { store } = open_store();
    const token = "sync-reliability-test-token";
    const server = create_partner_sim_server({ store, syncSharedToken: token });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    try {
      const res = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api/sim/partner_a/sync/order-status`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Partner-Sync-Token": token },
        body: JSON.stringify(status("WSL-DOES-NOT-EXIST", "PREPARING", 2)),
      });
      expect(res.status).toBe(404);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await store.close();
    }
  });
});
