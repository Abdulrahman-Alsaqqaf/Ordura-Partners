import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { timingSafeEqual } from "node:crypto";
import { pathToFileURL } from "node:url";
import { is_partner_brand_key, PARTNER_BRANDS, type PartnerBrandKey } from "../shared/brands.ts";
import { CANONICAL_STATUS_SEQUENCE, type CanonicalOrderStatus } from "../shared/models.ts";
import { CUSTOMER_CANCEL_WINDOW_MS } from "../shared/cancel_window.ts";
import { get_service_restaurants } from "../shared/service_area.ts";
import type {
  CatalogSyncPayload,
  OrduraOrderStatusSyncPayload,
  PartnerCustomerDTO,
  PromotionSyncPayload,
  RestaurantSyncPayload,
} from "../shared/models.ts";
import { migrate_and_seed_partner_db } from "./db/migrate.ts";
import { create_partner_pools_from_env, type PartnerPgPool } from "./db/pool_factory.ts";
import {
  HttpOrduraDeliveryTransport,
  PartnerSimulatorStore,
  type PartnerBffMode,
} from "./partner_sim_store.ts";
import { PgPartnerStore } from "./pg_partner_store.ts";
import {
  PartnerStoreError,
  type CreateOrderInput,
  type LoginCustomerInput,
  type PartnerBffStore,
  type RegisterCustomerInput,
} from "./partner_store_types.ts";
import { DevAuthV1WebhookSigner, ProductionWebhookSigner, type WebhookSigner } from "./ordura_signer.ts";

/**
 * Native Node.js 24 Partner BFF Server (`bff/server.ts`, updated in S7).
 *
 * Security & Integration boundaries:
 * - Independent PostgreSQL persistence (`PARTNER_A_DATABASE_URL` + `PARTNER_B_DATABASE_URL`)
 *   with separate database & role per partner; ZERO access to ORDURA's database.
 * - Holds partner webhook signing secrets STRICTLY server-side (never exposed to browser).
 * - Communicates with ORDURA strictly via signed HTTP APIs.
 * - Supports salted `scrypt` customer registration/login & brand-isolated session tokens.
 * - In `PARTNER_BFF_MODE=live`, fails CLOSED on missing/placeholder URL, secrets, or sync token.
 */

const SYNC_COMMAND_PATHS = new Set(["/sync/order-status", "/sync/catalog", "/sync/promotions"]);
const SYNC_ORDER_STATUSES = new Set([
  "PENDING_RESTAURANT", "ACCEPTED", "PREPARING", "READY_FOR_PICKUP",
  "HANDED_TO_COURIER", "REJECTED", "CANCELLED_EXCEPTION",
]);
type SyncCommand = Partial<CatalogSyncPayload & PromotionSyncPayload & OrduraOrderStatusSyncPayload> & {
  readonly external_store_id?: string;
};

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

function session_cookie_name(brand: PartnerBrandKey): string {
  return "__Secure-ordura-" + brand;
}

function extract_session_cookie(req: IncomingMessage, brand: PartnerBrandKey): string | null {
  const prefix = session_cookie_name(brand) + "=";
  const matches = (req.headers.cookie ?? "").split(";").map((part) => part.trim())
    .filter((part) => part.startsWith(prefix));
  if (matches.length !== 1) return null;
  const value = matches[0]!.slice(prefix.length);
  return /^[A-Za-z0-9_-]+$/.test(value) ? value : null;
}

function set_session_cookie(
  res: ServerResponse, brand: PartnerBrandKey, token: string, expiresAtIso?: string,
): void {
  const maxAge = expiresAtIso
    ? Math.max(0, Math.floor((Date.parse(expiresAtIso) - Date.now()) / 1000))
    : 0;
  res.setHeader(
    "Set-Cookie",
    session_cookie_name(brand) + "=" + token + "; Path=/api/sim/" + brand +
      "; Max-Age=" + maxAge + "; HttpOnly; Secure; SameSite=Strict",
  );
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
    "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, X-Partner-Sync-Token, X-Partner-Customer-Request",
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
      throw new PartnerStoreError("PAYLOAD_TOO_LARGE", 413, "PAYLOAD_TOO_LARGE");
    }
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString("utf-8").trim();
  if (!raw) {
    return {} as T;
  }
  try {
    return JSON.parse(raw) as T;
  } catch {
    throw new PartnerStoreError("INVALID_JSON", 400, "INVALID_JSON");
  }
}

function matches_service_token(provided: string | string[] | undefined, expected: string | undefined): boolean {
  const token = expected?.trim();
  if (!token || is_placeholder(token) || typeof provided !== "string") {
    return false;
  }
  const actual = Buffer.from(provided, "utf-8");
  const configured = Buffer.from(token, "utf-8");
  return actual.length === configured.length && timingSafeEqual(actual, configured);
}

