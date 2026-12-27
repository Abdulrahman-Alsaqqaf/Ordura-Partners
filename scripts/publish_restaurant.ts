import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import type { PartnerRestaurant } from "../shared/models.ts";
import type { PartnerBrandKey } from "../shared/brands.ts";

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const configPath = process.argv[2];
if (!configPath) throw new Error("Usage: node scripts/publish_restaurant.ts <manifest.json>");
const base = new URL(process.env.PARTNER_BFF_BASE_URL ?? "");
if (base.protocol !== "https:" || base.username || base.password || base.pathname !== "/" ||
    base.search || base.hash) throw new Error("Use the HTTPS origin of the partner BFF.");
const manifest = JSON.parse(await readFile(configPath, "utf-8")) as Partial<Record<PartnerBrandKey, PartnerRestaurant>>;
const requests = [];
for (const brand of ["partner_a", "partner_b"] as const) {
  const restaurant = manifest[brand];
  if (!restaurant) continue;
  const token = process.env[brand === "partner_a" ? "PARTNER_A_SYNC_TOKEN" : "PARTNER_B_SYNC_TOKEN"];
  if (!token || token.length < 32 || token.startsWith("REPLACE_WITH_")) throw new Error(`Missing sync token for ${brand}.`);
  if (!uuid.test(restaurant.tenantId) || !restaurant.nameAr?.trim() ||
      !restaurant.cuisineAr?.trim() || !Number.isSafeInteger(restaurant.deliveryFeeMinor) ||
      restaurant.deliveryFeeMinor < 0 || !Number.isSafeInteger(restaurant.estimatedMinutes) ||
      restaurant.estimatedMinutes <= 0 || !Array.isArray(restaurant.branches) || !restaurant.branches.length ||
      restaurant.branches.some((b) => !uuid.test(b.branchId) || !b.branchCode?.trim() ||
        !b.branchNameAr?.trim() || !b.cityAr?.trim() || !b.externalStoreId?.trim() ||
        b.externalStoreId.startsWith("REPLACE_WITH_") || typeof b.isActive !== "boolean") ||
      new Set(restaurant.branches.map((b) => b.branchId)).size !== restaurant.branches.length ||
      new Set(restaurant.branches.map((b) => b.externalStoreId)).size !== restaurant.branches.length) {
    throw new Error(`Invalid restaurant or branch mapping for ${brand}.`);
  }
  const fingerprint = createHash("sha256").update(JSON.stringify(restaurant)).digest("hex");
  requests.push({ brand, token, payload: { idempotencyKey: `restaurant-${fingerprint}`, restaurant } });
}
if (!requests.length) throw new Error("Add partner_a or partner_b to the manifest.");
for (const { brand, token, payload } of requests) {
  const response = await fetch(new URL(`/api/sim/${brand}/sync/restaurant`, base), {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Partner-Sync-Token": token },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(35_000),
    redirect: "error",
  });
  if (!response.ok) throw new Error(`Restaurant sync failed for ${brand}: HTTP ${response.status}.`);
  console.log(`Restaurant and branches synced for ${brand}.`);
}
