// Orders: reading any order (online or till), placing an online order and
// moving it through picking. Taking payment at the till, refunds and till
// sales are in pos.server.ts.
//
// The browser's cart is never trusted: every price, quantity and pickup time
// is checked again here against the database.

import { randomToken } from "./crypto.server";
import { activityStmt, bool, getCartProducts, getSchedule, iso, sqlTime } from "./db.server";
import { ksh, vatIncluded } from "./money";
import { OPEN_STATUSES, orderingConfig, scheduleOf } from "./ordering";
import { normalisePhone } from "./phone";
import { asap, isValidPickupTime } from "./time";
import type { CartLineInput, Channel, Order, OrderDetail, OrderEvent, OrderLine, OrderStatus, OrderWithLines, Payment, PaymentMethod, PaymentStatus, PublicProduct } from "./types";

type Row = Record<string, unknown>;

export function toOrder(r: Row): Order {
  return {
    id: r.id as number,
    channel: r.channel as Channel,
    code: r.code as string,
    token: r.token as string,
    status: r.status as OrderStatus,
    customerName: (r.customer_name as string) ?? "",
    customerPhone: (r.customer_phone as string) ?? "",
    customerEmail: (r.customer_email as string) ?? "",
    notes: (r.notes as string) ?? "",
    scheduledFor: iso(r.scheduled_for),
    promisedAt: iso(r.promised_at),
    subtotalCents: r.subtotal_cents as number,
    discountCents: (r.discount_cents as number) ?? 0,
    discountReason: (r.discount_reason as string) ?? "",
    totalCents: r.total_cents as number,
    vatCents: (r.vat_cents as number) ?? 0,
    paidCents: (r.paid_cents as number) ?? 0,
    refundedCents: (r.refunded_cents as number) ?? 0,
    paymentStatus: r.payment_status as PaymentStatus,
    receiptNo: (r.receipt_no as number | null) ?? null,
    cashierName: (r.cashier_name as string) ?? "",
    isTest: bool(r.is_test),
    cancelReason: (r.cancel_reason as string) ?? "",
    createdAt: iso(r.created_at)!,
    pickingAt: iso(r.picking_at),
    readyAt: iso(r.ready_at),
    completedAt: iso(r.completed_at),
    cancelledAt: iso(r.cancelled_at),
    paidAt: iso(r.paid_at),
  };
}

export function toLine(r: Row): OrderLine {
  return {
    id: r.id as number,
    productId: (r.product_id as number | null) ?? null,
    sku: (r.sku as string) ?? "",
    name: r.name as string,
    unitLabel: (r.unit_label as string) ?? "",
    binLocation: (r.bin_location as string) ?? "",
    unitPriceCents: r.unit_price_cents as number,
    costCents: (r.cost_cents as number | null) ?? null,
    quantity: r.quantity as number,
    lineTotalCents: r.line_total_cents as number,
    refundedQty: (r.refunded_qty as number) ?? 0,
    picked: bool(r.picked),
  };
}

export function toPayment(r: Row): Payment {
  return {
    id: r.id as number,
    kind: r.kind as "payment" | "refund",
    method: r.method as PaymentMethod,
    amountCents: r.amount_cents as number,
    tenderedCents: (r.tendered_cents as number | null) ?? null,
    changeCents: (r.change_cents as number) ?? 0,
    reference: (r.reference as string) ?? "",
    staffName: (r.staff_name as string) ?? "",
    createdAt: iso(r.created_at)!,
  };
}

/* ───────────── Codes ───────────── */

const CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
export function orderCode(prefix: string, length = 4) {
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return `${prefix}-${[...bytes].map((b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join("")}`;
}

/* ───────────── Checking a cart ───────────── */

export type CartLineState = {
  productId: number;
  quantity: number;
  product: PublicProduct | null;
  /** Most this customer can order of it now. 0 = can't be ordered. */
  maxQuantity: number;
  issue: string | null;
};

function maxFor(p: PublicProduct) {
  if (p.stock != null && p.stock <= 0) return 0;
  return Math.max(0, Math.min(p.maxPerOrder, p.stock ?? Number.POSITIVE_INFINITY));
}

