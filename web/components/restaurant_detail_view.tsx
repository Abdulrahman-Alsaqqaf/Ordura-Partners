import { count_items_ar } from "../plural_ar";
import { restaurant_subtitle } from "../restaurant_subtitle";
import { ArrowRight, Clock, Plus, Sparkles, Star, Tag } from "lucide-react";
import { useMemo, useState } from "react";
import type { PartnerCatalogItem, PartnerPromotion, PartnerRestaurant } from "../../shared/models";
import {
  resolve_item_image,
  resolve_restaurant_cover,
  resolve_restaurant_logo,
} from "../../shared/media_resolver";
import { format_yer_display, resolve_effective_item_pricing } from "../../shared/pricing";

interface RestaurantDetailViewProps {
  readonly restaurant: PartnerRestaurant;
  readonly selectedBranchId: string;
  readonly catalog: readonly PartnerCatalogItem[];
  readonly promotions: readonly PartnerPromotion[];
  readonly onBack: () => void;
  readonly onSelectBranch: (branchId: string) => void;
  readonly onSelectItem: (item: PartnerCatalogItem) => void;
  readonly onQuickAdd: (item: PartnerCatalogItem) => void;
}

export function RestaurantDetailView({
  restaurant,
  selectedBranchId,
  catalog,
  promotions,
  onBack,
  onSelectBranch,
  onSelectItem,
  onQuickAdd,
}: RestaurantDetailViewProps) {
  const [selectedCategory, setSelectedCategory] = useState("الكل");
  const activeBranch = restaurant.branches.find((b) => b.branchId === selectedBranchId) ?? restaurant.branches[0];
  const visibleItems = useMemo(() => catalog.filter((i) => i.isPublished), [catalog]);

  const categories = useMemo(
    () => ["الكل", ...new Set(visibleItems.map((i) => i.categoryAr))],
    [visibleItems],
  );
  const filteredItems = useMemo(
    () => (selectedCategory === "الكل" ? visibleItems : visibleItems.filter((i) => i.categoryAr === selectedCategory)),
    [visibleItems, selectedCategory],
  );
  const popularItems = useMemo(() => visibleItems.filter((i) => i.isPopular), [visibleItems]);

  const activePromoCount = useMemo(() => {
    const nowMs = Date.now();
    return visibleItems.filter(
      (item) => resolve_effective_item_pricing(item, promotions, selectedBranchId, nowMs).activePromotion !== null,
    ).length;
  }, [visibleItems, promotions, selectedBranchId]);

  return (
    <section className="space-y-5" aria-label={`قائمة ${restaurant.nameAr}`}>
      {/* Hero Cover */}
      <div className="partner-surface overflow-hidden rounded-3xl shadow-xs">
        <div className="relative h-48 w-full bg-slate-100 sm:h-60">
          <img
            src={resolve_restaurant_cover(restaurant)}
            alt={restaurant.nameAr}
            style={{ viewTransitionName: `cover-${restaurant.tenantId}` }}
            className="h-full w-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/25 to-transparent" />
          <button
            type="button"
            onClick={onBack}
            className="absolute top-3 right-3 inline-flex min-h-11 items-center gap-1 rounded-full bg-white/95 px-3 py-1.5 text-xs font-extrabold text-slate-900 shadow hover:bg-white"
          >
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
            <span>العودة للمطاعم</span>
          </button>
          <div className="absolute inset-x-4 bottom-4 flex items-end gap-3 text-white">
            <img
              src={resolve_restaurant_logo(restaurant)}
              alt={`شعار ${restaurant.nameAr}`}
              className="h-16 w-16 shrink-0 rounded-2xl border-2 border-white object-cover shadow-lg sm:h-20 sm:w-20"
            />
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-black sm:text-2xl">{restaurant.nameAr}</h2>
              </div>
              <p className="line-clamp-2 text-xs leading-relaxed text-white sm:text-sm">
                {restaurant_subtitle(restaurant)}
              </p>
            </div>
          </div>
        </div>

        {/* Meta Strip */}
        <div className="flex flex-wrap items-center justify-between gap-3 p-4 text-xs">
          <div className="flex flex-wrap items-center gap-3 font-bold">
            {restaurant.ratingDemo && (
              <span className="inline-flex items-center gap-1 rounded-lg bg-amber-50 px-2.5 py-1 text-amber-900">
                <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-500" aria-hidden="true" />
                <span className="tabular-nums">{restaurant.ratingDemo.toFixed(1)}</span>
                <span className="font-normal opacity-75">({restaurant.ratingCountDemo ?? 100}+ تقييم)</span>
              </span>
            )}
            <span className="inline-flex items-center gap-1">
              <Clock className="h-4 w-4" style={{ color: "var(--p-action)" }} aria-hidden="true" />
              <span>{restaurant.estimatedMinutes} دقيقة</span>
            </span>
            <span className="tabular-nums">
              التوصيل: {format_yer_display(restaurant.deliveryFeeMinor)}
            </span>
            <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
              {restaurant.isOpen === false ? "مغلق حالياً" : "مفتوح"}
            </span>
          </div>

          {activePromoCount > 0 && (
            <span className="partner-promo-badge inline-flex items-center gap-1 rounded-full px-3 py-1 text-[11px] font-bold">
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              <span>عروض نشطة على {count_items_ar(activePromoCount)}</span>
            </span>
          )}
        </div>

        {/* Branch Selector */}
        {restaurant.branches.length > 1 && (
          <div
            className="flex flex-wrap items-center gap-2 border-t px-4 py-3 text-xs"
            style={{ borderColor: "var(--p-border)", backgroundColor: "var(--p-surface-subtle)" }}
          >
            <span className="font-bold">الفرع:</span>
            {restaurant.branches.map((branch) => {
              const selected = branch.branchId === selectedBranchId;
              return (
                <button
                  key={branch.branchId}
                  type="button"
                  aria-pressed={selected}
                  disabled={!branch.isActive}
                  onClick={() => onSelectBranch(branch.branchId)}
                  className="min-h-11 rounded-full border px-3 py-1 font-semibold transition disabled:cursor-not-allowed disabled:opacity-50"
                  style={
                    selected
                      ? { backgroundColor: "var(--p-action)", borderColor: "var(--p-action)", color: "#fff" }
                      : { backgroundColor: "var(--p-surface)", borderColor: "var(--p-border)" }
                  }
                >
                  {branch.branchNameAr}
                  {!branch.isActive ? " (مغلق)" : ""}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Popular Items Strip */}
      {popularItems.length > 0 && selectedCategory === "الكل" && (
        <div className="space-y-2.5">
          <h3 className="text-sm font-extrabold">الأكثر طلباً</h3>
          <div className="no-scrollbar flex gap-3 overflow-x-auto pb-1">
            {popularItems.map((it) => {
              const pr = resolve_effective_item_pricing(it, promotions, selectedBranchId, Date.now());
              return (
                <button
                  key={it.canonicalMenuItemId}
                  type="button"
                  onClick={() => onSelectItem(it)}
                  className="partner-surface flex w-[46%] sm:w-44 lg:w-60 shrink-0 flex-col overflow-hidden rounded-2xl text-right shadow-xs transition hover:shadow-sm"
                >
                  <img
                    src={resolve_item_image(it)}
                    alt={it.nameAr}
                    className="h-28 w-full object-cover"
                  />
                  <div className="w-full space-y-1 p-3">
                    <p className="line-clamp-2 text-sm font-extrabold">{it.nameAr}</p>
                    <p className="tabular-nums text-sm font-black" style={{ color: "var(--p-action)" }}>
                      {format_yer_display(pr.effectivePriceMinor)}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Category tabs stay in reach while the menu scrolls */}
      <div
        className="no-scrollbar sticky top-[4.25rem] z-20 -mx-4 flex gap-2 overflow-x-auto px-4 py-2 md:max-lg:top-[7.75rem]"
        style={{ backgroundColor: "var(--p-canvas)" }}
      >
        {categories.map((cat) => (
          <button
            key={cat}
            aria-pressed={selectedCategory === cat}
            type="button"
            onClick={() => setSelectedCategory(cat)}
            className="min-h-11 shrink-0 rounded-full border px-4 py-1.5 text-xs font-bold transition"
            style={
              selectedCategory === cat
                ? { backgroundColor: "var(--p-action)", borderColor: "var(--p-action)", color: "#fff" }
                : { backgroundColor: "var(--p-surface)", borderColor: "var(--p-border)" }
            }
          >
            {cat}
          </button>
        ))}
      </div>

      {/* Menu Items Grid */}
      <div className="grid gap-3 md:grid-cols-2">
        {filteredItems.map((item) => {
          const pricing = resolve_effective_item_pricing(item, promotions, selectedBranchId, Date.now());
          const canOrder = Boolean(restaurant.isOpen !== false && activeBranch?.isActive && item.isAvailable);

          return (
            <article
              key={item.canonicalMenuItemId}
              data-testid={`menu-item-${item.internalSku}`}
              className={`partner-surface flex items-stretch gap-3 rounded-2xl p-3 shadow-xs transition ${
                canOrder ? "hover:shadow-md" : "opacity-75"
              }`}
            >
              <button
                type="button"
                onClick={() => onSelectItem(item)}
                className="flex min-w-0 flex-1 flex-col justify-between text-right"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <h4 className="text-sm font-extrabold">{item.nameAr}</h4>
                    {!item.isAvailable && (
                      <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-800">
                        غير متاح
                      </span>
                    )}
                  </div>
                  {item.descriptionAr && (
                    <p className="line-clamp-2 text-xs leading-relaxed" style={{ color: "var(--p-text-secondary)" }}>
                      {item.descriptionAr}
                    </p>
                  )}
                  {pricing.activePromotion && (
                    <span className="partner-promo-badge inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold">
                      <Tag className="h-3 w-3" aria-hidden="true" />
                      <span>{pricing.activePromotion.badgeAr}</span>
                    </span>
                  )}
                </div>

                <div className="mt-2.5 flex items-center gap-2">
                  <span
                    data-testid={`effective-price-${item.internalSku}`}
                    className="tabular-nums text-sm font-black"
                    style={{ color: pricing.discountMinor > 0 ? "var(--p-promo-badge)" : "var(--p-text-primary)" }}
                  >
                    {format_yer_display(pricing.effectivePriceMinor)}
                  </span>
                  {pricing.discountMinor > 0 && (
                    <span
                      data-testid={`original-price-${item.internalSku}`}
                      className="tabular-nums text-xs line-through opacity-60"
                    >
                      {format_yer_display(pricing.originalPriceMinor)}
                    </span>
                  )}
                </div>
              </button>

              <div className="relative h-28 w-28 shrink-0 overflow-hidden rounded-2xl bg-slate-100">
                <img
                  src={resolve_item_image(item)}
                  alt={item.nameAr}
                  onClick={() => onSelectItem(item)}
                  className="h-full w-full cursor-pointer object-cover"
                />
                <button
                  type="button"
                  disabled={!canOrder}
                  onClick={() => onQuickAdd(item)}
                  aria-label={`إضافة للسلة: ${item.nameAr}`}
                  className="partner-btn-primary absolute right-1.5 bottom-1.5 grid size-11 place-items-center rounded-full border-2 border-white shadow-md"
                >
                  <Plus className="size-5" aria-hidden="true" />
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
