// Product links: /p/12-2-5-mm-single-core-cable. Only the number matters, so a
// renamed product keeps working links.

export function slugify(input: string) {
  return input
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/²/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

export function productHref(p: { id: number; name: string }) {
  return `/p/${p.id}-${slugify(p.name)}`;
}

export function idFromSlug(slug: string | undefined) {
  const n = Number.parseInt(slug ?? "", 10);
  return Number.isInteger(n) && n > 0 ? n : null;
}

/** Most of a product one customer can order online now. 0 = can't be ordered. */
export function orderableQuantity(p: { stock: number | null; maxPerOrder: number }) {
  if (p.stock != null && p.stock <= 0) return 0;
  return Math.max(0, Math.min(p.maxPerOrder || 50, p.stock ?? Number.POSITIVE_INFINITY));
}