/** The cart with today's prices and stock, and what's wrong with each line. */
export async function checkCart(db: D1Database, input: CartLineInput[]): Promise<CartLineState[]> {
  const lines = Array.isArray(input) ? input.slice(0, 60) : [];
  const products = await getCartProducts(db, lines.map((l) => Number(l.productId)));
  return lines.map((l) => {
    const product = products.get(Number(l.productId)) ?? null;
    const quantity = Math.max(1, Math.floor(Number(l.quantity) || 1));
    if (!product) return { productId: Number(l.productId), quantity, product: null, maxQuantity: 0, issue: "No longer sold online. Remove it to continue." };
    const max = maxFor(product);
    let issue: string | null = null;
    if (max === 0) issue = "Out of stock. Remove it to continue.";
    else if (quantity > max) {
      issue = product.stock != null && product.stock < product.maxPerOrder ? `Only ${max} left. Lower the quantity to continue.` : `You can order up to ${max} online. Call us for more.`;
    }
    return { productId: product.id, quantity, product, maxQuantity: max, issue };
  });
}

export function cartTotals(lines: { unitCents: number; quantity: number }[], vatRateBps: number) {
  const subtotalCents = lines.reduce((sum, l) => sum + l.unitCents * l.quantity, 0);
  return { subtotalCents, totalCents: subtotalCents, vatCents: vatIncluded(subtotalCents, vatRateBps) };
}

/* ───────────── Placing an online order ───────────── */

export type PlaceOrderInput = {
  when: string; // "asap" or an ISO time
  name: string;
  phone: string;
  email: string;
  notes: string;
  lines: CartLineInput[];
  expectedTotalCents: number;
};

export type PlaceOrderResult = { ok: true; order: Order } | { ok: false; error: string; field?: string };