async function resolve_optional_customer(
  store: PartnerBffStore,
  brand: PartnerBrandKey,
  req: IncomingMessage,
): Promise<PartnerCustomerDTO | null> {
  const token = extract_session_cookie(req, brand);
  if (!token) {
    return null;
  }
  if (!store.get_customer_by_token) {
    throw new PartnerStoreError("CUSTOMER_AUTH_UNAVAILABLE", 501, "CUSTOMER_AUTH_UNAVAILABLE");
  }
  const customer = await store.get_customer_by_token(brand, token);
  if (!customer) {
    throw new PartnerStoreError("UNAUTHORIZED_SESSION", 401, "جلسة العميل غير صالحة أو منتهية.");
  }
  return customer;
}

async function require_customer(
  store: PartnerBffStore,
  brand: PartnerBrandKey,
  req: IncomingMessage,
): Promise<PartnerCustomerDTO> {
  const customer = await resolve_optional_customer(store, brand, req);
  if (!customer) {
    throw new PartnerStoreError("UNAUTHORIZED_SESSION", 401, "يلزم تسجيل الدخول لمتابعة طلباتك.");
  }
  return customer;
}

async function require_owned_order(
  store: PartnerBffStore,
  brand: PartnerBrandKey,
  orderRef: string,
  customer: PartnerCustomerDTO,
) {
  const order = await store.get_order(brand, orderRef);
  if (!order || order.customerId !== customer.customerId) {
    throw new PartnerStoreError("ORDER_NOT_FOUND", 404, "الطلب غير موجود.");
  }
  return order;
}

