// Sales figures for the dashboards and the reports page.
//
// A sale counts when it's paid (till sales at once, online orders when they're
// collected). Refunds count when they're given, so a refund today on last
// week's sale lowers today's figure. Days are the shop's local days.

import type { RangeKey } from "./ordering";
import { RANGES } from "./ordering";
import { addDays, localDate, utcOffsetMinutes, zonedToUtc } from "./time";
import type { PaymentMethod } from "./types";

type Row = Record<string, unknown>;
const sqlTime = (d: Date) => d.toISOString().replace("T", " ").slice(0, 19);
const n = (v: unknown) => (typeof v === "number" ? v : Number(v ?? 0) || 0);

/* ───────────── Date ranges ───────────── */

export type Range = { key: RangeKey; fromDate: string; toDate: string; from: string; to: string; label: string; days: number };

/** Local dates (inclusive) to UTC bounds for SQL. */
export function rangeFor(key: RangeKey, timeZone: string, custom?: { from?: string | null; to?: string | null }, now = new Date()): Range {
  const today = localDate(now, timeZone);
  let fromDate = today;
  let toDate = today;
  switch (key) {
    case "yesterday":
      fromDate = toDate = addDays(today, -1);
      break;
    case "7d":
      fromDate = addDays(today, -6);
      break;
    case "30d":
      fromDate = addDays(today, -29);
      break;
    case "month":
      fromDate = `${today.slice(0, 8)}01`;
      break;
    case "lastmonth": {
      const firstThis = `${today.slice(0, 8)}01`;
      toDate = addDays(firstThis, -1);
      fromDate = `${toDate.slice(0, 8)}01`;
      break;
    }
    case "custom": {
      const re = /^\d{4}-\d{2}-\d{2}$/;
      fromDate = custom?.from && re.test(custom.from) ? custom.from : addDays(today, -6);
      toDate = custom?.to && re.test(custom.to) ? custom.to : today;
      if (toDate < fromDate) [fromDate, toDate] = [toDate, fromDate];
      if (Date.parse(toDate) - Date.parse(fromDate) > 366 * 86_400_000) fromDate = addDays(toDate, -366);
      break;
    }
  }
  const days = Math.round((Date.parse(toDate) - Date.parse(fromDate)) / 86_400_000) + 1;
  const label = RANGES.find((r) => r.value === key)?.label ?? "";
  return {
    key,
    fromDate,
    toDate,
    from: sqlTime(zonedToUtc(fromDate, 0, timeZone)),
    to: sqlTime(zonedToUtc(addDays(toDate, 1), 0, timeZone)),
    label: key === "custom" ? `${fromDate} to ${toDate}` : label,
    days,
  };
}

export function parseRange(url: URL, timeZone: string, fallback: RangeKey = "7d") {
  const raw = url.searchParams.get("range") ?? fallback;
  const key = (RANGES.some((r) => r.value === raw) ? raw : fallback) as RangeKey;
  return rangeFor(key, timeZone, { from: url.searchParams.get("from"), to: url.searchParams.get("to") });
}

/* ───────────── Totals ───────────── */

export type Totals = {
  count: number;
  grossCents: number;
  discountCents: number;
  vatCents: number;
  refundsCents: number;
  netCents: number;
  averageCents: number;
  pos: { count: number; cents: number };
  online: { count: number; cents: number };
  testCount: number;
};

export async function salesTotals(db: D1Database, from: string, to: string): Promise<Totals> {
  const [sales, refunds] = await db.batch<Row>([
    db
      .prepare(
        `SELECT channel, COUNT(*) AS n, SUM(total_cents) AS gross, SUM(discount_cents) AS discount, SUM(vat_cents) AS vat, SUM(is_test) AS tests
         FROM orders WHERE paid_at >= ?1 AND paid_at < ?2 AND receipt_no IS NOT NULL GROUP BY channel`,
      )
      .bind(from, to),
    db.prepare("SELECT COALESCE(SUM(amount_cents), 0) AS refunds FROM payments WHERE kind = 'refund' AND created_at >= ?1 AND created_at < ?2").bind(from, to),
  ]);
  const get = (ch: string) => sales.results.find((r) => r.channel === ch);
  const pos = get("pos");
  const online = get("online");
  const count = n(pos?.n) + n(online?.n);
  const gross = n(pos?.gross) + n(online?.gross);
  const refundsCents = n(refunds.results[0]?.refunds);
  return {
    count,
    grossCents: gross,
    discountCents: n(pos?.discount) + n(online?.discount),
    vatCents: n(pos?.vat) + n(online?.vat),
    refundsCents,
    netCents: gross - refundsCents,
    averageCents: count ? Math.round(gross / count / 100) * 100 : 0, // to the shilling
    pos: { count: n(pos?.n), cents: n(pos?.gross) },
    online: { count: n(online?.n), cents: n(online?.gross) },
    testCount: n(pos?.tests) + n(online?.tests),
  };
}

