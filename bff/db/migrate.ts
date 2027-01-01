import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { PartnerBrandKey } from "../../shared/brands.ts";
import {
  create_seed_catalog,
  create_seed_promotions,
  create_seed_restaurants,
  type PartnerStoreIdOverrides,
} from "../../shared/seed_catalog.ts";
import { create_partner_pools_from_env, type PartnerPgPool } from "./pool_factory.ts";

const SCHEMA_VERSION = "001_initial_partner_schema";
const CURRENT_DIR = dirname(fileURLToPath(import.meta.url));
const SCHEMA_SQL_PATH = join(CURRENT_DIR, "schema.sql");

export async function migrate_and_seed_partner_db(
  pool: PartnerPgPool,
  brand: PartnerBrandKey,
  options?: {
    readonly storeIdOverrides?: PartnerStoreIdOverrides;
    readonly primaryTenantId?: string;
    readonly seedIfEmpty?: boolean;
  },
): Promise<{ readonly brand: PartnerBrandKey; readonly seeded: boolean }> {
  const schemaSql = readFileSync(SCHEMA_SQL_PATH, "utf-8");
  const client = await pool.connect();
  let seeded = false;
  try {
    await client.query("BEGIN");
    await client.query(schemaSql);
    await client.query(
      `INSERT INTO partner_schema_migrations (version)
       VALUES ($1)
       ON CONFLICT (version) DO NOTHING`,
      [SCHEMA_VERSION],
    );

    if (options?.seedIfEmpty !== false) {
      const restaurants = create_seed_restaurants(
        brand,
        options?.storeIdOverrides,
        options?.primaryTenantId,
      );
      for (const r of restaurants) {
        const ins = await client.query(
          `INSERT INTO partner_restaurants (
             brand_key, tenant_id, name_ar, cuisine_ar, description_ar,
             cover_image, logo_image, city_ar, area_ar, rating_demo,
             rating_count_demo, is_open, is_demo_unofficial, promo_tag_ar,
             delivery_fee_minor, estimated_minutes
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
           ON CONFLICT (brand_key, tenant_id) DO UPDATE SET
             name_ar = EXCLUDED.name_ar,
             cuisine_ar = EXCLUDED.cuisine_ar,
             description_ar = EXCLUDED.description_ar,
             cover_image = COALESCE(partner_restaurants.cover_image, EXCLUDED.cover_image),
             logo_image = COALESCE(partner_restaurants.logo_image, EXCLUDED.logo_image),
             city_ar = COALESCE(partner_restaurants.city_ar, EXCLUDED.city_ar),
             area_ar = COALESCE(partner_restaurants.area_ar, EXCLUDED.area_ar),
             rating_demo = COALESCE(partner_restaurants.rating_demo, EXCLUDED.rating_demo),
             rating_count_demo = COALESCE(partner_restaurants.rating_count_demo, EXCLUDED.rating_count_demo),
             promo_tag_ar = COALESCE(partner_restaurants.promo_tag_ar, EXCLUDED.promo_tag_ar)`,
          [
            brand,
            r.tenantId,
            r.nameAr,
            r.cuisineAr,
            r.descriptionAr ?? null,
            r.coverImage ?? null,
            r.logoImage ?? null,
            r.cityAr ?? null,
            r.areaAr ?? null,
            r.ratingDemo ?? null,
            r.ratingCountDemo ?? null,
            r.isOpen ?? true,
            r.isDemoUnofficial ?? true,
            r.promoTagAr ?? null,
            r.deliveryFeeMinor,
            r.estimatedMinutes,
          ],
        );
        if ((ins.rowCount ?? 0) > 0) {
          seeded = true;
        }
        for (const b of r.branches) {
          await client.query(
            `INSERT INTO partner_branches (
               brand_key, branch_id, tenant_id, branch_code, branch_name_ar,
               city_ar, district_ar, external_store_id, is_active
             ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
             ON CONFLICT (brand_key, branch_id) DO NOTHING`,
            [
              brand,
              b.branchId,
              r.tenantId,
              b.branchCode,
              b.branchNameAr,
              b.cityAr,
              b.districtAr,
              b.externalStoreId,
              b.isActive,
            ],
          );
        }
      }

      // Explicitly configured env store-ID overrides update branch mapping without touching synced data.
      if (options?.storeIdOverrides) {
        const defaultBranches = create_seed_restaurants(brand, undefined, options?.primaryTenantId);
        const overriddenBranches = create_seed_restaurants(brand, options.storeIdOverrides, options?.primaryTenantId);
        for (let i = 0; i < defaultBranches.length; i += 1) {
          const defRest = defaultBranches[i];
          const ovRest = overriddenBranches[i];
          if (!defRest || !ovRest) continue;
          for (let j = 0; j < defRest.branches.length; j += 1) {
            const defBr = defRest.branches[j];
            const ovBr = ovRest.branches[j];
            if (defBr && ovBr && ovBr.externalStoreId !== defBr.externalStoreId) {
              await client.query(
                `UPDATE partner_branches
                 SET external_store_id = $3, updated_at = NOW()
                 WHERE brand_key = $1 AND branch_id = $2`,
                [brand, ovBr.branchId, ovBr.externalStoreId],
              );
            }
          }
        }
      }

      const catalogByTenant = create_seed_catalog(brand, options?.primaryTenantId);
      for (const [tenantId, items] of Object.entries(catalogByTenant)) {
        for (const item of items) {
          await client.query(
            `INSERT INTO partner_catalog_items (
               brand_key, tenant_id, canonical_menu_item_id, internal_sku, external_item_id,
               name_ar, description_ar, category_ar, image_url, is_popular,
               base_price_minor, channel_price_minor,
               is_published, is_available, branch_ids_json, modifiers_json, sync_version
             ) SELECT $1::text,$2::text,$3::text,$4::text,$5::text,$6::text,$7::text,$8::text,$9::text,$10::boolean,
                      $11::bigint,$12::bigint,$13::boolean,$14::boolean,$15::jsonb,$16::jsonb,$17::int
             -- ORDURA may have linked this sample dish under its own ID since the last start.
             WHERE NOT EXISTS (
               SELECT 1 FROM partner_catalog_items linked
               WHERE linked.brand_key = $1 AND linked.tenant_id = $2
                 AND linked.canonical_menu_item_id <> $3
                 AND linked.external_item_id IS NOT DISTINCT FROM $5
                 AND ($5::text IS NOT NULL OR linked.name_ar = $6)
             )
             ON CONFLICT (brand_key, tenant_id, canonical_menu_item_id) DO UPDATE SET
               image_url = COALESCE(partner_catalog_items.image_url, EXCLUDED.image_url),
               is_popular = (partner_catalog_items.is_popular OR EXCLUDED.is_popular)`,
            [
              brand,
              tenantId,
              item.canonicalMenuItemId,
              item.internalSku,
              item.externalItemId,
              item.nameAr,
              item.descriptionAr,
              item.categoryAr,
              item.imageUrl ?? null,
              item.isPopular ?? false,
              item.basePriceMinor,
              item.channelPriceMinor,
              item.isPublished,
              item.isAvailable,
              JSON.stringify(item.branchIds),
              JSON.stringify(item.modifiers),
              item.syncVersion,
            ],
          );
          await client.query(
            `INSERT INTO partner_entity_sync_versions (brand_key, entity_key, sync_version)
             VALUES ($1, $2, $3)
             ON CONFLICT (brand_key, entity_key) DO NOTHING`,
            [brand, `item:${tenantId}:${item.canonicalMenuItemId}`, item.syncVersion],
          );
        }
      }

      const promosByTenant = create_seed_promotions(options?.primaryTenantId);
      for (const [tenantId, promos] of Object.entries(promosByTenant)) {
        for (const p of promos) {
          await client.query(
            `INSERT INTO partner_promotions (
               brand_key, tenant_id, promotion_id, name_ar, badge_ar, discount_type,
               discount_value, target_item_ids_json, target_branch_ids_json,
               starts_at_iso, ends_at_iso, is_active, sync_version
             ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9::jsonb,$10,$11,$12,$13)
             ON CONFLICT (brand_key, tenant_id, promotion_id) DO NOTHING`,
            [
              brand,
              tenantId,
              p.promotionId,
              p.nameAr,
              p.badgeAr,
              p.discountType,
              p.discountValue,
              JSON.stringify(p.targetItemIds),
              JSON.stringify(p.targetBranchIds),
              p.startsAtIso,
              p.endsAtIso,
              p.isActive,
              p.syncVersion,
            ],
          );
        }
      }
    }

    await client.query("COMMIT");
    return { brand, seeded };
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

const isDirectEntry =
  process.argv[1] !== undefined && pathToFileURL(process.argv[1]).href === import.meta.url;

if (isDirectEntry) {
  const pools = create_partner_pools_from_env();
  const entries = Object.entries(pools) as Array<[PartnerBrandKey, PartnerPgPool]>;
  if (entries.length === 0) {
    console.error("Set PARTNER_A_DATABASE_URL and/or PARTNER_B_DATABASE_URL before running migrate.");
    process.exit(1);
  }
  const overrides: Record<PartnerBrandKey, PartnerStoreIdOverrides> = {
    partner_a: {
      alphaMain: process.env.PARTNER_A_STORE_ALPHA_MAIN,
      alphaNorth: process.env.PARTNER_A_STORE_ALPHA_NORTH,
      betaCentral: process.env.PARTNER_A_STORE_BETA_CENTRAL,
    },
    partner_b: {
      alphaMain: process.env.PARTNER_B_STORE_ALPHA_MAIN,
    },
  };
  Promise.all(
    entries.map(async ([brand, pool]) => {
      try {
        const res = await migrate_and_seed_partner_db(pool, brand, {
          storeIdOverrides: overrides[brand],
          primaryTenantId: process.env.PARTNER_PRIMARY_TENANT_ID?.trim() || undefined,
          seedIfEmpty: process.env.PARTNER_DISABLE_DEMO_SEED?.trim().toLowerCase() !== "true",
        });
        console.log(`[Partner Migrate] ${res.brand} ready (seeded=${res.seeded})`);
      } finally {
        await pool.end();
      }
    }),
  ).catch((err) => {
    console.error("[Partner Migrate] Failed:", err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
