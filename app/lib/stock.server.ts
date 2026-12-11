// Stock: receiving deliveries, counting shelves, writing off damaged goods,
// and the history of every change. Sales and online orders change stock in
// pos.server.ts and orders.server.ts, and record their own movements.

import { activityStmt, iso } from "./db.server";

type Row = Record<string, unknown>;

export type AdjustKind = "received" | "count" | "damaged";

export const ADJUST_INFO: Record<AdjustKind, { label: string; verb: string; done: string }> = {
  received: { label: "Receive stock", verb: "Add", done: "Received" },
  count: { label: "Count", verb: "Save count", done: "Counted" },
  damaged: { label: "Write off", verb: "Write off", done: "Written off" },
};


export async function adjustStock(
  db: D1Database,
  productId: number,
  kind: AdjustKind,
  quantity: number,
  note: string,
  actor: string,
): Promise<{ ok: true; message: string } | { ok: false; error: string }> {
  if (!Number.isInteger(quantity) || quantity < 0 || quantity > 1_000_000) return { ok: false, error: "Enter a whole number." };
  if (kind !== "count" && quantity === 0) return { ok: false, error: "Enter how many, from 1." };
  const product = await db.prepare("SELECT id, name, stock FROM products WHERE id = ?1").bind(productId).first<{ id: number; name: string; stock: number | null }>();
  if (!product) return { ok: false, error: "That product doesn't exist." };
  if (kind === "damaged" && product.stock == null) return { ok: false, error: "This product's stock isn't counted. Count it first." };
  note = note.trim().slice(0, 200);

  let update: D1PreparedStatement;
  let change: number;
  if (kind === "count") {
    change = quantity - (product.stock ?? 0);
    // Only if nobody sold one since the page loaded; otherwise ask to count again.
    update = db
      .prepare("UPDATE products SET stock = ?2, updated_at = datetime('now') WHERE id = ?1 AND stock IS ?3 RETURNING stock")
      .bind(productId, quantity, product.stock);
  } else {
    change = kind === "received" ? quantity : -quantity;
    update = db
      .prepare("UPDATE products SET stock = COALESCE(stock, 0) + ?2, updated_at = datetime('now') WHERE id = ?1 RETURNING stock")
      .bind(productId, change);
  }
  const [result] = await db.batch<{ stock: number }>([
    update,
    db
      .prepare(
        `INSERT INTO stock_movements (product_id, change, stock_after, reason, note, actor)
         SELECT ?1, ?2, stock, ?3, ?4, ?5 FROM products WHERE id = ?1 AND changes() > 0`,
      )
      .bind(productId, change, kind, note, actor),
    // Logged only if the movement above was written (changes() is that insert's).
    db
      .prepare("INSERT INTO activity_log (actor, action, detail) SELECT ?1, ?2, ?3 WHERE changes() > 0")
      .bind(actor, `${ADJUST_INFO[kind].done} stock`, `${product.name}: ${change >= 0 ? "+" : ""}${change}${note ? ` (${note})` : ""}`),
  ]);
  if (!result.results.length) return { ok: false, error: "The stock changed while you were counting (a sale or an order). Count it again." };
  const now = result.results[0].stock;
  const message =
    kind === "received" ? `Added ${quantity} to ${product.name}. ${now} in stock.` : kind === "count" ? `${product.name}: ${now} in stock.` : `Wrote off ${quantity} × ${product.name}. ${now} left.`;
  return { ok: true, message };
}

/** Stops counting a product's stock (it's then always shown as available). */
export async function stopCounting(db: D1Database, productId: number, actor: string) {
  await db.batch([
    db.prepare("UPDATE products SET stock = NULL, updated_at = datetime('now') WHERE id = ?1").bind(productId),
    activityStmt(db, actor, "Stopped counting stock", `Product #${productId}`),
  ]);
}

export type Movement = {
  id: number;
  productId: number;
  productName: string;
  sku: string;
  change: number;
  stockAfter: number | null;
  reason: string;
  ref: string;
  note: string;
  actor: string;
  createdAt: string;
};

export async function getMovements(db: D1Database, opts: { productId?: number; limit?: number; reason?: string } = {}): Promise<Movement[]> {
  const where: string[] = [];
  const binds: unknown[] = [];
  if (opts.productId) {
    binds.push(opts.productId);
    where.push(`m.product_id = ?${binds.length}`);
  }
  if (opts.reason === "manual") where.push("m.reason IN ('received', 'count', 'damaged')");
  else if (opts.reason === "sales") where.push("m.reason IN ('sale', 'online_order', 'order_cancelled', 'refund')");
  binds.push(Math.min(opts.limit ?? 100, 500));
  const { results } = await db
    .prepare(
      `SELECT m.*, p.name AS product_name, p.sku FROM stock_movements m JOIN products p ON p.id = m.product_id
       ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY m.id DESC LIMIT ?${binds.length}`,
    )
    .bind(...binds)
    .all<Row>();
  return results.map((r) => ({
    id: r.id as number,
    productId: r.product_id as number,
    productName: r.product_name as string,
    sku: r.sku as string,
    change: r.change as number,
    stockAfter: (r.stock_after as number | null) ?? null,
    reason: r.reason as string,
    ref: (r.ref as string) ?? "",
    note: (r.note as string) ?? "",
    actor: (r.actor as string) ?? "",
    createdAt: iso(r.created_at)!,
  }));
}

/** Counted products at or under their alert level, emptiest first. */
export async function getLowStock(db: D1Database, limit = 50) {
  const { results } = await db
    .prepare(
      `SELECT p.id, p.sku, p.name, p.stock, p.low_stock_at, p.unit_label, p.bin_location, c.name AS category_name
       FROM products p JOIN categories c ON c.id = p.category_id
       WHERE p.is_active = 1 AND p.stock IS NOT NULL AND p.stock <= p.low_stock_at
       ORDER BY (p.stock > 0), p.stock - p.low_stock_at, p.name LIMIT ?1`,
    )
    .bind(limit)
    .all<Row>();
  return results.map((r) => ({
    id: r.id as number,
    sku: r.sku as string,
    name: r.name as string,
    stock: r.stock as number,
    lowStockAt: r.low_stock_at as number,
    unitLabel: r.unit_label as string,
    binLocation: (r.bin_location as string) ?? "",
    categoryName: r.category_name as string,
  }));
}

export type LowStockItem = Awaited<ReturnType<typeof getLowStock>>[number];

/** What the counted stock on the shelves is worth, at cost and at selling price. */
export async function stockValue(db: D1Database) {
  const r = await db
    .prepare(
      `SELECT COALESCE(SUM(MAX(stock, 0) * cost_cents), 0) AS at_cost,
              COALESCE(SUM(MAX(stock, 0) * price_cents), 0) AS at_price,
              SUM(CASE WHEN stock IS NOT NULL AND stock > 0 AND cost_cents IS NULL THEN 1 ELSE 0 END) AS no_cost,
              SUM(CASE WHEN stock IS NOT NULL AND stock <= 0 THEN 1 ELSE 0 END) AS out_count,
              SUM(CASE WHEN stock IS NOT NULL AND stock > 0 AND stock <= low_stock_at THEN 1 ELSE 0 END) AS low_count
       FROM products WHERE is_active = 1`,
    )
    .first<Row>();
  return {
    atCostCents: (r?.at_cost as number) ?? 0,
    atPriceCents: (r?.at_price as number) ?? 0,
    missingCost: (r?.no_cost as number) ?? 0,
    outCount: (r?.out_count as number) ?? 0,
    lowCount: (r?.low_count as number) ?? 0,
  };
}