/** Sales per local day, split by till and online, with empty days filled in. */
export async function salesByDay(db: D1Database, range: Pick<Range, "from" | "to" | "fromDate" | "days">, timeZone: string) {
  const offset = utcOffsetMinutes(new Date(), timeZone);
  const { results } = await db
    .prepare(
      `SELECT date(paid_at, ?3) AS day, channel, COUNT(*) AS n, SUM(total_cents) AS cents
       FROM orders WHERE paid_at >= ?1 AND paid_at < ?2 AND receipt_no IS NOT NULL GROUP BY day, channel`,
    )
    .bind(range.from, range.to, `${offset >= 0 ? "+" : ""}${offset} minutes`)
    .all<Row>();
  const days: { date: string; posCents: number; onlineCents: number; count: number }[] = [];
  for (let i = 0; i < Math.min(range.days, 400); i++) {
    const date = addDays(range.fromDate, i);
    const rows = results.filter((r) => r.day === date);
    days.push({
      date,
      posCents: n(rows.find((r) => r.channel === "pos")?.cents),
      onlineCents: n(rows.find((r) => r.channel === "online")?.cents),
      count: rows.reduce((s, r) => s + n(r.n), 0),
    });
  }
  return days;
}

export type DayPoint = Awaited<ReturnType<typeof salesByDay>>[number];

/** Money in and out by payment method. */
export async function byMethod(db: D1Database, from: string, to: string) {
  const { results } = await db
    .prepare(
      `SELECT method, kind, COUNT(*) AS n, SUM(amount_cents) AS cents FROM payments
       WHERE created_at >= ?1 AND created_at < ?2 GROUP BY method, kind`,
    )
    .bind(from, to)
    .all<Row>();
  const methods: PaymentMethod[] = ["cash", "mpesa", "card", "other"];
  return methods
    .map((method) => {
      const paid = results.find((r) => r.method === method && r.kind === "payment");
      const refunded = results.find((r) => r.method === method && r.kind === "refund");
      return { method, count: n(paid?.n), paidCents: n(paid?.cents), refundedCents: n(refunded?.cents), netCents: n(paid?.cents) - n(refunded?.cents) };
    })
    .filter((m) => m.count > 0 || m.refundedCents > 0 || m.method !== "other");
}

export async function byCashier(db: D1Database, from: string, to: string) {
  const { results } = await db
    .prepare(
      `SELECT cashier_name AS name, COUNT(*) AS n, SUM(total_cents) AS cents, SUM(CASE WHEN channel = 'online' THEN 1 ELSE 0 END) AS online
       FROM orders WHERE paid_at >= ?1 AND paid_at < ?2 AND receipt_no IS NOT NULL GROUP BY cashier_name ORDER BY cents DESC`,
    )
    .bind(from, to)
    .all<Row>();
  return results.map((r) => ({ name: (r.name as string) || "Unknown", count: n(r.n), cents: n(r.cents), onlineCount: n(r.online) }));
}

export async function topProducts(db: D1Database, from: string, to: string, limit = 10) {
  const { results } = await db
    .prepare(
      `SELECT oi.product_id, oi.name, oi.sku, SUM(oi.quantity - oi.refunded_qty) AS qty,
         SUM(oi.unit_price_cents * (oi.quantity - oi.refunded_qty)) AS cents, MAX(oi.unit_label) AS unit
       FROM order_items oi JOIN orders o ON o.id = oi.order_id
       WHERE o.paid_at >= ?1 AND o.paid_at < ?2 AND o.receipt_no IS NOT NULL
       GROUP BY COALESCE(oi.product_id, oi.name) HAVING qty > 0 ORDER BY cents DESC LIMIT ?3`,
    )
    .bind(from, to, limit)
    .all<Row>();
  return results.map((r) => ({
    productId: (r.product_id as number | null) ?? null,
    name: r.name as string,
    sku: (r.sku as string) ?? "",
    quantity: n(r.qty),
    cents: n(r.cents),
    unitLabel: (r.unit as string) ?? "",
  }));
}

