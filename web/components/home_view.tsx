import { MapPin, Search, Star } from "lucide-react";
import { useMemo, useState } from "react";
import type { PartnerBrandConfig } from "../../shared/brands";
import type { PartnerCatalogItem, PartnerPromotion, PartnerRestaurant } from "../../shared/models";
import { format_yer_display, resolve_effective_item_pricing } from "../../shared/pricing";
import { QUICK_FOOD_CATEGORIES } from "../../shared/seed_catalog";
import {
  resolve_item_image,
  resolve_restaurant_cover,
} from "../../shared/media_resolver";
import { RestaurantLogo } from "./restaurant_logo";
import {
  ALL_SERVICE_DISTRICTS,
  matches_quick_category,
  matches_service_district,
  SERVICE_CITY,
} from "../../shared/service_area";

function searchText(text: string) {
  return text.trim().toLowerCase().replace(/[ـً-ٟ]/g, "").replace(/[أإآ]/g, "ا").replace(/ى/g, "ي");
}

/** "شاورما وساندويش في جولة الرويشان". The city is already in the header. */
function restaurant_place(restaurant: Pick<PartnerRestaurant, "cuisineAr" | "areaAr" | "cityAr">): string {
  return `${restaurant.cuisineAr} في ${restaurant.areaAr || restaurant.cityAr || SERVICE_CITY}`;
}

interface HomeViewProps {
  readonly brand: PartnerBrandConfig;
  readonly restaurants: readonly PartnerRestaurant[];
  readonly catalogs: Readonly<Record<string, readonly PartnerCatalogItem[]>>;
  readonly promotions: Readonly<Record<string, readonly PartnerPromotion[]>>;
  readonly selectedArea: string;
  readonly initialSearchMode?: boolean;
  readonly onOpenRestaurant: (tenantId: string) => void;
  readonly onOpenLocation: () => void;
  readonly onQuickSelectOffer: (tenantId: string, item: PartnerCatalogItem) => void;
}

type SortFilterKey = "all" | "open" | "rating" | "fast";

