import type { PartnerBrandKey } from "../../shared/brands";
import type { PartnerCatalogItem, PartnerRestaurant } from "../../shared/models";
import { sanaa_demo_catalog } from "../../shared/sanaa_demo_catalog";

export function create_sanaa_showcase(brand: PartnerBrandKey) {
  const key = brand === "partner_a" ? "A" : "B";
  const restaurants: PartnerRestaurant[] = [];
  const catalogByTenant: Record<string, PartnerCatalogItem[]> = {};
  for (const source of sanaa_demo_catalog) {
    const district = source.branch.startsWith("حدة") ? "حي حدة" : source.branch;
    restaurants.push({
      tenantId: source.tenantId,
      nameAr: source.name,
      cuisineAr: source.cuisine,
      descriptionAr: `${source.cuisine} في ${district}، صنعاء.`,
      coverImage: "/images/feast_cover.jpg",
      cityAr: "صنعاء",
      areaAr: district,
      isDemoUnofficial: true,
      isOpen: true,
      deliveryFeeMinor: 550_000,
      estimatedMinutes: 45,
      branches: [{
        branchId: source.branchId,
        branchCode: source.branchCode,
        branchNameAr: `فرع ${source.branch}`,
        cityAr: "صنعاء",
        districtAr: district,
        externalStoreId: `${source.branchCode}-${key}`,
        isActive: true,
      }],
    });
    catalogByTenant[source.tenantId] = source.items.map((item) => ({
      canonicalMenuItemId: item.id,
      internalSku: item.sku,
      externalItemId: `${key}-${item.sku}`,
      nameAr: item.name,
      descriptionAr: null,
      categoryAr: item.category,
      basePriceMinor: item.price_yer * 1000,
      channelPriceMinor: null,
      isPublished: true,
      isAvailable: true,
      branchIds: [source.branchId],
      modifiers: [],
      syncVersion: 1,
    }));
  }
  return { restaurants, catalogByTenant };
}
