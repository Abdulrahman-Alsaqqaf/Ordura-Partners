/** The identity fields of a dish on the app's menu. */
export interface DishIdentity {
  readonly canonicalMenuItemId: string;
  readonly externalItemId: string | null;
  readonly nameAr: string;
}

const normalize_name = (name: string): string => name.normalize("NFKC").trim().replace(/\s+/g, " ");

/**
 * IDs of menu rows that are the dish ORDURA is sending, stored under another ID.
 *
 * The app's own number decides, and it is unique within one restaurant's menu in the app. The
 * exact name decides only when neither side has a number and a single row carries that name.
 * Rows named in the same request are different dishes by definition.
 */
export function find_same_dish(
  menu: readonly DishIdentity[],
  incoming: DishIdentity,
  idsInRequest: ReadonlySet<string>,
): readonly string[] {
  const others = menu.filter((row) => !idsInRequest.has(row.canonicalMenuItemId));
  if (incoming.externalItemId !== null) {
    return others
      .filter((row) => row.externalItemId === incoming.externalItemId)
      .map((row) => row.canonicalMenuItemId);
  }
  const name = normalize_name(incoming.nameAr);
  const named = others.filter((row) => row.externalItemId === null && normalize_name(row.nameAr) === name);
  return named.length === 1 ? [named[0]!.canonicalMenuItemId] : [];
}
