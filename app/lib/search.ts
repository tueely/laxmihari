// Product search shared by the website (in SQL) and the till (in the browser).
// Tradespeople type specs every way: "2.5mm2", "2.5 mm", "2,5 sqmm", "20a mcb".
// Both sides compare text with spaces, "²", "sq" and case removed, and every
// word typed must appear somewhere in the name, brand, spec, SKU or barcode.

/** The words of a query, normalised. "2.5 mm2 Cable" -> ["2.5mm", "cable"] */
export function searchTerms(query: string): string[] {
  const cleaned = query
    .toLowerCase()
    .replace(/,/g, ".")
    .replace(/²/g, "")
    .replace(/×/g, "x")
    .replace(/(\d)\s+(mm|a|w|v|kw|kva|ah|in|m|l)\b/g, "$1$2") // "2.5 mm" -> "2.5mm", "20 a" -> "20a"
    .replace(/\bsq\s*mm\b/g, "mm")
    .replace(/mm2\b/g, "mm");
  return cleaned
    .split(/\s+/)
    .map((w) => w.replace(/[^a-z0-9.\-/]/g, ""))
    .filter((w) => w.length > 0)
    .slice(0, 6);
}

/** The text a product is searched by, normalised the same way. */
export function searchHaystack(p: { name: string; brand?: string; spec?: string; sku?: string; barcode?: string; categoryName?: string }) {
  return [p.name, p.brand ?? "", p.spec ?? "", p.sku ?? "", p.barcode ?? "", p.categoryName ?? ""]
    .join(" ")
    .toLowerCase()
    .replace(/²/g, "")
    .replace(/×/g, "x")
    .replace(/,/g, ".")
    .replace(/\s+/g, "");
}

export function matches(haystack: string, terms: string[]) {
  return terms.every((t) => haystack.includes(t));
}

/** The same haystack in SQL, for a products table aliased as p and categories as c. */
export const SQL_HAYSTACK =
  "REPLACE(REPLACE(REPLACE(REPLACE(LOWER(p.name || ' ' || p.brand || ' ' || p.spec || ' ' || p.sku || ' ' || p.barcode || ' ' || COALESCE(c.name, '')), '²', ''), '×', 'x'), ',', '.'), ' ', '')";
