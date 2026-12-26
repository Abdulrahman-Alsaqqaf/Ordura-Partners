import { with_test_customer_sessions } from "./test_customer_sessions.ts";
import { createHmac, createHash, randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { spawn } from "node:child_process";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { SHARED_ORDURA_IDS } from "../shared/seed_catalog.ts";
import { DevAuthV1WebhookSigner, encode_length_prefixed_parts } from "./ordura_signer.ts";
import { HttpOrduraDeliveryTransport, PartnerSimulatorStore } from "./partner_sim_store.ts";
import { create_partner_sim_server } from "./server.ts";

/**
 * Automated End-to-End Integration Tests verifying Ordura-Partners BFF against an HTTP server
 * enforcing ORDURA's exact `v2.3.0` contract (`phase2_backend_api_contract.md §4`):
 * - `ORDURA-DEV-AUTH-v1` length-prefixed HMAC-SHA256 verification (POST & GET empty body)
 * - `IDM-5` duplicate fingerprint dedup (same delivery_id + raw_body -> same raw_event_id)
 * - Scoped 8-field `ReceiptResponse` with cross-tenant / cross-integration `404` isolation
 * - Fail-closed `401` on invalid signature, `429` Retry-After, `503` transient recovery
 * - Fail-closed `PARTNER_BFF_MODE=live` when signers/URL/sync-token are missing
 * - Native Node.js 24 startup of `bff/server.ts`
 */

interface SenderBinding {
  readonly tenantId: string;
  readonly integrationId: string;
  readonly sourceId: string;
  readonly sourceCode: string;
  readonly devSecret: string;
}

interface StoredRawEvent {
  readonly rawEventId: string;
  readonly tenantId: string;
  readonly integrationId: string;
  readonly sourceCode: string;
  derivedState: string;
  finalReason: string | null;
  succeededJobsCount: number;
  rejectedJobsCount: number;
  cancelledJobsCount: number;
  readonly receivedAt: string;
  updatedAt: string;
}

function read_raw(req: IncomingMessage): Promise<Buffer> {
  return new Promise((resolveBuf, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (c) => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)));
    req.on("end", () => resolveBuf(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

function verify_ordura_dev_auth(params: {
  readonly bindings: Readonly<Record<string, SenderBinding>>;
  readonly method: "POST" | "GET";
  readonly requestTarget: string;
  readonly headers: IncomingMessage["headers"];
  readonly rawBody: Buffer;
  readonly expectedSourceCode?: string;
}): SenderBinding | null {
  const senderId = String(params.headers["x-ordura-dev-sender"] ?? "");
  const timestamp = String(params.headers["x-ordura-timestamp"] ?? "");
  const deliveryId = String(params.headers["x-ordura-delivery-id"] ?? "");
  const signature = String(params.headers["x-ordura-signature"] ?? "");

  const binding = params.bindings[senderId];
  if (!binding || !/^\d{1,15}$/.test(timestamp) || !deliveryId || !/^[0-9a-f]{64}$/.test(signature)) {
    return null;
  }
  if (params.expectedSourceCode && binding.sourceCode !== params.expectedSourceCode) {
    return null;
  }
  const canonical = encode_length_prefixed_parts([
    Buffer.from("ORDURA-DEV-AUTH-v1", "ascii"),
    Buffer.from(senderId, "utf-8"),
    Buffer.from(params.method, "ascii"),
    Buffer.from(params.requestTarget, "utf-8"),
    Buffer.from(timestamp, "ascii"),
    Buffer.from(deliveryId, "utf-8"),
    params.rawBody,
  ]);
  const expected = createHmac("sha256", Buffer.from(binding.devSecret, "utf-8"))
    .update(canonical)
    .digest("hex");
  return expected === signature ? binding : null;
}

function compute_idm5(binding: SenderBinding, deliveryId: string, rawBody: Buffer): string {
  const canonical = encode_length_prefixed_parts([
    Buffer.from("ORDURA-IDM5-FINGERPRINT-v1", "ascii"),
    Buffer.from(binding.tenantId, "ascii"),
    Buffer.from(binding.integrationId, "ascii"),
    Buffer.from(binding.sourceId, "ascii"),
    Buffer.from(deliveryId, "utf-8"),
    rawBody,
  ]);
  return createHash("sha256").update(canonical).digest("hex");
}

function create_contract_ordura_server(options: {
  readonly bindings: Readonly<Record<string, SenderBinding>>;
  readonly failNextWith?: number[];
}) {
  const eventsById = new Map<string, StoredRawEvent>();
  const eventIdByFingerprint = new Map<string, string>();
  const receivedPayloads: Array<{ sourceCode: string; tenantId: string; body: Record<string, unknown> }> = [];
  const transientQueue = [...(options.failNextWith ?? [])];

  const sendJson = (res: ServerResponse, code: number, body: unknown, extra?: Record<string, string>) => {
    res.writeHead(code, { "Content-Type": "application/json", "X-Partner-Customer-Request": "1", ...(extra ?? {}) });
    res.end(JSON.stringify(body));
  };

  const server = createServer(async (req, res) => {
    const method = (req.method ?? "GET").toUpperCase() as "POST" | "GET";
    const target = req.url ?? "/";
    const rawBody = await read_raw(req);

    const ingestMatch = /^\/api\/v1\/ingest\/([a-z0-9_-]+)$/.exec(target);
    if (method === "POST" && ingestMatch && ingestMatch[1]) {
      const sourceCode = ingestMatch[1];
      const binding = verify_ordura_dev_auth({
        bindings: options.bindings,
        method: "POST",
        requestTarget: target,
        headers: req.headers,
        rawBody,
        expectedSourceCode: sourceCode,
      });
      if (!binding) {
        sendJson(res, 401, { status: "UNAUTHORIZED", reason_code: "INTAKE_AUTH_FAILED" });
        return;
      }

      const forced = transientQueue.shift();
      if (forced === 429) {
        sendJson(res, 429, { status: "RATE_LIMITED", reason_code: "RATE_LIMIT_EXCEEDED" }, { "Retry-After": "1" });
        return;
      }
      if (forced === 503) {
        sendJson(res, 503, { status: "UNAVAILABLE", reason_code: "DB_TRANSIENT_ERROR" });
        return;
      }

      const deliveryId = String(req.headers["x-ordura-delivery-id"] ?? "");
      const fp = compute_idm5(binding, deliveryId, rawBody);
      const existingId = eventIdByFingerprint.get(fp);
      if (existingId) {
        sendJson(res, 202, { raw_event_id: existingId, status: "ACCEPTED" });
        return;
      }

      const parsed = JSON.parse(rawBody.toString("utf-8")) as Record<string, unknown>;
      receivedPayloads.push({ sourceCode, tenantId: binding.tenantId, body: parsed });

      const rawEventId = randomUUID();
      const nowIso = new Date().toISOString();
      eventIdByFingerprint.set(fp, rawEventId);
      eventsById.set(rawEventId, {
        rawEventId,
        tenantId: binding.tenantId,
        integrationId: binding.integrationId,
        sourceCode,
        derivedState: "RECEIVED",
        finalReason: null,
        succeededJobsCount: 0,
        rejectedJobsCount: 0,
        cancelledJobsCount: 0,
        receivedAt: nowIso,
        updatedAt: nowIso,
      });
      sendJson(res, 202, { raw_event_id: rawEventId, status: "ACCEPTED" });
      return;
    }

    const receiptMatch = /^\/api\/v1\/ingest\/events\/([0-9a-f-]+)$/.exec(target);
    if (method === "GET" && receiptMatch && receiptMatch[1]) {
      if (rawBody.length > 0) {
        sendJson(res, 400, { status: "REJECTED", reason_code: "GET_BODY_NOT_ALLOWED" });
        return;
      }
      const binding = verify_ordura_dev_auth({
        bindings: options.bindings,
        method: "GET",
        requestTarget: target,
        headers: req.headers,
        rawBody,
      });
      if (!binding) {
        sendJson(res, 401, { status: "UNAUTHORIZED", reason_code: "INTAKE_AUTH_FAILED" });
        return;
      }
      const evt = eventsById.get(receiptMatch[1]);
      if (!evt || evt.tenantId !== binding.tenantId || evt.integrationId !== binding.integrationId) {
        sendJson(res, 404, { detail: "Raw event not found." });
        return;
      }
      sendJson(res, 200, {
        raw_event_id: evt.rawEventId,
        derived_state: evt.derivedState,
        final_reason: evt.finalReason,
        succeeded_jobs_count: evt.succeededJobsCount,
        rejected_jobs_count: evt.rejectedJobsCount,
        cancelled_jobs_count: evt.cancelledJobsCount,
        received_at: evt.receivedAt,
        updated_at: evt.updatedAt,
      });
      return;
    }

    sendJson(res, 404, { detail: "Not found" });
  });

  return { server, eventsById, receivedPayloads };
}

describe("Ordura-Partners BFF <-> ORDURA API Contract Integration Tests", () => {
  const bindings: Record<string, SenderBinding> = {
    dev_mock_partner_a: {
      tenantId: SHARED_ORDURA_IDS.tenantRaydan,
      integrationId: "aaaa1111-1111-4111-8111-111111111101",
      sourceId: "bbbb1111-1111-4111-8111-111111111101",
      sourceCode: "mock_partner_a",
      devSecret: "synthetic-partner-a-secret-32-chars!!",
    },
    dev_mock_partner_b: {
      tenantId: SHARED_ORDURA_IDS.tenantRaydan,
      integrationId: "aaaa2222-2222-4222-8222-222222222202",
      sourceId: "bbbb2222-2222-4222-8222-222222222202",
      sourceCode: "mock_partner_b",
      devSecret: "synthetic-partner-b-secret-32-chars!!",
    },
  };

  it("completes full Partner A and Partner B order lifecycles with IDM-5 dedup, transient retry, receipt refresh, and cross-integration 404 isolation", async () => {
    const ordura = create_contract_ordura_server({ bindings, failNextWith: [503, 429] });
    await new Promise<void>((r) => ordura.server.listen(0, "127.0.0.1", r));
    const orduraBase = `http://127.0.0.1:${(ordura.server.address() as AddressInfo).port}`;

    const transport = new HttpOrduraDeliveryTransport({
      baseUrl: orduraBase,
      mode: "live",
      signers: {
        partner_a: new DevAuthV1WebhookSigner({
          senderId: "dev_mock_partner_a",
          devSecret: bindings.dev_mock_partner_a!.devSecret,
          userAgent: "ordura-partner-a-bff/test",
        }),
        partner_b: new DevAuthV1WebhookSigner({
          senderId: "dev_mock_partner_b",
          devSecret: bindings.dev_mock_partner_b!.devSecret,
          userAgent: "ordura-partner-b-bff/test",
        }),
      },
    });
    const store = new PartnerSimulatorStore({
      transport,
      mode: "live",
      maxAutoRetries: 3,
      sleepFn: async () => undefined,
      storeIdOverrides: {
        partner_a: { alphaMain: "MOCK-A-STORE-101" },
        partner_b: { alphaMain: "MOCK-B-OUTLET-202" },
      },
    });
    const bff = create_partner_sim_server({
      store: with_test_customer_sessions(store),
      syncSharedToken: "live-sync-token-secret",
      operationsTokens: { partner_a: "integration-operator-a", partner_b: "integration-operator-b" },
    });
    await new Promise<void>((r) => bff.listen(0, "127.0.0.1", r));
    const bffBase = `http://127.0.0.1:${(bff.address() as AddressInfo).port}`;

    try {
      // 1. Health check reports live mode and both signers configured (zero secrets leaked)
      const health = (await (await fetch(`${bffBase}/api/sim/health`)).json()) as Record<string, unknown>;
      expect(health.mode).toBe("live");
      expect(health.orduraConfigured).toEqual({ partner_a: true, partner_b: true });

      // 2. Partner A creates order -> survives 503 + 429 retries -> ACCEPTED (RECEIVED)
      const paOrderRes = await fetch(`${bffBase}/api/sim/partner_a/orders`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Partner-Customer-Request": "1", Cookie: "__Secure-ordura-partner_a=owner-partner_a" },
        body: JSON.stringify({
          tenantId: SHARED_ORDURA_IDS.tenantRaydan,
          branchId: SHARED_ORDURA_IDS.branchSanaaHadda,
          clientRequestId: "it-pa-001",
          selections: [{ canonicalMenuItemId: SHARED_ORDURA_IDS.itemBurmah, quantity: 1, modifierIds: [] }],
        }),
      });
      expect(paOrderRes.status).toBe(201);
      const paJson = (await paOrderRes.json()) as { order: { orderRef: string; deliveries: Array<{ deliveryId: string; attempts: number; state: string; orduraRawEventId: string }> } };
      const paOrder = paJson.order;
      expect(paOrder.deliveries[0]!.attempts).toBe(3);
      expect(paOrder.deliveries[0]!.state).toBe("ACCEPTED");
      const paRawEventId = paOrder.deliveries[0]!.orduraRawEventId;

      // Verify exact store_id override reached ORDURA
      expect((ordura.receivedPayloads[0]!.body.merchant as Record<string, unknown>).store_id).toBe("MOCK-A-STORE-101");

      // 3. Simulate worker settlement and poll refresh_receipts through BFF
      ordura.eventsById.get(paRawEventId)!.derivedState = "SETTLED";
      ordura.eventsById.get(paRawEventId)!.succeededJobsCount = 1;
      const refreshedRes = await fetch(
        `${bffBase}/api/sim/partner_a/orders/${paOrder.orderRef}/receipts/refresh`,
        { method: "POST", headers: { Cookie: "__Secure-ordura-partner_a=owner-partner_a", "X-Partner-Customer-Request": "1" } },
      );
      expect(refreshedRes.status).toBe(200);
      const refreshed = (await refreshedRes.json()) as { order: { deliveries: Array<{ state: string; orduraDerivedState: string; orduraSucceededJobsCount: number }> } };
      expect(refreshed.order.deliveries[0]!.state).toBe("SETTLED");
      expect(refreshed.order.deliveries[0]!.orduraDerivedState).toBe("SETTLED");
      expect(refreshed.order.deliveries[0]!.orduraSucceededJobsCount).toBe(1);

      // 4. Duplicate IDM-5 replay returns the EXACT same raw_event_id and writes 0 duplicate rows
      const beforeCount = ordura.receivedPayloads.length;
      const dupRes = await fetch(`${bffBase}/api/sim/partner_a/orders/${paOrder.orderRef}/duplicate`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Partner-Customer-Request": "1", "X-Partner-Operations-Token": "integration-operator-a" },
        body: JSON.stringify({ deliveryId: paOrder.deliveries[0]!.deliveryId }),
      });
      expect(dupRes.status).toBe(200);
      const dupJson = (await dupRes.json()) as { order: { deliveries: Array<{ orduraRawEventId: string; isDuplicateReplay: boolean }> } };
      expect(dupJson.order.deliveries[1]!.orduraRawEventId).toBe(paRawEventId);
      expect(dupJson.order.deliveries[1]!.isDuplicateReplay).toBe(true);
      expect(ordura.receivedPayloads.length).toBe(beforeCount);

      // 5. Partner A STATUS_CHANGE carries revision_seq (VERSION freshness mode safe)
      const stRes = await fetch(`${bffBase}/api/sim/partner_a/orders/${paOrder.orderRef}/status`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Partner-Customer-Request": "1", "X-Partner-Operations-Token": "integration-operator-a" },
        body: JSON.stringify({ status: "PENDING_CONFIRMATION" }),
      });
      expect(stRes.status).toBe(200);
      const lastPa = ordura.receivedPayloads[ordura.receivedPayloads.length - 1]!;
      expect((lastPa.body.order as Record<string, unknown>).revision_seq).toBe(2);
      expect((lastPa.body.order as Record<string, unknown>).status).toBe("STORE_ACCEPTED");

      // 6. Partner B creates order (flat local-time payload + MOCK-B-OUTLET-202)
      const pbOrderRes = await fetch(`${bffBase}/api/sim/partner_b/orders`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Partner-Customer-Request": "1", Cookie: "__Secure-ordura-partner_b=owner-partner_b" },
        body: JSON.stringify({
          tenantId: SHARED_ORDURA_IDS.tenantRaydan,
          branchId: SHARED_ORDURA_IDS.branchSanaaHadda,
          clientRequestId: "it-pb-001",
          omitPartnerBNoticeId: true,
          selections: [{ canonicalMenuItemId: SHARED_ORDURA_IDS.itemBurmah, quantity: 1, modifierIds: [] }],
        }),
      });
      expect(pbOrderRes.status).toBe(201);
      const pbPayload = ordura.receivedPayloads[ordura.receivedPayloads.length - 1]!;
      expect(pbPayload.sourceCode).toBe("mock_partner_b");
      expect(pbPayload.body.vendor_outlet_code).toBe("MOCK-B-OUTLET-202");
      expect(pbPayload.body.notice_id).toBeUndefined();

      // 7. Cross-integration isolation: Partner B CANNOT read Partner A's receipt (404)
      const crossRead = await transport.fetch_receipt({
        brand: "partner_b",
        rawEventId: paRawEventId,
      });
      expect(crossRead.ok).toBe(false);
      expect(crossRead.httpStatus).toBe(404);
    } finally {
      await new Promise<void>((r) => bff.close(() => r()));
      await new Promise<void>((r) => ordura.server.close(() => r()));
    }
  });

  it("fails CLOSED in live mode when signing credentials, ORDURA URL, or sync token are missing", async () => {
    const liveStoreMissing = new PartnerSimulatorStore({
      mode: "live",
      transport: new HttpOrduraDeliveryTransport({ baseUrl: "", signers: {}, mode: "live" }),
    });
    const orderRes = await liveStoreMissing.create_order("partner_a", {
      tenantId: SHARED_ORDURA_IDS.tenantRaydan,
      branchId: SHARED_ORDURA_IDS.branchSanaaHadda,
      clientRequestId: "live-missing-001",
      selections: [{ canonicalMenuItemId: SHARED_ORDURA_IDS.itemBurmah, quantity: 1, modifierIds: [] }],
    });
    expect(orderRes.order.deliveries[0]!.state).toBe("FAILED");
    expect(orderRes.order.deliveries[0]!.httpStatus).toBe(503);
    expect(orderRes.order.deliveries[0]!.lastError).toBe("LIVE_CONFIG_MISSING_ORDURA_URL");

    // /sync/* fails closed (401) in live mode when syncSharedToken is unset/placeholder
    const bffNoSyncTok = create_partner_sim_server({
      store: liveStoreMissing,
      syncSharedToken: "REPLACE_WITH_LOCAL_SYNC_TOKEN",
    });
    await new Promise<void>((r) => bffNoSyncTok.listen(0, "127.0.0.1", r));
    const bffBase = `http://127.0.0.1:${(bffNoSyncTok.address() as AddressInfo).port}`;
    try {
      const syncAttempt = await fetch(`${bffBase}/api/sim/partner_a/sync/status`);
      expect(syncAttempt.status).toBe(401);
    } finally {
      await new Promise<void>((r) => bffNoSyncTok.close(() => r()));
    }
  });

  it("starts natively on Node.js 24 without experimental loaders (`node ./bff/server.ts`)", async () => {
    const serverPath = resolve(process.cwd(), "bff/server.ts");
    const testPort = 18199;
    const child = spawn(process.execPath, [serverPath], {
      env: {
        ...process.env,
        PARTNER_BFF_MODE: "demo",
        PARTNER_BFF_HOST: "127.0.0.1",
        PARTNER_BFF_PORT: String(testPort),
        PARTNER_A_DATABASE_URL: "",
        PARTNER_B_DATABASE_URL: "",
      },
      stdio: ["ignore", "pipe", "pipe"],
    });

    try {
      let ready = false;
      for (let i = 0; i < 30; i += 1) {
        try {
          const r = await fetch(`http://127.0.0.1:${testPort}/api/sim/health`);
          if (r.ok) {
            const json = (await r.json()) as { status: string; mode: string };
            expect(json.status).toBe("healthy");
            expect(json.mode).toBe("demo");
            ready = true;
            break;
          }
        } catch {
          await new Promise((r) => setTimeout(r, 150));
        }
      }
      expect(ready).toBe(true);
    } finally {
      child.kill("SIGTERM");
    }
  });
});
