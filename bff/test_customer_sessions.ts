import type { PartnerBrandKey } from "../shared/brands.ts";
import type { PartnerCustomerDTO } from "../shared/models.ts";
import type { PartnerSimulatorStore } from "./partner_sim_store.ts";

export function with_test_customer_sessions(store: PartnerSimulatorStore) {
  return Object.assign(store, {
    async get_customer_by_token(brand: PartnerBrandKey, token: string): Promise<PartnerCustomerDTO | null> {
      const owner = "owner-" + brand;
      const other = "other-" + brand;
      if (token !== owner && token !== other) return null;
      return {
        customerId: token,
        brand,
        fullName: "Test customer",
        phone: "777000001",
        deliveryAddress: "Test address",
        createdAtIso: "2026-12-25T00:00:00Z",
      };
    },
  });
}
