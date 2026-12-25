import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { timingSafeEqual } from "node:crypto";
import { is_partner_brand_key, PARTNER_BRANDS, type PartnerBrandKey } from "../shared/brands";
import type {
  CanonicalOrderStatus,
  CatalogSyncPayload,
  PromotionSyncPayload,
} from "../shared/models";
import {
  HttpOrduraDeliveryTransport,
  PartnerSimulatorStore,
  type CreateOrderInput,
} from "./partner_sim_store";
import { DevAuthV1WebhookSigner, type WebhookSigner } from "./ordura_signer";

/**
 * Lightweight Node.js Partner Simulator BFF Server (`partner_apps/bff/server.ts`).
 *
 * Security boundaries:
 * - Holds partner webhook signing secrets STRICTLY server-side (never exposed to browser).
 * - Exposes Consumer + Partner Ops routes under `/api/sim/:brand/*`.
 * - Exposes Inbound ORDURA Partner Sync receiver routes under `/api/sim/:brand/sync/*`
 *   protected by optional `X-Partner-Sync-Token` verification.
 */

const MAX_JSON_BODY_BYTES = 262_144;

function send_json(res: ServerResponse, statusCode: number, body: unknown): void {
  const json = JSON.stringify(body);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(json);
}

async function read_json_body<T>(req: IncomingMessage): Promise<T> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > MAX_JSON_BODY_BYTES) {
      throw new Error("PAYLOAD_TOO_LARGE");
    }
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString("utf-8").trim();
  if (!raw) {
    return {} as T;
  }
  return JSON.parse(raw) as T;
}

function verify_sync_token(req: IncomingMessage, expectedToken: string | undefined): boolean {
  if (!expectedToken || !expectedToken.trim()) {
    return true;
  }
  const provided = String(req.headers["x-partner-sync-token"] ?? "");
  const a = Buffer.from(provided, "utf-8");
  const b = Buffer.from(expectedToken.trim(), "utf-8");
  if (a.length !== b.length) {
    return false;
  }
  return timingSafeEqual(a, b);
}

