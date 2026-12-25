import type { PartnerBrandKey } from "./brands";
import type { PartnerCatalogItem, PartnerPromotion, PartnerRestaurant } from "./models";

/**
 * 100% synthetic Yemeni restaurants, branches, external store IDs, and catalog items
 * aligned with ORDURA `frontend/src/mocks/seed_fixtures.ts` (`MOCK_IDS`, `YER`, `Asia/Aden`).
 */

export const SHARED_ORDURA_IDS = {
  tenantRaydan: "11111111-1111-4111-8111-111111111101",
  tenantShibam: "11111111-1111-4111-8111-111111111102",
  branchSanaaHadda: "33333333-3333-4333-8333-333333333301",
  branchTaizJamal: "33333333-3333-4333-8333-333333333302",
  branchAdenCrater: "33333333-3333-4333-8333-333333333303",
  itemBurmah: "77777777-7777-4777-8777-777777777701",
  itemAdaniTea: "77777777-7777-4777-8777-777777777702",
  itemMintLemonade: "77777777-7777-4777-8777-777777777703",
  itemMandiChicken: "77777777-7777-4777-8777-777777777711",
  itemSaltah: "77777777-7777-4777-8777-777777777712",
  itemShibamPizza: "77777777-7777-4777-8777-777777777705",
} as const;

export interface PartnerStoreIdOverrides {
  readonly alphaMain?: string;
  readonly alphaNorth?: string;
  readonly betaCentral?: string;
}

export function create_seed_restaurants(
  brand: PartnerBrandKey,
  storeIdOverrides?: PartnerStoreIdOverrides,
): PartnerRestaurant[] {
  const isPartnerA = brand === "partner_a";
  return [
    {
      tenantId: SHARED_ORDURA_IDS.tenantRaydan,
      nameAr: "مطعم ريدان للتراث والمندي",
      cuisineAr: "مأكولات يمنية تقليدية ومندي",
      deliveryFeeMinor: isPartnerA ? 800_000 : 750_000,
      estimatedMinutes: isPartnerA ? 30 : 35,
      branches: [
        {
          branchId: SHARED_ORDURA_IDS.branchSanaaHadda,
          branchCode: "SAN-HDA-01",
          branchNameAr: "فرع حدة — صنعاء",
          cityAr: "صنعاء",
          districtAr: "حي حدة",
          externalStoreId:
            storeIdOverrides?.alphaMain?.trim() ||
            (isPartnerA ? "STORE-ALP-A-01" : "STORE-ALP-B-01"),
          isActive: true,
        },
        {
          branchId: SHARED_ORDURA_IDS.branchTaizJamal,
          branchCode: "TIZ-JML-02",
          branchNameAr: "فرع جمال — تعز",
          cityAr: "تعز",
          districtAr: "شارع جمال",
          externalStoreId:
            storeIdOverrides?.alphaNorth?.trim() ||
            (isPartnerA ? "STORE-ALP-A-02" : "STORE-ALP-B-02"),
          isActive: false,
        },
      ],
    },
    {
      tenantId: SHARED_ORDURA_IDS.tenantShibam,
      nameAr: "مطبخ شيبام الشعبي",
      cuisineAr: "مخبوزات حطب وأطباق عدنية",
      deliveryFeeMinor: isPartnerA ? 600_000 : 650_000,
      estimatedMinutes: 25,
      branches: [
        {
          branchId: SHARED_ORDURA_IDS.branchAdenCrater,
          branchCode: "ADN-CRT-01",
          branchNameAr: "فرع كريتر — عدن",
          cityAr: "عدن",
          districtAr: "كريتر",
          externalStoreId:
            storeIdOverrides?.betaCentral?.trim() ||
            (isPartnerA ? "STORE-BET-A-01" : "STORE-BET-B-01"),
          isActive: true,
        },
      ],
    },
  ];
}

