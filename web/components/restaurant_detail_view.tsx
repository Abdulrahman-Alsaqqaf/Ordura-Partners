import { count_items_ar } from "../plural_ar";
import { restaurant_subtitle } from "../restaurant_subtitle";
import { ArrowRight, Plus } from "lucide-react";
import { useMemo, useState } from "react";
import type { PartnerCatalogItem, PartnerPromotion, PartnerRestaurant } from "../../shared/models";
import {
  resolve_item_image,
  resolve_restaurant_cover,
} from "../../shared/media_resolver";
import { RestaurantLogo } from "./restaurant_logo";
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
    () =>
      [...(selectedCategory === "الكل" ? visibleItems : visibleItems.filter((i) => i.categoryAr === selectedCategory))]
        .sort((a, b) => Number(b.isPopular ?? false) - Number(a.isPopular ?? false)),
    [visibleItems, selectedCategory],
  );
  // One photo on one dish is honest, the same photo on five is not.
  const itemsWithPhoto = useMemo(() => {
    const seen = new Set([resolve_restaurant_cover(restaurant)]);
    const ids = new Set<string>();
    for (const item of filteredItems) {
      const photo = resolve_item_image(item);
      if (seen.has(photo)) continue;
      seen.add(photo);
      ids.add(item.canonicalMenuItemId);
    }
    return ids;
  }, [filteredItems, restaurant]);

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
        <div className="relative h-44 w-full bg-slate-100 sm:h-72">
          <img
            src={resolve_restaurant_cover(restaurant)}
            alt={restaurant.nameAr}
            style={{ viewTransitionName: `cover-${restaurant.tenantId}` }}
            className="h-full w-full object-cover"
          />
          <button
            type="button"
            onClick={onBack}
            className="absolute top-3 right-3 inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-white px-3 text-sm font-bold text-slate-900 hover:bg-slate-100"
          >
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
            كل المطاعم
          </button>
        </div>

        <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3 p-4 sm:p-6">
          <div className="flex min-w-0 items-center gap-4">
            <RestaurantLogo restaurant={restaurant} className="size-20 rounded-2xl sm:size-24" />
            <div className="min-w-0 space-y-1">
              <h2 className="text-2xl font-bold sm:text-3xl">{restaurant.nameAr}</h2>
              <p className="max-w-[60ch] text-sm leading-relaxed" style={{ color: "var(--p-text-secondary)" }}>
                {restaurant_subtitle(restaurant)}
              </p>
              {activePromoCount > 0 && (
                <p className="text-sm font-bold" style={{ color: "var(--p-promo-badge)" }}>
                  عرض اليوم على {count_items_ar(activePromoCount)}
                </p>
              )}
            </div>
          </div>
          <dl className="flex flex-wrap gap-x-7 gap-y-2 text-sm">
            {[
              ["الحالة", restaurant.isOpen === false ? "مغلق الآن" : "مفتوح"],
              ["يصل خلال", `${restaurant.estimatedMinutes} دقيقة`],
              ["التوصيل", format_yer_display(restaurant.deliveryFeeMinor)],
              ...(restaurant.ratingDemo ? [["التقييم", `${restaurant.ratingDemo.toFixed(1)} من 5`]] : []),
            ].map(([label, value]) => (
              <div key={label}>
                <dt className="text-xs" style={{ color: "var(--p-text-secondary)" }}>{label}</dt>
                <dd className="font-bold tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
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
                  className="min-h-11 rounded-xl border px-3 py-1 font-semibold transition disabled:cursor-not-allowed disabled:opacity-50"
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

      {/* Category tabs stay in reach while the menu scrolls */}
      <div
        className="no-scrollbar sticky top-[4.25rem] z-20 -mx-4 flex gap-6 overflow-x-auto border-b border-[var(--p-border)] px-4 pt-2 md:max-lg:top-[7.75rem]"
        style={{ backgroundColor: "var(--p-canvas)" }}
      >
        {categories.map((cat) => (
          <button
            key={cat}
            aria-pressed={selectedCategory === cat}
            type="button"
            onClick={() => setSelectedCategory(cat)}
            className="partner-tab"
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
              className={`partner-surface flex items-stretch gap-3 rounded-2xl p-4 ${canOrder ? "" : "opacity-75"}`}
            >
              <button
                type="button"
                onClick={() => onSelectItem(item)}
                className="flex min-w-0 flex-1 flex-col justify-between text-right"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <h4 className="text-base font-bold">{item.nameAr}</h4>
                    {item.isPopular && (
                      <span className="text-xs font-bold" style={{ color: "var(--p-action)" }}>الأكثر طلبًا</span>
                    )}
                    {!item.isAvailable && (
                      <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-800">
                        غير متاح
                      </span>
                    )}
                  </div>
                  {item.descriptionAr && (
                    <p className="line-clamp-2 text-sm leading-relaxed" style={{ color: "var(--p-text-secondary)" }}>
                      {item.descriptionAr}
                    </p>
                  )}
                  {pricing.activePromotion && (
                    <span className="partner-promo-badge inline-block rounded-xl px-2 py-0.5 text-xs font-bold">
                      {pricing.activePromotion.badgeAr}
                    </span>
                  )}
                </div>

                <div className="mt-2.5 flex items-center gap-2">
                  <span
                    data-testid={`effective-price-${item.internalSku}`}
                    className="tabular-nums text-base font-bold"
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

              <div className={`relative shrink-0 self-stretch ${itemsWithPhoto.has(item.canonicalMenuItemId) ? "w-28" : "w-11"}`}>
                {itemsWithPhoto.has(item.canonicalMenuItemId) && (
                  <img
                    src={resolve_item_image(item)}
                    alt=""
                    onClick={() => onSelectItem(item)}
                    className="h-28 w-28 cursor-pointer rounded-xl object-cover"
                  />
                )}
                <button
                  type="button"
                  disabled={!canOrder}
                  onClick={() => onQuickAdd(item)}
                  aria-label={`إضافة للسلة: ${item.nameAr}`}
                  className="partner-btn-primary absolute bottom-0 left-0 grid size-11 place-items-center rounded-xl"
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