export function create_partner_sim_server(options?: {
  readonly store?: PartnerSimulatorStore;
  readonly syncSharedToken?: string;
}) {
  const store = options?.store ?? build_default_store_from_env();
  const syncSharedToken = options?.syncSharedToken ?? process.env.PARTNER_SYNC_SHARED_TOKEN;

  return createServer(async (req, res) => {
    try {
      const method = (req.method ?? "GET").toUpperCase();
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      const pathname = url.pathname;

      if (method === "GET" && pathname === "/api/sim/health") {
        send_json(res, 200, {
          status: "healthy",
          service: "ordura-partner-simulator-bff",
          brands: ["partner_a", "partner_b"],
        });
        return;
      }

      const brandMatch = /^\/api\/sim\/(partner_a|partner_b)(\/.*)$/.exec(pathname);
      if (!brandMatch || !is_partner_brand_key(brandMatch[1])) {
        send_json(res, 404, { error: "ROUTE_NOT_FOUND" });
        return;
      }

      const brand: PartnerBrandKey = brandMatch[1];
      const subPath = brandMatch[2] ?? "/";

      if (method === "GET" && subPath === "/bootstrap") {
        const restaurants = store.get_restaurants(brand);
        const catalogs: Record<string, unknown> = {};
        const promotions: Record<string, unknown> = {};
        for (const r of restaurants) {
          catalogs[r.tenantId] = store.get_catalog(brand, r.tenantId);
          promotions[r.tenantId] = store.get_promotions(brand, r.tenantId);
        }
        send_json(res, 200, {
          brand: PARTNER_BRANDS[brand],
          restaurants,
          catalogs,
          promotions,
          orders: store.list_orders(brand),
          syncAuditLog: store.get_sync_audit_log(brand),
        });
        return;
      }

      if (method === "POST" && subPath === "/orders") {
        const body = await read_json_body<CreateOrderInput>(req);
        const result = await store.create_order(brand, body);
        send_json(res, result.isDuplicateClientRequest ? 200 : 201, result);
        return;
      }

      const statusMatch = /^\/orders\/([^/]+)\/status$/.exec(subPath);
      if (method === "POST" && statusMatch && statusMatch[1]) {
        const body = await read_json_body<{
          status: CanonicalOrderStatus;
          cancelReason?: string;
          omitPartnerBNoticeId?: boolean;
        }>(req);
        const updated = await store.update_order_status(brand, statusMatch[1], body.status, {
          cancelReason: body.cancelReason,
          omitPartnerBNoticeId: body.omitPartnerBNoticeId,
        });
        send_json(res, 200, { order: updated });
        return;
      }

      const replayMatch = /^\/orders\/([^/]+)\/(duplicate|retry)$/.exec(subPath);
      if (method === "POST" && replayMatch && replayMatch[1] && replayMatch[2]) {
        const body = await read_json_body<{ deliveryId: string }>(req);
        const updated = await store.replay_or_retry_delivery(
          brand,
          replayMatch[1],
          body.deliveryId,
          replayMatch[2] === "duplicate",
        );
        send_json(res, 200, { order: updated });
        return;
      }

      // Inbound ORDURA Partner Sync Receiver endpoints
      if (subPath.startsWith("/sync/")) {
        if (!verify_sync_token(req, syncSharedToken)) {
          send_json(res, 401, { error: "UNAUTHORIZED_SYNC_TOKEN" });
          return;
        }

        if (method === "POST" && subPath === "/sync/catalog") {
          const body = await read_json_body<CatalogSyncPayload>(req);
          const result = store.apply_catalog_sync(brand, body);
          send_json(res, 200, result);
          return;
        }

        if (method === "POST" && subPath === "/sync/promotions") {
          const body = await read_json_body<PromotionSyncPayload>(req);
          const result = store.apply_promotion_sync(brand, body);
          send_json(res, 200, result);
          return;
        }

        if (method === "GET" && subPath === "/sync/reconcile") {
          const tenantId = url.searchParams.get("tenant_id") ?? "";
          send_json(res, 200, store.get_reconcile_digest(brand, tenantId));
          return;
        }

        if (method === "GET" && subPath === "/sync/status") {
          send_json(res, 200, {
            brand,
            capabilities: PARTNER_BRANDS[brand].capabilities,
            syncAuditLog: store.get_sync_audit_log(brand),
          });
          return;
        }
      }

      send_json(res, 404, { error: "ROUTE_NOT_FOUND" });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "INTERNAL_ERROR";
      const status = msg === "PAYLOAD_TOO_LARGE" ? 413 : 400;
      send_json(res, status, { error: msg });
    }
  });
}

function build_default_store_from_env(): PartnerSimulatorStore {
  const baseUrl = process.env.ORDURA_API_BASE_URL?.trim();
  const signers: Partial<Record<PartnerBrandKey, WebhookSigner>> = {};

  const aSender = process.env.PARTNER_A_SENDER_ID?.trim();
  const aSecret = process.env.PARTNER_A_DEV_SECRET?.trim();
  if (aSender && aSecret && !aSecret.startsWith("REPLACE_WITH_")) {
    signers.partner_a = new DevAuthV1WebhookSigner({
      senderId: aSender,
      devSecret: aSecret,
      userAgent: "ordura-partner-a-simulator-bff/1.0.0",
    });
  }

  const bSender = process.env.PARTNER_B_SENDER_ID?.trim();
  const bSecret = process.env.PARTNER_B_DEV_SECRET?.trim();
  if (bSender && bSecret && !bSecret.startsWith("REPLACE_WITH_")) {
    signers.partner_b = new DevAuthV1WebhookSigner({
      senderId: bSender,
      devSecret: bSecret,
      userAgent: "ordura-partner-b-simulator-bff/1.0.0",
    });
  }

  const transport =
    baseUrl && Object.keys(signers).length > 0
      ? new HttpOrduraDeliveryTransport({ baseUrl, signers })
      : null;

  return new PartnerSimulatorStore({ transport });
}

// Start standalone HTTP server only when executed directly as entrypoint
const isDirectEntry =
  process.argv[1] !== undefined &&
  (process.argv[1].endsWith("server.ts") || process.argv[1].endsWith("server.js"));

if (isDirectEntry) {
  const host = process.env.PARTNER_BFF_HOST?.trim() || "127.0.0.1";
  const port = Number.parseInt(process.env.PARTNER_BFF_PORT ?? "8100", 10);
  const server = create_partner_sim_server();
  server.listen(port, host, () => {
    console.log(
      `[ORDURA Partner Simulator BFF] Listening on http://${host}:${port} (Partner A & Partner B)`,
    );
  });
}