export async function placeOrder(db: D1Database, input: PlaceOrderInput): Promise<PlaceOrderResult> {
  const now = new Date();
  const { settings, hours, special } = await getSchedule(db);
  const ordering = orderingConfig(settings);
  const schedule = scheduleOf(settings, hours, special);
  if (!ordering.acceptingOrders) return { ok: false, error: ordering.pauseMessage };

  const name = input.name.trim().replace(/\s+/g, " ").slice(0, 80);
  const phone = normalisePhone(input.phone);
  const email = input.email.trim().toLowerCase().slice(0, 120);
  if (name.length < 2) return { ok: false, error: "Enter your name, so we know whose order it is.", field: "name" };
  if (!phone) return { ok: false, error: "Enter a Kenyan phone number, like 0712 345 678, so we can reach you.", field: "phone" };
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, error: "Check your email address, or leave it empty.", field: "email" };

  const checked = await checkCart(db, input.lines);
  if (!checked.length) return { ok: false, error: "Your order is empty. Add something from the shop first.", field: "cart" };
  const problem = checked.find((l) => l.issue);
  if (problem) return { ok: false, error: `${problem.product?.name ?? "An item"}: ${problem.issue}`, field: "cart" };
  // The same product twice (two tabs): merge, then check the total against stock.
  const merged = new Map<number, CartLineState>();
  for (const l of checked) {
    const prev = merged.get(l.productId);
    merged.set(l.productId, prev ? { ...prev, quantity: prev.quantity + l.quantity } : l);
  }
  const lines = [...merged.values()];
  const over = lines.find((l) => l.quantity > l.maxQuantity);
  if (over) return { ok: false, error: `Only ${over.maxQuantity} × ${over.product!.name} can be ordered. Lower the quantity to continue.`, field: "cart" };

  let promisedAt: number;
  let scheduledFor: number | null = null;
  if (input.when === "asap") {
    const result = asap(now, schedule, ordering.timing);
    if (!result.ok) return { ok: false, error: result.reason, field: "when" };
    promisedAt = result.readyAt;
  } else {
    const t = Date.parse(input.when);
    if (!Number.isFinite(t) || !isValidPickupTime(t, now, schedule, ordering.timing)) {
      return { ok: false, error: "That pickup time isn't available any more. Choose another.", field: "when" };
    }
    promisedAt = t;
    scheduledFor = t;
  }

  const totals = cartTotals(
    lines.map((l) => ({ unitCents: l.product!.priceCents, quantity: l.quantity })),
    ordering.vatRateBps,
  );
  if (Number.isFinite(input.expectedTotalCents) && input.expectedTotalCents !== totals.totalCents) {
    return { ok: false, error: `Prices have changed since you opened this page. Your new total is ${ksh(totals.totalCents)}. Check your order and place it again.`, field: "cart" };
  }

  // Take counted stock first. Each update only goes through while enough is
  // left, so two people checking out at once can't both get the last one.
  const wanted = new Map<number, number>();
  for (const l of lines) if (l.product!.stock != null) wanted.set(l.productId, l.quantity);
  const taken = await takeStock(db, wanted);
  if (!taken.ok) {
    const item = lines.find((l) => l.productId === taken.short)?.product?.name ?? "An item";
    return { ok: false, error: `${item} just sold out, or there are fewer left than you asked for. Check your order and try again.`, field: "cart" };
  }

  const token = randomToken(18);
  const isTest = /^test\b/i.test(name);
  const insertOrder = db.prepare(
    `INSERT INTO orders (channel, code, token, status, customer_name, customer_phone, customer_email, notes,
       scheduled_for, promised_at, subtotal_cents, total_cents, vat_cents, is_test)
     VALUES ('online', ?1, ?2, 'new', ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12) RETURNING id`,
  );
  // Lines find the order by its token, and copy the cost and shelf from the product.
  const lineStmt = db.prepare(
    `INSERT INTO order_items (order_id, product_id, sku, name, unit_label, bin_location, unit_price_cents, cost_cents, quantity, line_total_cents)
     VALUES ((SELECT id FROM orders WHERE token = ?1), ?2, ?3, ?4, ?5,
       COALESCE((SELECT bin_location FROM products WHERE id = ?2), ''), ?6, (SELECT cost_cents FROM products WHERE id = ?2), ?7, ?8)`,
  );
  const moveStmt = db.prepare(
    `INSERT INTO stock_movements (product_id, change, stock_after, reason, ref, actor)
     SELECT ?1, -?2, stock, 'online_order', (SELECT code FROM orders WHERE token = ?3), 'Website' FROM products WHERE id = ?1`,
  );
  const statements = [
    ...lines.map((l) => {
      const p = l.product!;
      return lineStmt.bind(token, p.id, p.sku, p.name, p.unitLabel, p.priceCents, l.quantity, p.priceCents * l.quantity);
    }),
    ...[...wanted].map(([id, qty]) => moveStmt.bind(id, qty, token)),
    db.prepare("INSERT INTO order_events (order_id, status, note, actor) VALUES ((SELECT id FROM orders WHERE token = ?1), 'new', 'Order placed on the website', 'Customer')").bind(token),
  ];

  let orderId: number | null = null;
  try {
    // The short code is random; on the rare clash, pick another.
    for (let attempt = 0; attempt < 5 && orderId == null; attempt++) {
      try {
        const [inserted] = await db.batch<{ id: number }>([
          insertOrder.bind(
            orderCode("LH"),
            token,
            name,
            phone,
            email,
            input.notes.trim().slice(0, 500),
            scheduledFor ? sqlTime(scheduledFor) : null,
            sqlTime(promisedAt),
            totals.subtotalCents,
            totals.totalCents,
            totals.vatCents,
            isTest ? 1 : 0,
          ),
          ...statements,
        ]);
        orderId = inserted.results[0].id;
      } catch (error) {
        if (!String(error).includes("UNIQUE")) throw error;
      }
    }
  } finally {
    if (orderId == null) await giveStock(db, [...wanted]);
  }
  if (orderId == null) return { ok: false, error: "We couldn't place your order. Please try again." };
  const order = await getOrder(db, orderId);
  return { ok: true, order: order! };
}

/* ───────────── Stock taken by online orders ───────────── */

/** Takes counted stock for an online order, all or nothing. `short` is the product there wasn't enough of. */
async function takeStock(db: D1Database, wanted: Map<number, number>): Promise<{ ok: true } | { ok: false; short: number }> {
  const entries = [...wanted];
  if (!entries.length) return { ok: true };
  const results = await db.batch(
    entries.map(([id, quantity]) =>
      db
        .prepare("UPDATE products SET stock = stock - ?2, updated_at = datetime('now') WHERE id = ?1 AND stock IS NOT NULL AND stock >= ?2 RETURNING id")
        .bind(id, quantity),
    ),
  );
  const short = entries.findIndex((_, i) => !results[i].results.length);
  if (short < 0) return { ok: true };
  await giveStock(db, entries.filter((_, i) => results[i].results.length));
  return { ok: false, short: entries[short][0] };
}

async function giveStock(db: D1Database, entries: [number, number][]) {
  if (!entries.length) return;
  await db.batch(
    entries.map(([id, quantity]) =>
      db.prepare("UPDATE products SET stock = stock + ?2, updated_at = datetime('now') WHERE id = ?1 AND stock IS NOT NULL").bind(id, quantity),
    ),
  );
}

/* ───────────── Reading orders ───────────── */