export function create_seed_catalog(brand: PartnerBrandKey): Record<string, PartnerCatalogItem[]> {
  const isPartnerA = brand === "partner_a";
  return {
    [SHARED_ORDURA_IDS.tenantRaydan]: [
      {
        canonicalMenuItemId: SHARED_ORDURA_IDS.itemBurmah,
        internalSku: "SKU-BRG-001",
        externalItemId: isPartnerA ? "0042-BRG" : "B-0042-BRG",
        nameAr: "برمة لحم بلدي",
        descriptionAr: "لحم بلدي مطهو ببطء بالبهارات اليمنية مع مرق ساخن",
        categoryAr: "الأطباق الرئيسية",
        basePriceMinor: 5_500_000,
        channelPriceMinor: null,
        isPublished: true,
        isAvailable: true,
        branchIds: [SHARED_ORDURA_IDS.branchSanaaHadda],
        modifiers: [
          { id: "mod-malawaj", nameAr: "خبز ملوج إضافي", priceDeltaMinor: 600_000 },
          { id: "mod-sahawiq", nameAr: "سحاوق بالجبن", priceDeltaMinor: 400_000 },
        ],
        syncVersion: 1,
      },
      {
        canonicalMenuItemId: SHARED_ORDURA_IDS.itemMandiChicken,
        internalSku: "SKU-MND-011",
        externalItemId: isPartnerA ? "0051-MND" : "B-0051-MND",
        nameAr: "نصف دجاج مندي حضرمي",
        descriptionAr: "أرز بسمتي مدخن على الحطب مع دجاج مندي متبل",
        categoryAr: "الأطباق الرئيسية",
        basePriceMinor: 3_800_000,
        channelPriceMinor: null,
        isPublished: true,
        isAvailable: true,
        branchIds: [SHARED_ORDURA_IDS.branchSanaaHadda],
        modifiers: [
          { id: "mod-rice-extra", nameAr: "زيادة أرز مندي", priceDeltaMinor: 700_000 },
        ],
        syncVersion: 1,
      },
      {
        canonicalMenuItemId: SHARED_ORDURA_IDS.itemSaltah,
        internalSku: "SKU-SLT-012",
        externalItemId: isPartnerA ? "0052-SLT" : "B-0052-SLT",
        nameAr: "سلتة صنعانية بالحلبة",
        descriptionAr: "تقدم ساخنة في المقلى الحجري مع الحلبة المخفوقة",
        categoryAr: "أكلات شعبية",
        basePriceMinor: 2_900_000,
        channelPriceMinor: null,
        isPublished: true,
        isAvailable: true,
        branchIds: [SHARED_ORDURA_IDS.branchSanaaHadda],
        modifiers: [
          { id: "mod-hulbah", nameAr: "حلبة إضافية", priceDeltaMinor: 350_000 },
        ],
        syncVersion: 1,
      },
      {
        canonicalMenuItemId: SHARED_ORDURA_IDS.itemAdaniTea,
        internalSku: "SKU-SHW-002",
        // Null externalItemId intentionally exercises ORDURA NORMALIZED_NAME catalog mapping
        externalItemId: null,
        nameAr: "شاي عدني بالهيل",
        descriptionAr: "شاي بالحليب المبخر والهيل والقرنفل",
        categoryAr: "المشروبات",
        basePriceMinor: 500_000,
        channelPriceMinor: null,
        isPublished: true,
        isAvailable: true,
        branchIds: [SHARED_ORDURA_IDS.branchSanaaHadda],
        modifiers: [],
        syncVersion: 1,
      },
      {
        canonicalMenuItemId: SHARED_ORDURA_IDS.itemMintLemonade,
        internalSku: "SKU-DRK-003",
        externalItemId: isPartnerA ? "0099-DRK" : "B-0099-DRK",
        nameAr: "عصير ليمون بالنعناع",
        descriptionAr: "طازج وبارد بنعناع بلدي",
        categoryAr: "المشروبات",
        basePriceMinor: 850_000,
        channelPriceMinor: null,
        isPublished: true,
        isAvailable: true,
        branchIds: [SHARED_ORDURA_IDS.branchSanaaHadda],
        modifiers: [],
        syncVersion: 1,
      },
    ],
    [SHARED_ORDURA_IDS.tenantShibam]: [
      {
        canonicalMenuItemId: SHARED_ORDURA_IDS.itemShibamPizza,
        internalSku: "BET-SKU-001",
        externalItemId: isPartnerA ? "0100-PIZ" : "B-0100-PIZ",
        nameAr: "بيتزا شيبام على الحطب",
        descriptionAr: "عجينة مخمرة بجبن موزاريلا وخضار طازجة",
        categoryAr: "البيتزا والمخبوزات",
        basePriceMinor: 4_200_000,
        channelPriceMinor: null,
        isPublished: true,
        isAvailable: true,
        branchIds: [SHARED_ORDURA_IDS.branchAdenCrater],
        modifiers: [
          { id: "mod-cheese", nameAr: "جبن مضاعف", priceDeltaMinor: 500_000 },
        ],
        syncVersion: 1,
      },
    ],
  };
}

export function create_seed_promotions(): Record<string, PartnerPromotion[]> {
  return {
    [SHARED_ORDURA_IDS.tenantRaydan]: [],
    [SHARED_ORDURA_IDS.tenantShibam]: [],
  };
}
