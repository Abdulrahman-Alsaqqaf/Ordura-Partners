import type { PartnerBrandKey } from "./brands";
import type {
  MenuModifierOption,
  PartnerCatalogItem,
  PartnerPromotion,
  PartnerRestaurant,
} from "./models";

/**
 * Shared Yemeni Marketplace Demo Catalog (`8` restaurants, `82` items).
 *
 * Notice:
 * - Restaurant names inspired by well-known Yemeni dining concepts (e.g. المراسيم، الطويل، أونست برجر، بيتزا هاوس)
 *   are marked `isDemoUnofficial: true` — prices, ratings, photos, and offers are 100% synthetic demo data
 *   for ORDURA integration showcases, NOT official menus or commercial affiliations.
 * - ALL existing unit/integration test IDs (`SHARED_ORDURA_IDS.tenantRaydan`, `itemBurmah`, `SKU-BRG-001`,
 *   `5_500_000` minor YER) are preserved strictly intact inside Restaurant #1 (`مطعم المراسيم`).
 * - ALL images use local static paths under `/images/` (ZERO external runtime URLs).
 */

export const SHARED_ORDURA_IDS = {
  // Primary ORDURA-synced demo restaurant (`مطعم المراسيم`)
  tenantRaydan: "11111111-1111-4111-8111-111111111101",
  // Restaurant #2 (`مطاعم ومطابخ الطويل`) — preserves legacy test tenant ID for compatibility
  tenantShibam: "11111111-1111-4111-8111-111111111102",
  tenantHonestBurger: "11111111-1111-4111-8111-111111111103",
  tenantPizzaHouse: "11111111-1111-4111-8111-111111111104",
  tenantDarSaba: "11111111-1111-4111-8111-111111111105",
  tenantRuknShawaa: "11111111-1111-4111-8111-111111111106",
  tenantBunnAden: "11111111-1111-4111-8111-111111111107",
  tenantQasrBaqlawa: "11111111-1111-4111-8111-111111111108",

  branchSanaaHadda: "33333333-3333-4333-8333-333333333301",
  branchTaizJamal: "33333333-3333-4333-8333-333333333302",
  branchAdenCrater: "33333333-3333-4333-8333-333333333303",
  branchAdenMansoura: "33333333-3333-4333-8333-333333333304",
  branchAdenKhormaksar: "33333333-3333-4333-8333-333333333305",
  branchSanaaAsbahi: "33333333-3333-4333-8333-333333333306",
  branchAdenMaalla: "33333333-3333-4333-8333-333333333307",
  branchMukalla: "33333333-3333-4333-8333-333333333308",
  branchSanaaTahrir: "33333333-3333-4333-8333-333333333309",

  // Core item IDs preserved for existing automated tests
  itemBurmah: "77777777-7777-4777-8777-777777777701",
  itemAdaniTea: "77777777-7777-4777-8777-777777777702",
  itemMintLemonade: "77777777-7777-4777-8777-777777777703",
  itemMandiChicken: "77777777-7777-4777-8777-777777777711",
  itemSaltah: "77777777-7777-4777-8777-777777777712",
  itemShibamPizza: "77777777-7777-4777-8777-777777777705",
} as const;

export const YEMEN_CITIES_AND_AREAS: readonly {
  readonly city: string;
  readonly areas: readonly string[];
}[] = [
  { city: "عدن", areas: ["كل المناطق", "كريتر", "المنصورة", "خور مكسر", "المعلا", "الشيخ عثمان"] },
  { city: "صنعاء", areas: ["كل المناطق", "حي حدة", "الأصبحي", "التحرير", "السبعين"] },
  { city: "تعز", areas: ["كل المناطق", "شارع جمال", "الحصب", "التحرير الأسفل"] },
  { city: "المكلا", areas: ["كل المناطق", "فوه", "الديس", "الشرج"] },
];

export const QUICK_FOOD_CATEGORIES: readonly {
  readonly key: string;
  readonly label: string;
  readonly image: string;
}[] = [
  { key: "الكل", label: "الكل", image: "/images/feast_cover.jpg" },
  { key: "يمني ومندي", label: "يمني ومندي", image: "/images/yemeni_mandi.jpg" },
  { key: "برجر ووجبات", label: "برجر", image: "/images/gourmet_burger.jpg" },
  { key: "بيتزا", label: "بيتزا", image: "/images/artisan_pizza.jpg" },
  { key: "شعبي وفطور", label: "شعبي", image: "/images/yemeni_saltah.jpg" },
  { key: "مشويات", label: "مشويات", image: "/images/arabic_grills.jpg" },
  { key: "كافيه وعصائر", label: "كافيه", image: "/images/adani_coffee.jpg" },
  { key: "حلويات", label: "حلويات", image: "/images/yemeni_sweets.jpg" },
];

export interface PartnerStoreIdOverrides {
  readonly alphaMain?: string;
  readonly alphaNorth?: string;
  readonly betaCentral?: string;
}

function makeItem(
  brand: PartnerBrandKey,
  seq: string,
  sku: string,
  extBase: string | null,
  nameAr: string,
  descriptionAr: string,
  categoryAr: string,
  basePriceMinor: number,
  imageUrl: string,
  branchIds: readonly string[],
  modifiers: readonly MenuModifierOption[] = [],
  isPopular = false,
  explicitId?: string,
): PartnerCatalogItem {
  const isA = brand === "partner_a";
  return {
    canonicalMenuItemId: explicitId ?? `77777777-7777-4777-8777-77777777${seq}`,
    internalSku: sku,
    externalItemId: extBase === null ? null : isA ? extBase : `B-${extBase}`,
    nameAr,
    descriptionAr,
    categoryAr,
    imageUrl,
    isPopular,
    basePriceMinor,
    channelPriceMinor: null,
    isPublished: true,
    isAvailable: true,
    branchIds,
    modifiers,
    syncVersion: 1,
  };
}

