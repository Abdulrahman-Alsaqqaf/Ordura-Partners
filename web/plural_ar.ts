/** Counts menu items by the Arabic rules: 1, 2, 3 to 10 (also 103 to 110), then the rest. */
export function count_items_ar(count: number): string {
  const rest = count % 100;
  if (count === 1) return "صنف واحد";
  if (count === 2) return "صنفين";
  return `${count} ${rest >= 3 && rest <= 10 ? "أصناف" : "صنفاً"}`;
}