export function create_partner_sim_server(options?: {
  readonly store?: PartnerBffStore;
  readonly syncSharedToken?: string;
  readonly simulateSyncFault?: (brand: PartnerBrandKey, path: string) => "unavailable" | "timeout" | undefined;
  readonly operationsTokens?: Readonly<Partial<Record<PartnerBrandKey, string>>>;
  readonly allowedOrigins?: readonly string[];
}) {
  const store: PartnerBffStore = options?.store ?? build_default_store_from_env().store;
  const syncSharedToken = options?.syncSharedToken ?? process.env.PARTNER_SYNC_SHARED_TOKEN;
  const productionAuth = process.env.PARTNER_WEBHOOK_AUTH_PROTOCOL === "od07";
  const syncTokens = {
    partner_a: productionAuth ? process.env.PARTNER_A_SYNC_TOKEN : syncSharedToken,
    partner_b: productionAuth ? process.env.PARTNER_B_SYNC_TOKEN : syncSharedToken,
  };
  if (productionAuth && (
    is_placeholder(syncTokens.partner_a) || is_placeholder(syncTokens.partner_b) ||
    syncTokens.partner_a!.trim().length < 32 || syncTokens.partner_b!.trim().length < 32 ||
    syncTokens.partner_a!.trim() === syncTokens.partner_b!.trim()
  )) {
    throw new Error("OD-07 requires independent partner sync tokens.");
  }
  const operationsTokens = options?.operationsTokens ?? {
    partner_a: process.env.PARTNER_A_OPERATIONS_TOKEN,
    partner_b: process.env.PARTNER_B_OPERATIONS_TOKEN,
  };
  const allowedOrigins = options?.allowedOrigins
    ? new Set(options.allowedOrigins.map((o) => o.replace(/\/+$/, "")))
    : parse_allowed_origins(process.env.PARTNER_ALLOWED_ORIGINS);

  return createServer(async (req, res) => {
    let contractSync = false;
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
        const summary = store.get_status_summary();
        let dbStatus: Record<PartnerBrandKey, string> = {
          partner_a: summary.databases.partner_a,
          partner_b: summary.databases.partner_b,
        };
        let healthy = true;
        if (store.health_check) {
          const check = await store.health_check();
          healthy = check.partner_a && check.partner_b;
          dbStatus = {
            partner_a: check.partner_a ? "postgresql_up" : "postgresql_down",
            partner_b: check.partner_b ? "postgresql_up" : "postgresql_down",
          };
        }
        send_json(
          req,
          res,
          healthy ? 200 : 503,
          {
            status: healthy ? "healthy" : "degraded",
            service: "ordura-partner-bff",
            mode: summary.mode,
            storage: summary.storage,
            databases: dbStatus,
            orduraConfigured: summary.orduraConfigured,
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
      const operationsToken = operationsTokens[brand];
      const otherBrand = brand === "partner_a" ? "partner_b" : "partner_a";
      const isOperator = !Object.values(syncTokens).some((token) => token?.trim() === operationsToken?.trim())
        && operationsToken?.trim() !== operationsTokens[otherBrand]?.trim()
        && matches_service_token(req.headers["x-partner-operations-token"], operationsToken);

      const isCustomerRoute = subPath.startsWith("/customers/")
        || (subPath === "/orders" || subPath.startsWith("/orders/")) && !isOperator;
      if (isCustomerRoute) {
        const fetchSite = req.headers["sec-fetch-site"];
        if ((fetchSite && fetchSite !== "same-origin" && (fetchSite !== "none" || method !== "GET"))
            || (method !== "GET" && req.headers["x-partner-customer-request"] !== "1")) {
          throw new PartnerStoreError("FORBIDDEN_CUSTOMER_ORIGIN", 403, "طلب جلسة العميل غير مسموح.");
        }
      }

      if (method === "GET" && subPath === "/bootstrap") {
        const summary = store.get_status_summary();
        const restaurants = get_service_restaurants(await store.get_restaurants(brand));
        const catalogs: Record<string, unknown> = {};
        const promotions: Record<string, unknown> = {};
        for (const r of restaurants) {
          catalogs[r.tenantId] = await store.get_catalog(brand, r.tenantId);
          promotions[r.tenantId] = await store.get_promotions(brand, r.tenantId);
        }
        send_json(
          req,
          res,
          200,
          {
            brand: PARTNER_BRANDS[brand],
            mode: summary.mode,
            storage: summary.storage,
            orduraConfigured: summary.orduraConfigured[brand],
            restaurants,
            catalogs,
            promotions,
            orders: [],
            syncAuditLog: [],
          },
          allowedOrigins,
        );
        return;
      }

      if (method === "GET" && subPath === "/catalog") {
        const tenantId = (url.searchParams.get("tenant_id") ?? "").trim();
        if (!tenantId) {
          send_json(req, res, 422, { error: "TENANT_ID_REQUIRED" }, allowedOrigins);
          return;
        }
        const [items, promotions] = await Promise.all([
          store.get_catalog(brand, tenantId),
          store.get_promotions(brand, tenantId),
        ]);
        send_json(req, res, 200, { brand, tenantId, items, promotions }, allowedOrigins);
        return;
      }

      // --- Customer Registration, Login & Brand-Isolated Sessions ---
      if (method === "POST" && subPath === "/customers/register") {
        if (!store.register_customer) {
          send_json(req, res, 501, { error: "CUSTOMER_AUTH_REQUIRES_PG" }, allowedOrigins);
          return;
        }
        const body = await read_json_body<RegisterCustomerInput>(req);
        const auth = await store.register_customer(brand, body);
        set_session_cookie(res, brand, auth.sessionToken, auth.expiresAtIso);
        send_json(req, res, 201, { customer: auth.customer, expiresAtIso: auth.expiresAtIso }, allowedOrigins);
        return;
      }

      if (method === "POST" && subPath === "/customers/login") {
        if (!store.login_customer) {
          send_json(req, res, 501, { error: "CUSTOMER_AUTH_REQUIRES_PG" }, allowedOrigins);
          return;
        }
        const body = await read_json_body<LoginCustomerInput>(req);
        const auth = await store.login_customer(brand, body);
        set_session_cookie(res, brand, auth.sessionToken, auth.expiresAtIso);
        send_json(req, res, 200, { customer: auth.customer, expiresAtIso: auth.expiresAtIso }, allowedOrigins);
        return;
      }

      if (method === "POST" && subPath === "/customers/logout") {
        const token = extract_session_cookie(req, brand);
        if (token && store.logout_customer) {
          await store.logout_customer(brand, token);
        }
        set_session_cookie(res, brand, "");
        send_json(req, res, 200, { ok: true }, allowedOrigins);
        return;
      }

      if (method === "GET" && subPath === "/customers/me") {
        const customer = await resolve_optional_customer(store, brand, req);
        if (!customer) {
          send_json(req, res, 401, { error: "UNAUTHORIZED_SESSION" }, allowedOrigins);
          return;
        }
        send_json(req, res, 200, { customer }, allowedOrigins);
        return;
      }

      if (method === "PATCH" && subPath === "/customers/me") {
        const customer = await resolve_optional_customer(store, brand, req);
        if (!customer) {
          send_json(req, res, 401, { error: "UNAUTHORIZED_SESSION" }, allowedOrigins);
          return;
        }
        if (!store.update_customer_profile) {
          send_json(req, res, 501, { error: "PROFILE_UPDATE_UNAVAILABLE" }, allowedOrigins);
          return;
        }
        const body = await read_json_body<{ fullName?: string; deliveryAddress?: string }>(req);
        const updated = await store.update_customer_profile(brand, customer.customerId, body);
        send_json(req, res, 200, { customer: updated }, allowedOrigins);
        return;
      }

      if (method === "GET" && subPath === "/customers/me/addresses") {
        const customer = await resolve_optional_customer(store, brand, req);
        if (!customer) {
          send_json(req, res, 401, { error: "UNAUTHORIZED_SESSION" }, allowedOrigins);
          return;
        }
        if (!store.list_customer_addresses) {
          send_json(req, res, 200, { addresses: [] }, allowedOrigins);
          return;
        }
        const addresses = await store.list_customer_addresses(brand, customer.customerId);
        send_json(req, res, 200, { addresses }, allowedOrigins);
        return;
      }

      if (method === "POST" && subPath === "/customers/me/addresses") {
        const customer = await resolve_optional_customer(store, brand, req);
        if (!customer) {
          send_json(req, res, 401, { error: "UNAUTHORIZED_SESSION" }, allowedOrigins);
          return;
        }
        if (!store.create_customer_address) {
          send_json(req, res, 501, { error: "ADDRESSES_REQUIRE_PG" }, allowedOrigins);
          return;
        }
        const body = await read_json_body<{
          label: string;
          city: string;
          area?: string;
          streetAddress: string;
          landmark?: string;
          isDefault?: boolean;
        }>(req);
        const address = await store.create_customer_address(brand, customer.customerId, body);
        send_json(req, res, 201, { address }, allowedOrigins);
        return;
      }

      const addrMatch = /^\/customers\/me\/addresses\/([^/]+)$/.exec(subPath);
      if (addrMatch && addrMatch[1]) {
        const customer = await resolve_optional_customer(store, brand, req);
        if (!customer) {
          send_json(req, res, 401, { error: "UNAUTHORIZED_SESSION" }, allowedOrigins);
          return;
        }
        const addrId = decodeURIComponent(addrMatch[1]);
        if (method === "PATCH") {
          if (!store.update_customer_address) {
            send_json(req, res, 501, { error: "ADDRESSES_REQUIRE_PG" }, allowedOrigins);
            return;
          }
          const body = await read_json_body<{
            label?: string;
            city?: string;
            area?: string;
            streetAddress?: string;
            landmark?: string;
            isDefault?: boolean;
          }>(req);
          const address = await store.update_customer_address(brand, customer.customerId, addrId, body);
          send_json(req, res, 200, { address }, allowedOrigins);
          return;
        }
        if (method === "DELETE") {
          if (!store.delete_customer_address) {
            send_json(req, res, 501, { error: "ADDRESSES_REQUIRE_PG" }, allowedOrigins);
            return;
          }
          await store.delete_customer_address(brand, customer.customerId, addrId);
          send_json(req, res, 200, { ok: true }, allowedOrigins);
          return;
        }
      }

      if (method === "GET" && subPath === "/customers/me/orders") {
        const customer = await resolve_optional_customer(store, brand, req);
        if (!customer) {
          send_json(req, res, 401, { error: "UNAUTHORIZED_SESSION" }, allowedOrigins);
          return;
        }
        const orders = await store.list_orders(brand, { customerId: customer.customerId });
        send_json(req, res, 200, { orders }, allowedOrigins);
        return;
      }

      // --- Orders ---
      if (method === "POST" && subPath === "/orders") {
        const customer = await require_customer(store, brand, req);
        const body = await read_json_body<CreateOrderInput>(req);
        const result = await store.create_order(brand, {
          ...body,
          customerId: customer.customerId,
          customerName: customer.fullName,
          customerPhone: customer.phone,
          deliveryAddress: body.deliveryAddress?.trim() || customer.deliveryAddress || null,
        });
        send_json(req, res, result.isDuplicateClientRequest ? 200 : 201, result, allowedOrigins);
        return;
      }

      const singleOrderMatch = /^\/orders\/([^/]+)$/.exec(subPath);
      if (method === "GET" && singleOrderMatch && singleOrderMatch[1]) {
        const customer = await require_customer(store, brand, req);
        const order = await require_owned_order(store, brand, decodeURIComponent(singleOrderMatch[1]), customer);
        send_json(req, res, 200, { order }, allowedOrigins);
        return;
      }

      const statusMatch = /^\/orders\/([^/]+)\/status$/.exec(subPath);
      if (method === "POST" && statusMatch && statusMatch[1]) {
        const customer = isOperator ? null : await require_customer(store, brand, req);
        const orderRef = decodeURIComponent(statusMatch[1]);
        if (customer) {
          await require_owned_order(store, brand, orderRef, customer);
        }
        const body = await read_json_body<{
          status: CanonicalOrderStatus;
          cancelReason?: string;
          omitPartnerBNoticeId?: boolean;
        }>(req);
        if (!body || (body.status !== "CANCELLED" && !CANONICAL_STATUS_SEQUENCE.includes(body.status))) {
          throw new PartnerStoreError("INVALID_ORDER_STATUS", 422, "حالة الطلب غير صالحة.");
        }
        if (customer && body.status !== "CANCELLED") {
          throw new PartnerStoreError("FORBIDDEN_STATUS_ACTION", 403, "يمكن للعميل إلغاء طلبه فقط.");
        }
        const updated = await store.update_order_status(
          brand,
          orderRef,
          body.status,
          {
            cancelReason: body.cancelReason,
            omitPartnerBNoticeId: body.omitPartnerBNoticeId,
            actorCustomerId: customer?.customerId,
          },
        );
        send_json(req, res, 200, { order: updated }, allowedOrigins);
        return;
      }

      const refreshMatch = /^\/orders\/([^/]+)\/receipts\/refresh$/.exec(subPath);
      if (method === "POST" && refreshMatch && refreshMatch[1]) {
        const orderRef = decodeURIComponent(refreshMatch[1]);
        if (!isOperator) {
          const customer = await require_customer(store, brand, req);
          await require_owned_order(store, brand, orderRef, customer);
        }
        const updated = await store.refresh_order_receipts(brand, orderRef);
        send_json(req, res, 200, { order: updated }, allowedOrigins);
        return;
      }

      const replayMatch = /^\/orders\/([^/]+)\/(duplicate|retry)$/.exec(subPath);
      if (method === "POST" && replayMatch && replayMatch[1] && replayMatch[2]) {
        if (!isOperator) {
          throw new PartnerStoreError("UNAUTHORIZED_OPERATIONS", 401, "يلزم تصريح تشغيل الشريك.");
        }
        const body = await read_json_body<{ deliveryId: string }>(req);
        const updated = await store.replay_or_retry_delivery(
          brand,
          decodeURIComponent(replayMatch[1]),
          body.deliveryId,
          replayMatch[2] === "duplicate",
        );
        send_json(req, res, 200, { order: updated }, allowedOrigins);
        return;
      }

      // --- Inbound ORDURA Partner Sync Receiver endpoints ---
      if (subPath.startsWith("/sync/")) {
        contractSync = method === "POST" && SYNC_COMMAND_PATHS.has(subPath)
          && req.headers["idempotency-key"] !== undefined;
        if (contractSync) {
          const correlation = req.headers["x-correlation-id"];
          if (typeof correlation === "string") res.setHeader("X-Correlation-ID", correlation);
        }
        if (!matches_service_token(req.headers["x-partner-sync-token"], syncTokens[brand])) {
          if (contractSync) throw new PartnerStoreError("UNAUTHORIZED_SYNC_TOKEN", 401, "Invalid sync token.");
          send_json(req, res, 401, { error: "UNAUTHORIZED_SYNC_TOKEN" }, allowedOrigins);
          return;
        }

        const syncBody = method === "POST" && SYNC_COMMAND_PATHS.has(subPath)
          ? await read_json_body<SyncCommand>(req)
          : undefined;
        if (syncBody && Object.hasOwn(syncBody, "external_store_id")) contractSync = true;
        if (contractSync) {
          const key = req.headers["idempotency-key"];
          const correlation = req.headers["x-correlation-id"];
          const body = syncBody;
          if ((req.headers["content-type"] ?? "").split(";", 1)[0]?.trim().toLowerCase() !== "application/json") {
            throw new PartnerStoreError("UNSUPPORTED_MEDIA_TYPE", 415, "Expected application/json.");
          }
          if (!body || typeof body !== "object" || Array.isArray(body)
              || typeof body.external_store_id !== "string" || !body.external_store_id.trim()) {
            throw new PartnerStoreError("INVALID_SYNC_PAYLOAD", 400, "Expected an external store ID.");
          }
          if (typeof correlation === "string") res.setHeader("X-Correlation-ID", correlation);
          const headers = [key, correlation];
          if (!headers.every((value) => typeof value === "string" && /^[!-~]{1,128}$/.test(value) && !value.includes(","))
              || body.idempotencyKey !== undefined && body.idempotencyKey !== key) {
            throw new PartnerStoreError("INVALID_SYNC_HEADERS", 400, "Use matching idempotency and correlation identifiers.");
          }
          const restaurants = await store.get_restaurants(brand);
          const matchingRestaurants = restaurants.filter((candidate) => candidate.branches.some(
            (branch) => branch.isActive && branch.externalStoreId === body.external_store_id,
          ));
          const restaurant = matchingRestaurants.length === 1 ? matchingRestaurants[0] : undefined;
          if (!restaurant
              || body.tenantId !== undefined && body.tenantId !== restaurant.tenantId) {
            throw new PartnerStoreError("STORE_NOT_FOUND", 404, "Unknown active store.");
          }

          const capabilities = PARTNER_BRANDS[brand].capabilities;
          if (subPath === "/sync/promotions" && capabilities.promotionsMode !== "NATIVE_PROMO_API") {
            throw new PartnerStoreError("CAPABILITY_UNSUPPORTED", 422, "Use the catalog price override.");
          }
          if (subPath === "/sync/order-status" && !store.apply_ordura_order_status_sync) {
            throw new PartnerStoreError("CAPABILITY_UNSUPPORTED", 422, "Order status sync requires persistent storage.");
          }
          const fault = options?.simulateSyncFault?.(brand, subPath);
          if (fault === "unavailable") {
            res.setHeader("Retry-After", "1");
            throw new PartnerStoreError("TEMPORARILY_UNAVAILABLE", 503, "Simulated partner outage.");
          }
          if (fault === "timeout") {
            if (!res.destroyed) await new Promise<void>((resolve) => res.once("close", resolve));
            return;
          }

          const payload = { ...body, idempotencyKey: key as string, tenantId: restaurant.tenantId };
          let result;
          if (subPath === "/sync/catalog") {
            if (!Array.isArray(body.items) || !Number.isSafeInteger(body.syncVersion) || (body.syncVersion ?? 0) < 1) {
              throw new PartnerStoreError("INVALID_CATALOG", 400, "Catalog items and a positive sync version are required.");
            }
            if (body.items.length > capabilities.maxBatchSize) {
              throw new PartnerStoreError("BATCH_LIMIT_EXCEEDED", 400, "Catalog batch exceeds partner limit.");
            }
            const knownBranches = new Set(restaurant.branches.map((branch) => branch.branchId));
            if (body.items.some((item) => !item || typeof item.canonicalMenuItemId !== "string"
                || !Array.isArray(item.branchIds) || item.branchIds.some((id: string) => !knownBranches.has(id))
                || !Number.isSafeInteger(item.basePriceMinor) || item.basePriceMinor < 0
                || (item.channelPriceMinor !== null
                  && (!Number.isSafeInteger(item.channelPriceMinor) || item.channelPriceMinor < 0))
                || !Number.isSafeInteger(item.syncVersion) || item.syncVersion < 1
                || typeof item.isPublished !== "boolean" || typeof item.isAvailable !== "boolean")) {
              throw new PartnerStoreError("INVALID_CATALOG", 400, "Invalid item or branch outside the mapped restaurant.");
            }
            result = await store.apply_catalog_sync(brand, payload as CatalogSyncPayload);
          } else if (subPath === "/sync/promotions") {
            const promotion = body.promotion;
            const knownBranches = new Set(restaurant.branches.map((branch) => branch.branchId));
            if (!promotion || typeof promotion.promotionId !== "string"
                || !Array.isArray(promotion.targetItemIds) || !Array.isArray(promotion.targetBranchIds)
                || promotion.targetBranchIds.some((id: string) => !knownBranches.has(id))
                || !Number.isSafeInteger(body.syncVersion) || (body.syncVersion ?? 0) < 1
                || (body.action !== "UPSERT" && body.action !== "EXPIRE")) {
              throw new PartnerStoreError("INVALID_PROMOTION", 400, "Invalid promotion or branch outside the mapped restaurant.");
            }
            result = await store.apply_promotion_sync(brand, payload as PromotionSyncPayload);
          } else {
            const order = typeof body.externalOrderId === "string" && await store.get_order(brand, body.externalOrderId);
            if (!order || order.tenantId !== restaurant.tenantId || order.externalStoreId !== body.external_store_id) {
              throw new PartnerStoreError("ORDER_NOT_FOUND", 404, "Unknown order in the mapped store.");
            }
            if (!Number.isSafeInteger(body.version) || (body.version ?? 0) < 1
                || typeof body.orduraOrderId !== "string" || !SYNC_ORDER_STATUSES.has(body.operationalStatus ?? "")
                || typeof body.occurredAtIso !== "string" || !Number.isFinite(Date.parse(body.occurredAtIso))) {
              throw new PartnerStoreError("INVALID_ORDER_STATUS", 400, "Invalid order status update.");
            }
            result = await store.apply_ordura_order_status_sync?.(brand, payload as OrduraOrderStatusSyncPayload);
          }
          send_json(req, res, 200, { ...result, correlation_id: correlation }, allowedOrigins);
          return;
        }

        if (method === "POST" && subPath === "/sync/restaurant") {
          if (!store.apply_restaurant_sync) {
            send_json(req, res, 501, { error: "RESTAURANT_SYNC_REQUIRES_PG" }, allowedOrigins);
            return;
          }
          const body = await read_json_body<RestaurantSyncPayload>(req);
          const result = await store.apply_restaurant_sync(brand, body);
          send_json(req, res, 200, result, allowedOrigins);
          return;
        }

        if (method === "POST" && subPath === "/sync/catalog") {
          const body = syncBody as CatalogSyncPayload;
          const result = await store.apply_catalog_sync(brand, body);
          send_json(req, res, 200, result, allowedOrigins);
          return;
        }

        if (method === "POST" && subPath === "/sync/promotions") {
          const body = syncBody as PromotionSyncPayload;
          const result = await store.apply_promotion_sync(brand, body);
          send_json(req, res, 200, result, allowedOrigins);
          return;
        }

        if (method === "POST" && subPath === "/sync/order-status") {
          if (!store.apply_ordura_order_status_sync) {
            send_json(req, res, 501, { error: "ORDER_STATUS_SYNC_REQUIRES_PG" }, allowedOrigins);
            return;
          }
          const body = syncBody as OrduraOrderStatusSyncPayload;
          const result = await store.apply_ordura_order_status_sync(brand, body);
          send_json(req, res, 200, result, allowedOrigins);
          return;
        }

        if (method === "GET" && subPath === "/sync/reconcile") {
          const tenantId = url.searchParams.get("tenant_id") ?? "";
          const digest = await store.get_reconcile_digest(brand, tenantId);
          send_json(req, res, 200, digest, allowedOrigins);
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
              storage: store.storage,
              capabilities: PARTNER_BRANDS[brand].capabilities,
              syncAuditLog: await store.get_sync_audit_log(brand),
            },
            allowedOrigins,
          );
          return;
        }
      }

      send_json(req, res, 404, { error: "ROUTE_NOT_FOUND" }, allowedOrigins);
    } catch (err) {
      if (contractSync) {
        const status = err instanceof PartnerStoreError ? err.statusCode : 503;
        send_json(req, res, status, {
          error: err instanceof PartnerStoreError ? err.code : "TEMPORARILY_UNAVAILABLE",
          retryable: status === 429 || status >= 500,
          correlation_id: res.getHeader("X-Correlation-ID") ?? null,
        }, allowedOrigins);
        return;
      }
      if (err instanceof PartnerStoreError) {
        send_json(req, res, err.statusCode, { error: err.code, detail: err.message }, allowedOrigins);
        return;
      }
      const msg = err instanceof Error ? err.message : "INTERNAL_ERROR";
      send_json(req, res, 400, { error: msg }, allowedOrigins);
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
  return process.env.ORDURA_API_BASE_URL?.trim() ? "live" : "demo";
}

function build_production_transport(baseUrl: string, mode: PartnerBffMode) {
  const url = baseUrl ? new URL(baseUrl) : null;
  if (mode !== "live" || !url || url.protocol !== "https:" ||
      url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
    throw new Error("OD-07 requires live mode and an HTTPS ORDURA API origin.");
  }
  const signersByTenant: Record<string, Partial<Record<PartnerBrandKey, WebhookSigner>>> = Object.create(null);
  const seenKeys = new Set<string>();
  const seenSecrets = new Set<string>();
  for (const [brand, envKey] of [
    ["partner_a", "PARTNER_A_OD07_CREDENTIALS_JSON"],
    ["partner_b", "PARTNER_B_OD07_CREDENTIALS_JSON"],
  ] as const) {
    const raw = process.env[envKey];
    let parsed: Record<string, { key_id: string; secret: string }>;
    try {
      parsed = JSON.parse(raw ?? "");
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed) || !Object.keys(parsed).length) {
        throw new Error();
      }
    } catch {
      throw new Error("Missing or invalid OD-07 restaurant credential configuration for " + brand + ".");
    }
    for (const [tenantId, binding] of Object.entries(parsed)) {
      if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(tenantId) ||
          !binding || typeof binding.key_id !== "string" || typeof binding.secret !== "string" ||
          seenKeys.has(binding.key_id) || seenSecrets.has(binding.secret)) {
        throw new Error("Invalid or reused OD-07 restaurant credential for " + brand + ".");
      }
      (signersByTenant[tenantId] ??= {})[brand] = new ProductionWebhookSigner(binding.key_id, binding.secret);
      seenKeys.add(binding.key_id);
      seenSecrets.add(binding.secret);
    }
  }
  return {
    transport: new HttpOrduraDeliveryTransport({ baseUrl, signers: {}, signersByTenant, mode }),
    configuredSigners: { partner_a: true, partner_b: true },
  };
}

