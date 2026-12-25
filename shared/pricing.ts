import type {
  CartSelection,
  EffectiveItemPricing,
  OrderLineSnapshot,
  PartnerCatalogItem,
  PartnerPromotion,
} from "./models";

/**
 * Exact 3-decimal integer minor-unit arithmetic (`1000` minor units == `"1.000"`).
 * Guarantees zero IEEE-754 floating-point drift and exact ORDURA `NUMERIC(14, 3)` formatting.
 */
export function format_minor_to_decimal_3(minorUnits: number): string {
  const safe = Math.round(minorUnits);
  const sign = safe < 0 ? "-" : "";
  const abs = Math.abs(safe);
  const whole = Math.floor(abs / 1000);
  const frac = String(abs % 1000).padStart(3, "0");
  return `${sign}${whole}.${frac}`;
}

export function format_yer_display(minorUnits: number): string {
  const whole = Math.round(minorUnits / 1000);
  return `${new Intl.NumberFormat("ar-YE-u-nu-latn").format(whole)} ر.ي`;
}

export function is_promotion_active_at(
  promo: PartnerPromotion,
  nowMs: number,
  branchId: string,
  canonicalMenuItemId: string,
): boolean {
  if (!promo.isActive) {
    return false;
  }
  const startsMs = Date.parse(promo.startsAtIso);
  const endsMs = Date.parse(promo.endsAtIso);
  if (Number.isNaN(startsMs) || Number.isNaN(endsMs) || nowMs < startsMs || nowMs > endsMs) {
    return false;
  }
  if (!promo.targetItemIds.includes(canonicalMenuItemId)) {
    return false;
  }
  if (promo.targetBranchIds.length > 0 && !promo.targetBranchIds.includes(branchId)) {
    return false;
  }
  return true;
}

export function compute_discounted_price_minor(
  baseMinor: number,
  promo: PartnerPromotion,
): number {
  if (promo.discountType === "PERCENTAGE") {
    const pct = Math.max(0, Math.min(95, promo.discountValue));
    const discounted = Math.round((baseMinor * (100 - pct)) / 100);
    return Math.max(0, discounted);
  }
  if (promo.discountType === "FIXED_AMOUNT") {
    return Math.max(0, baseMinor - Math.max(0, promo.discountValue));
  }
  // FIXED_PRICE
  return Math.max(0, Math.min(baseMinor, promo.discountValue));
}

/**
 * Pure EffectivePriceResolver:
 * Resolves base vs channel price, then applies the best active targeted promotion for
 * `(branchId, item)` at `nowMs`. Because each partner maintains only promotions targeted to it,
 * a Partner A-only promotion discounts Partner A while Partner B retains its normal price.
 */
export function resolve_effective_item_pricing(
  item: PartnerCatalogItem,
  promotions: readonly PartnerPromotion[],
  branchId: string,
  nowMs: number = Date.now(),
): EffectiveItemPricing {
  const originalPriceMinor =
    item.channelPriceMinor !== null ? item.channelPriceMinor : item.basePriceMinor;

  let bestPriceMinor = originalPriceMinor;
  let winningPromo: PartnerPromotion | null = null;

  for (const promo of promotions) {
    if (!is_promotion_active_at(promo, nowMs, branchId, item.canonicalMenuItemId)) {
      continue;
    }
    const candidate = compute_discounted_price_minor(originalPriceMinor, promo);
    if (candidate < bestPriceMinor) {
      bestPriceMinor = candidate;
      winningPromo = promo;
    }
  }

  return {
    originalPriceMinor,
    effectivePriceMinor: bestPriceMinor,
    discountMinor: Math.max(0, originalPriceMinor - bestPriceMinor),
    activePromotion: winningPromo,
  };
}

export interface ComputedCartTotals {
  readonly lines: readonly OrderLineSnapshot[];
  readonly subtotalMinor: number;
  readonly discountMinor: number;
  readonly deliveryFeeMinor: number;
  readonly totalMinor: number;
}

export function compute_cart_totals(params: {
  readonly selections: readonly CartSelection[];
  readonly catalog: readonly PartnerCatalogItem[];
  readonly promotions: readonly PartnerPromotion[];
  readonly branchId: string;
  readonly deliveryFeeMinor: number;
  readonly nowMs?: number;
}): ComputedCartTotals {
  const nowMs = params.nowMs ?? Date.now();
  const itemMap = new Map(params.catalog.map((i) => [i.canonicalMenuItemId, i]));
  const lines: OrderLineSnapshot[] = [];
  let subtotalMinor = 0;
  let discountMinor = 0;

  for (const sel of params.selections) {
    if (sel.quantity < 1) {
      continue;
    }
    const item = itemMap.get(sel.canonicalMenuItemId);
    if (!item || !item.isPublished || !item.isAvailable) {
      throw new Error(`الصنف غير متاح للطلب حالياً: ${sel.canonicalMenuItemId}`);
    }
    const pricing = resolve_effective_item_pricing(item, params.promotions, params.branchId, nowMs);
    const selectedMods = item.modifiers
      .filter((m) => sel.modifierIds.includes(m.id))
      .map((m) => ({
        nameAr: m.nameAr,
        priceDeltaMinor: m.priceDeltaMinor,
        quantity: 1,
      }));
    const modsTotalPerUnit = selectedMods.reduce((sum, m) => sum + m.priceDeltaMinor, 0);

    const lineOriginalTotal = (pricing.originalPriceMinor + modsTotalPerUnit) * sel.quantity;
    const lineEffectiveTotal = (pricing.effectivePriceMinor + modsTotalPerUnit) * sel.quantity;

    subtotalMinor += lineOriginalTotal;
    discountMinor += Math.max(0, lineOriginalTotal - lineEffectiveTotal);

    lines.push({
      lineNo: lines.length + 1,
      canonicalMenuItemId: item.canonicalMenuItemId,
      externalItemId: item.externalItemId,
      itemNameAr: item.nameAr,
      itemDescriptionAr: item.descriptionAr,
      unitPriceMinor: pricing.effectivePriceMinor,
      originalUnitPriceMinor: pricing.originalPriceMinor,
      quantity: sel.quantity,
      lineTotalMinor: lineEffectiveTotal,
      promotionId: pricing.activePromotion?.promotionId ?? null,
      modifiers: selectedMods,
    });
  }

  if (lines.length === 0) {
    throw new Error("السلة فارغة — يرجى إضافة صنف واحد على الأقل.");
  }

  const totalMinor = Math.max(0, subtotalMinor - discountMinor + params.deliveryFeeMinor);
  return {
    lines,
    subtotalMinor,
    discountMinor,
    deliveryFeeMinor: params.deliveryFeeMinor,
    totalMinor,
  };
}
