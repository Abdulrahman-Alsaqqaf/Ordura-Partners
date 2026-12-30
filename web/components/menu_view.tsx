import { count_items_ar } from "../plural_ar";
import { useMemo, useState } from "react";
import { Clock, Plus, Sparkles, Tag } from "lucide-react";
import type {
  PartnerCatalogItem,
  PartnerPromotion,
  PartnerRestaurant,
} from "../../shared/models";
import { format_yer_display, resolve_effective_item_pricing } from "../../shared/pricing";

interface MenuViewProps {
  readonly restaurants: readonly PartnerRestaurant[];
  readonly selectedTenantId: string;
  readonly selectedBranchId: string;
  readonly onSelectRestaurant: (tenantId: string, defaultBranchId: string) => void;
  readonly onSelectBranch: (branchId: string) => void;
  readonly catalog: readonly PartnerCatalogItem[];
  readonly promotions: readonly PartnerPromotion[];
  readonly onAddToCart: (item: PartnerCatalogItem, modifierIds: readonly string[]) => void;
}

export function MenuView({
  restaurants,
  selectedTenantId,
  selectedBranchId,
  onSelectRestaurant,
  onSelectBranch,
  catalog,
  promotions,
  onAddToCart,
}: MenuViewProps) {
  const [selectedCategory, setSelectedCategory] = useState<string>("الكل");
  const [selectedModifiersByItem, setSelectedModifiersByItem] = useState<
    Record<string, readonly string[]>
  >({});

  const activeRestaurant =
    restaurants.find((r) => r.tenantId === selectedTenantId) ?? restaurants[0];
  const activeBranch = activeRestaurant?.branches.find((b) => b.branchId === selectedBranchId);

  const visibleItems = useMemo(
    () => catalog.filter((item) => item.isPublished),
    [catalog],
  );

  const categories = useMemo(() => {
    const unique = new Set(visibleItems.map((i) => i.categoryAr));
    return ["الكل", ...unique];
  }, [visibleItems]);

  const filteredItems = useMemo(() => {
    if (selectedCategory === "الكل") {
      return visibleItems;
    }
    return visibleItems.filter((i) => i.categoryAr === selectedCategory);
  }, [visibleItems, selectedCategory]);

  const toggleModifier = (itemId: string, modId: string) => {
    setSelectedModifiersByItem((prev) => {
      const current = prev[itemId] ?? [];
      const exists = current.includes(modId);
      return {
        ...prev,
        [itemId]: exists ? current.filter((m) => m !== modId) : [...current, modId],
      };
    });
  };

  const activePromoCount = useMemo(() => {
    const nowMs = Date.now();
    return visibleItems.filter((item) => {
      const resolved = resolve_effective_item_pricing(item, promotions, selectedBranchId, nowMs);
      return resolved.activePromotion !== null;
    }).length;
  }, [visibleItems, promotions, selectedBranchId]);

  return (
    <section className="space-y-6" aria-label="قائمة المطاعم والأصناف">
      {/* Restaurant Selector */}
      <div className="grid gap-3 md:grid-cols-2">
        {restaurants.map((restaurant) => {
          const isSelected = restaurant.tenantId === activeRestaurant?.tenantId;
          const activeBranchDefault =
            restaurant.branches.find((b) => b.isActive) ?? restaurant.branches[0];
          return (
            <button
              key={restaurant.tenantId}
              type="button"
              onClick={() => {
                setSelectedCategory("الكل");
                onSelectRestaurant(restaurant.tenantId, activeBranchDefault?.branchId ?? "");
              }}
              className="partner-surface flex flex-col items-start gap-2 rounded-2xl p-4 text-right transition hover:shadow-sm"
              style={
                isSelected
                  ? {
                      borderColor: "var(--p-primary)",
                      boxShadow: "0 0 0 2px var(--p-primary-soft)",
                    }
                  : undefined
              }
            >
              <div className="flex w-full items-center justify-between gap-2">
                <h2 className="text-base font-bold">{restaurant.nameAr}</h2>
                <span
                  className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold"
                  style={{
                    backgroundColor: "var(--p-primary-soft)",
                    color: "var(--p-primary-ink)",
                  }}
                >
                  <Clock className="h-3 w-3" aria-hidden="true" />
                  <span>{restaurant.estimatedMinutes} دقيقة</span>
                </span>
              </div>
              <p className="text-xs" style={{ color: "var(--p-text-secondary)" }}>
                {restaurant.cuisineAr} · التوصيل:{" "}
                <strong className="tabular-nums">
                  {format_yer_display(restaurant.deliveryFeeMinor)}
                </strong>
              </p>
            </button>
          );
        })}
      </div>

      {/* Branch Selector + Active Promo Summary */}
      {activeRestaurant && (
        <div className="partner-surface-subtle flex flex-wrap items-center justify-between gap-3 rounded-2xl p-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold">الفرع المختار:</span>
            {activeRestaurant.branches.map((branch) => {
              const selected = branch.branchId === selectedBranchId;
              return (
                <button
                  key={branch.branchId}
                  type="button"
                  disabled={!branch.isActive}
                  onClick={() => onSelectBranch(branch.branchId)}
                  className="rounded-lg border px-3 py-1.5 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-55"
                  style={
                    selected
                      ? {
                          backgroundColor: "var(--p-primary)",
                          borderColor: "var(--p-primary)",
                          color: "#ffffff",
                        }
                      : {
                          backgroundColor: "var(--p-surface)",
                          borderColor: "var(--p-border)",
                          color: "var(--p-text-primary)",
                        }
                  }
                >
                  {branch.branchNameAr}
                  {!branch.isActive ? " (مغلق مؤقتاً)" : ""}
                  <span className="mr-1.5 font-mono text-[10px] opacity-80">
                    {branch.externalStoreId}
                  </span>
                </button>
              );
            })}
          </div>

          {activePromoCount > 0 ? (
            <span className="partner-promo-badge inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold">
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              <span>عروض نشطة على {count_items_ar(activePromoCount)}</span>
            </span>
          ) : (
            <span className="text-xs" style={{ color: "var(--p-text-secondary)" }}>
              الأسعار الحالية: السعر الطبيعي للقائمة (بدون عروض مخصصة حالياً)
            </span>
          )}
        </div>
      )}

      {/* Category Filter */}
      <div className="flex flex-wrap items-center gap-2">
        {categories.map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => setSelectedCategory(cat)}
            className="rounded-full border px-3.5 py-1 text-xs font-semibold transition"
            style={
              selectedCategory === cat
                ? {
                    backgroundColor: "var(--p-primary)",
                    borderColor: "var(--p-primary)",
                    color: "#ffffff",
                  }
                : {
                    backgroundColor: "var(--p-surface)",
                    borderColor: "var(--p-border)",
                    color: "var(--p-text-secondary)",
                  }
            }
          >
            {cat}
          </button>
        ))}
      </div>

      {/* Product Cards */}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {filteredItems.map((item) => {
          const pricing = resolve_effective_item_pricing(
            item,
            promotions,
            selectedBranchId,
            Date.now(),
          );
          const chosenMods = selectedModifiersByItem[item.canonicalMenuItemId] ?? [];
          const canOrder = Boolean(activeBranch?.isActive && item.isAvailable);

          return (
            <article
              key={item.canonicalMenuItemId}
              data-testid={`menu-item-${item.internalSku}`}
              className="partner-surface flex flex-col justify-between rounded-2xl p-4 shadow-xs"
            >
              <div className="space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-base font-bold">{item.nameAr}</h3>
                    <p className="text-[11px]" style={{ color: "var(--p-text-secondary)" }}>
                      {item.categoryAr} ·{" "}
                      <span className="font-mono">
                        {item.externalItemId ?? "NORMALIZED_NAME"}
                      </span>{" "}
                      · v{item.syncVersion}
                    </p>
                  </div>
                  {!item.isAvailable && (
                    <span className="rounded-md bg-rose-100 px-2 py-0.5 text-[11px] font-bold text-rose-800">
                      غير متاح
                    </span>
                  )}
                </div>

                {item.descriptionAr && (
                  <p className="text-xs leading-relaxed" style={{ color: "var(--p-text-secondary)" }}>
                    {item.descriptionAr}
                  </p>
                )}

                {pricing.activePromotion && (
                  <div className="partner-promo-card rounded-xl px-3 py-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1 font-bold">
                        <Tag className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{pricing.activePromotion.nameAr}</span>
                      </span>
                      <span className="partner-promo-badge rounded-full px-2 py-0.5 text-[11px] font-bold">
                        {pricing.activePromotion.badgeAr}
                      </span>
                    </div>
                  </div>
                )}

                {item.modifiers.length > 0 && (
                  <div className="space-y-1.5 border-t pt-2.5" style={{ borderColor: "var(--p-border)" }}>
                    <span className="block text-[11px] font-semibold" style={{ color: "var(--p-text-secondary)" }}>
                      إضافات اختيارية:
                    </span>
                    {item.modifiers.map((mod) => {
                      const checked = chosenMods.includes(mod.id);
                      return (
                        <label
                          key={mod.id}
                          className="flex cursor-pointer items-center justify-between text-xs"
                        >
                          <span className="inline-flex items-center gap-1.5">
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={!canOrder}
                              onChange={() => toggleModifier(item.canonicalMenuItemId, mod.id)}
                            />
                            <span>{mod.nameAr}</span>
                          </span>
                          <span className="tabular-nums text-[11px]" style={{ color: "var(--p-text-secondary)" }}>
                            +{format_yer_display(mod.priceDeltaMinor)}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>

              <div
                className="mt-4 flex items-center justify-between gap-2 border-t pt-3"
                style={{ borderColor: "var(--p-border)" }}
              >
                <div className="flex flex-col">
                  {pricing.discountMinor > 0 && (
                    <span
                      data-testid={`original-price-${item.internalSku}`}
                      className="tabular-nums text-xs line-through opacity-65"
                    >
                      {format_yer_display(pricing.originalPriceMinor)}
                    </span>
                  )}
                  <span
                    data-testid={`effective-price-${item.internalSku}`}
                    className="tabular-nums text-base font-extrabold"
                    style={{
                      color:
                        pricing.discountMinor > 0 ? "var(--p-promo-badge)" : "var(--p-text-primary)",
                    }}
                  >
                    {format_yer_display(pricing.effectivePriceMinor)}
                  </span>
                </div>

                <button
                  type="button"
                  disabled={!canOrder}
                  onClick={() => onAddToCart(item, chosenMods)}
                  className="partner-btn-primary inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{item.isAvailable ? "إضافة للسلة" : "غير متاح"}</span>
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