export function create_seed_restaurants(
  brand: PartnerBrandKey,
  storeIdOverrides?: PartnerStoreIdOverrides,
  primaryTenantId?: string,
): PartnerRestaurant[] {
  const isA = brand === "partner_a";
  const t1 = primaryTenantId?.trim() || SHARED_ORDURA_IDS.tenantRaydan;

  return [
    {
      tenantId: t1,
      nameAr: "مطعم المراسيم",
      cuisineAr: "يمني ومندي",
      descriptionAr: "مندي وحنيذ وبرمة ومضبي يمني أصيل — بيانات وقوائم توضيحية غير رسمية.",
      coverImage: "/images/feast_cover.jpg",
      logoImage: "/images/yemeni_mandi.jpg",
      cityAr: "عدن",
      areaAr: "كريتر",
      ratingDemo: 4.8,
      ratingCountDemo: 420,
      isOpen: true,
      isDemoUnofficial: true,
      promoTagAr: isA ? "خصم تجريبي حتى 20%" : null,
      deliveryFeeMinor: isA ? 800_000 : 750_000,
      estimatedMinutes: isA ? 30 : 35,
      branches: [
        {
          branchId: SHARED_ORDURA_IDS.branchSanaaHadda,
          branchCode: "ADN-CRT-M1",
          branchNameAr: "فرع حدة / كريتر الرئيسي",
          cityAr: "صنعاء",
          districtAr: "حي حدة",
          externalStoreId:
            storeIdOverrides?.alphaMain?.trim() ||
            (isA ? "STORE-ALP-A-01" : "STORE-ALP-B-01"),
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
            (isA ? "STORE-ALP-A-02" : "STORE-ALP-B-02"),
          isActive: false,
        },
      ],
    },
    {
      tenantId: SHARED_ORDURA_IDS.tenantShibam,
      nameAr: "مطاعم ومطابخ الطويل",
      cuisineAr: "يمني ومندي",
      descriptionAr: "ولائم ومضغوط وزربيان عدني ولحوم طازجة يومياً — بيانات توضيحية غير رسمية.",
      coverImage: "/images/yemeni_mandi.jpg",
      logoImage: "/images/yemeni_burmah.jpg",
      cityAr: "عدن",
      areaAr: "المنصورة",
      ratingDemo: 4.7,
      ratingCountDemo: 315,
      isOpen: true,
      isDemoUnofficial: true,
      promoTagAr: isA ? "الأكثر طلباً" : "توصيل سريع",
      deliveryFeeMinor: isA ? 600_000 : 650_000,
      estimatedMinutes: 35,
      branches: [
        {
          branchId: SHARED_ORDURA_IDS.branchAdenCrater,
          branchCode: "ADN-MNS-02",
          branchNameAr: "فرع المنصورة — عدن",
          cityAr: "عدن",
          districtAr: "المنصورة",
          externalStoreId:
            storeIdOverrides?.betaCentral?.trim() ||
            (isA ? "STORE-BET-A-01" : "STORE-BET-B-01"),
          isActive: true,
        },
      ],
    },
    {
      tenantId: SHARED_ORDURA_IDS.tenantHonestBurger,
      nameAr: "أونست برجر",
      cuisineAr: "برجر ووجبات",
      descriptionAr: "برجر لحم بلدي مشوي على اللهب وتندرز مقرمشة وبطاطس — بيانات توضيحية غير رسمية.",
      coverImage: "/images/gourmet_burger.jpg",
      logoImage: "/images/crispy_chicken.jpg",
      cityAr: "عدن",
      areaAr: "خور مكسر",
      ratingDemo: 4.6,
      ratingCountDemo: 280,
      isOpen: true,
      isDemoUnofficial: true,
      promoTagAr: isA ? "كومبو التوفير" : null,
      deliveryFeeMinor: isA ? 700_000 : 700_000,
      estimatedMinutes: 25,
      branches: [
        {
          branchId: SHARED_ORDURA_IDS.branchAdenMansoura,
          branchCode: "ADN-KHR-03",
          branchNameAr: "فرع خور مكسر — عدن",
          cityAr: "عدن",
          districtAr: "خور مكسر",
          externalStoreId: isA ? "STORE-HBR-A-01" : "STORE-HBR-B-01",
          isActive: true,
        },
      ],
    },
    {
      tenantId: SHARED_ORDURA_IDS.tenantPizzaHouse,
      nameAr: "بيتزا هاوس",
      cuisineAr: "بيتزا",
      descriptionAr: "بيتزا مخبوزة على الحطب وباستا كريمية وخبز بالثوم — بيانات توضيحية غير رسمية.",
      coverImage: "/images/artisan_pizza.jpg",
      logoImage: "/images/pasta_appetizers.jpg",
      cityAr: "صنعاء",
      areaAr: "الأصبحي",
      ratingDemo: 4.5,
      ratingCountDemo: 210,
      isOpen: true,
      isDemoUnofficial: true,
      promoTagAr: null,
      deliveryFeeMinor: isA ? 750_000 : 700_000,
      estimatedMinutes: 30,
      branches: [
        {
          branchId: SHARED_ORDURA_IDS.branchSanaaAsbahi,
          branchCode: "SAN-ASB-04",
          branchNameAr: "فرع الأصبحي — صنعاء",
          cityAr: "صنعاء",
          districtAr: "الأصبحي",
          externalStoreId: isA ? "STORE-PZH-A-01" : "STORE-PZH-B-01",
          isActive: true,
        },
      ],
    },
    {
      tenantId: SHARED_ORDURA_IDS.tenantDarSaba,
      nameAr: "مطعم دار سبأ الشعبي",
      cuisineAr: "شعبي وفطور",
      descriptionAr: "سلتة وفحسة وعصيد ومعصوب وفطور يمني تقليدي — بيانات توضيحية غير رسمية.",
      coverImage: "/images/yemeni_saltah.jpg",
      logoImage: "/images/yemeni_saltah.jpg",
      cityAr: "صنعاء",
      areaAr: "التحرير",
      ratingDemo: 4.9,
      ratingCountDemo: 510,
      isOpen: true,
      isDemoUnofficial: true,
      promoTagAr: isA ? "نكهة يمنية أصيلة" : "تقييم مرتفع",
      deliveryFeeMinor: isA ? 550_000 : 500_000,
      estimatedMinutes: 28,
      branches: [
        {
          branchId: SHARED_ORDURA_IDS.branchSanaaTahrir,
          branchCode: "SAN-THR-05",
          branchNameAr: "فرع التحرير — صنعاء",
          cityAr: "صنعاء",
          districtAr: "التحرير",
          externalStoreId: isA ? "STORE-SBA-A-01" : "STORE-SBA-B-01",
          isActive: true,
        },
      ],
    },
    {
      tenantId: SHARED_ORDURA_IDS.tenantRuknShawaa,
      nameAr: "مشويات ركن الشواء",
      cuisineAr: "مشويات",
      descriptionAr: "كباب حلبي وشيش طاووق وريش غنم ومقبلات شامية على الفحم — بيانات توضيحية.",
      coverImage: "/images/arabic_grills.jpg",
      logoImage: "/images/arabic_grills.jpg",
      cityAr: "عدن",
      areaAr: "المعلا",
      ratingDemo: 4.7,
      ratingCountDemo: 190,
      isOpen: true,
      isDemoUnofficial: true,
      promoTagAr: null,
      deliveryFeeMinor: isA ? 800_000 : 750_000,
      estimatedMinutes: 40,
      branches: [
        {
          branchId: SHARED_ORDURA_IDS.branchAdenMaalla,
          branchCode: "ADN-MAL-06",
          branchNameAr: "فرع المعلا — عدن",
          cityAr: "عدن",
          districtAr: "المعلا",
          externalStoreId: isA ? "STORE-SHW-A-01" : "STORE-SHW-B-01",
          isActive: true,
        },
      ],
    },
    {
      tenantId: SHARED_ORDURA_IDS.tenantBunnAden,
      nameAr: "كافيه بنّ عدن",
      cuisineAr: "كافيه وعصائر",
      descriptionAr: "شاي عدني أصيل وقهوة يمنية مختصة ومشروبات باردة وعصائر طازجة — بيانات توضيحية.",
      coverImage: "/images/adani_coffee.jpg",
      logoImage: "/images/fresh_juices.jpg",
      cityAr: "عدن",
      areaAr: "خور مكسر",
      ratingDemo: 4.8,
      ratingCountDemo: 340,
      isOpen: true,
      isDemoUnofficial: true,
      promoTagAr: isA ? "قهوة طازجة" : null,
      deliveryFeeMinor: isA ? 500_000 : 500_000,
      estimatedMinutes: 20,
      branches: [
        {
          branchId: SHARED_ORDURA_IDS.branchAdenKhormaksar,
          branchCode: "ADN-BNK-07",
          branchNameAr: "فرع الساحل — خور مكسر",
          cityAr: "عدن",
          districtAr: "خور مكسر",
          externalStoreId: isA ? "STORE-BUN-A-01" : "STORE-BUN-B-01",
          isActive: true,
        },
      ],
    },
    {
      tenantId: SHARED_ORDURA_IDS.tenantQasrBaqlawa,
      nameAr: "حلويات قصر البقلاوة",
      cuisineAr: "حلويات",
      descriptionAr: "كنافة ساخنة وبقلاوة بالفستق وبنت الصحن بالعسل — بيانات توضيحية غير رسمية.",
      coverImage: "/images/yemeni_sweets.jpg",
      logoImage: "/images/yemeni_sweets.jpg",
      cityAr: "المكلا",
      areaAr: "فوه",
      ratingDemo: 4.9,
      ratingCountDemo: 265,
      isOpen: true,
      isDemoUnofficial: true,
      promoTagAr: isA ? "الأعلى تقييماً" : "حلويات طازجة",
      deliveryFeeMinor: isA ? 600_000 : 600_000,
      estimatedMinutes: 25,
      branches: [
        {
          branchId: SHARED_ORDURA_IDS.branchMukalla,
          branchCode: "MKL-FWH-08",
          branchNameAr: "فرع فوه — المكلا",
          cityAr: "المكلا",
          districtAr: "فوه",
          externalStoreId: isA ? "STORE-BQL-A-01" : "STORE-BQL-B-01",
          isActive: true,
        },
      ],
    },
  ];
}

