import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { SHARED_ORDURA_IDS } from "../shared/seed_catalog.ts";
import { migrate_and_seed_partner_db } from "./db/migrate.ts";
import { create_partner_pg_pool, type PartnerPgPool } from "./db/pool_factory.ts";
import { PgPartnerStore } from "./pg_partner_store.ts";
import { create_partner_sim_server } from "./server.ts";

/**
 * Live PostgreSQL Persistence, Isolation, Customer Auth, Concurrency, Idempotency &
 * Restart-Recovery Tests for `Ordura-Partners` (`S7`).
 *
 * Automatically skipped in offline CI when `PARTNER_A_DATABASE_URL` / `PARTNER_B_DATABASE_URL`
 * are unset; executes strictly against the two independent partner databases when provided.
 */

const PARTNER_A_URL = process.env.PARTNER_A_DATABASE_URL?.trim() ?? "";
const PARTNER_B_URL = process.env.PARTNER_B_DATABASE_URL?.trim() ?? "";
const hasPg = Boolean(
  PARTNER_A_URL &&
    PARTNER_B_URL &&
    !PARTNER_A_URL.startsWith("REPLACE_WITH_") &&
    !PARTNER_B_URL.startsWith("REPLACE_WITH_"),
);

describe.skipIf(!hasPg)("S7 Independent Partner PostgreSQL Store, Auth, Isolation & Restart Recovery", () => {
  let poolA: PartnerPgPool;
  let poolB: PartnerPgPool;

  beforeAll(async () => {
    poolA = create_partner_pg_pool({ connectionString: PARTNER_A_URL });
    poolB = create_partner_pg_pool({ connectionString: PARTNER_B_URL });
    await migrate_and_seed_partner_db(poolA, "partner_a");
    await migrate_and_seed_partner_db(poolB, "partner_b");
  });

  afterAll(async () => {
    await Promise.all([poolA?.end(), poolB?.end()]);
  });

  // A recovery scan processes the whole database. Only run it in disposable local databases.
  const isolated = hasPg && [PARTNER_A_URL, PARTNER_B_URL].every((dsn, index) => {
    const url = new URL(dsn);
    return url.hostname === "127.0.0.1" && url.pathname === (index ? "/partner_b_isolated" : "/partner_a_isolated");
  });
  it.skipIf(!isolated).each(["partner_a", "partner_b"] as const)("recovers %s in revision order across restart and concurrent scans", async brand => {
    const pools = { partner_a: poolA, partner_b: poolB };
    // Unsent events of other tests, or of an earlier run, would be scanned as well.
    await pools[brand].query("DELETE FROM partner_webhook_deliveries");
    await pools[brand].query("DELETE FROM partner_webhook_outbox");
    const calls: string[] = [];
    let status = 503;
    const restart = () => new PgPartnerStore({
      pools, mode: "live", maxAutoRetries: 0,
      transport: {
        async send_webhook(message) {
          expect(message.brand).toBe(brand);
          expect(message.tenantId).toBe(SHARED_ORDURA_IDS.tenantRaydan);
          calls.push(message.deliveryId + ":" + message.rawBody.toString("hex"));
          return { ok: status === 202, httpStatus: status, rawEventId: null,
            errorMessage: null, retryAfterSeconds: null };
        },
      },
    });
    const input = {
      tenantId: SHARED_ORDURA_IDS.tenantRaydan,
      branchId: SHARED_ORDURA_IDS.branchSanaaHadda,
      clientRequestId: crypto.randomUUID(),
      selections: [{ canonicalMenuItemId: SHARED_ORDURA_IDS.itemBurmah, quantity: 1, modifierIds: [] }],
    };
    const first = restart();
    const { order } = await first.create_order(brand, input);
    expect(order.deliveries[0]?.state).toBe("RETRYING");
    await first.update_order_status(brand, order.orderRef, "CANCELLED", { cancelReason: "test" });
    expect(calls).toHaveLength(1);
    const worker = restart();
    expect(await worker.recover_pending(brand)).toBe(0);
    const age = () => pools[brand].query(
      "UPDATE partner_webhook_deliveries SET updated_at_iso='2020-01-01T00:00:00Z' WHERE order_ref=$1",
      [order.orderRef],
    );
    await age();
    status = 202;
    await Promise.all([worker.recover_pending(brand), restart().recover_pending(brand)]);
    expect(calls[1]).toBe(calls[0]);
    await worker.recover_pending(brand);
    expect(calls).toHaveLength(3);
    expect(calls[2]).toContain("-r2-cancelled:");
    expect((await worker.create_order(brand, input)).isDuplicateClientRequest).toBe(true);
    expect(await worker.recover_pending(brand)).toBe(0);
    // Crash between durable claim and persisted HTTP result.
    await pools[brand].query(
      "UPDATE partner_webhook_deliveries SET state='PENDING' WHERE order_ref=$1 AND event_kind='STATUS_CHANGE'",
      [order.orderRef],
    );
    expect(await worker.recover_pending(brand)).toBe(0);
    await age();
    status = 422;
    expect(await restart().recover_pending(brand)).toBe(1);
    expect(calls[3]).toBe(calls[2]);
    await age();
    expect(await restart().recover_pending(brand)).toBe(0);
  });

  it.skipIf(!isolated)("starts once, drains a missed cancellation and stops with the pools", async () => {
    const pools = {
      partner_a: create_partner_pg_pool({ connectionString: PARTNER_A_URL }),
      partner_b: create_partner_pg_pool({ connectionString: PARTNER_B_URL }),
    };
    const sent: string[] = [];
    const service = new PgPartnerStore({
      pools, mode: "live", maxAutoRetries: 0,
      transport: { async send_webhook(msg) {
        sent.push(msg.deliveryId);
        const ok = sent.length > 1;
        return { ok, httpStatus: ok ? 202 : 429, rawEventId: null,
          retryAfterSeconds: ok ? null : 180, errorMessage: null };
      } },
    });
    try {
      const { order } = await service.create_order("partner_a", {
        tenantId: SHARED_ORDURA_IDS.tenantRaydan,
        branchId: SHARED_ORDURA_IDS.branchSanaaHadda,
        clientRequestId: crypto.randomUUID(),
        selections: [{ canonicalMenuItemId: SHARED_ORDURA_IDS.itemBurmah, quantity: 1, modifierIds: [] }],
      });
      const age = (seconds: number) => poolA.query(
        "UPDATE partner_webhook_deliveries SET updated_at_iso=$2 WHERE order_ref=$1",
        [order.orderRef, new Date(Date.now() - seconds * 1000).toISOString()],
      );
      await age(90);
      expect(await service.recover_pending("partner_a")).toBe(0);
      await service.update_order_status("partner_a", order.orderRef, "CANCELLED");
      await age(200);
      expect(await service.recover_pending("partner_a")).toBe(1);
      expect(sent[1]).toBe(sent[0]);
      service.start_recovery();
      service.start_recovery();
      await vi.waitFor(() => expect(sent).toHaveLength(3), { timeout: 3000 });
    } finally {
      await service.close();
    }
    expect(sent).toHaveLength(3);
    expect(sent[2]).toMatch(/-r2-cancelled$/);
    expect(await service.recover_pending("partner_a")).toBe(0);
  });

  it("isolates Partner A and Partner B databases physically, prevents cross-customer/cross-brand access, persists across BFF restarts, and handles concurrent idempotency", async () => {
    const syncToken = "s7-pg-test-sync-token";
    const store1 = new PgPartnerStore({
      pools: { partner_a: poolA, partner_b: poolB },
      mode: "demo",
      transport: null,
    });
    const server1 = create_partner_sim_server({ store: store1, syncSharedToken: syncToken });
    await new Promise<void>((r) => server1.listen(0, "127.0.0.1", r));
    const base1 = `http://127.0.0.1:${(server1.address() as AddressInfo).port}`;

    let custAToken = "";
    let custA2Token = "";
    let orderARef = "";
    let custAOrderIdempotency = `s7-idem-cust-${Date.now()}`;
    const promoId = `s7-promo-a-${Date.now()}`;
    let promoSyncKey = "";
    const phone1 = `777${String(Date.now()).slice(-6)}`;
    const phone2 = `733${String(Date.now()).slice(-6)}`;

    try {
      // 1. Health check confirms PostgreSQL storage (ZERO credentials leaked)
      const healthRes = await fetch(`${base1}/api/sim/health`);
      expect(healthRes.status).toBe(200);
      const health = (await healthRes.json()) as {
        status: string;
        storage: string;
        databases: { partner_a: string; partner_b: string };
      };
      expect(health.status).toBe("healthy");
      expect(health.storage).toBe("postgresql");
      expect(health.databases).toEqual({
        partner_a: "postgresql_up",
        partner_b: "postgresql_up",
      });

      // 2. Customer registration & duplicate phone rejection (409) + invalid creds (401)
      const reg1 = await fetch(`${base1}/api/sim/partner_a/customers/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Partner-Customer-Request": "1" },
        body: JSON.stringify({
          fullName: "أحمد الصنعاني",
          phone: phone1,
          password: "StrongPassword!123",
          deliveryAddress: "صنعاء — حدة",
        }),
      });
      expect(reg1.status).toBe(201);
      const reg1Json = (await reg1.json()) as {
        sessionToken?: string;
        customer: { customerId: string; fullName: string; passwordHash?: unknown };
      };
      expect(reg1Json.customer.passwordHash).toBeUndefined();
      expect(reg1Json.sessionToken).toBeUndefined();
      const setCookie = reg1.headers.get("set-cookie")!;
      expect(setCookie).toContain("HttpOnly; Secure; SameSite=Strict");
      custAToken = setCookie.split(";")[0]!;

      const dupPhone = await fetch(`${base1}/api/sim/partner_a/customers/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Partner-Customer-Request": "1" },
        body: JSON.stringify({
          fullName: "مكرر",
          phone: phone1,
          password: "StrongPassword!123",
        }),
      });
      expect(dupPhone.status).toBe(409);

      const badLogin = await fetch(`${base1}/api/sim/partner_a/customers/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Partner-Customer-Request": "1" },
        body: JSON.stringify({ phone: phone1, password: "WrongPassword!" }),
      });
      expect(badLogin.status).toBe(401);

      // Cross-partner token isolation: Partner A token MUST fail with 401 on Partner B!
      const crossBrandMe = await fetch(`${base1}/api/sim/partner_b/customers/me`, {
        headers: { Cookie: custAToken, "X-Partner-Customer-Request": "1" },
      });
      expect(crossBrandMe.status).toBe(401);

      // Second customer on Partner A for ownership checks
      const reg2 = await fetch(`${base1}/api/sim/partner_a/customers/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Partner-Customer-Request": "1" },
        body: JSON.stringify({
          fullName: "فاطمة العدنية",
          phone: phone2,
          password: "StrongPassword!456",
          deliveryAddress: "صنعاء — الأصبحي",
        }),
      });
      expect(reg2.status).toBe(201);
      custA2Token = reg2.headers.get("set-cookie")!.split(";")[0]!;

      // 3. Targeted price + promotion sync persisted in Partner A DB ONLY (Partner B untouched!)
      const now = Date.now();
      const catSyncKey = `s7-cat-a-${now}`;
      const [catR1, catR2] = await Promise.all([
        fetch(`${base1}/api/sim/partner_a/sync/catalog`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-Partner-Customer-Request": "1", "X-Partner-Sync-Token": syncToken },
          body: JSON.stringify({
            idempotencyKey: catSyncKey,
            syncVersion: 5,
            tenantId: SHARED_ORDURA_IDS.tenantRaydan,
            items: [
              {
                canonicalMenuItemId: SHARED_ORDURA_IDS.itemBurmah,
                internalSku: "SKU-BRG-001",
                externalItemId: "0042-BRG",
                nameAr: "برمة لحم بلدي",
                descriptionAr: "محدّثة عبر S7",
                categoryAr: "الأطباق الرئيسية",
                basePriceMinor: 6_000_000,
                channelPriceMinor: 5_000_000,
                isPublished: true,
                isAvailable: true,
                branchIds: [SHARED_ORDURA_IDS.branchSanaaHadda],
                modifiers: [],
                syncVersion: 5,
              },
            ],
          }),
        }),
        fetch(`${base1}/api/sim/partner_a/sync/catalog`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-Partner-Customer-Request": "1", "X-Partner-Sync-Token": syncToken },
          body: JSON.stringify({
            idempotencyKey: catSyncKey,
            syncVersion: 5,
            tenantId: SHARED_ORDURA_IDS.tenantRaydan,
            items: [
              {
                canonicalMenuItemId: SHARED_ORDURA_IDS.itemBurmah,
                internalSku: "SKU-BRG-001",
                externalItemId: "0042-BRG",
                nameAr: "برمة لحم بلدي",
                descriptionAr: "محدّثة عبر S7",
                categoryAr: "الأطباق الرئيسية",
                basePriceMinor: 6_000_000,
                channelPriceMinor: 5_000_000,
                isPublished: true,
                isAvailable: true,
                branchIds: [SHARED_ORDURA_IDS.branchSanaaHadda],
                modifiers: [],
                syncVersion: 5,
              },
            ],
          }),
        }),
      ]);
      const catOutcomes = [
        ((await catR1.json()) as { outcome: string }).outcome,
        ((await catR2.json()) as { outcome: string }).outcome,
      ].sort();
      // Exactly ONE applied, ONE duplicate ignored under true concurrency!
      expect(catOutcomes).toEqual(["APPLIED", "DUPLICATE_IGNORED"]);

      // Stale version (v2 < v5) rejected!
      const staleRes = await fetch(`${base1}/api/sim/partner_a/sync/catalog`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Partner-Customer-Request": "1", "X-Partner-Sync-Token": syncToken },
        body: JSON.stringify({
          idempotencyKey: `s7-stale-a-${now}`,
          syncVersion: 2,
          tenantId: SHARED_ORDURA_IDS.tenantRaydan,
          items: [
            {
              canonicalMenuItemId: SHARED_ORDURA_IDS.itemBurmah,
              internalSku: "SKU-BRG-001",
              externalItemId: "0042-BRG",
              nameAr: "سعر قديم خاطئ",
              descriptionAr: null,
              categoryAr: "الأطباق الرئيسية",
              basePriceMinor: 1_000_000,
              channelPriceMinor: 1_000_000,
              isPublished: true,
              isAvailable: true,
              branchIds: [SHARED_ORDURA_IDS.branchSanaaHadda],
              modifiers: [],
              syncVersion: 2,
            },
          ],
        }),
      });
      expect((await staleRes.json()) as { outcome: string }).toEqual({
        outcome: "STALE_VERSION_IGNORED",
        appliedCount: 0,
      });

      // Promotion synced to Partner A only
      const promoRes = await fetch(`${base1}/api/sim/partner_a/sync/promotions`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Partner-Customer-Request": "1", "X-Partner-Sync-Token": syncToken },
        body: JSON.stringify({
          idempotencyKey: (promoSyncKey = `s7-promo-key-${now}`),
          syncVersion: 3,
          tenantId: SHARED_ORDURA_IDS.tenantRaydan,
          action: "UPSERT",
          promotion: {
            promotionId: promoId,
            nameAr: "خصم S7 الدائم",
            badgeAr: "خصم 10%",
            discountType: "PERCENTAGE",
            discountValue: 10,
            targetItemIds: [SHARED_ORDURA_IDS.itemBurmah],
            targetBranchIds: [SHARED_ORDURA_IDS.branchSanaaHadda],
            startsAtIso: new Date(now - 60_000).toISOString(),
            endsAtIso: new Date(now + 86_400_000).toISOString(),
            isActive: true,
            syncVersion: 3,
          },
        }),
      });
      expect(promoRes.status).toBe(200);

      // 4. Concurrent order double-submit with same clientRequestId creates EXACTLY ONE order!
      const [ordR1, ordR2] = await Promise.all([
        fetch(`${base1}/api/sim/partner_a/orders`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Cookie: custAToken, "X-Partner-Customer-Request": "1",
          },
          body: JSON.stringify({
            tenantId: SHARED_ORDURA_IDS.tenantRaydan,
            branchId: SHARED_ORDURA_IDS.branchSanaaHadda,
            clientRequestId: custAOrderIdempotency,
            selections: [
              { canonicalMenuItemId: SHARED_ORDURA_IDS.itemBurmah, quantity: 1, modifierIds: [] },
            ],
          }),
        }),
        fetch(`${base1}/api/sim/partner_a/orders`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Cookie: custAToken, "X-Partner-Customer-Request": "1",
          },
          body: JSON.stringify({
            tenantId: SHARED_ORDURA_IDS.tenantRaydan,
            branchId: SHARED_ORDURA_IDS.branchSanaaHadda,
            clientRequestId: custAOrderIdempotency,
            selections: [
              { canonicalMenuItemId: SHARED_ORDURA_IDS.itemBurmah, quantity: 1, modifierIds: [] },
            ],
          }),
        }),
      ]);
      const statuses = [ordR1.status, ordR2.status].sort();
      expect(statuses).toEqual([200, 201]);
      const o1 = (await ordR1.json()) as {
        order: { orderRef: string; totalMinor: number; discountMinor: number; customerName: string };
      };
      const o2 = (await ordR2.json()) as { order: { orderRef: string } };
      expect(o1.order.orderRef).toBe(o2.order.orderRef);
      orderARef = o1.order.orderRef;
      // Channel price 5000 - 10% (500) + 800 delivery = 5300 YER (5_300_000 minor)
      expect(o1.order.discountMinor).toBe(500_000);
      expect(o1.order.totalMinor).toBe(5_300_000);
      expect(o1.order.customerName).toBe("أحمد الصنعاني");

      // Foreign orders are reported as not found.
      const crossCustRead = await fetch(`${base1}/api/sim/partner_a/orders/${orderARef}`, {
        headers: { Cookie: custA2Token, "X-Partner-Customer-Request": "1" },
      });
      expect(crossCustRead.status).toBe(404);
      const crossCustCancel = await fetch(`${base1}/api/sim/partner_a/orders/${orderARef}/status`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: custA2Token, "X-Partner-Customer-Request": "1",
        },
        body: JSON.stringify({ status: "CANCELLED" }),
      });
      expect(crossCustCancel.status).toBe(404);

      // Customer 1 cannot jump status to DELIVERED (403)
      const custForgeStatus = await fetch(`${base1}/api/sim/partner_a/orders/${orderARef}/status`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: custAToken, "X-Partner-Customer-Request": "1",
        },
        body: JSON.stringify({ status: "DELIVERED" }),
      });
      expect(custForgeStatus.status).toBe(403);

      // Partner B DB physically does NOT contain Partner A's order, customer, promo, or v5 price!
      const pbOrderCnt = await poolB.query("SELECT count(*)::int AS c FROM partner_orders WHERE order_ref = $1", [orderARef]);
      expect(pbOrderCnt.rows[0].c).toBe(0);
      const pbCustCnt = await poolB.query("SELECT count(*)::int AS c FROM partner_customers WHERE phone = $1", [phone1]);
      expect(pbCustCnt.rows[0].c).toBe(0);
      const pbCat = await poolB.query(
        "SELECT sync_version::int AS v, base_price_minor::int AS p FROM partner_catalog_items WHERE tenant_id = $1 AND canonical_menu_item_id = $2",
        [SHARED_ORDURA_IDS.tenantRaydan, SHARED_ORDURA_IDS.itemBurmah],
      );
      expect(pbCat.rows[0].v).toBe(1);
      expect(pbCat.rows[0].p).toBe(5_500_000);
    } finally {
      await new Promise<void>((r) => server1.close(() => r()));
    }

    // 5. FULL BFF RESTART: spin up brand-new PgPartnerStore & server instances!
    const store2 = new PgPartnerStore({
      pools: { partner_a: poolA, partner_b: poolB },
      mode: "demo",
      transport: null,
    });
    const server2 = create_partner_sim_server({ store: store2, syncSharedToken: syncToken });
    await new Promise<void>((r) => server2.listen(0, "127.0.0.1", r));
    const base2 = `http://127.0.0.1:${(server2.address() as AddressInfo).port}`;

    try {
      // Customer session survives restart!
      const meAfter = await fetch(`${base2}/api/sim/partner_a/customers/me`, {
        headers: { Cookie: custAToken, "X-Partner-Customer-Request": "1" },
      });
      expect(meAfter.status).toBe(200);
      expect(((await meAfter.json()) as { customer: { phone: string } }).customer.phone).toBe(phone1);

      // Customer's order history survives restart!
      const myOrders = await fetch(`${base2}/api/sim/partner_a/customers/me/orders`, {
        headers: { Cookie: custAToken, "X-Partner-Customer-Request": "1" },
      });
      expect(myOrders.status).toBe(200);
      const list = ((await myOrders.json()) as { orders: Array<{ orderRef: string }> }).orders;
      expect(list.some((o) => o.orderRef === orderARef)).toBe(true);

      // Reconcile digest survives restart with v5 price & active promo!
      const recA = (await (
        await fetch(
          `${base2}/api/sim/partner_a/sync/reconcile?tenant_id=${SHARED_ORDURA_IDS.tenantRaydan}`,
          { headers: { "X-Partner-Sync-Token": syncToken } },
        )
      ).json()) as {
        items: Array<{ canonicalMenuItemId: string; syncVersion: number; channelPriceMinor: number }>;
        promotions: Array<{ promotionId: string }>;
      };
      const burmah = recA.items.find((i) => i.canonicalMenuItemId === SHARED_ORDURA_IDS.itemBurmah);
      expect(burmah?.syncVersion).toBe(5);
      expect(burmah?.channelPriceMinor).toBe(5_000_000);
      expect(recA.promotions.some((p) => p.promotionId === promoId)).toBe(true);

      // Duplicate sync idempotencyKey STILL ignored after restart!
      const replayAfterRestart = await fetch(`${base2}/api/sim/partner_a/sync/promotions`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Partner-Customer-Request": "1", "X-Partner-Sync-Token": syncToken },
        body: JSON.stringify({
          idempotencyKey: promoSyncKey,
          syncVersion: 3,
          tenantId: SHARED_ORDURA_IDS.tenantRaydan,
          action: "UPSERT",
          promotion: {
            promotionId: promoId,
            nameAr: "خصم S7 الدائم",
            badgeAr: "خصم 10%",
            discountType: "PERCENTAGE",
            discountValue: 10,
            targetItemIds: [SHARED_ORDURA_IDS.itemBurmah],
            targetBranchIds: [SHARED_ORDURA_IDS.branchSanaaHadda],
            startsAtIso: new Date(Date.now() - 60_000).toISOString(),
            endsAtIso: new Date(Date.now() + 86_400_000).toISOString(),
            isActive: true,
            syncVersion: 3,
          },
        }),
      });
      expect(replayAfterRestart.status).toBe(200);
      expect(await replayAfterRestart.json()).toEqual({ outcome: "DUPLICATE_IGNORED" });

      // Ensure order ref sequence also stays intact after restart (no collision with orderARef)
      const nextOrderRes = await fetch(`${base2}/api/sim/partner_a/orders`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: custAToken, "X-Partner-Customer-Request": "1" },
        body: JSON.stringify({
          tenantId: SHARED_ORDURA_IDS.tenantRaydan,
          branchId: SHARED_ORDURA_IDS.branchSanaaHadda,
          clientRequestId: `s7-after-restart-${Date.now()}`,
          selections: [
            { canonicalMenuItemId: SHARED_ORDURA_IDS.itemAdaniTea, quantity: 1, modifierIds: [] },
          ],
        }),
      });
      expect(nextOrderRes.status).toBe(201);
      const nextOrder = (await nextOrderRes.json()) as { order: { orderRef: string } };
      expect(nextOrder.order.orderRef).not.toBe(orderARef);

      // Logout revokes persisted session token (survives restart as revoked -> 401!)
      await fetch(`${base2}/api/sim/partner_a/customers/logout`, {
        method: "POST",
        headers: { Cookie: custAToken, "X-Partner-Customer-Request": "1" },
      });
      const afterLogout = await fetch(`${base2}/api/sim/partner_a/customers/me`, {
        headers: { Cookie: custAToken, "X-Partner-Customer-Request": "1" },
      });
      expect(afterLogout.status).toBe(401);

      // Also verify physical PostgreSQL cross-database role denial (`partner_a_app` CANNOT read `partner_b_db`)
      const partnerBUrlWithARole = PARTNER_B_URL.replace(/\/\/[^:]+:/, "//partner_a_app:");
      const crossPool = create_partner_pg_pool({ connectionString: partnerBUrlWithARole });
      try {
        await expect(crossPool.query("SELECT 1")).rejects.toThrow();
      } finally {
        await crossPool.end();
      }
    } finally {
      await new Promise<void>((r) => server2.close(() => r()));
    }
  });
});
