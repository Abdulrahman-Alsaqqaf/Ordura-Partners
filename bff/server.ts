import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { timingSafeEqual } from "node:crypto";
import { pathToFileURL } from "node:url";
import { is_partner_brand_key, PARTNER_BRANDS, type PartnerBrandKey } from "../shared/brands.ts";
import type {
  CanonicalOrderStatus,
  CatalogSyncPayload,
  PromotionSyncPayload,
} from "../shared/models.ts";
import {
  HttpOrduraDeliveryTransport,
  PartnerSimulatorStore,
  type CreateOrderInput,
  type PartnerBffMode,
} from "./partner_sim_store.ts";
import { DevAuthV1WebhookSigner, type WebhookSigner } from "./ordura_signer.ts";

/**
 * Native Node.js 24 Partner BFF Server (`bff/server.ts`).
 *
 * Security & Integration boundaries:
 * - Holds partner webhook signing secrets STRICTLY server-side (never exposed to browser).
 * - Communicates with ORDURA strictly via HTTP APIs (ZERO direct database access).
 * - In `PARTNER_BFF_MODE=live`, fails CLOSED when ORDURA URL, signing secrets, or sync token
 *   are missing or still `REPLACE_WITH_*` placeholders (never simulates fake 202/SETTLED).
 * - In `PARTNER_BFF_MODE=demo`, runs an explicit standalone simulation for local UI previews.
 */

const MAX_JSON_BODY_BYTES = 262_144;
const DEFAULT_ALLOWED_ORIGINS = ["http://localhost:5174", "http://localhost:5175"];

function parse_allowed_origins(raw: string | undefined): Set<string> {
  const list = (raw ?? "")
    .split(",")
    .map((v) => v.trim().replace(/\/+$/, ""))
    .filter(Boolean);
  return new Set(list.length > 0 ? list : DEFAULT_ALLOWED_ORIGINS);
}

function is_placeholder(value: string | undefined): boolean {
  if (!value || !value.trim()) {
    return true;
  }
  return value.trim().startsWith("REPLACE_WITH_");
}

function build_cors_headers(
  req: IncomingMessage,
  allowedOrigins: Set<string>,
): Record<string, string> {
  const origin = typeof req.headers.origin === "string" ? req.headers.origin.replace(/\/+$/, "") : "";
  if (!origin || !allowedOrigins.has(origin)) {
    return {};
  }
  return {
    "Access-Control-Allow-Origin": origin,
    Vary: "Origin",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, X-Partner-Sync-Token",
  };
}