function build_transport_from_env(mode: PartnerBffMode) {
  const baseUrl = (process.env.ORDURA_API_BASE_URL ?? "").trim();
  const protocol = process.env.PARTNER_WEBHOOK_AUTH_PROTOCOL ?? "dev";
  if (protocol === "od07") return build_production_transport(baseUrl, mode);
  if (protocol !== "dev") throw new Error("Unknown partner webhook auth protocol.");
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

  const signersByTenant: Record<string, Partial<Record<PartnerBrandKey, WebhookSigner>>> = {};
  for (const [brand, envKey, ua] of [
    ["partner_a", "PARTNER_A_TENANT_CREDENTIALS_JSON", "ordura-wassily-bff/1.0.0"],
    ["partner_b", "PARTNER_B_TENANT_CREDENTIALS_JSON", "ordura-luqmah-bff/1.0.0"],
  ] as const) {
    const raw = process.env[envKey]?.trim();
    if (!raw) continue;
    const parsed = JSON.parse(raw) as Record<string, { sender_id?: string; dev_secret?: string }>;
    for (const [tenantId, cred] of Object.entries(parsed)) {
      const sid = cred.sender_id?.trim();
      const sec = cred.dev_secret?.trim();
      if (!sid || is_placeholder(sec)) continue;
      if (!signersByTenant[tenantId]) signersByTenant[tenantId] = {};
      signersByTenant[tenantId]![brand] = new DevAuthV1WebhookSigner({
        senderId: sid,
        devSecret: sec!,
        userAgent: ua,
      });
    }
  }

  const hasAnyTenantSigner = (b: PartnerBrandKey) =>
    Object.values(signersByTenant).some((m) => Boolean(m[b]));

  const transport =
    mode === "live" || (baseUrl && (Object.keys(signers).length > 0 || Object.keys(signersByTenant).length > 0))
      ? new HttpOrduraDeliveryTransport({ baseUrl, signers, signersByTenant, mode })
      : null;

  return {
    transport,
    configuredSigners: {
      partner_a: Boolean(signers.partner_a) || hasAnyTenantSigner("partner_a"),
      partner_b: Boolean(signers.partner_b) || hasAnyTenantSigner("partner_b"),
    },
  };
}

