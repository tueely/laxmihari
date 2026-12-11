// Kenyan shillings. Amounts are stored in cents (KSh × 100) so VAT and
// discounts never lose a fraction; the shop prices in whole shillings.

const whole = new Intl.NumberFormat("en-KE", { maximumFractionDigits: 0 });
const exact = new Intl.NumberFormat("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** 765000 -> "KSh 7,650"; 765050 -> "KSh 7,650.50" (website, till) */
export function ksh(cents: number) {
  const sign = cents < 0 ? "−" : "";
  const abs = Math.abs(cents);
  return `${sign}KSh ${abs % 100 === 0 ? whole.format(abs / 100) : exact.format(abs / 100)}`;
}

/** 765000 -> "7,650.00" (receipts, reports) */
export function amount(cents: number) {
  const sign = cents < 0 ? "−" : "";
  return `${sign}${exact.format(Math.abs(cents) / 100)}`;
}

/** 765000 -> "7,650" (tight spaces like tiles and charts) */
export function shillings(cents: number) {
  return whole.format(Math.round(cents / 100));
}

/** "7650", "7,650", "KSh 7,650.50", "7650.5" -> cents. null when it isn't an amount. */
export function parseKsh(input: string | null | undefined): number | null {
  const cleaned = String(input ?? "")
    .replace(/ksh|kes|sh/gi, "")
    .replace(/[,\s]/g, "");
  if (cleaned === "") return null;
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(cleaned)) return null;
  return Math.round(Number(cleaned) * 100);
}

/** The VAT inside a VAT-inclusive amount: 16% of KSh 116 is KSh 16. */
export function vatIncluded(totalCents: number, rateBps: number) {
  if (rateBps <= 0) return 0;
  return Math.round((totalCents * rateBps) / (10_000 + rateBps));
}

/** "1 product", "3 products": how many different things are in a sale or order. */
export function productCount(n: number) {
  return `${n} ${n === 1 ? "product" : "products"}`;
}

/** "4,560 m" for cable sold by the metre, "16 × 100 m roll" for packs, "12" for single items. */
export function quantityLabel(quantity: number, unitLabel: string) {
  const n = quantity.toLocaleString("en-KE");
  if (unitLabel === "per metre") return `${n} m`;
  if (!unitLabel || unitLabel === "each") return n;
  return `${n} × ${unitLabel}`;
}

/** "16%" from 1600 basis points. */
export function ratePercent(rateBps: number) {
  const pct = rateBps / 100;
  return `${Number.isInteger(pct) ? pct : pct.toFixed(1)}%`;
}

export const METHOD_LABEL: Record<string, string> = {
  cash: "Cash",
  mpesa: "M-Pesa",
  card: "Card",
  other: "Other",
};

/** Receipt numbers are shown with six digits: 42 -> "000042". */
export function receiptLabel(n: number | null | undefined) {
  return n == null ? "—" : String(n).padStart(6, "0");
}

/**
 * Discount on a sale. "percent" values are whole percentages (10 = 10%),
 * "amount" values are cents. Never more than the subtotal.
 */
export function discountCents(subtotalCents: number, discount: { type: "amount" | "percent"; value: number } | null) {
  if (!discount || !Number.isFinite(discount.value) || discount.value <= 0) return 0;
  const raw = discount.type === "percent" ? Math.round((subtotalCents * Math.min(100, discount.value)) / 100) : Math.round(discount.value);
  return Math.max(0, Math.min(subtotalCents, raw));
}

/** Round cash up to what customers usually hand over: 15,950 -> [16,000, 20,000]. */
export function cashSuggestions(dueCents: number) {
  const due = Math.ceil(dueCents / 100);
  const steps = [50, 100, 500, 1000, 5000];
  const out = new Set<number>();
  for (const step of steps) {
    const up = Math.ceil(due / step) * step;
    if (up > due) out.add(up);
  }
  return [...out]
    .sort((a, b) => a - b)
    .slice(0, 3)
    .map((n) => n * 100);
}