function send_json(
  req: IncomingMessage,
  res: ServerResponse,
  statusCode: number,
  body: unknown,
  allowedOrigins: Set<string>,
): void {
  const json = JSON.stringify(body);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    ...build_cors_headers(req, allowedOrigins),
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

function verify_sync_token(
  req: IncomingMessage,
  expectedToken: string | undefined,
  mode: PartnerBffMode,
): boolean {
  if (is_placeholder(expectedToken)) {
    // Fail CLOSED in live mode; allow local demo previews without a configured sync token.
    return mode === "demo";
  }
  const provided = String(req.headers["x-partner-sync-token"] ?? "");
  const a = Buffer.from(provided, "utf-8");
  const b = Buffer.from(expectedToken!.trim(), "utf-8");
  if (a.length !== b.length) {
    return false;
  }
  return timingSafeEqual(a, b);
}

export function create_partner_sim_server(options?: {
  readonly store?: PartnerSimulatorStore;
  readonly syncSharedToken?: string;
  readonly allowedOrigins?: readonly string[];
}) {
  const store = options?.store ?? build_default_store_from_env();
  const syncSharedToken = options?.syncSharedToken ?? process.env.PARTNER_SYNC_SHARED_TOKEN;
  const allowedOrigins = options?.allowedOrigins
    ? new Set(options.allowedOrigins.map((o) => o.replace(/\/+$/, "")))
    : parse_allowed_origins(process.env.PARTNER_ALLOWED_ORIGINS);

  return createServer(async (req, res) => {
    try {
      const method = (req.method ?? "GET").toUpperCase();
      if (method === "OPTIONS") {
        res.writeHead(204, {
          ...build_cors_headers(req, allowedOrigins),
          "Access-Control-Max-Age": "600",
        });
        res.end();
        return;
      }

      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      const pathname = url.pathname;

      if (method === "GET" && pathname === "/api/sim/health") {
        const statusSummary = store.get_status_summary();
        send_json(
          req,
          res,
          200,
          {
            status: "healthy",
            service: "ordura-partner-bff",
            mode: statusSummary.mode,
            orduraConfigured: statusSummary.orduraConfigured,
            brands: ["partner_a", "partner_b"],
          },
          allowedOrigins,
        );
        return;
      }

      const brandMatch = /^\/api\/sim\/(partner_a|partner_b)(\/.*)$/.exec(pathname);
      if (!brandMatch || !is_partner_brand_key(brandMatch[1])) {
        send_json(req, res, 404, { error: "ROUTE_NOT_FOUND" }, allowedOrigins);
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
        send_json(
          req,
          res,
          200,
          {
            brand: PARTNER_BRANDS[brand],
            mode: store.mode,
            orduraConfigured: store.get_status_summary().orduraConfigured[brand],
            restaurants,
            catalogs,
            promotions,
            orders: store.list_orders(brand),
            syncAuditLog: store.get_sync_audit_log(brand),
          },
          allowedOrigins,
        );
        return;
      }

      if (method === "POST" && subPath === "/orders") {
        const body = await read_json_body<CreateOrderInput>(req);
        const result = await store.create_order(brand, body);
        send_json(req, res, result.isDuplicateClientRequest ? 200 : 201, result, allowedOrigins);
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
        send_json(req, res, 200, { order: updated }, allowedOrigins);
        return;
      }

      const refreshMatch = /^\/orders\/([^/]+)\/receipts\/refresh$/.exec(subPath);
      if (method === "POST" && refreshMatch && refreshMatch[1]) {
        const updated = await store.refresh_order_receipts(brand, refreshMatch[1]);
        send_json(req, res, 200, { order: updated }, allowedOrigins);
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
        send_json(req, res, 200, { order: updated }, allowedOrigins);
        return;
      }

      // Inbound ORDURA Partner Sync Receiver endpoints
      if (subPath.startsWith("/sync/")) {
        if (!verify_sync_token(req, syncSharedToken, store.mode)) {
          send_json(req, res, 401, { error: "UNAUTHORIZED_SYNC_TOKEN" }, allowedOrigins);
          return;
        }

        if (method === "POST" && subPath === "/sync/catalog") {
          const body = await read_json_body<CatalogSyncPayload>(req);
          const result = store.apply_catalog_sync(brand, body);
          send_json(req, res, 200, result, allowedOrigins);
          return;
        }

        if (method === "POST" && subPath === "/sync/promotions") {
          const body = await read_json_body<PromotionSyncPayload>(req);
          const result = store.apply_promotion_sync(brand, body);
          send_json(req, res, 200, result, allowedOrigins);
          return;
        }

        if (method === "GET" && subPath === "/sync/reconcile") {
          const tenantId = url.searchParams.get("tenant_id") ?? "";
          send_json(req, res, 200, store.get_reconcile_digest(brand, tenantId), allowedOrigins);
          return;
        }

        if (method === "GET" && subPath === "/sync/status") {
          send_json(
            req,
            res,
            200,
            {
              brand,
              mode: store.mode,
              capabilities: PARTNER_BRANDS[brand].capabilities,
              syncAuditLog: store.get_sync_audit_log(brand),
            },
            allowedOrigins,
          );
          return;
        }
      }

      send_json(req, res, 404, { error: "ROUTE_NOT_FOUND" }, allowedOrigins);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "INTERNAL_ERROR";
      const status = msg === "PAYLOAD_TOO_LARGE" ? 413 : 400;
      send_json(req, res, status, { error: msg }, allowedOrigins);
    }
  });
}

function resolve_bff_mode_from_env(): PartnerBffMode {
  const rawMode = (process.env.PARTNER_BFF_MODE ?? "").trim().toLowerCase();
  if (rawMode === "live") {
    return "live";
  }
  if (rawMode === "demo") {
    return "demo";
  }
  if (rawMode !== "") {
    throw new Error(`Invalid PARTNER_BFF_MODE "${rawMode}". Expected "live" or "demo".`);
  }
  // When PARTNER_BFF_MODE is omitted: live if ORDURA_API_BASE_URL is explicitly configured, else demo.
  return process.env.ORDURA_API_BASE_URL?.trim() ? "live" : "demo";
}

function build_default_store_from_env(): PartnerSimulatorStore {
  const mode = resolve_bff_mode_from_env();
  const baseUrl = (process.env.ORDURA_API_BASE_URL ?? "").trim();
  const signers: Partial<Record<PartnerBrandKey, WebhookSigner>> = {};

  const aSender = process.env.PARTNER_A_SENDER_ID?.trim();
  const aSecret = process.env.PARTNER_A_DEV_SECRET?.trim();
  if (aSender && !is_placeholder(aSecret)) {
    signers.partner_a = new DevAuthV1WebhookSigner({
      senderId: aSender,
      devSecret: aSecret!,
      userAgent: "ordura-partner-a-bff/1.0.0",
    });
  }

  const bSender = process.env.PARTNER_B_SENDER_ID?.trim();
  const bSecret = process.env.PARTNER_B_DEV_SECRET?.trim();
  if (bSender && !is_placeholder(bSecret)) {
    signers.partner_b = new DevAuthV1WebhookSigner({
      senderId: bSender,
      devSecret: bSecret!,
      userAgent: "ordura-partner-b-bff/1.0.0",
    });
  }

  const transport =
    mode === "live" || (baseUrl && Object.keys(signers).length > 0)
      ? new HttpOrduraDeliveryTransport({ baseUrl, signers, mode })
      : null;

  return new PartnerSimulatorStore({
    transport,
    mode,
    configuredSigners: {
      partner_a: Boolean(signers.partner_a),
      partner_b: Boolean(signers.partner_b),
    },
    storeIdOverrides: {
      partner_a: {
        alphaMain: process.env.PARTNER_A_STORE_ALPHA_MAIN,
        alphaNorth: process.env.PARTNER_A_STORE_ALPHA_NORTH,
        betaCentral: process.env.PARTNER_A_STORE_BETA_CENTRAL,
      },
      partner_b: {
        alphaMain: process.env.PARTNER_B_STORE_ALPHA_MAIN,
      },
    },
  });
}

// Start standalone HTTP server only when executed directly via Node.js 24 (`node ./bff/server.ts`)
const isDirectEntry =
  process.argv[1] !== undefined && pathToFileURL(process.argv[1]).href === import.meta.url;

if (isDirectEntry) {
  const host = process.env.PARTNER_BFF_HOST?.trim() || "127.0.0.1";
  const port = Number.parseInt(process.env.PARTNER_BFF_PORT ?? "8100", 10);
  const store = build_default_store_from_env();
  const server = create_partner_sim_server({ store });
  const summary = store.get_status_summary();
  server.listen(port, host, () => {
    console.log(
      `[Ordura-Partners BFF] Listening on http://${host}:${port} | mode=${summary.mode} | partner_a_signer=${summary.orduraConfigured.partner_a} | partner_b_signer=${summary.orduraConfigured.partner_b}`,
    );
  });
}