function build_store_id_overrides() {
  return {
    partner_a: {
      alphaMain: process.env.PARTNER_A_STORE_ALPHA_MAIN,
      alphaNorth: process.env.PARTNER_A_STORE_ALPHA_NORTH,
      betaCentral: process.env.PARTNER_A_STORE_BETA_CENTRAL,
    },
    partner_b: {
      alphaMain: process.env.PARTNER_B_STORE_ALPHA_MAIN,
    },
  };
}

function build_default_store_from_env(): {
  readonly store: PartnerBffStore;
  readonly pools: Partial<Record<PartnerBrandKey, PartnerPgPool>>;
} {
  const mode = resolve_bff_mode_from_env();
  const { transport, configuredSigners } = build_transport_from_env(mode);
  const pools = create_partner_pools_from_env();
  const hasAnyDb = Boolean(pools.partner_a || pools.partner_b);

  if (hasAnyDb) {
    if (!pools.partner_a || !pools.partner_b) {
      throw new Error("Both PARTNER_A_DATABASE_URL and PARTNER_B_DATABASE_URL must be configured.");
    }
    return {
      store: new PgPartnerStore({
        pools: { partner_a: pools.partner_a, partner_b: pools.partner_b },
        transport,
        mode,
        configuredSigners,
        cancelWindowMs: CUSTOMER_CANCEL_WINDOW_MS,
      }),
      pools,
    };
  }

  if (process.env.PARTNER_WEBHOOK_AUTH_PROTOCOL === "od07" ||
      process.env.PARTNER_REQUIRE_PERSISTENT_DB?.trim().toLowerCase() === "true") {
    throw new Error("PARTNER_REQUIRE_PERSISTENT_DB=true requires PARTNER_A_DATABASE_URL and PARTNER_B_DATABASE_URL.");
  }

  return {
    store: new PartnerSimulatorStore({
      transport,
      mode,
      configuredSigners,
      storeIdOverrides: build_store_id_overrides(),
      cancelWindowMs: CUSTOMER_CANCEL_WINDOW_MS,
    }),
    pools,
  };
}

