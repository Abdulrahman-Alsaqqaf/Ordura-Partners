import { Minus, Plus, Tag, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import type { PartnerCatalogItem, PartnerPromotion } from "../../shared/models";
import { resolve_item_image } from "../../shared/media_resolver";
import { format_yer_display, resolve_effective_item_pricing } from "../../shared/pricing";

interface ItemDetailModalProps {
  readonly item: PartnerCatalogItem | null;
  readonly promotions: readonly PartnerPromotion[];
  readonly branchId: string;
  readonly canOrderBranch: boolean;
  readonly onAdd: (item: PartnerCatalogItem, modifierIds: readonly string[], quantity: number) => void;
  readonly onClose: () => void;
}

export function ItemDetailModal({
  item,
  promotions,
  branchId,
  canOrderBranch,
  onAdd,
  onClose,
}: ItemDetailModalProps) {
  const [selectedSizeId, setSelectedSizeId] = useState<string | null>(null);
  const [selectedExtras, setSelectedExtras] = useState<readonly string[]>([]);
  const [quantity, setQuantity] = useState(1);

  const sizes = useMemo(() => (item?.modifiers ?? []).filter((m) => m.group === "size"), [item]);
  const extras = useMemo(() => (item?.modifiers ?? []).filter((m) => m.group !== "size"), [item]);

  useEffect(() => {
    if (!item) return;
    const firstSize = item.modifiers.find((m) => m.group === "size");
    setSelectedSizeId(firstSize?.id ?? null);
    setSelectedExtras([]);
    setQuantity(1);
  }, [item]);

  if (!item) {
    return null;
  }

  const pricing = resolve_effective_item_pricing(item, promotions, branchId, Date.now());
  const chosenModifierIds = [
    ...(selectedSizeId ? [selectedSizeId] : []),
    ...selectedExtras,
  ];
  const modifiersDelta = item.modifiers
    .filter((m) => chosenModifierIds.includes(m.id))
    .reduce((sum, m) => sum + m.priceDeltaMinor, 0);
  const totalMinor = (pricing.effectivePriceMinor + modifiersDelta) * quantity;
  const availableToAdd = Boolean(canOrderBranch && item.isAvailable);

  const toggleExtra = (id: string) => {
    setSelectedExtras((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`تفاصيل ${item.nameAr}`}
    >
      <div
        className="flex max-h-[94dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl shadow-2xl sm:rounded-3xl"
        style={{ backgroundColor: "var(--p-surface)", color: "var(--p-text-primary)" }}
      >
        <div className="relative h-[min(28dvh,13rem)] w-full shrink-0 bg-slate-100">
          <img
            src={resolve_item_image(item)}
            alt={item.nameAr}
            className="h-full w-full object-cover"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق التفاصيل"
            className="absolute top-3 left-3 grid size-11 place-items-center rounded-full bg-white/95 shadow-md hover:bg-white"
          >
            <X className="h-5 w-5 text-slate-900" aria-hidden="true" />
          </button>
          {!item.isAvailable && (
            <span className="absolute right-3 bottom-3 rounded-full bg-rose-600 px-3 py-1 text-xs font-extrabold text-white shadow">
              غير متاح مؤقتاً
            </span>
          )}
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          <div>
            <h2 className="text-lg font-extrabold">{item.nameAr}</h2>
            {item.descriptionAr && (
              <p className="mt-1 text-xs leading-relaxed" style={{ color: "var(--p-text-secondary)" }}>
                {item.descriptionAr}
              </p>
            )}
            <div className="mt-2 flex items-center gap-2">
              <span className="tabular-nums text-base font-extrabold" style={{ color: "var(--p-action)" }}>
                {format_yer_display(pricing.effectivePriceMinor)}
              </span>
              {pricing.discountMinor > 0 && (
                <span className="tabular-nums text-xs line-through opacity-60">
                  {format_yer_display(pricing.originalPriceMinor)}
                </span>
              )}
              {pricing.activePromotion && (
                <span className="partner-promo-badge inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold">
                  <Tag className="h-3 w-3" aria-hidden="true" />
                  <span>{pricing.activePromotion.badgeAr}</span>
                </span>
              )}
            </div>
          </div>

          {sizes.length > 0 && (
            <div className="space-y-2 border-t pt-3" style={{ borderColor: "var(--p-border)" }}>
              <h3 className="text-xs font-extrabold">اختر الحجم</h3>
              <div className="space-y-1.5">
                {sizes.map((s) => (
                  <label
                    key={s.id}
                    className="flex min-h-12 cursor-pointer items-center justify-between rounded-xl border px-3 py-2.5 text-xs"
                    style={{
                      borderColor: selectedSizeId === s.id ? "var(--p-action)" : "var(--p-border)",
                      backgroundColor: selectedSizeId === s.id ? "var(--p-primary-soft)" : "transparent",
                    }}
                  >
                    <span className="inline-flex items-center gap-2 font-semibold">
                      <input
                        type="radio"
                        name="item-size"
                        checked={selectedSizeId === s.id}
                        disabled={!availableToAdd}
                        onChange={() => setSelectedSizeId(s.id)}
                      />
                      <span>{s.nameAr}</span>
                    </span>
                    <span className="tabular-nums font-bold">
                      {s.priceDeltaMinor > 0 ? `+${format_yer_display(s.priceDeltaMinor)}` : "مجاني"}
                    </span>
                  </label>
                ))}
              </div>
            </div>
          )}

          {extras.length > 0 && (
            <div className="space-y-2 border-t pt-3" style={{ borderColor: "var(--p-border)" }}>
              <h3 className="text-xs font-extrabold">إضافات اختيارية</h3>
              <div className="space-y-1.5">
                {extras.map((ex) => {
                  const checked = selectedExtras.includes(ex.id);
                  return (
                    <label
                      key={ex.id}
                      className="flex min-h-12 cursor-pointer items-center justify-between rounded-xl border px-3 py-2.5 text-xs"
                      style={{ borderColor: checked ? "var(--p-action)" : "var(--p-border)" }}
                    >
                      <span className="inline-flex items-center gap-2 font-semibold">
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={!availableToAdd}
                          onChange={() => toggleExtra(ex.id)}
                        />
                        <span>{ex.nameAr}</span>
                      </span>
                      <span className="tabular-nums font-bold">
                        +{format_yer_display(ex.priceDeltaMinor)}
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <div
          className="flex flex-wrap items-center gap-3 border-t p-4 pb-[max(1rem,env(safe-area-inset-bottom))]"
          style={{ borderColor: "var(--p-border)", backgroundColor: "var(--p-surface-subtle)" }}
        >
          <div className="inline-flex items-center gap-1 rounded-xl border bg-white" style={{ borderColor: "var(--p-border)" }}>
            <button
              type="button"
              onClick={() => setQuantity((q) => Math.max(1, q - 1))}
              aria-label="تقليل الكمية"
              className="grid size-11 place-items-center rounded-lg text-[var(--p-action)] hover:bg-[var(--p-primary-soft)]"
            >
              <Minus className="h-4 w-4" aria-hidden="true" />
            </button>
            <span className="tabular-nums text-sm font-extrabold">{quantity}</span>
            <button
              type="button"
              onClick={() => setQuantity((q) => q + 1)}
              aria-label="زيادة الكمية"
              className="grid size-11 place-items-center rounded-lg text-[var(--p-action)] hover:bg-[var(--p-primary-soft)]"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
          <button
            type="button"
            disabled={!availableToAdd}
            onClick={() => {
              onAdd(item, chosenModifierIds, quantity);
              onClose();
            }}
            className="partner-btn-primary min-w-36 flex-1 rounded-xl py-3 text-sm font-extrabold"
          >
            {availableToAdd
              ? `أضف إلى السلة · ${format_yer_display(totalMinor)}`
              : "الصنف غير متاح للطلب حالياً"}
          </button>
        </div>
      </div>
    </div>
  );
}
