import type { AddressInfo } from "node:net";
import { expect, it } from "vitest";
import { PartnerSimulatorStore } from "./partner_sim_store.ts";
import { create_partner_sim_server } from "./server.ts";
import type { PartnerBrandKey } from "../shared/brands.ts";

it("isolates partner sync failures and retries a catalog update without duplicate effects", async () => {
  const store = new PartnerSimulatorStore();
  let fault: "unavailable" | "timeout" | undefined = "unavailable";
  const token = "partner-contract-test-shared-token";
  const server = create_partner_sim_server({
    store,
    syncSharedToken: token,
    simulateSyncFault: (brand) => brand === "partner_a" ? fault : undefined,
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  const catalog_update = (brand: PartnerBrandKey) => {
    const restaurant = store.get_restaurants(brand).find((candidate) =>
      candidate.branches.some((branch) => branch.isActive) && store.get_catalog(brand, candidate.tenantId).length,
    )!;
    const branch = restaurant.branches.find((candidate) => candidate.isActive)!;
    const item = store.get_catalog(brand, restaurant.tenantId)[0]!;
    return {
      external_store_id: branch.externalStoreId,
      tenantId: restaurant.tenantId,
      syncVersion: 100,
      items: [{ ...item, basePriceMinor: item.basePriceMinor + 1000, isAvailable: false, syncVersion: 100 }],
    };
  };
  const a = catalog_update("partner_a");
  const b = catalog_update("partner_b");
  const post = (brand: PartnerBrandKey, path: string, body: unknown, signal?: AbortSignal, key = "catalog-test-001") =>
    fetch(`http://127.0.0.1:${port}/api/sim/${brand}/sync/${path}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Partner-Sync-Token": token,
        "Idempotency-Key": key,
        "X-Correlation-ID": "sync-test-001",
      },
      body: JSON.stringify(body),
      signal,
    });

  try {
    const [unavailable, appliedB] = await Promise.all([
      post("partner_a", "catalog", a),
      post("partner_b", "catalog", b),
    ]);
    expect(unavailable.status).toBe(503);
    expect(await unavailable.json()).toMatchObject({ retryable: true, correlation_id: "sync-test-001" });
    expect(appliedB.status).toBe(200);
    expect(await appliedB.json()).toMatchObject({ outcome: "APPLIED" });
    expect(store.get_catalog("partner_b", b.tenantId).find((item) =>
      item.canonicalMenuItemId === b.items[0]!.canonicalMenuItemId,
    )).toMatchObject({ isAvailable: false });

    fault = "timeout";
    await expect(post("partner_a", "catalog", a, AbortSignal.timeout(100))).rejects.toMatchObject({ name: "TimeoutError" });
    expect(store.get_sync_audit_log("partner_a")).toHaveLength(0);

    fault = undefined;
    const wrongStore = await post("partner_a", "catalog", { ...a, external_store_id: "unknown-store" });
    expect(wrongStore.status).toBe(404);
    expect(await wrongStore.json()).toMatchObject({ error: "STORE_NOT_FOUND", retryable: false });

    const offer = await post("partner_b", "promotions", {
      external_store_id: b.external_store_id,
      syncVersion: 1,
      action: "UPSERT",
      promotion: {
        promotionId: "offer-b", nameAr: "عرض", badgeAr: "خصم 10%", discountType: "PERCENTAGE", discountValue: 10,
        targetItemIds: [b.items[0]!.canonicalMenuItemId], targetBranchIds: [],
        startsAtIso: "2030-01-01T00:00:00Z", endsAtIso: "2030-01-05T00:00:00Z", isActive: true, syncVersion: 1,
      },
    }, undefined, "offer-test-001");
    expect(await offer.json()).toMatchObject({ outcome: "APPLIED" });
    expect(store.get_promotions("partner_b", b.tenantId).find((promotion) => promotion.promotionId === "offer-b"))
      .toMatchObject({ startsAtIso: "2030-01-01T00:00:00Z", endsAtIso: "2030-01-05T00:00:00Z" });

    const appliedA = await post("partner_a", "catalog", a);
    expect(appliedA.headers.get("X-Correlation-ID")).toBe("sync-test-001");
    expect(await appliedA.json()).toMatchObject({ outcome: "APPLIED" });
    const duplicate = await post("partner_a", "catalog", a);
    expect(await duplicate.json()).toMatchObject({ outcome: "DUPLICATE_IGNORED" });
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