// Start standalone HTTP server only when executed directly via Node.js 24 (`node ./bff/server.ts`)
const isDirectEntry =
  process.argv[1] !== undefined && pathToFileURL(process.argv[1]).href === import.meta.url;

if (isDirectEntry) {
  const host = process.env.PARTNER_BFF_HOST?.trim() || "127.0.0.1";
  const port = Number.parseInt(process.env.PARTNER_BFF_PORT ?? process.env.PORT ?? "8100", 10);
  const start = async () => {
    const { store, pools } = build_default_store_from_env();
    const autoMigrate = process.env.PARTNER_AUTO_MIGRATE?.trim().toLowerCase() === "true";
    const disableDemoSeed = process.env.PARTNER_DISABLE_DEMO_SEED?.trim().toLowerCase() === "true";
    const primaryTenantId = process.env.PARTNER_PRIMARY_TENANT_ID?.trim() || undefined;
    if (autoMigrate && pools.partner_a && pools.partner_b) {
      const overrides = build_store_id_overrides();
      await Promise.all([
        migrate_and_seed_partner_db(pools.partner_a, "partner_a", {
          storeIdOverrides: overrides.partner_a,
          primaryTenantId,
          seedIfEmpty: !disableDemoSeed,
        }),
        migrate_and_seed_partner_db(pools.partner_b, "partner_b", {
          storeIdOverrides: overrides.partner_b,
          primaryTenantId,
          seedIfEmpty: !disableDemoSeed,
        }),
      ]);
    }

    const server = create_partner_sim_server({ store });
    const summary = store.get_status_summary();
    server.listen(port, host, () => {
      if (store instanceof PgPartnerStore) store.start_recovery();
      console.log(
        `[Ordura-Partners BFF] Listening on http://${host}:${port} | mode=${summary.mode} | storage=${summary.storage} | partner_a_signer=${summary.orduraConfigured.partner_a} | partner_b_signer=${summary.orduraConfigured.partner_b}`,
      );
    });
    const shutdown = () => {
      server.close(() => {
        void store.close?.().finally(() => process.exit(0));
      });
    };
    process.on("SIGTERM", shutdown);
    process.on("SIGINT", shutdown);
  };
  void start().catch((err) => {
    console.error("[Ordura-Partners BFF] Startup failed:", err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