export async function getOrder(db: D1Database, id: number): Promise<OrderDetail | null> {
  const [o, items, pays] = await db.batch<Row>([
    db.prepare("SELECT * FROM orders WHERE id = ?1").bind(id),
    db.prepare("SELECT * FROM order_items WHERE order_id = ?1 ORDER BY id").bind(id),
    db.prepare("SELECT * FROM payments WHERE order_id = ?1 ORDER BY id").bind(id),
  ]);
  const row = o.results[0];
  return row ? { ...toOrder(row), lines: items.results.map(toLine), payments: pays.results.map(toPayment) } : null;
}

export async function getOrderByToken(db: D1Database, token: string) {
  if (!/^[A-Za-z0-9_-]{16,40}$/.test(token)) return null;
  const r = await db.prepare("SELECT id FROM orders WHERE token = ?1").bind(token).first<{ id: number }>();
  return r ? getOrder(db, r.id) : null;
}

export async function getOrderEvents(db: D1Database, orderId: number): Promise<OrderEvent[]> {
  const { results } = await db.prepare("SELECT * FROM order_events WHERE order_id = ?1 ORDER BY id").bind(orderId).all<Row>();
  return results.map((r) => ({
    id: r.id as number,
    status: r.status as string,
    note: (r.note as string) ?? "",
    actor: (r.actor as string) ?? "",
    createdAt: iso(r.created_at)!,
  }));
}

export async function linesFor(db: D1Database, orderIds: number[]) {
  const map = new Map<number, OrderLine[]>();
  // D1 allows 100 bound parameters per statement.
  for (let i = 0; i < orderIds.length; i += 90) {
    const chunk = orderIds.slice(i, i + 90);
    const { results } = await db
      .prepare(`SELECT * FROM order_items WHERE order_id IN (${chunk.map(() => "?").join(",")}) ORDER BY id`)
      .bind(...chunk)
      .all<Row>();
    for (const r of results) {
      const id = r.order_id as number;
      map.set(id, [...(map.get(id) ?? []), toLine(r)]);
    }
  }
  return map;
}

export async function paymentsFor(db: D1Database, orderIds: number[]) {
  const map = new Map<number, Payment[]>();
  for (let i = 0; i < orderIds.length; i += 90) {
    const chunk = orderIds.slice(i, i + 90);
    const { results } = await db
      .prepare(`SELECT * FROM payments WHERE order_id IN (${chunk.map(() => "?").join(",")}) ORDER BY id`)
      .bind(...chunk)
      .all<Row>();
    for (const r of results) {
      const id = r.order_id as number;
      map.set(id, [...(map.get(id) ?? []), toPayment(r)]);
    }
  }
  return map;
}

/** Online orders to pick and hand over, soonest first, plus those finished in the last 12 hours. */
export async function getOnlineBoard(db: D1Database): Promise<OrderWithLines[]> {
  const { results } = await db
    .prepare(
      // Two indexed lookups, so the board never reads older orders.
      `SELECT * FROM orders WHERE channel = 'online' AND status IN ('new', 'picking', 'ready')
       UNION ALL
       SELECT * FROM orders WHERE channel = 'online' AND status IN ('completed', 'cancelled') AND updated_at > datetime('now', '-12 hours')
       ORDER BY promised_at ASC LIMIT 300`,
    )
    .all<Row>();
  const orders = results.map(toOrder);
  const lines = await linesFor(db, orders.map((o) => o.id));
  return orders.map((o) => ({ ...o, lines: lines.get(o.id) ?? [] }));
}

export async function countOpenOnline(db: D1Database) {
  const { results } = await db
    .prepare("SELECT status, COUNT(*) AS n FROM orders WHERE channel = 'online' AND status IN ('new', 'picking', 'ready') GROUP BY status")
    .all<{ status: string; n: number }>();
  const get = (s: string) => results.find((r) => r.status === s)?.n ?? 0;
  return { new: get("new"), picking: get("picking"), ready: get("ready"), total: get("new") + get("picking") + get("ready") };
}

/* ───────────── Moving an online order ───────────── */

/**
 * The event is written only if the update just before it in the batch changed
 * a row. A batch runs as one transaction, so when two people tap at the same
 * moment, only the one whose change went through is recorded.
 */
function eventIfChanged(db: D1Database, orderId: number, status: string, note: string, actor: string) {
  return db
    .prepare("INSERT INTO order_events (order_id, status, note, actor) SELECT ?1, ?2, ?3, ?4 WHERE changes() > 0")
    .bind(orderId, status, note, actor);
}