export function HomeView({
  brand,
  restaurants,
  catalogs,
  promotions,
  selectedArea,
  initialSearchMode = false,
  onOpenRestaurant,
  onOpenLocation,
  onQuickSelectOffer,
}: HomeViewProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("الكل");
  const [sortFilter, setSortFilter] = useState<SortFilterKey>("all");

  // Collect live active promo items across all restaurants (e.g., Partner A-only 20% promo from ORDURA!)
  const promoOffers = useMemo(() => {
    const nowMs = Date.now();
    const out: Array<{
      readonly restaurant: PartnerRestaurant;
      readonly item: PartnerCatalogItem;
      readonly originalPriceMinor: number;
      readonly effectivePriceMinor: number;
      readonly badgeAr: string;
    }> = [];
    for (const r of restaurants) {
      const rPromos = promotions[r.tenantId] ?? [];
      if (rPromos.length === 0) continue;
      const brId = r.branches.find((b) => b.isActive)?.branchId ?? r.branches[0]?.branchId ?? "";
      for (const it of catalogs[r.tenantId] ?? []) {
        if (!it.isPublished) continue;
        const resolved = resolve_effective_item_pricing(it, rPromos, brId, nowMs);
        if (resolved.activePromotion && resolved.discountMinor > 0) {
          out.push({
            restaurant: r,
            item: it,
            originalPriceMinor: resolved.originalPriceMinor,
            effectivePriceMinor: resolved.effectivePriceMinor,
            badgeAr: resolved.activePromotion.badgeAr,
          });
        }
      }
    }
    return out;
  }, [restaurants, catalogs, promotions]);

  const filteredRestaurants = useMemo(() => {
    const q = searchText(searchQuery);
    let list = restaurants.filter((r) => {
      if (selectedArea !== ALL_SERVICE_DISTRICTS &&
          !r.branches.some((branch) => matches_service_district(branch.districtAr, selectedArea))) {
        return false;
      }
      if (!matches_quick_category(selectedCategory, r.cuisineAr)) {
        return false;
      }
      if (sortFilter === "open" && r.isOpen === false) {
        return false;
      }
      if (!q) {
        return true;
      }
      const inRest =
        searchText(r.nameAr).includes(q) ||
        searchText(r.cuisineAr).includes(q) ||
        searchText(r.areaAr ?? "").includes(q);
      const inItems = (catalogs[r.tenantId] ?? []).some((i) =>
        i.isPublished && (searchText(i.nameAr).includes(q) || searchText(i.descriptionAr ?? "").includes(q)),
      );
      return inRest || inItems;
    });

    if (sortFilter === "rating") {
      list = [...list].sort((a, b) => (b.ratingDemo ?? 0) - (a.ratingDemo ?? 0));
    } else if (sortFilter === "fast") {
      list = [...list].sort((a, b) => a.estimatedMinutes - b.estimatedMinutes);
    }
    return list;
  }, [restaurants, catalogs, selectedArea, selectedCategory, sortFilter, searchQuery]);

  const matchingDishes = useMemo(() => {
    const q = searchText(searchQuery);
    if (!q) return [];
    const results: Array<{ restaurant: PartnerRestaurant; item: PartnerCatalogItem }> = [];
    for (const r of filteredRestaurants) {
      for (const it of catalogs[r.tenantId] ?? []) {
        if (!it.isPublished) continue;
        if (searchText(it.nameAr).includes(q) || searchText(it.descriptionAr ?? "").includes(q)) {
          results.push({ restaurant: r, item: it });
        }
      }
    }
    return results.slice(0, 12);
  }, [searchQuery, filteredRestaurants, catalogs]);

  const isHeroLarge = brand.layout.restaurantCardVariant === "hero-large";

  const scrollToSection = (id: string) => {
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    document.getElementById(id)?.scrollIntoView({ behavior: reduced ? "instant" : "smooth", block: "start" });
  };

  const cheapestDelivery = restaurants.length > 0 ? Math.min(...restaurants.map((r) => r.deliveryFeeMinor)) : null;

  const renderBanner = () => (
    <div key="promo_banner" className="partner-banner flex flex-wrap items-end justify-between gap-x-10 gap-y-5 rounded-3xl p-6 sm:p-9">
      <div>
        <h2 className="max-w-[18ch] text-balance text-3xl leading-[1.4] font-bold sm:text-5xl sm:leading-[1.35]">
          {brand.layout.promoBannerSubtitleAr}
        </h2>
        {cheapestDelivery !== null && (
          <p className="mt-3 text-sm text-white/90 sm:text-base">
            التوصيل من {format_yer_display(cheapestDelivery)}، والدفع عند الاستلام.
          </p>
        )}
      </div>
      <button
        type="button"
        data-testid="promo-banner-cta"
        onClick={() => {
          if (brand.layout.promoBannerCtaAction === "offers" && promoOffers.length > 0) {
            scrollToSection("offers-section");
            return;
          }
          setSearchQuery("");
          setSelectedCategory("الكل");
          setSortFilter("all");
          scrollToSection("restaurants-section");
        }}
        className="min-h-12 rounded-xl bg-white px-6 text-sm font-bold hover:bg-white/95"
        style={{ color: "var(--p-action)" }}
      >
        {brand.layout.promoBannerCtaAr}
      </button>
    </div>
  );

  // Each app picks its own way in: وصّلي by name, لقمة by picture.
  const renderCategories = () =>
    isHeroLarge ? (
      <div
        key="categories"
        role="group"
        aria-label="نوع الأكل"
        className="no-scrollbar flex gap-6 overflow-x-auto border-b border-[var(--p-border)]"
      >
        {QUICK_FOOD_CATEGORIES.map((cat) => (
          <button
            key={cat.key}
            type="button"
            aria-pressed={selectedCategory === cat.key}
            onClick={() => setSelectedCategory(selectedCategory === cat.key ? "الكل" : cat.key)}
            className="partner-tab"
          >
            {cat.label}
          </button>
        ))}
      </div>
    ) : (
      <div
        key="categories"
        role="group"
        aria-label="نوع الأكل"
        className="no-scrollbar flex gap-4 overflow-x-auto p-1.5 lg:justify-between"
      >
        {QUICK_FOOD_CATEGORIES.map((cat) => {
          const active = selectedCategory === cat.key;
          return (
            <button
              key={cat.key}
              type="button"
              aria-pressed={active}
              onClick={() => setSelectedCategory(active ? "الكل" : cat.key)}
              className="partner-category flex w-18 shrink-0 flex-col items-center gap-2.5 text-center lg:w-24"
            >
              <img src={cat.image} alt="" className="size-16 rounded-full object-cover lg:size-20" />
              <span className={`text-sm leading-tight ${active ? "font-bold" : ""}`}>{cat.label}</span>
            </button>
          );
        })}
      </div>
    );

  const renderOffers = () => {
    if (promoOffers.length === 0) {
      return null;
    }
    return (
      <div key="offers" id="offers-section" className="scroll-mt-24 space-y-3">
        <h2 className="text-xl font-bold">عروض اليوم</h2>
        <div className="no-scrollbar flex gap-3 overflow-x-auto pb-1">
          {promoOffers.map((offer) => (
            <button
              key={`${offer.restaurant.tenantId}-${offer.item.canonicalMenuItemId}`}
              type="button"
              onClick={() => onQuickSelectOffer(offer.restaurant.tenantId, offer.item)}
              className="partner-promo-card flex w-64 shrink-0 items-center gap-3 rounded-2xl p-3 text-right transition hover:shadow-sm"
            >
              <img
                src={resolve_item_image(offer.item)}
                alt={offer.item.nameAr}
                className="h-16 w-16 shrink-0 rounded-xl object-cover"
              />
              <div className="min-w-0 flex-1 space-y-0.5">
                <span className="inline-block text-xs font-bold">
                  {offer.badgeAr}
                </span>
                <p className="truncate text-xs font-bold">{offer.item.nameAr}</p>
                <p className="truncate text-xs lg:text-sm opacity-80">{offer.restaurant.nameAr}</p>
                <div className="flex items-center gap-1.5 text-xs">
                  <span className="tabular-nums font-bold">
                    {format_yer_display(offer.effectivePriceMinor)}
                  </span>
                  <span className="tabular-nums text-[10px] line-through opacity-60">
                    {format_yer_display(offer.originalPriceMinor)}
                  </span>
                </div>
              </div>
            </button>
          ))}
        </div>
      </div>
    );
  };

  const renderRating = (restaurant: PartnerRestaurant) =>
    restaurant.ratingDemo ? (
      <span className="inline-flex shrink-0 items-center gap-1 text-sm font-bold tabular-nums">
        {restaurant.ratingDemo.toFixed(1)}
        <Star className="size-3.5 fill-current" style={{ color: "var(--p-action)" }} aria-label="من 5" />
      </span>
    ) : null;

  const renderTerms = (restaurant: PartnerRestaurant) => (
    <p className="text-sm tabular-nums">
      {restaurant.isOpen === false ? (
        <strong>مغلق الآن</strong>
      ) : (
        <>
          خلال {restaurant.estimatedMinutes} دقيقة، والتوصيل {format_yer_display(restaurant.deliveryFeeMinor)}
        </>
      )}
    </p>
  );

  const renderRestaurantCard = (restaurant: PartnerRestaurant) => {
    const restPromos = promotions[restaurant.tenantId] ?? [];
    const hasLivePromo = restPromos.some((p) => p.isActive);

    if (isHeroLarge) {
      // Partner A (وصّلي — Orange): Large visual hero cards
      return (
        <button
          key={restaurant.tenantId}
          type="button"
          data-testid={`restaurant-card-${restaurant.tenantId}`}
          onClick={() => onOpenRestaurant(restaurant.tenantId)}
          className="partner-surface group flex flex-col overflow-hidden rounded-3xl text-right shadow-xs transition"
        >
          <div className="relative h-48 w-full overflow-hidden bg-slate-100">
            <img
              src={resolve_restaurant_cover(restaurant)}
              alt={restaurant.nameAr}
              style={{ viewTransitionName: `cover-${restaurant.tenantId}` }}
              className="h-full w-full object-cover transition duration-300 motion-safe:group-hover:scale-[1.03]"
            />
            {hasLivePromo && (
              <span className="partner-promo-badge absolute top-0 right-0 px-3 py-1.5 text-xs font-bold">عرض اليوم</span>
            )}
          </div>

          <div className="flex w-full items-center gap-3.5 p-4">
            <RestaurantLogo restaurant={restaurant} className="size-16 rounded-xl" />
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex items-baseline justify-between gap-2">
                <h3 className="text-lg font-bold">{restaurant.nameAr}</h3>
                {renderRating(restaurant)}
              </div>
              <p className="line-clamp-1 text-sm" style={{ color: "var(--p-text-secondary)" }}>
                {restaurant_place(restaurant)}
              </p>
              {renderTerms(restaurant)}
            </div>
          </div>
        </button>
      );
    }

    // Partner B (لقمة — Green): Distinct compact horizontal cards
    return (
      <button
        key={restaurant.tenantId}
        type="button"
        data-testid={`restaurant-card-${restaurant.tenantId}`}
        onClick={() => onOpenRestaurant(restaurant.tenantId)}
        className="partner-surface group flex w-full min-w-0 items-center gap-3.5 lg:gap-5 lg:p-4 rounded-2xl p-3 text-right transition"
      >
        <div className="relative size-24 lg:size-32 shrink-0 overflow-hidden rounded-2xl bg-slate-100">
          <img
            src={resolve_restaurant_cover(restaurant)}
            alt={restaurant.nameAr}
            style={{ viewTransitionName: `cover-${restaurant.tenantId}` }}
            className="h-full w-full object-cover transition duration-300 motion-safe:group-hover:scale-[1.03]"
          />
          <RestaurantLogo
            restaurant={restaurant}
            className="absolute right-1.5 bottom-1.5 size-10 rounded-full lg:size-12"
          />
        </div>

        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex items-baseline justify-between gap-2">
            <h3 className="min-w-0 text-base font-bold lg:text-lg">{restaurant.nameAr}</h3>
            {renderRating(restaurant)}
          </div>
          <p className="line-clamp-2 text-sm" style={{ color: "var(--p-text-secondary)" }}>
            {restaurant_place(restaurant)}
          </p>
          {renderTerms(restaurant)}
          {hasLivePromo && (
            <p className="text-sm font-bold" style={{ color: "var(--p-promo-badge)" }}>عرض اليوم على بعض الأصناف</p>
          )}
        </div>
      </button>
    );
  };

  const renderRestaurants = () => (
    <div key="restaurants" id="restaurants-section" className="scroll-mt-24 space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-xl font-bold">
            {selectedCategory === "الكل" ? "كل المطاعم" : selectedCategory}
            <span data-testid="restaurant-count" className="ms-2 text-base font-normal tabular-nums" style={{ color: "var(--p-text-secondary)" }}>
              {filteredRestaurants.length}
            </span>
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-5">
          {(
            [
              ["all", "الكل"],
              ["open", "مفتوح الآن"],
              ["rating", "الأعلى تقييماً"],
              ["fast", "الأسرع"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setSortFilter(key)}
              aria-pressed={sortFilter === key}
              className="partner-tab"
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {filteredRestaurants.length === 0 ? (
        <div className="partner-surface rounded-3xl p-8 text-center">
          <p className="text-sm font-bold">لا توجد مطاعم مطابقة لبحثك أو موقعك الحالي.</p>
          <button
            type="button"
            onClick={() => {
              setSearchQuery("");
              setSelectedCategory("الكل");
              setSortFilter("all");
              onOpenLocation();
            }}
            className="partner-btn-primary mt-3 rounded-xl px-4 py-2 text-xs font-bold"
          >
            إعادة ضبط البحث أو تغيير المنطقة
          </button>
        </div>
      ) : (
        <div
          className={
            isHeroLarge
              ? "grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
              : "grid gap-3 md:grid-cols-2"
          }
        >
          {filteredRestaurants.map(renderRestaurantCard)}
        </div>
      )}
    </div>
  );

  const sectionsMap: Readonly<Record<string, () => React.ReactNode>> = {
    promo_banner: renderBanner,
    categories: renderCategories,
    offers: renderOffers,
    restaurants: renderRestaurants,
  };

  return (
    <section className="space-y-5" aria-label={initialSearchMode ? "البحث عن مطاعم وأصناف" : "الرئيسية"}>
      {/* Compact Search & Location Bar */}
      <div className="flex gap-2">
        <div className="partner-surface partner-search focus-within:ring-2 focus-within:ring-current flex min-h-12 min-w-0 flex-1 items-center gap-2 rounded-2xl px-3.5 py-2.5 shadow-xs">
          <Search className="h-4 w-4 shrink-0 opacity-55" aria-hidden="true" />
          <input
            type="search"
            aria-label="البحث عن مطعم أو وجبة"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            autoFocus={initialSearchMode}
            placeholder="مطعم أو وجبة"
            className="min-w-0 flex-1 bg-transparent text-base outline-none sm:text-sm"
          />
        </div>
        <button
          type="button"
          onClick={onOpenLocation}
          className="partner-surface inline-flex shrink-0 lg:hidden min-h-11 items-center justify-center gap-1.5 rounded-2xl px-3 py-2.5 text-xs font-bold shadow-xs hover:bg-black/[0.02]"
        >
          <MapPin className="h-4 w-4" style={{ color: "var(--p-action)" }} aria-hidden="true" />
          <span className="max-w-24 truncate">
            <span className="sr-only">{SERVICE_CITY}، </span>
            {selectedArea}
          </span>
        </button>
      </div>

      {/* Matching Dishes (when searching) */}
      {matchingDishes.length > 0 && (
        <div className="space-y-2.5">
          <h3 className="text-sm font-bold">أصناف مطابقة ({matchingDishes.length})</h3>
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {matchingDishes.map(({ restaurant, item }) => (
              <button
                key={`${restaurant.tenantId}-${item.canonicalMenuItemId}`}
                type="button"
                onClick={() => onQuickSelectOffer(restaurant.tenantId, item)}
                className="partner-surface flex items-center gap-3 rounded-2xl p-2.5 text-right hover:shadow-sm"
              >
                <img
                  src={resolve_item_image(item)}
                  alt={item.nameAr}
                  className="h-14 w-14 shrink-0 rounded-xl object-cover"
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-bold">{item.nameAr}</p>
                  <p className="truncate text-[11px]" style={{ color: "var(--p-text-secondary)" }}>
                    {restaurant.nameAr}
                  </p>
                  <p className="tabular-nums text-xs font-bold" style={{ color: "var(--p-action)" }}>
                    {format_yer_display(item.channelPriceMinor ?? item.basePriceMinor)}
                  </p>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Brand-specific ordered sections (NO duplicated codebase!) */}
      {brand.layout.homeSectionsOrder
        // Someone who is searching wants results, not the banner.
        .filter((sec) => sec !== "promo_banner" || !(initialSearchMode || searchQuery.trim()))
        .map((sec) => sectionsMap[sec]?.())}
    </section>
  );
}
