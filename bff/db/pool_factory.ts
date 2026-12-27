import pg from "pg";
import type { PartnerBrandKey } from "../../shared/brands.ts";

const { Pool } = pg;
export type PartnerPgPool = pg.Pool;

export interface PartnerPoolOptions {
  readonly connectionString: string;
  readonly maxConnections?: number;
  readonly minConnections?: number;
  readonly idleTimeoutMs?: number;
  readonly connectionTimeoutMs?: number;
  readonly ssl?: boolean;
}

export function create_partner_pg_pool(opts: PartnerPoolOptions): PartnerPgPool {
  const dsn = opts.connectionString.trim();
  if (!dsn || dsn.startsWith("REPLACE_WITH_")) {
    throw new Error("INVALID_PARTNER_DATABASE_URL");
  }
  return new Pool({
    connectionString: dsn,
    max: opts.maxConnections ?? 10,
    min: opts.minConnections ?? 0,
    idleTimeoutMillis: opts.idleTimeoutMs ?? 30_000,
    connectionTimeoutMillis: opts.connectionTimeoutMs ?? 5_000,
    ssl: opts.ssl ? { rejectUnauthorized: true } : undefined,
  });
}

export function parse_brand_db_ssl(brand: PartnerBrandKey): boolean {
  const specific = process.env[`${brand.toUpperCase()}_DB_SSL`]?.trim().toLowerCase();
  const shared = process.env.PARTNER_DB_SSL?.trim().toLowerCase();
  const val = specific || shared || "false";
  return val === "true" || val === "1" || val === "require";
}

export function create_partner_pools_from_env(): Partial<Record<PartnerBrandKey, PartnerPgPool>> {
  const pools: Partial<Record<PartnerBrandKey, PartnerPgPool>> = {};
  const aUrl = process.env.PARTNER_A_DATABASE_URL?.trim();
  const bUrl = process.env.PARTNER_B_DATABASE_URL?.trim();

  if (aUrl && !aUrl.startsWith("REPLACE_WITH_")) {
    pools.partner_a = create_partner_pg_pool({
      connectionString: aUrl,
      ssl: parse_brand_db_ssl("partner_a"),
      maxConnections: Number.parseInt(process.env.PARTNER_DB_POOL_MAX ?? "10", 10),
    });
  }
  if (bUrl && !bUrl.startsWith("REPLACE_WITH_")) {
    pools.partner_b = create_partner_pg_pool({
      connectionString: bUrl,
      ssl: parse_brand_db_ssl("partner_b"),
      maxConnections: Number.parseInt(process.env.PARTNER_DB_POOL_MAX ?? "10", 10),
    });
  }
  return pools;
}