export function create_seed_catalog(
  brand: PartnerBrandKey,
  primaryTenantId?: string,
): Record<string, PartnerCatalogItem[]> {
  const t1 = primaryTenantId?.trim() || SHARED_ORDURA_IDS.tenantRaydan;
  const b1 = [SHARED_ORDURA_IDS.branchSanaaHadda];
  const b2 = [SHARED_ORDURA_IDS.branchAdenCrater];
  const b3 = [SHARED_ORDURA_IDS.branchAdenMansoura];
  const b4 = [SHARED_ORDURA_IDS.branchSanaaAsbahi];
  const b5 = [SHARED_ORDURA_IDS.branchSanaaTahrir];
  const b6 = [SHARED_ORDURA_IDS.branchAdenMaalla];
  const b7 = [SHARED_ORDURA_IDS.branchAdenKhormaksar];
  const b8 = [SHARED_ORDURA_IDS.branchMukalla];

  const riceSizes: readonly MenuModifierOption[] = [
    { id: "size-reg", nameAr: "عادي (يكفي شخص)", priceDeltaMinor: 0, group: "size" },
    { id: "size-lg", nameAr: "كبير (يزيد كمية الأرز)", priceDeltaMinor: 1_000_000, group: "size" },
  ];
  const burgerSizes: readonly MenuModifierOption[] = [
    { id: "size-single", nameAr: "ساندويتش فقط", priceDeltaMinor: 0, group: "size" },
    { id: "size-combo", nameAr: "وجبة مع بطاطس ومشروب", priceDeltaMinor: 1_200_000, group: "size" },
  ];
  const pizzaSizes: readonly MenuModifierOption[] = [
    { id: "size-m", nameAr: "وسط (8 قطع)", priceDeltaMinor: 0, group: "size" },
    { id: "size-l", nameAr: "كبير (12 قطعة)", priceDeltaMinor: 1_500_000, group: "size" },
  ];
  const drinkSizes: readonly MenuModifierOption[] = [
    { id: "size-sm", nameAr: "وسط", priceDeltaMinor: 0, group: "size" },
    { id: "size-big", nameAr: "كبير", priceDeltaMinor: 350_000, group: "size" },
  ];

  return {
    // 1. مطعم المراسيم — 12 items (preserves all legacy test IDs & itemBurmah = 5,500 YER!)
    [t1]: [
      makeItem(
        brand, "7701", "SKU-BRG-001", "0042-BRG",
        "برمة لحم بلدي", "لحم بلدي مطهو ببطء بالبهارات اليمنية مع مرق ساخن وخبز طازج.",
        "الأطباق الرئيسية", 5_500_000, "/images/yemeni_burmah.jpg", b1,
        [
          { id: "mod-malawaj", nameAr: "خبز ملوج إضافي", priceDeltaMinor: 600_000, group: "extra" },
          { id: "mod-sahawiq", nameAr: "سحاوق بالجبن", priceDeltaMinor: 400_000, group: "extra" },
        ],
        true, SHARED_ORDURA_IDS.itemBurmah,
      ),
      makeItem(
        brand, "7711", "SKU-MND-011", "0051-MND",
        "نصف دجاج مندي حضرمي", "أرز بسمتي مدخن على الحطب مع نصف دجاج مندي متبل بالزعفران.",
        "الأطباق الرئيسية", 3_800_000, "/images/yemeni_mandi.jpg", b1,
        [
          ...riceSizes,
          { id: "mod-rice-extra", nameAr: "زيادة أرز مندي", priceDeltaMinor: 700_000, group: "extra" },
        ],
        true, SHARED_ORDURA_IDS.itemMandiChicken,
      ),
      makeItem(
        brand, "7712", "SKU-SLT-012", "0052-SLT",
        "سلتة صنعانية بالحلبة", "تُقدّم ساخنة في المقلى الحجري مع الحلبة المخفوقة والمرق.",
        "أكلات شعبية", 2_900_000, "/images/yemeni_saltah.jpg", b1,
        [{ id: "mod-hulbah", nameAr: "حلبة إضافية", priceDeltaMinor: 350_000, group: "extra" }],
        true, SHARED_ORDURA_IDS.itemSaltah,
      ),
      makeItem(
        brand, "7702", "SKU-SHW-002", null,
        "شاي عدني بالهيل", "شاي بالحليب المبخر والهيل والقرنفل المحمّص.",
        "المشروبات", 500_000, "/images/adani_coffee.jpg", b1,
        drinkSizes, false, SHARED_ORDURA_IDS.itemAdaniTea,
      ),
      makeItem(
        brand, "7703", "SKU-DRK-003", "0099-DRK",
        "عصير ليمون بالنعناع", "عصير ليمون طازج وبارد مع أوراق نعناع بلدي.",
        "المشروبات", 850_000, "/images/fresh_juices.jpg", b1, drinkSizes, false, SHARED_ORDURA_IDS.itemMintLemonade,
      ),
      makeItem(brand, "1006", "MRM-006", "MRM-006", "ربع دجاج مضبي على الحجر", "دجاج مشوي على الحجر البركاني مع أرز بسمتي ودقوس حار.", "الأطباق الرئيسية", 2_600_000, "/images/yemeni_mandi.jpg", b1, riceSizes),
      makeItem(brand, "1007", "MRM-007", "MRM-007", "نفر لحم حنيذ", "لحم تيس طري مطهو بورق المرخ حتى يذوب مع أرز بالزبيب.", "الأطباق الرئيسية", 6_500_000, "/images/feast_cover.jpg", b1, riceSizes, true),
      makeItem(brand, "1008", "MRM-008", "MRM-008", "زربيان عدني باللحم", "أرز بسمتي بالبطاطس والبهارات العدنية الغنية وقطع اللحم.", "الأطباق الرئيسية", 5_800_000, "/images/yemeni_mandi.jpg", b1, riceSizes),
      makeItem(brand, "1009", "MRM-009", "MRM-009", "فحسة لحم بالمقلى", "لحم مفتّت حار في مرق السلتة مع الحلبة اليمنية.", "أكلات شعبية", 3_900_000, "/images/yemeni_burmah.jpg", b1, [{ id: "m-bread", nameAr: "رطب/ملوج إضافي", priceDeltaMinor: 500_000, group: "extra" }]),
      makeItem(brand, "1010", "MRM-010", "MRM-010", "خبز ملوج طازج", "خبز يمني مخبوز بالتنور مقرمش من الخارج وهش من الداخل.", "المخبوزات والمقبلات", 600_000, "/images/feast_cover.jpg", b1),
      makeItem(brand, "1011", "MRM-011", "MRM-011", "سحاوق بالجبن والطماطم", "طبق جانبي حار بالجبن الأبيض والكزبرة والفلفل الأخضر.", "المخبوزات والمقبلات", 750_000, "/images/feast_cover.jpg", b1),
      makeItem(brand, "1012", "MRM-012", "MRM-012", "عصير مانجو طازج", "مانجو يمني طبيعي بدون سكر مضاف.", "المشروبات", 1_200_000, "/images/fresh_juices.jpg", b1, drinkSizes),
    ],

    // 2. مطاعم ومطابخ الطويل — 11 items
    [SHARED_ORDURA_IDS.tenantShibam]: [
      makeItem(brand, "7705", "BET-SKU-001", "0100-PIZ", "زربيان دجاج عدني فاخر", "دجاج متبل مع أرز عدني بالبطاطس والبصل المقرمش.", "المندي والزربيان", 4_200_000, "/images/yemeni_mandi.jpg", b2, riceSizes, true, SHARED_ORDURA_IDS.itemShibamPizza),
      makeItem(brand, "2002", "TWL-002", "TWL-002", "مندي لحم تيس بلدي", "كتف لحم بلدي مطهو داخل التنور مع أرز الزعفران والمكسرات.", "المندي والزربيان", 7_200_000, "/images/feast_cover.jpg", b2, riceSizes, true),
      makeItem(brand, "2003", "TWL-003", "TWL-003", "مضغوط دجاج بالبهارات", "أرز مضغوط أحمر غني بالطماطم والبهارات اليمنية الكاملة.", "المندي والزربيان", 3_600_000, "/images/yemeni_mandi.jpg", b2, riceSizes),
      makeItem(brand, "2004", "TWL-004", "TWL-004", "صيادية سمك عدني", "سمك طازج مقلي مع أرز صيادية بني بالبصل المحمّص.", "أطباق بحرية وتقليدية", 5_400_000, "/images/feast_cover.jpg", b2, riceSizes),
      makeItem(brand, "2005", "TWL-005", "TWL-005", "حنيذ لحم بالأرضية", "مطهو على الجمر لساعات مع سلطة خضراء ومرق.", "المندي والزربيان", 6_800_000, "/images/yemeni_burmah.jpg", b2, riceSizes),
      makeItem(brand, "2006", "TWL-006", "TWL-006", "مقلقل لحم بلدي", "مكعبات لحم طازج مشوحة مع الفلفل والطماطم والكمون.", "أطباق بحرية وتقليدية", 4_400_000, "/images/yemeni_burmah.jpg", b2),
      makeItem(brand, "2007", "TWL-007", "TWL-007", "ملوخية بالدجاج", "تُقدّم مع أرز أبيض بالشعيرية وليمون طازج.", "أطباق بحرية وتقليدية", 3_100_000, "/images/yemeni_saltah.jpg", b2),
      makeItem(brand, "2008", "TWL-008", "TWL-008", "كبة لحم مقلية (4 قطع)", "كبة مقرمشة محشوة لحم مفروم وصنوبر محمّص.", "مقبلات ومشروبات", 1_600_000, "/images/arabic_grills.jpg", b2),
      makeItem(brand, "2009", "TWL-009", "TWL-009", "فتوش بالرمان", "خضار طازجة مع خبز محمص ودبس الرمان.", "مقبلات ومشروبات", 1_100_000, "/images/feast_cover.jpg", b2),
      makeItem(brand, "2010", "TWL-010", "TWL-010", "لبن عيران بارد", "لبن زبادي مخفوق منعش مع النعناع.", "مقبلات ومشروبات", 600_000, "/images/fresh_juices.jpg", b2),
      makeItem(brand, "2011", "TWL-011", "TWL-011", "عصير فراولة طبيعي", "فراولة طازجة باردة محضرة عند الطلب.", "مقبلات ومشروبات", 1_250_000, "/images/fresh_juices.jpg", b2, drinkSizes),
    ],

    // 3. أونست برجر — 10 items
    [SHARED_ORDURA_IDS.tenantHonestBurger]: [
      makeItem(brand, "3001", "HBR-001", "HBR-001", "أونست كلاسيك برجر", "شريحة لحم بلدي طازج مع شيدر وخس وطماطم وصوص أونست.", "برجر لحم", 2_800_000, "/images/gourmet_burger.jpg", b3, [...burgerSizes, { id: "m-chs", nameAr: "جبن إضافي", priceDeltaMinor: 350_000, group: "extra" }], true),
      makeItem(brand, "3002", "HBR-002", "HBR-002", "دبل سماش برجر", "شريحتان سماش مقرمشة الأطراف مع دبل شيدر وبصل مكرمل.", "برجر لحم", 3_600_000, "/images/gourmet_burger.jpg", b3, burgerSizes, true),
      makeItem(brand, "3003", "HBR-003", "HBR-003", "ترافل مشروم برجر", "برجر لحم مشوي مع فطر مشوح وصوص الترافل الكريمي.", "برجر لحم", 3_900_000, "/images/gourmet_burger.jpg", b3, burgerSizes),
      makeItem(brand, "3004", "HBR-004", "HBR-004", "كرسبي تشيكن برجر", "صدر دجاج مقرمش مع كولسلو ومخلل وصوص رانش.", "برجر دجاج وتندرز", 2_700_000, "/images/crispy_chicken.jpg", b3, burgerSizes, true),
      makeItem(brand, "3005", "HBR-005", "HBR-005", "سبايسي تشيكن فاير", "دجاج مقرمش حار مع هالبينو وجبن شيدر مذاب.", "برجر دجاج وتندرز", 2_900_000, "/images/crispy_chicken.jpg", b3, burgerSizes),
      makeItem(brand, "3006", "HBR-006", "HBR-006", "تندرز دجاج مقرمش (5 قطع)", "قطع فيليه دجاج مقرمشة مع صوص ثوم وباربيكيو.", "برجر دجاج وتندرز", 2_500_000, "/images/crispy_chicken.jpg", b3),
      makeItem(brand, "3007", "HBR-007", "HBR-007", "بطاطس مقرمشة ذهبية", "بطاطس متبلة ببهارات أونست الخاصة.", "جانبيات ومشروبات", 1_000_000, "/images/gourmet_burger.jpg", b3),
      makeItem(brand, "3008", "HBR-008", "HBR-008", "بطاطس بالجبن والهالبينو", "بطاطس مقرمشة مغطاة بصوص جبن ساخن وشرائح هالبينو.", "جانبيات ومشروبات", 1_650_000, "/images/gourmet_burger.jpg", b3),
      makeItem(brand, "3009", "HBR-009", "HBR-009", "حلقات بصل مقرمشة", "8 قطع من حلقات البصل الذهبية مع صوص مدخن.", "جانبيات ومشروبات", 1_200_000, "/images/crispy_chicken.jpg", b3),
      makeItem(brand, "3010", "HBR-010", "HBR-010", "موهيتو ليمون ونعناع بارد", "مشروب غازي منعش مع ليمون ونعناع وثلج مجروش.", "جانبيات ومشروبات", 950_000, "/images/fresh_juices.jpg", b3),
    ],

    // 4. بيتزا هاوس — 10 items
    [SHARED_ORDURA_IDS.tenantPizzaHouse]: [
      makeItem(brand, "4001", "PZH-001", "PZH-001", "بيتزا مارجريتا كلاسيك", "صلصة طماطم إيطالية وجبن موزاريلا طازج وأوراق ريحان.", "بيتزا على الحطب", 3_200_000, "/images/artisan_pizza.jpg", b4, [...pizzaSizes, { id: "m-edge", nameAr: "أطراف محشوة بالجبن", priceDeltaMinor: 700_000, group: "extra" }], true),
      makeItem(brand, "4002", "PZH-002", "PZH-002", "بيتزا بيبروني", "شرائح بيبروني بقري محمّص مع جبن موزاريلا وفلفل أسود.", "بيتزا على الحطب", 3_900_000, "/images/artisan_pizza.jpg", b4, pizzaSizes, true),
      makeItem(brand, "4003", "PZH-003", "PZH-003", "بيتزا دجاج رانش", "قطع دجاج مشوي مع صوص رانش كريمي وفلفل رومي وزيتون.", "بيتزا على الحطب", 4_100_000, "/images/artisan_pizza.jpg", b4, pizzaSizes, true),
      makeItem(brand, "4004", "PZH-004", "PZH-004", "بيتزا خضار مشكل", "فطر وزيتون أسود وفلفل ملون وطماطم طازجة.", "بيتزا على الحطب", 3_400_000, "/images/artisan_pizza.jpg", b4, pizzaSizes),
      makeItem(brand, "4005", "PZH-005", "PZH-005", "بيتزا فور تشيز", "مزيج موزاريلا وشيدر وبارميزان وجبن فيتا.", "بيتزا على الحطب", 4_300_000, "/images/artisan_pizza.jpg", b4, pizzaSizes),
      makeItem(brand, "4006", "PZH-006", "PZH-006", "باستا ألفريدو بالدجاج", "فيتوتشيني بصوص الكريمة والبارميزان وقطع دجاج مشوي.", "باستا ومقبلات", 3_500_000, "/images/pasta_appetizers.jpg", b4, [], true),
      makeItem(brand, "4007", "PZH-007", "PZH-007", "باستا أرابياتا حارة", "بيني بصوص الطماطم المتبل والفلفل الأحمر والريحان.", "باستا ومقبلات", 3_000_000, "/images/pasta_appetizers.jpg", b4),
      makeItem(brand, "4008", "PZH-008", "PZH-008", "خبز بالثوم والموزاريلا", "6 قطع خبز محمص بزبدة الثوم وجبن ذائب.", "باستا ومقبلات", 1_300_000, "/images/pasta_appetizers.jpg", b4),
      makeItem(brand, "4009", "PZH-009", "PZH-009", "سلطة سيزر بالدجاج", "خس كرسبي مع دجاج مشوي وخبز محمص وبارميزان.", "باستا ومقبلات", 2_200_000, "/images/pasta_appetizers.jpg", b4),
      makeItem(brand, "4010", "PZH-010", "PZH-010", "آيس تي خوخ بارد", "شاي مثلج بنكهة الخوخ الطبيعي.", "مشروبات", 850_000, "/images/fresh_juices.jpg", b4),
    ],

    // 5. مطعم دار سبأ الشعبي — 10 items
    [SHARED_ORDURA_IDS.tenantDarSaba]: [
      makeItem(brand, "5001", "SBA-001", "SBA-001", "سلتة دار سبأ الخاصة", "مقلى سلتة حجرية تقليدية مع حلبة طازجة وبهارات يمنية.", "أطباق المقلى", 2_800_000, "/images/yemeni_saltah.jpg", b5, [{ id: "m-h", nameAr: "حلبة زيادة", priceDeltaMinor: 300_000, group: "extra" }], true),
      makeItem(brand, "5002", "SBA-002", "SBA-002", "فحسة لحم صنعانية", "لحم مفتت ساخن بالمرق الكثيف والفلفل الأخضر.", "أطباق المقلى", 3_700_000, "/images/yemeni_burmah.jpg", b5, [], true),
      makeItem(brand, "5003", "SBA-003", "SBA-003", "عصيد بالمرق والسمن", "عصيد يمني ناعم مع مرق لحم ساخن وحلبة.", "أطباق المقلى", 2_600_000, "/images/yemeni_saltah.jpg", b5),
      makeItem(brand, "5004", "SBA-004", "SBA-004", "مطبق يمني باللحم", "عجينة رقيقة محشوة لحم مفروم وبصل أخضر وبيض.", "فطور ومخبوزات", 1_800_000, "/images/feast_cover.jpg", b5),
      makeItem(brand, "5005", "SBA-005", "SBA-005", "معصوب ملكي بالقشطة", "موز مهروس مع فطير بر وعسل سدر تجريبي وقشطة ومكسرات.", "فطور ومخبوزات", 2_200_000, "/images/yemeni_sweets.jpg", b5, [], true),
      makeItem(brand, "5006", "SBA-006", "SBA-006", "عريكة ملكي بالعسل", "فطير ساخن مع تمر وقشطة وعسل وحبة البركة.", "فطور ومخبوزات", 2_400_000, "/images/yemeni_sweets.jpg", b5),
      makeItem(brand, "5007", "SBA-007", "SBA-007", "شكشوكة عدني", "بيض بالطماطم والبصل والفلفل الحار مع خبز ساخن.", "فطور ومخبوزات", 1_300_000, "/images/yemeni_saltah.jpg", b5),
      makeItem(brand, "5008", "SBA-008", "SBA-008", "فول قلابة بالمقلى", "فول مهروس بالتوابل وزيت السمسم والبصل.", "فطور ومخبوزات", 1_100_000, "/images/yemeni_saltah.jpg", b5),
      makeItem(brand, "5009", "SBA-009", "SBA-009", "ملوج سمن وعسل", "خبز تنور دافئ مدهون بسمن وعسل.", "فطور ومخبوزات", 1_400_000, "/images/yemeni_sweets.jpg", b5),
      makeItem(brand, "5010", "SBA-010", "SBA-010", "شاي أحمر بالنعناع", "إبريق شاي أحمر بالنعناع الطازج.", "مشروبات", 450_000, "/images/adani_coffee.jpg", b5),
    ],

    // 6. مشويات ركن الشواء — 10 items
    [SHARED_ORDURA_IDS.tenantRuknShawaa]: [
      makeItem(brand, "6001", "SHW-001", "SHW-001", "مشكل مشويات عائلي", "كباب لحم وشيش طاووق وأوصال وريش مع حمص ومثومة وخبز.", "مشويات على الفحم", 9_500_000, "/images/arabic_grills.jpg", b6, [], true),
      makeItem(brand, "6002", "SHW-002", "SHW-002", "شيش طاووق مشوي", "أسياخ دجاج متبل باللبن والبهارات مع بطاطس ومثومة.", "مشويات على الفحم", 3_800_000, "/images/arabic_grills.jpg", b6, [], true),
      makeItem(brand, "6003", "SHW-003", "SHW-003", "كباب لحم حلبي", "3 أسياخ كباب لحم مشوي على الفحم مع طماطم وبصل مشوي.", "مشويات على الفحم", 4_400_000, "/images/arabic_grills.jpg", b6),
      makeItem(brand, "6004", "SHW-004", "SHW-004", "أوصال لحم بلدي", "مكعبات لحم غنم طرية مشوية بتتبيلة الشواء الخاصة.", "مشويات على الفحم", 4_900_000, "/images/arabic_grills.jpg", b6),
      makeItem(brand, "6005", "SHW-005", "SHW-005", "ريش غنم مشوية", "ريش غنم طرية متبلة بالزعتر والفلفل الأسود.", "مشويات على الفحم", 6_200_000, "/images/arabic_grills.jpg", b6, [], true),
      makeItem(brand, "6006", "SHW-006", "SHW-006", "نصف دجاج مشوي على الفحم", "متبل بالثوم والليمون ويُقدّم مع مثومة ومخلل.", "مشويات على الفحم", 3_300_000, "/images/arabic_grills.jpg", b6),
      makeItem(brand, "6007", "SHW-007", "SHW-007", "عرايس لحم بالخبز", "خبز عربي محشو لحم متبل ومحمص على الفحم.", "مشويات على الفحم", 2_700_000, "/images/arabic_grills.jpg", b6),
      makeItem(brand, "6008", "SHW-008", "SHW-008", "حمص بالطحينة وزيت الزيتون", "حمص ناعم كريمي محضّر يومياً.", "مقبلات باردة", 950_000, "/images/feast_cover.jpg", b6),
      makeItem(brand, "6009", "SHW-009", "SHW-009", "متبل باذنجان مشوي", "باذنجان مدخن بالطحينة والثوم والرمان.", "مقبلات باردة", 950_000, "/images/feast_cover.jpg", b6),
      makeItem(brand, "6010", "SHW-010", "SHW-010", "تبولة طازجة", "بقدونس وطماطم وبرغل ناعم بزيت الزيتون والليمون.", "مقبلات باردة", 1_050_000, "/images/feast_cover.jpg", b6),
    ],

    // 7. كافيه بنّ عدن — 9 items
    [SHARED_ORDURA_IDS.tenantBunnAden]: [
      makeItem(brand, "7001", "BUN-001", "BUN-001", "شاي عدني أصيل", "محضر يومياً بالهيل والقرنفل والحليب المبخر.", "مشروبات ساخنة", 550_000, "/images/adani_coffee.jpg", b7, drinkSizes, true),
      makeItem(brand, "7002", "BUN-002", "BUN-002", "قهوة يمنية موكا", "حبوب بن يمني محمص مع لمسة شوكولاتة داكنة.", "مشروبات ساخنة", 1_500_000, "/images/adani_coffee.jpg", b7, drinkSizes, true),
      makeItem(brand, "7003", "BUN-003", "BUN-003", "سبانش لاتيه بارد", "إسبريسو غني مع حليب مكثف محلى وثلج.", "مشروبات باردة", 1_800_000, "/images/adani_coffee.jpg", b7, drinkSizes, true),
      makeItem(brand, "7004", "BUN-004", "BUN-004", "آيس أمريكانو", "جرعة مزدوجة من الإسبريسو مع ماء بارد وثلج.", "مشروبات باردة", 1_200_000, "/images/adani_coffee.jpg", b7, drinkSizes),
      makeItem(brand, "7005", "BUN-005", "BUN-005", "كابتشينو ساخن", "إسبريسو مع رغوة حليب كريمية ناعمة.", "مشروبات ساخنة", 1_400_000, "/images/adani_coffee.jpg", b7, drinkSizes),
      makeItem(brand, "7006", "BUN-006", "BUN-006", "كولد برو محمّص", "قهوة مقطرة على البارد لمدة 16 ساعة.", "مشروبات باردة", 1_900_000, "/images/adani_coffee.jpg", b7),
      makeItem(brand, "7007", "BUN-007", "BUN-007", "كرواسون شوكولاتة فرنسي", "مخبوز طازج هش محشو بشوكولاتة غنية.", "مخبوزات وحلويات", 1_300_000, "/images/yemeni_sweets.jpg", b7),
      makeItem(brand, "7008", "BUN-008", "BUN-008", "تشيز كيك لوتس", "شريحة تشيز كيك باردة بطبقة زبدة اللوتس.", "مخبوزات وحلويات", 2_100_000, "/images/yemeni_sweets.jpg", b7),
      makeItem(brand, "7009", "BUN-009", "BUN-009", "عصير ليمون بالنعناع", "عصير طبيعي منعش ومبرد.", "مشروبات باردة", 900_000, "/images/fresh_juices.jpg", b7, drinkSizes),
    ],

    // 8. حلويات قصر البقلاوة — 10 items
    [SHARED_ORDURA_IDS.tenantQasrBaqlawa]: [
      makeItem(brand, "8001", "BQL-001", "BQL-001", "كنافة نابلسية بالقشطة", "كنافة ساخنة مقرمشة محشوة قشطة طازجة وفستق.", "كنافة شرقية", 2_600_000, "/images/yemeni_sweets.jpg", b8, [{ id: "m-syrup", nameAr: "قطر إضافي", priceDeltaMinor: 150_000, group: "extra" }], true),
      makeItem(brand, "8002", "BQL-002", "BQL-002", "كنافة بالفستق الحلبي", "طبقة كثيفة من الفستق المحمص والقطر الخفيف.", "كنافة شرقية", 3_100_000, "/images/yemeni_sweets.jpg", b8, [], true),
      makeItem(brand, "8003", "BQL-003", "BQL-003", "علبة بقلاوة مشكلة (نصف كيلو)", "تشكيلة بقلاوة بالفستق والجوز واللوز بالسمن البلدي.", "بقلاوة ومخبوزات", 4_800_000, "/images/yemeni_sweets.jpg", b8, [], true),
      makeItem(brand, "8004", "BQL-004", "BQL-004", "بسبوسة بالقشطة", "سميد ذهبي محمّص بحشوة قشطة فاخرة.", "بقلاوة ومخبوزات", 2_200_000, "/images/yemeni_sweets.jpg", b8),
      makeItem(brand, "8005", "BQL-005", "BQL-005", "بنت الصحن بالعسل", "طبقات رقيقة هشة من العجين بالسمن البلدي والعسل.", "حلويات يمنية", 3_900_000, "/images/yemeni_sweets.jpg", b8, [], true),
      makeItem(brand, "8006", "BQL-006", "BQL-006", "قطايف بالجبن (6 قطع)", "قطايف طازجة مقرمشة محشوة جبن حلو وفستق.", "بقلاوة ومخبوزات", 1_900_000, "/images/yemeni_sweets.jpg", b8),
      makeItem(brand, "8007", "BQL-007", "BQL-007", "لقيمات مقرمشة بالدبس", "كرات عجين ذهبية مغطاة بدبس التمر والسمسم.", "حلويات يمنية", 1_500_000, "/images/yemeni_sweets.jpg", b8),
      makeItem(brand, "8008", "BQL-008", "BQL-008", "أم علي بالمكسرات", "تُقدّم دافئة مع الحليب والقشطة والزبيب والمكسرات.", "حلويات يمنية", 2_400_000, "/images/yemeni_sweets.jpg", b8),
      makeItem(brand, "8009", "BQL-009", "BQL-009", "كيكة التمر بالكراميل", "إسفنجة تمر دافئة مع صوص الكراميل المملح.", "بقلاوة ومخبوزات", 2_300_000, "/images/yemeni_sweets.jpg", b8),
      makeItem(brand, "8010", "BQL-010", "BQL-010", "قهوة عربية بالهيل والزعفران", "دلة صغيرة تكفي 3 أشخاص مع حبات تمر.", "مشروبات الضيافة", 1_400_000, "/images/adani_coffee.jpg", b8),
    ],
  };
}

export function create_seed_promotions(primaryTenantId?: string): Record<string, PartnerPromotion[]> {
  const t1 = primaryTenantId?.trim() || SHARED_ORDURA_IDS.tenantRaydan;
  return {
    [t1]: [],
    [SHARED_ORDURA_IDS.tenantShibam]: [],
    [SHARED_ORDURA_IDS.tenantHonestBurger]: [],
    [SHARED_ORDURA_IDS.tenantPizzaHouse]: [],
    [SHARED_ORDURA_IDS.tenantDarSaba]: [],
    [SHARED_ORDURA_IDS.tenantRuknShawaa]: [],
    [SHARED_ORDURA_IDS.tenantBunnAden]: [],
    [SHARED_ORDURA_IDS.tenantQasrBaqlawa]: [],
  };
}