export async function byCategory(db: D1Database, from: string, to: string) {
  const { results } = await db
    .prepare(
      `SELECT COALESCE(c.name, 'Removed products') AS name, SUM(oi.quantity - oi.refunded_qty) AS qty,
         SUM(oi.unit_price_cents * (oi.quantity - oi.refunded_qty)) AS cents
       FROM order_items oi JOIN orders o ON o.id = oi.order_id
       LEFT JOIN products p ON p.id = oi.product_id LEFT JOIN categories c ON c.id = p.category_id
       WHERE o.paid_at >= ?1 AND o.paid_at < ?2 AND o.receipt_no IS NOT NULL
       GROUP BY c.id ORDER BY cents DESC`,
    )
    .bind(from, to)
    .all<Row>();
  return results.map((r) => ({ name: r.name as string, quantity: n(r.qty), cents: n(r.cents) }));
}

/** Selling price (after discounts) minus cost price, for lines that have a cost. */
export async function grossProfit(db: D1Database, from: string, to: string) {
  const r = await db
    .prepare(
      `SELECT
         SUM(CASE WHEN oi.cost_cents IS NOT NULL THEN oi.unit_price_cents * (oi.quantity - oi.refunded_qty) * (CAST(o.total_cents AS REAL) / NULLIF(o.subtotal_cents, 0)) ELSE 0 END) AS revenue,
         SUM(CASE WHEN oi.cost_cents IS NOT NULL THEN oi.cost_cents * (oi.quantity - oi.refunded_qty) ELSE 0 END) AS cost,
         SUM(oi.unit_price_cents * (oi.quantity - oi.refunded_qty) * (CAST(o.total_cents AS REAL) / NULLIF(o.subtotal_cents, 0))) AS all_revenue
       FROM order_items oi JOIN orders o ON o.id = oi.order_id
       WHERE o.paid_at >= ?1 AND o.paid_at < ?2 AND o.receipt_no IS NOT NULL`,
    )
    .bind(from, to)
    .first<Row>();
  const revenue = Math.round(n(r?.revenue));
  const cost = Math.round(n(r?.cost));
  const all = Math.round(n(r?.all_revenue));
  return {
    revenueCents: revenue,
    costCents: cost,
    profitCents: revenue - cost,
    marginPct: revenue > 0 ? Math.round(((revenue - cost) / revenue) * 1000) / 10 : 0,
    /** Share of sales that had a cost price, so the figure can be trusted. */
    coveredPct: all > 0 ? Math.round((revenue / all) * 100) : 100,
  };
}

/** Online orders placed but not yet paid for at the counter. */
export async function awaitingCollection(db: D1Database) {
  const r = await db
    .prepare("SELECT COUNT(*) AS n, COALESCE(SUM(total_cents), 0) AS cents FROM orders WHERE channel = 'online' AND status IN ('new', 'picking', 'ready') AND payment_status = 'unpaid'")
    .first<Row>();
  return { count: n(r?.n), cents: n(r?.cents) };
}

/** End of day: what each person took and gave back, by method. Expected cash = cash in − cash out. */
export async function cashUp(db: D1Database, from: string, to: string) {
  const { results } = await db
    .prepare(
      `SELECT COALESCE(NULLIF(staff_name, ''), 'Unknown') AS name, method, kind, COUNT(*) AS n, SUM(amount_cents) AS cents
       FROM payments WHERE created_at >= ?1 AND created_at < ?2 GROUP BY name, method, kind ORDER BY name`,
    )
    .bind(from, to)
    .all<Row>();
  const people = [...new Set(results.map((r) => r.name as string))];
  return people.map((name) => {
    const sum = (method: string, kind: string) => n(results.find((r) => r.name === name && r.method === method && r.kind === kind)?.cents);
    return {
      name,
      cashIn: sum("cash", "payment"),
      cashOut: sum("cash", "refund"),
      mpesa: sum("mpesa", "payment") - sum("mpesa", "refund"),
      card: sum("card", "payment") - sum("card", "refund"),
      other: sum("other", "payment") - sum("other", "refund"),
      count: results.filter((r) => r.name === name && r.kind === "payment").reduce((s, r) => s + n(r.n), 0),
    };
  });
}

/** Percentage change, or null when there's nothing to compare with. */
export function change(now: number, before: number) {
  if (before <= 0) return null;
  return Math.round(((now - before) / before) * 100);
}
