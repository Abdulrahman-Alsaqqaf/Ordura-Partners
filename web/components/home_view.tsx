import { count_items_ar } from "../plural_ar";
import { ArrowLeft, Clock, MapPin, Search, Star, Tag } from "lucide-react";
import { useMemo, useState } from "react";
import type { PartnerBrandConfig } from "../../shared/brands";
import type { PartnerCatalogItem, PartnerPromotion, PartnerRestaurant } from "../../shared/models";
import { format_yer_display, resolve_effective_item_pricing } from "../../shared/pricing";
import { QUICK_FOOD_CATEGORIES } from "../../shared/seed_catalog";
import {
  resolve_item_image,
  resolve_restaurant_cover,
} from "../../shared/media_resolver";
import {
  ALL_SERVICE_DISTRICTS,
  matches_quick_category,
  matches_service_district,
  SERVICE_CITY,
} from "../../shared/service_area";

function searchText(text: string) {
  return text.trim().toLowerCase().replace(/[ـً-ٟ]/g, "").replace(/[أإآ]/g, "ا").replace(/ى/g, "ي");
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

  const renderBanner = () => (
    <div
      key="promo_banner"
      className="partner-banner-gradient relative overflow-hidden rounded-3xl shadow-md"
    >
      <img
        src="/images/feast_cover.jpg"
        alt="أطباق يمنية شهية"
        className="absolute inset-0 h-full w-full object-cover partner-banner-photo"
      />
      <div className="relative flex w-[82%] flex-col items-start gap-4 p-5 sm:w-2/3 sm:p-8">
        <div className="max-w-xl space-y-1.5">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/20 px-3 py-0.5 text-[11px] font-bold backdrop-blur-xs">
            <span>{brand.nameAr} · {brand.layout.promoBannerTitleAr}</span>
          </span>
          <h2 className="text-balance text-xl leading-snug font-black sm:text-3xl">
            {brand.layout.promoBannerSubtitleAr}
          </h2>
          <p className="text-xs text-white/90 sm:text-sm">
            {brand.layout.secondaryBannerSubtitleAr}
          </p>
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
          className="inline-flex min-h-11 items-center gap-3 rounded-xl bg-white px-5 text-sm font-extrabold shadow-sm transition hover:bg-white/95"
          style={{ color: "var(--p-action)" }}
        >
          {brand.layout.promoBannerCtaAr}
          <ArrowLeft className="size-4" aria-hidden="true" />
        </button>
      </div>
    </div>
  );

  const renderCategories = () => (
    <div key="categories" className="space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="text-base font-extrabold">التصنيفات السريعة</h2>
        {selectedCategory !== "الكل" && (
          <button
            type="button"
            onClick={() => setSelectedCategory("الكل")}
            className="text-xs font-bold"
            style={{ color: "var(--p-action)" }}
          >
            عرض الكل
          </button>
        )}
      </div>
      <div className="no-scrollbar flex gap-3 overflow-x-auto py-1 lg:justify-between">
        {QUICK_FOOD_CATEGORIES.map((cat) => {
          const active = selectedCategory === cat.key;
          return (
            <button
              key={cat.key}
              type="button"
              aria-pressed={active}
              onClick={() => setSelectedCategory(active ? "الكل" : cat.key)}
              className="partner-category group flex w-20 lg:w-28 shrink-0 flex-col items-center gap-1.5 text-center"
            >
              <div
                className="size-16 lg:size-20 overflow-hidden rounded-2xl border-2 bg-white shadow-xs transition motion-safe:group-hover:scale-[1.03]"
                style={{
                  borderColor: active ? "var(--p-action)" : "var(--p-border)",
                }}
              >
                <img
                  src={cat.image}
                  alt=""
                  className="h-full w-full object-cover"
                />
              </div>
              <span
                className="text-xs font-bold leading-tight"
                style={{ color: active ? "var(--p-action)" : "var(--p-text-primary)" }}
              >
                {cat.label}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );

  const renderOffers = () => {
    if (promoOffers.length === 0) {
      return null;
    }
    return (
      <div key="offers" id="offers-section" className="scroll-mt-24 space-y-3">
        <div className="flex items-center gap-2">
          <Tag className="h-4 w-4" style={{ color: "var(--p-promo-badge)" }} aria-hidden="true" />
          <h2 className="text-base font-extrabold">عروض {brand.nameAr}</h2>
        </div>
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
                <span className="partner-promo-badge inline-block rounded-full px-2 py-0.5 text-[10px] font-bold">
                  {offer.badgeAr}
                </span>
                <p className="truncate text-xs font-extrabold">{offer.item.nameAr}</p>
                <p className="truncate text-xs lg:text-sm opacity-80">{offer.restaurant.nameAr}</p>
                <div className="flex items-center gap-1.5 text-xs">
                  <span className="tabular-nums font-black">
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

  const renderRestaurantCard = (restaurant: PartnerRestaurant) => {
    const itemCount = (catalogs[restaurant.tenantId] ?? []).length;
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
          className="partner-surface group flex flex-col overflow-hidden rounded-3xl text-right shadow-xs transition motion-safe:hover:-translate-y-0.5 hover:shadow-md"
        >
          <div className="relative h-44 w-full overflow-hidden bg-slate-100">
            <img
              src={resolve_restaurant_cover(restaurant)}
              alt={restaurant.nameAr}
              style={{ viewTransitionName: `cover-${restaurant.tenantId}` }}
              className="h-full w-full object-cover transition duration-300 motion-safe:group-hover:scale-[1.03]"
            />
            {(hasLivePromo || restaurant.promoTagAr) && (
              <span className="partner-promo-badge absolute top-3 right-3 rounded-full px-2.5 py-1 text-[11px] font-extrabold shadow">
                {hasLivePromo ? "عرض خاص" : restaurant.promoTagAr}
              </span>
            )}
            <span className="absolute bottom-3 left-3 inline-flex items-center gap-1 rounded-full bg-white/95 px-2.5 py-1 text-[11px] font-extrabold text-slate-900 shadow">
              <Clock className="h-3.5 w-3.5" style={{ color: "var(--p-action)" }} aria-hidden="true" />
              <span>{restaurant.estimatedMinutes} دقيقة</span>
            </span>
          </div>

          <div className="flex w-full flex-1 flex-col gap-2 p-4">
            <div className="flex items-start justify-between gap-2">
              <h3 className="text-base font-extrabold">{restaurant.nameAr}</h3>
              {restaurant.ratingDemo && (
                <span className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-amber-50 px-2 py-0.5 text-xs font-extrabold text-amber-800">
                  <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-500" aria-hidden="true" />
                  <span className="tabular-nums">{restaurant.ratingDemo.toFixed(1)}</span>
                </span>
              )}
            </div>
            <p className="line-clamp-1 text-xs" style={{ color: "var(--p-text-secondary)" }}>
              {restaurant.cuisineAr} · {restaurant.cityAr ?? SERVICE_CITY} {restaurant.areaAr ? `— ${restaurant.areaAr}` : ""}
            </p>
            <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-[var(--p-border)] pt-3 text-xs font-semibold" style={{ color: "var(--p-text-secondary)" }}>
              <span className="tabular-nums">التوصيل: {format_yer_display(restaurant.deliveryFeeMinor)}</span>
              <span>{count_items_ar(itemCount)}</span>
              <span className={restaurant.isOpen === false
                ? "rounded-full bg-stone-100 px-2 py-1 text-stone-700"
                : "rounded-full bg-emerald-50 px-2 py-1 text-emerald-800"}>
                {restaurant.isOpen === false ? "مغلق" : "مفتوح"}
              </span>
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
        className="partner-surface group flex w-full min-w-0 items-center gap-3.5 lg:gap-5 lg:p-4 rounded-2xl p-3 text-right shadow-xs transition hover:shadow-md"
      >
        <div className="relative size-24 lg:size-32 shrink-0 overflow-hidden rounded-2xl bg-slate-100">
          <img
            src={resolve_restaurant_cover(restaurant)}
            alt={restaurant.nameAr}
            style={{ viewTransitionName: `cover-${restaurant.tenantId}` }}
            className="h-full w-full object-cover transition duration-300 motion-safe:group-hover:scale-[1.03]"
          />
          {restaurant.ratingDemo && (
            <span className="absolute right-1.5 bottom-1.5 inline-flex items-center gap-0.5 rounded-md bg-white/95 px-1.5 py-0.5 text-[10px] font-extrabold text-slate-900 shadow-xs">
              <Star className="h-3 w-3 fill-amber-400 text-amber-500" aria-hidden="true" />
              <span className="tabular-nums">{restaurant.ratingDemo.toFixed(1)}</span>
            </span>
          )}
        </div>

        <div className="min-w-0 flex-1 space-y-1 lg:space-y-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <h3 className="min-w-0 truncate text-base font-extrabold">{restaurant.nameAr}</h3>
            {hasLivePromo && (
              <span className="partner-promo-badge rounded-full px-2 py-0.5 text-[10px] font-bold">
                عرض خاص
              </span>
            )}
          </div>
          <p className="line-clamp-2 text-xs" style={{ color: "var(--p-text-secondary)" }}>
            {restaurant.cuisineAr} · {restaurant.cityAr}{restaurant.areaAr && " — " + restaurant.areaAr}
          </p>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs lg:text-sm font-semibold" style={{ color: "var(--p-text-secondary)" }}>
            <span className="inline-flex items-center gap-1">
              <Clock className="h-3 w-3" style={{ color: "var(--p-action)" }} aria-hidden="true" />
              <span>{restaurant.estimatedMinutes} د</span>
            </span>
            <span className="tabular-nums">التوصيل {format_yer_display(restaurant.deliveryFeeMinor)}</span>
            <span className={restaurant.isOpen === false
                ? "rounded bg-stone-100 px-2 py-1 text-xs font-bold text-stone-700"
                : "rounded bg-emerald-50 px-2 py-1 text-xs font-bold text-emerald-800"}>
              {restaurant.isOpen === false ? "مغلق" : "مفتوح"}
            </span>
          </div>
        </div>
      </button>
    );
  };

  const renderRestaurants = () => (
    <div key="restaurants" id="restaurants-section" className="scroll-mt-24 space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-extrabold">
            المطاعم ({filteredRestaurants.length})
          </h2>
          <p className="text-[11px]" style={{ color: "var(--p-text-secondary)" }}>
            الأسعار بالريال اليمني (ر.ي) وتشمل خيارات الأحجام والإضافات
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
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
              className="min-h-11 rounded-full border px-3 text-xs font-bold transition-colors"
              style={
                sortFilter === key
                  ? { backgroundColor: "var(--p-action)", borderColor: "var(--p-action)", color: "#fff" }
                  : { backgroundColor: "var(--p-surface)", borderColor: "var(--p-border)" }
              }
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
            placeholder="ابحث عن مطعم أو وجبة"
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
          <h3 className="text-sm font-extrabold">أصناف مطابقة ({matchingDishes.length})</h3>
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
                  <p className="truncate text-xs font-extrabold">{item.nameAr}</p>
                  <p className="truncate text-[11px]" style={{ color: "var(--p-text-secondary)" }}>
                    {restaurant.nameAr}
                  </p>
                  <p className="tabular-nums text-xs font-black" style={{ color: "var(--p-action)" }}>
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