export async function advanceOrder(db: D1Database, id: number, from: OrderStatus, to: "picking" | "ready", actor: string) {
  const stamp = to === "picking" ? "picking_at" : "ready_at";
  const [update] = await db.batch([
    db
      .prepare(
        `UPDATE orders SET status = ?2, ${stamp} = datetime('now'), updated_at = datetime('now')
         WHERE id = ?1 AND channel = 'online' AND status = ?3 RETURNING id`,
      )
      .bind(id, to, from),
    eventIfChanged(db, id, to, to === "picking" ? "Started picking" : "Ready for collection", actor),
  ]);
  return update.results.length ? null : "Someone else has already changed this order. The page has been refreshed.";
}

/** Ticks a line on the pick list. */
export async function setPicked(db: D1Database, orderId: number, itemId: number, picked: boolean) {
  await db.prepare("UPDATE order_items SET picked = ?3 WHERE id = ?2 AND order_id = ?1").bind(orderId, itemId, picked ? 1 : 0).run();
}

/**
 * Cancels an unpaid online order and puts its counted stock back. Every
 * statement after the first checks op_ref, so if someone else took payment or
 * cancelled at the same moment, nothing here happens twice.
 */
export async function cancelOrder(db: D1Database, id: number, reason: string, actor: string) {
  const order = await getOrder(db, id);
  if (!order || order.channel !== "online") return "That order doesn't exist.";
  if (!(OPEN_STATUSES as string[]).includes(order.status) || order.paymentStatus !== "unpaid") {
    return order.status === "cancelled" ? "This order is already cancelled." : "This order has been paid, so it can't be cancelled. Refund it instead.";
  }
  const op = randomToken(12);
  const guard = "EXISTS (SELECT 1 FROM orders WHERE id = ?1 AND op_ref = ?2)";
  const statements: D1PreparedStatement[] = [
    db
      .prepare(
        `UPDATE orders SET status = 'cancelled', cancel_reason = ?3, cancelled_at = datetime('now'), updated_at = datetime('now'), op_ref = ?2
         WHERE id = ?1 AND status IN ('new', 'picking', 'ready') AND payment_status = 'unpaid'`,
      )
      .bind(id, op, reason.slice(0, 300)),
  ];
  for (const line of order.lines) {
    if (line.productId == null) continue;
    statements.push(
      db
        .prepare(`UPDATE products SET stock = stock + ?4, updated_at = datetime('now') WHERE id = ?3 AND stock IS NOT NULL AND ${guard}`)
        .bind(id, op, line.productId, line.quantity),
      db
        .prepare(
          `INSERT INTO stock_movements (product_id, change, stock_after, reason, ref, actor)
           SELECT id, ?4, stock, 'order_cancelled', ?5, ?6 FROM products WHERE id = ?3 AND stock IS NOT NULL AND ${guard}`,
        )
        .bind(id, op, line.productId, line.quantity, order.code, actor),
    );
  }
  statements.push(
    db
      .prepare(`INSERT INTO order_events (order_id, status, note, actor) SELECT ?1, 'cancelled', ?3, ?4 WHERE ${guard}`)
      .bind(id, op, reason ? `Cancelled: ${reason}` : "Cancelled", actor),
  );
  await db.batch(statements);
  const after = await db.prepare("SELECT op_ref FROM orders WHERE id = ?1").bind(id).first<{ op_ref: string }>();
  return after?.op_ref === op ? null : "Someone else changed this order at the same moment. Check it and try again.";
}

/* ───────────── Test orders ───────────── */

/** Deletes demo and "Test …" orders. Open online test orders give their stock back first. */
export async function deleteTestOrders(db: D1Database, actor: string) {
  const { results } = await db
    .prepare("SELECT id FROM orders WHERE is_test = 1 AND channel = 'online' AND status IN ('new', 'picking', 'ready') AND payment_status = 'unpaid'")
    .all<{ id: number }>();
  for (const r of results) await cancelOrder(db, r.id, "Test order deleted", actor);
  const count = await db.prepare("SELECT COUNT(*) AS n FROM orders WHERE is_test = 1").first<{ n: number }>();
  await db.batch([db.prepare("DELETE FROM orders WHERE is_test = 1"), activityStmt(db, actor, "Deleted test orders", `${count?.n ?? 0} removed`)]);
  return count?.n ?? 0;
}

export async function countTestOrders(db: D1Database) {
  const r = await db.prepare("SELECT COUNT(*) AS n FROM orders WHERE is_test = 1").first<{ n: number }>();
  return r?.n ?? 0;
}
