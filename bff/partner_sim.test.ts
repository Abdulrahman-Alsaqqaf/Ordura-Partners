import { with_test_customer_sessions } from "./test_customer_sessions.ts";
import { createHmac } from "node:crypto";
import type { AddressInfo } from "node:net";
import { describe, expect, it, vi } from "vitest";
import { SHARED_ORDURA_IDS } from "../shared/seed_catalog";
import { resolve_effective_item_pricing } from "../shared/pricing";
import {
  build_partner_a_order_upsert_payload,
  build_partner_b_ticket_upsert_payload,
  format_aden_local_timestamp,
} from "./ordura_payload_builders";
import {
  build_dev_auth_signing_input,
  compute_dev_auth_signature,
  DevAuthV1WebhookSigner,
  ProductionWebhookSigner,
  HEADER_DELIVERY_ID,
  HEADER_DEV_SENDER,
  HEADER_SIGNATURE,
  HEADER_TIMESTAMP,
} from "./ordura_signer";
import {
  HttpOrduraDeliveryTransport,
  PartnerSimulatorStore,
  type OutboundDeliveryTransport,
} from "./partner_sim_store";
import { create_partner_sim_server } from "./server";

describe("Partner Simulator BFF — ORDURA Contracts, Idempotency & Partner Sync", () => {
  it("rejects a new order from an active branch outside Sanaa", async () => {
    const store = new PartnerSimulatorStore();
    await expect(store.create_order("partner_a", {
      clientRequestId: "outside-sanaa",
      tenantId: SHARED_ORDURA_IDS.tenantShibam,
      branchId: SHARED_ORDURA_IDS.branchAdenCrater,
      selections: [],
    })).rejects.toMatchObject({ code: "OUTSIDE_SERVICE_AREA" });
  });

  it("computes exact ORDURA-DEV-AUTH-v1 length-prefixed HMAC-SHA256 signatures matching backend intake_service.py", () => {
    const rawBody = Buffer.from('{"hello":"صنعاء"}', "utf-8");
    const signingInput = build_dev_auth_signing_input({
      senderId: "dev_mock_partner_a",
      method: "POST",
      requestTarget: "/api/v1/ingest/mock_partner_a",
      timestampSeconds: 1766570000,
      deliveryId: "dlv-001",
      rawBody,
    });

    const expectedPrefix =
      "18:ORDURA-DEV-AUTH-v1\n" +
      "18:dev_mock_partner_a\n" +
      "4:POST\n" +
      "29:/api/v1/ingest/mock_partner_a\n" +
      "10:1766570000\n" +
      "7:dlv-001\n" +
      `${rawBody.length}:`;
    expect(signingInput.toString("utf-8")).toBe(`${expectedPrefix}{"hello":"صنعاء"}\n`);

    const sig = compute_dev_auth_signature({
      devSecret: "test-secret-32-chars-minimum-value",
      senderId: "dev_mock_partner_a",
      method: "POST",
      requestTarget: "/api/v1/ingest/mock_partner_a",
      timestampSeconds: 1766570000,
      deliveryId: "dlv-001",
      rawBody,
    });
    const manualHmac = createHmac("sha256", "test-secret-32-chars-minimum-value")
      .update(signingInput)
      .digest("hex");
    expect(sig).toBe(manualHmac);
    expect(sig).toMatch(/^[0-9a-f]{64}$/);

    const signer = new DevAuthV1WebhookSigner({
      senderId: "dev_mock_partner_a",
      devSecret: "test-secret-32-chars-minimum-value",
      userAgent: "sim/1.0",
    });
    const headers = signer.sign_headers({
      method: "POST",
      requestTarget: "/api/v1/ingest/mock_partner_a",
      timestampSeconds: 1766570000,
      deliveryId: "dlv-001",
      rawBody,
    });
    expect(headers[HEADER_DEV_SENDER]).toBe("dev_mock_partner_a");
    expect(headers[HEADER_TIMESTAMP]).toBe("1766570000");
    expect(headers[HEADER_DELIVERY_ID]).toBe("dlv-001");
    expect(headers[HEADER_SIGNATURE]).toBe(sig);
  });

  it("enforces mandatory Partner A-only promotion isolation while Partner B keeps normal price, and restores normal price upon expiry", () => {
    const fixedNow = new Date("2026-12-25T12:00:00Z");
    const store = new PartnerSimulatorStore({ nowFn: () => fixedNow });

    // Apply a 20% promotion on برمة لحم بلدي ONLY to Partner A
    const syncRes = store.apply_promotion_sync("partner_a", {
      idempotencyKey: "sync-promo-a-v2",
      syncVersion: 2,
      tenantId: SHARED_ORDURA_IDS.tenantRaydan,
      action: "UPSERT",
      promotion: {
        promotionId: "promo-raydan-burmah-20",
        nameAr: "عرض وصّلي الحصري على البرمة",
        badgeAr: "خصم 20%",
        discountType: "PERCENTAGE",
        discountValue: 20,
        targetItemIds: [SHARED_ORDURA_IDS.itemBurmah],
        targetBranchIds: [SHARED_ORDURA_IDS.branchSanaaHadda],
        startsAtIso: "2026-12-25T00:00:00Z",
        endsAtIso: "2026-12-27T23:59:59Z",
        isActive: true,
        syncVersion: 2,
      },
    });
    expect(syncRes.outcome).toBe("APPLIED");

    // Verify Partner A shows discounted price (4,400 YER instead of 5,500 YER)
    const itemA = store
      .get_catalog("partner_a", SHARED_ORDURA_IDS.tenantRaydan)
      .find((i) => i.canonicalMenuItemId === SHARED_ORDURA_IDS.itemBurmah)!;
    const pricingA = resolve_effective_item_pricing(
      itemA,
      store.get_promotions("partner_a", SHARED_ORDURA_IDS.tenantRaydan),
      SHARED_ORDURA_IDS.branchSanaaHadda,
      fixedNow.getTime(),
    );
    expect(pricingA.originalPriceMinor).toBe(5_500_000);
    expect(pricingA.effectivePriceMinor).toBe(4_400_000);
    expect(pricingA.activePromotion?.promotionId).toBe("promo-raydan-burmah-20");

    // Verify Partner B retains its normal price (5,500 YER) with ZERO active promotion
    const itemB = store
      .get_catalog("partner_b", SHARED_ORDURA_IDS.tenantRaydan)
      .find((i) => i.canonicalMenuItemId === SHARED_ORDURA_IDS.itemBurmah)!;
    const pricingB = resolve_effective_item_pricing(
      itemB,
      store.get_promotions("partner_b", SHARED_ORDURA_IDS.tenantRaydan),
      SHARED_ORDURA_IDS.branchSanaaHadda,
      fixedNow.getTime(),
    );
    expect(pricingB.originalPriceMinor).toBe(5_500_000);
    expect(pricingB.effectivePriceMinor).toBe(5_500_000);
    expect(pricingB.activePromotion).toBeNull();

    // Duplicate sync idempotencyKey is ignored cleanly
    const dupRes = store.apply_promotion_sync("partner_a", {
      idempotencyKey: "sync-promo-a-v2",
      syncVersion: 2,
      tenantId: SHARED_ORDURA_IDS.tenantRaydan,
      action: "UPSERT",
      promotion: {
        promotionId: "promo-raydan-burmah-20",
        nameAr: "عرض وصّلي الحصري على البرمة",
        badgeAr: "خصم 20%",
        discountType: "PERCENTAGE",
        discountValue: 20,
        targetItemIds: [SHARED_ORDURA_IDS.itemBurmah],
        targetBranchIds: [SHARED_ORDURA_IDS.branchSanaaHadda],
        startsAtIso: "2026-12-25T00:00:00Z",
        endsAtIso: "2026-12-27T23:59:59Z",
        isActive: true,
        syncVersion: 2,
      },
    });
    expect(dupRes.outcome).toBe("DUPLICATE_IGNORED");

    // Stale syncVersion (1 < 2) cannot overwrite newer promotion state
    const staleRes = store.apply_promotion_sync("partner_a", {
      idempotencyKey: "sync-promo-a-stale-v1",
      syncVersion: 1,
      tenantId: SHARED_ORDURA_IDS.tenantRaydan,
      action: "EXPIRE",
      promotion: {
        promotionId: "promo-raydan-burmah-20",
        nameAr: "عرض قديم",
        badgeAr: "خصم 10%",
        discountType: "PERCENTAGE",
        discountValue: 10,
        targetItemIds: [SHARED_ORDURA_IDS.itemBurmah],
        targetBranchIds: [SHARED_ORDURA_IDS.branchSanaaHadda],
        startsAtIso: "2026-12-25T00:00:00Z",
        endsAtIso: "2026-12-27T23:59:59Z",
        isActive: false,
        syncVersion: 1,
      },
    });
    expect(staleRes.outcome).toBe("STALE_VERSION_IGNORED");

    // Newer version (3) expires the promotion -> Partner A returns to normal price 5,500 YER
    const expireRes = store.apply_promotion_sync("partner_a", {
      idempotencyKey: "sync-promo-a-expire-v3",
      syncVersion: 3,
      tenantId: SHARED_ORDURA_IDS.tenantRaydan,
      action: "EXPIRE",
      promotion: {
        promotionId: "promo-raydan-burmah-20",
        nameAr: "عرض وصّلي الحصري على البرمة",
        badgeAr: "خصم 20%",
        discountType: "PERCENTAGE",
        discountValue: 20,
        targetItemIds: [SHARED_ORDURA_IDS.itemBurmah],
        targetBranchIds: [SHARED_ORDURA_IDS.branchSanaaHadda],
        startsAtIso: "2026-12-25T00:00:00Z",
        endsAtIso: "2026-12-27T23:59:59Z",
        isActive: false,
        syncVersion: 3,
      },
    });
    expect(expireRes.outcome).toBe("APPLIED");

    const pricingAAfterExpiry = resolve_effective_item_pricing(
      itemA,
      store.get_promotions("partner_a", SHARED_ORDURA_IDS.tenantRaydan),
      SHARED_ORDURA_IDS.branchSanaaHadda,
      fixedNow.getTime(),
    );
    expect(pricingAAfterExpiry.effectivePriceMinor).toBe(5_500_000);
    expect(pricingAAfterExpiry.activePromotion).toBeNull();
  });

  it("handles transient 503/429 retries safely with stable delivery_id (IDM-5) and builds exact Partner A & B payloads", async () => {
    const fixedNow = new Date("2026-12-25T10:00:00Z");
    let callCount = 0;
    const sentDeliveryIds: string[] = [];
    const sentBodies: string[] = [];

    const transport: OutboundDeliveryTransport = {
      send_webhook: vi.fn(async (params) => {
        callCount += 1;
        sentDeliveryIds.push(params.deliveryId);
        sentBodies.push(params.rawBody.toString("utf-8"));
        if (callCount === 1) {
          return {
            ok: false,
            httpStatus: 503,
            rawEventId: null,
            retryAfterSeconds: 1,
            errorMessage: "DB_TRANSIENT_ERROR",
          };
        }
        if (callCount === 2) {
          return {
            ok: false,
            httpStatus: 429,
            rawEventId: null,
            retryAfterSeconds: 1,
            errorMessage: "RATE_LIMIT_EXCEEDED",
          };
        }
        return {
          ok: true,
          httpStatus: 202,
          rawEventId: "3fa85f64-5717-4562-b3fc-2c963f66afa6",
          retryAfterSeconds: null,
          errorMessage: null,
        };
      }),
      fetch_receipt: vi.fn(async () => ({ ok: true, derivedState: "SETTLED" })),
    };

    const store = new PartnerSimulatorStore({
      transport,
      nowFn: () => fixedNow,
      maxAutoRetries: 3,
      sleepFn: async () => undefined,
    });

    const created = await store.create_order("partner_a", {
      tenantId: SHARED_ORDURA_IDS.tenantRaydan,
      branchId: SHARED_ORDURA_IDS.branchSanaaHadda,
      clientRequestId: "req-idem-001",
      selections: [
        {
          canonicalMenuItemId: SHARED_ORDURA_IDS.itemBurmah,
          quantity: 1,
          modifierIds: ["mod-malawaj"],
        },
      ],
    });

    expect(created.isDuplicateClientRequest).toBe(false);
    expect(created.order.totalMinor).toBe(6_900_000); // 5500 + 600 + 800 delivery
    expect(created.order.deliveries[0]?.attempts).toBe(3);
    expect(created.order.deliveries[0]?.state).toBe("SETTLED");
    // All 3 retry attempts reused the exact same deliveryId & rawBody bytes (IDM-5 safe)
    expect(new Set(sentDeliveryIds).size).toBe(1);
    expect(new Set(sentBodies).size).toBe(1);

    // Repeating same clientRequestId returns existing order without duplicating
    const repeat = await store.create_order("partner_a", {
      tenantId: SHARED_ORDURA_IDS.tenantRaydan,
      branchId: SHARED_ORDURA_IDS.branchSanaaHadda,
      clientRequestId: "req-idem-001",
      selections: [
        {
          canonicalMenuItemId: SHARED_ORDURA_IDS.itemBurmah,
          quantity: 1,
          modifierIds: ["mod-malawaj"],
        },
      ],
    });
    expect(repeat.isDuplicateClientRequest).toBe(true);
    expect(repeat.order.orderRef).toBe(created.order.orderRef);

    // Verify exact Partner A nested & Partner B flat local-time payload structures
    const paPayload = build_partner_a_order_upsert_payload({
      order: created.order,
      eventId: "evt-1",
      occurredAtIso: fixedNow.toISOString(),
    });
    expect((paPayload.order as Record<string, unknown>).currency).toBe("YER");
    expect(
      ((paPayload.order as Record<string, unknown>).totals as Record<string, unknown>).total,
    ).toBe("6900.000");

    const pbPayload = build_partner_b_ticket_upsert_payload({
      order: { ...created.order, brand: "partner_b", sourceStatusRaw: "10_NEW" },
      noticeId: null,
      occurredAtIso: fixedNow.toISOString(),
    });
    expect(pbPayload.notice_kind).toBe("TICKET_CREATE");
    expect(pbPayload.created_local_time).toBe(format_aden_local_timestamp(fixedNow.toISOString()));
    expect(pbPayload.created_local_time).toBe("2026-12-25T13:00:00"); // UTC+3 Asia/Aden
    expect(pbPayload.notice_id).toBeUndefined();
    expect(pbPayload.grand_total).toBe("6900.000");
  });

  it("serves BFF HTTP routes with sync token protection and dual Partner A / Partner B isolation", async () => {
    const fixedNow = new Date("2026-12-25T12:00:00Z");
    const store = new PartnerSimulatorStore({ nowFn: () => fixedNow });
    const server = create_partner_sim_server({
      store: with_test_customer_sessions(store),
      syncSharedToken: "sync-secret-test-token",
    });

    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", () => resolve());
    });
    const addr = server.address() as AddressInfo;
    const base = `http://127.0.0.1:${addr.port}`;

    try {
      const healthRes = await fetch(`${base}/api/sim/health`);
      expect(healthRes.status).toBe(200);
      const healthJson = (await healthRes.json()) as { status: string; brands: string[] };
      expect(healthJson.status).toBe("healthy");
      expect(healthJson.brands).toEqual(["partner_a", "partner_b"]);

      // Unauthorized sync call must be rejected with 401
      const unauthRes = await fetch(`${base}/api/sim/partner_a/sync/promotions`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Partner-Customer-Request": "1" },
        body: JSON.stringify({}),
      });
      expect(unauthRes.status).toBe(401);

      // Authorized promotion sync targets Partner A only
      const syncRes = await fetch(`${base}/api/sim/partner_a/sync/promotions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json", "X-Partner-Customer-Request": "1",
          "X-Partner-Sync-Token": "sync-secret-test-token",
        },
        body: JSON.stringify({
          idempotencyKey: "http-promo-a-v2",
          syncVersion: 2,
          tenantId: SHARED_ORDURA_IDS.tenantRaydan,
          action: "UPSERT",
          promotion: {
            promotionId: "promo-http-a-20",
            nameAr: "خصم HTTP حصري",
            badgeAr: "خصم 20%",
            discountType: "PERCENTAGE",
            discountValue: 20,
            targetItemIds: [SHARED_ORDURA_IDS.itemBurmah],
            targetBranchIds: [SHARED_ORDURA_IDS.branchSanaaHadda],
            startsAtIso: "2026-12-25T00:00:00Z",
            endsAtIso: "2026-12-27T23:59:59Z",
            isActive: true,
            syncVersion: 2,
          },
        }),
      });
      expect(syncRes.status).toBe(200);
      expect(await syncRes.json()).toEqual({ outcome: "APPLIED" });

      // Reconcile digest verifies Partner A has 1 active promo while Partner B has 0
      const recA = (await (
        await fetch(
          `${base}/api/sim/partner_a/sync/reconcile?tenant_id=${SHARED_ORDURA_IDS.tenantRaydan}`,
          { headers: { "X-Partner-Sync-Token": "sync-secret-test-token" } },
        )
      ).json()) as { promotions: unknown[] };
      const recB = (await (
        await fetch(
          `${base}/api/sim/partner_b/sync/reconcile?tenant_id=${SHARED_ORDURA_IDS.tenantRaydan}`,
          { headers: { "X-Partner-Sync-Token": "sync-secret-test-token" } },
        )
      ).json()) as { promotions: unknown[] };
      expect(recA.promotions).toHaveLength(1);
      expect(recB.promotions).toHaveLength(0);

      // Order creation over HTTP applies Partner A discount (4,400 + 800 delivery = 5,200 YER)
      const orderRes = await fetch(`${base}/api/sim/partner_a/orders`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Partner-Customer-Request": "1", Cookie: "__Secure-ordura-partner_a=owner-partner_a" },
        body: JSON.stringify({
          tenantId: SHARED_ORDURA_IDS.tenantRaydan,
          branchId: SHARED_ORDURA_IDS.branchSanaaHadda,
          clientRequestId: "http-order-001",
          selections: [
            {
              canonicalMenuItemId: SHARED_ORDURA_IDS.itemBurmah,
              quantity: 1,
              modifierIds: [],
            },
          ],
        }),
      });
      expect(orderRes.status).toBe(201);
      const orderJson = (await orderRes.json()) as {
        order: { totalMinor: number; discountMinor: number };
      };
      expect(orderJson.order.discountMinor).toBe(1_100_000);
      expect(orderJson.order.totalMinor).toBe(5_200_000);
    } finally {
      await new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
    }
  });
  it.each(["partner_a", "partner_b"] as const)(
    "restricts customer orders and service operations for %s",
    async (brand) => {
      const store = with_test_customer_sessions(new PartnerSimulatorStore({ cancelWindowMs: 60_000 }));
      const otherBrand = brand === "partner_a" ? "partner_b" : "partner_a";
      const operatorToken = "operator-" + brand;
      const syncToken = "local-sync-service";
      const server = create_partner_sim_server({
        store,
        syncSharedToken: syncToken,
        operationsTokens: { partner_a: "operator-partner_a", partner_b: "operator-partner_b" },
      });
      await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
      const base = "http://127.0.0.1:" + (server.address() as AddressInfo).port + "/api/sim/" + brand;
      const owner = { Cookie: "__Secure-ordura-" + brand + "=owner-" + brand, "X-Partner-Customer-Request": "1" };
      const other = { Cookie: "__Secure-ordura-" + brand + "=other-" + brand, "X-Partner-Customer-Request": "1" };
      const post = (path: string, body: object, headers: Record<string, string> = {}) => fetch(base + path, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Partner-Customer-Request": "1", ...headers },
        body: JSON.stringify(body),
      });

      try {
        const checkout = {
          tenantId: SHARED_ORDURA_IDS.tenantRaydan,
          branchId: SHARED_ORDURA_IDS.branchSanaaHadda,
          clientRequestId: "order-authorization-fixture",
          selections: [{ canonicalMenuItemId: SHARED_ORDURA_IDS.itemBurmah, quantity: 1, modifierIds: [] }],
        };
        expect((await post("/orders", checkout)).status).toBe(401);
        const missingProof = await fetch(base + "/orders", {
          method: "POST",
          headers: { "Content-Type": "application/json", Cookie: owner.Cookie },
          body: JSON.stringify(checkout),
        });
        expect(missingProof.status).toBe(403);
        expect((await post("/orders", checkout, { ...owner, "Sec-Fetch-Site": "same-site" })).status).toBe(403);
        const created = await post("/orders", checkout, owner);
        expect(created.status).toBe(201);
        const { order } = await created.json();
        const path = "/orders/" + order.orderRef;

        const publicData = await (await fetch(base + "/bootstrap")).json();
        expect(publicData.restaurants.length).toBeGreaterThan(0);
        expect(publicData.orders).toEqual([]);
        expect(publicData.syncAuditLog).toEqual([]);
        expect((await fetch(base + path)).status).toBe(401);
        expect((await fetch(base + path, { headers: other })).status).toBe(404);
        expect((await fetch(base + path, { headers: owner })).status).toBe(200);
        const personal = await (await fetch(base + "/customers/me/orders", { headers: owner })).json();
        const unrelated = await (await fetch(base + "/customers/me/orders", { headers: other })).json();
        expect(personal.orders.map((entry: { orderRef: string }) => entry.orderRef)).toEqual([order.orderRef]);
        expect(unrelated.orders).toEqual([]);
        expect((await post("/orders", checkout, owner)).status).toBe(200);
        expect((await post("/orders", checkout, other)).status).toBe(409);
        expect((await post(path + "/receipts/refresh", {}, other)).status).toBe(404);
        expect((await post(path + "/retry", { deliveryId: "fixture" }, owner)).status).toBe(401);

        const update = { status: "PREPARING" };
        expect((await post(path + "/status", update)).status).toBe(401);
        expect((await post(path + "/status", update, owner)).status).toBe(403);
        expect((await post(path + "/status", { status: "CANCELLED" }, other)).status).toBe(404);
        expect((await post(path + "/status", update, { "X-Partner-Operations-Token": "operator-" + otherBrand })).status).toBe(401);
        expect((await post(path + "/status", update, { "X-Partner-Operations-Token": syncToken })).status).toBe(401);
        expect((await post("/sync/order-status", update)).status).toBe(401);

        const advanced = await post(path + "/status", update, { "X-Partner-Operations-Token": operatorToken });
        expect(advanced.status).toBe(200);
        expect((await advanced.json()).order.status).toBe("PREPARING");
        expect((await post(path + "/status", { status: "CANCELLED" }, owner)).status).toBe(409);
        const second = await post("/orders", { ...checkout, clientRequestId: "customer-cancel-fixture" }, owner);
        expect(second.status).toBe(201);
        const { order: secondOrder } = await second.json();
        const cancelled = await post("/orders/" + secondOrder.orderRef + "/status", { status: "CANCELLED" }, owner);
        expect(cancelled.status).toBe(200);
        expect((await cancelled.json()).order.status).toBe("CANCELLED");
      } finally {
        await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
      }
    },
  );

});

it("signs OD-07 receipts and fails closed for restaurants without a signing key", async () => {
  const secret = "a5".repeat(32);
  const signer = new ProductionWebhookSigner("example-wassali", secret);
  const requestTarget = "/api/v1/ingest/events/11111111-1111-1111-1111-111111111111";
  const method = "GET";
  const deliveryId = "receipt-check";
  const timestampSeconds = 1766570000;
  const headers = signer.sign_headers({ method, requestTarget, deliveryId, timestampSeconds, rawBody: Buffer.alloc(0) });
  const framed = [signer.protocolName, "example-wassali", method, requestTarget, String(timestampSeconds), deliveryId, ""]
    .map((part) => Buffer.byteLength(part) + ":" + part + "\n").join("");
  expect(headers["X-Ordura-Signature"]).toBe(createHmac("sha256", Buffer.from(secret, "hex")).update(framed).digest("hex"));
  expect(headers["X-Ordura-Dev-Sender"]).toBeUndefined();
  const fetchImpl = vi.fn<typeof fetch>();
  const transport = new HttpOrduraDeliveryTransport({
    baseUrl: "https://ordura.example", signers: {}, mode: "live", fetchImpl,
    signersByTenant: { "restaurant-one": { partner_a: signer } },
  });
  const receipt = await transport.fetch_receipt({
    brand: "partner_a", tenantId: "restaurant-two", rawEventId: "11111111-1111-1111-1111-111111111111",
  });
  expect(receipt.ok).toBe(false);
  expect(fetchImpl).not.toHaveBeenCalled();
});
