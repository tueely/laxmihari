// The till (POS): selling over the counter, taking payment for online orders,
// refunds and the receipts list. It writes to the same tables as the website,
// so a sale here lowers the stock the website shows at once.
//
// Guarded changes: collecting and refunding are several statements in one
// batch (one transaction). The first statement claims the order by writing a
// random op_ref, and only when the order is still in the state the cashier
// saw. Every later statement checks that op_ref, so if two tills act at the
// same moment, only one change happens and nothing is counted twice.

import { approveWithPin } from "./auth.server";
import { randomToken } from "./crypto.server";
import { activityStmt, getSettings, iso } from "./db.server";
import { amount, discountCents, ksh, METHOD_LABEL, receiptLabel, vatIncluded } from "./money";
import { num, OPEN_STATUSES } from "./ordering";
import { getOrder, linesFor, orderCode, paymentsFor, toOrder } from "./orders.server";
import { normalisePhone } from "./phone";
import { actorLabel, can, type StaffUser } from "./roles";
import { PAYMENT_METHODS, type OrderWithLines, type Payment, type PaymentMethod } from "./types";

type Row = Record<string, unknown>;

export type TillPayment = { method: PaymentMethod; amountCents: number; tenderedCents?: number | null; reference?: string };

export type SaleResult =
  | { ok: true; orderId: number; token: string; receiptNo: number; changeCents: number; totalCents: number; duplicate?: boolean }
  | { ok: false; error: string; needsApproval?: boolean };

const REF_RE = /^[A-Za-z0-9_-]{8,64}$/;
const NEXT_RECEIPT = "(SELECT COALESCE(MAX(receipt_no), 0) + 1 FROM orders)";

/* ───────────── Payments ───────────── */

type CheckedPayment = { method: PaymentMethod; amountCents: number; tenderedCents: number | null; changeCents: number; reference: string };

/** Payments must add up to the total exactly; cash can be more, with change. */
function checkPayments(totalCents: number, input: unknown): { ok: true; payments: CheckedPayment[]; changeCents: number } | { ok: false; error: string } {
  const list = Array.isArray(input) ? (input as TillPayment[]).slice(0, 6) : [];
  if (totalCents === 0) return { ok: true, payments: [], changeCents: 0 };
  if (!list.length) return { ok: false, error: "Add how the customer paid." };
  const payments: CheckedPayment[] = [];
  for (const p of list) {
    if (!PAYMENT_METHODS.includes(p.method)) return { ok: false, error: "Choose cash, M-Pesa or card." };
    const amt = Math.round(Number(p.amountCents));
    if (!Number.isInteger(amt) || amt <= 0) return { ok: false, error: "Each payment needs an amount above zero." };
    let tendered: number | null = null;
    let change = 0;
    if (p.method === "cash" && p.tenderedCents != null) {
      tendered = Math.round(Number(p.tenderedCents));
      if (!Number.isInteger(tendered) || tendered < amt) return { ok: false, error: "Cash received is less than the amount." };
      change = tendered - amt;
    }
    let reference = String(p.reference ?? "").trim().toUpperCase().slice(0, 40);
    if (p.method === "mpesa" && reference && !/^[A-Z0-9]{8,12}$/.test(reference)) {
      return { ok: false, error: "An M-Pesa code is 10 letters and numbers, like SLK4H7XYZ1. Leave it empty if you don't have it." };
    }
    if (p.method !== "mpesa") reference = String(p.reference ?? "").trim().slice(0, 40);
    payments.push({ method: p.method, amountCents: amt, tenderedCents: tendered, changeCents: change, reference });
  }
  const paid = payments.reduce((s, p) => s + p.amountCents, 0);
  if (paid !== totalCents) {
    return { ok: false, error: paid < totalCents ? `${ksh(totalCents - paid)} is still to pay.` : `The payments come to ${ksh(paid - totalCents)} more than the total.` };
  }
  return { ok: true, payments, changeCents: payments.reduce((s, p) => s + p.changeCents, 0) };
}

/** Payment rows for an order found through a WHERE clause (and its binds) on `orders`. */
function paymentStatements(db: D1Database, payments: CheckedPayment[], user: StaffUser, where: string, binds: unknown[]) {
  return payments.map((p) =>
    db
      .prepare(
        `INSERT INTO payments (order_id, kind, method, amount_cents, tendered_cents, change_cents, reference, staff_id, staff_name)
         SELECT id, 'payment', ?${binds.length + 1}, ?${binds.length + 2}, ?${binds.length + 3}, ?${binds.length + 4}, ?${binds.length + 5}, ?${binds.length + 6}, ?${binds.length + 7}
         FROM orders WHERE ${where}`,
      )
      .bind(...binds, p.method, p.amountCents, p.tenderedCents, p.changeCents, p.reference, user.id, user.name),
  );
}

/* ───────────── A sale over the counter ───────────── */

export type SaleInput = {
  clientRef: string;
  lines: { productId: number; quantity: number }[];
  discount: { type: "amount" | "percent"; value: number; reason?: string } | null;
  customerName?: string;
  customerPhone?: string;
  payments: TillPayment[];
  approvalPin?: string;
};

async function existingByRef(db: D1Database, clientRef: string) {
  return db.prepare("SELECT id, token, receipt_no, total_cents FROM orders WHERE client_ref = ?1").bind(clientRef).first<Row>();
}

export async function recordSale(env: Env, request: Request, user: StaffUser, input: SaleInput): Promise<SaleResult> {
  const db = env.DB;
  if (!REF_RE.test(String(input.clientRef))) return { ok: false, error: "The till sent an incomplete sale. Refresh the page and try again." };
  const done = await existingByRef(db, input.clientRef);
  if (done) return { ok: true, orderId: done.id as number, token: done.token as string, receiptNo: done.receipt_no as number, changeCents: 0, totalCents: done.total_cents as number, duplicate: true };

  // Merge repeated products and check quantities.
  const wanted = new Map<number, number>();
  for (const l of Array.isArray(input.lines) ? input.lines.slice(0, 200) : []) {
    const id = Number(l.productId);
    const qty = Math.floor(Number(l.quantity));
    if (!Number.isInteger(id) || id <= 0 || !Number.isInteger(qty) || qty < 1 || qty > 100_000) {
      return { ok: false, error: "Check the quantities: each must be a whole number from 1." };
    }
    wanted.set(id, (wanted.get(id) ?? 0) + qty);
  }
  if (!wanted.size) return { ok: false, error: "The sale is empty. Add something first." };
  const ids = [...wanted.keys()];
  const { results: rows } = await db
    .prepare(`SELECT * FROM products WHERE is_active = 1 AND id IN (${ids.map((_, i) => `?${i + 1}`).join(",")})`)
    .bind(...ids)
    .all<Row>();
  const byId = new Map(rows.map((r) => [r.id as number, r]));
  const missing = ids.find((id) => !byId.has(id));
  if (missing) return { ok: false, error: "Something in this sale has been removed from the catalogue. Refresh the till and add it again." };

  const settings = await getSettings(db);
  const rate = Math.max(0, num(settings.vat_rate_bps, 1600));
  const subtotal = ids.reduce((s, id) => s + (byId.get(id)!.price_cents as number) * wanted.get(id)!, 0);
  const discount = discountCents(subtotal, input.discount);
  let approver: StaffUser | null = null;
  if (discount > 0 && !can(user, "discounts")) {
    if (!input.approvalPin) return { ok: false, error: "A manager's PIN is needed to give a discount.", needsApproval: true };
    const approval = await approveWithPin(env, request, String(input.approvalPin), "discounts");
    if (!approval.ok) return { ok: false, error: approval.error, needsApproval: true };
    approver = approval.user;
  }
  const total = subtotal - discount;
  const checked = checkPayments(total, input.payments);
  if (!checked.ok) return checked;

  const customerName = String(input.customerName ?? "").trim().slice(0, 80);
  const phoneRaw = String(input.customerPhone ?? "").trim();
  const customerPhone = phoneRaw ? normalisePhone(phoneRaw) : "";
  if (phoneRaw && !customerPhone) return { ok: false, error: "Check the customer's phone number, or leave it empty." };

  const ref = input.clientRef;
  const token = randomToken(18);
  const actor = actorLabel(user);
  const discountReason = String(input.discount?.reason ?? "").trim().slice(0, 120);
  const byRef = "(SELECT id FROM orders WHERE client_ref = ?1)";
  const statements: D1PreparedStatement[] = [];

  for (const id of ids) {
    const p = byId.get(id)!;
    const qty = wanted.get(id)!;
    statements.push(
      db
        .prepare(
          `INSERT INTO order_items (order_id, product_id, sku, name, unit_label, bin_location, unit_price_cents, cost_cents, quantity, line_total_cents, picked)
           VALUES (${byRef}, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, 1)`,
        )
        .bind(ref, id, p.sku, p.name, p.unit_label, p.bin_location ?? "", p.price_cents, p.cost_cents ?? null, qty, (p.price_cents as number) * qty),
    );
    if (p.stock != null) {
      // Sold over the counter: the goods are in the customer's hand, so the
      // sale stands even if the count says there were none left.
      statements.push(
        db.prepare("UPDATE products SET stock = stock - ?2, updated_at = datetime('now') WHERE id = ?1 AND stock IS NOT NULL").bind(id, qty),
        db
          .prepare(
            `INSERT INTO stock_movements (product_id, change, stock_after, reason, ref, actor)
             SELECT ?1, -?2, stock, 'sale', (SELECT 'Receipt ' || printf('%06d', receipt_no) FROM orders WHERE client_ref = ?3), ?4
             FROM products WHERE id = ?1`,
          )
          .bind(id, qty, ref, actor),
      );
    }
  }
  statements.push(...paymentStatements(db, checked.payments, user, "client_ref = ?1", [ref]));
  statements.push(
    db
      .prepare(`INSERT INTO order_events (order_id, status, note, actor) VALUES (${byRef}, 'completed', ?2, ?3)`)
      .bind(ref, discount ? `Sold at the till, ${ksh(discount)} discount` : "Sold at the till", actor),
  );
  if (approver) {
    statements.push(activityStmt(db, actorLabel(approver), "Approved a discount at the till", `${ksh(discount)} off ${ksh(subtotal)} for ${user.name}`));
  } else if (discount) {
    statements.push(activityStmt(db, actor, "Gave a discount at the till", `${ksh(discount)} off ${ksh(subtotal)}${discountReason ? `: ${discountReason}` : ""}`));
  }

  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const [inserted] = await db.batch<Row>([
        db
          .prepare(
            `INSERT INTO orders (channel, code, token, client_ref, status, customer_name, customer_phone, subtotal_cents, discount_cents, discount_reason,
               total_cents, vat_cents, paid_cents, payment_status, receipt_no, cashier_id, cashier_name, is_test, completed_at, paid_at)
             VALUES ('pos', ?2, ?3, ?1, 'completed', ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?9, 'paid', ${NEXT_RECEIPT}, ?11, ?12, ?13, datetime('now'), datetime('now'))
             RETURNING id, receipt_no`,
          )
          .bind(ref, orderCode("S", 6), token, customerName, customerPhone ?? "", subtotal, discount, discountReason, total, vatIncluded(total, rate), user.id, user.name, /^test\b/i.test(customerName) ? 1 : 0),
        ...statements,
      ]);
      const row = inserted.results[0];
      return { ok: true, orderId: row.id as number, token, receiptNo: row.receipt_no as number, changeCents: checked.changeCents, totalCents: total };
    } catch (error) {
      if (!String(error).includes("UNIQUE")) throw error;
      const dup = await existingByRef(db, ref);
      if (dup) return { ok: true, orderId: dup.id as number, token: dup.token as string, receiptNo: dup.receipt_no as number, changeCents: 0, totalCents: dup.total_cents as number, duplicate: true };
      // Otherwise the random code clashed (or two tills took the same receipt number): try again.
    }
  }
  return { ok: false, error: "The sale couldn't be saved. Check the connection and try again." };
}

/* ───────────── Taking payment for an online order ───────────── */

export async function collectOrder(env: Env, user: StaffUser, input: { clientRef: string; orderId: number; payments: TillPayment[] }): Promise<SaleResult> {
  const db = env.DB;
  if (!REF_RE.test(String(input.clientRef))) return { ok: false, error: "The till sent an incomplete payment. Refresh the page and try again." };
  const order = await getOrder(db, Number(input.orderId));
  if (!order || order.channel !== "online") return { ok: false, error: "That order doesn't exist." };
  const mine = await existingByRef(db, input.clientRef);
  if (mine && mine.id === order.id) {
    return { ok: true, orderId: order.id, token: order.token, receiptNo: order.receiptNo!, changeCents: 0, totalCents: order.totalCents, duplicate: true };
  }
  if (order.status === "cancelled") return { ok: false, error: `Order ${order.code} was cancelled. Ring the items up as a new sale instead.` };
  if (order.paymentStatus !== "unpaid") return { ok: false, error: `Order ${order.code} has already been paid (receipt ${receiptLabel(order.receiptNo)}).` };

  const checked = checkPayments(order.totalCents, input.payments);
  if (!checked.ok) return checked;

  const op = randomToken(12);
  const actor = actorLabel(user);
  const guard = "id = ?1 AND op_ref = ?2";
  await db.batch([
    db
      .prepare(
        `UPDATE orders SET status = 'completed', payment_status = 'paid', paid_cents = total_cents, receipt_no = ${NEXT_RECEIPT},
           cashier_id = ?3, cashier_name = ?4, completed_at = datetime('now'), paid_at = datetime('now'), updated_at = datetime('now'),
           op_ref = ?2, client_ref = ?5
         WHERE id = ?1 AND channel = 'online' AND status IN ('new', 'picking', 'ready') AND payment_status = 'unpaid'`,
      )
      .bind(order.id, op, user.id, user.name, input.clientRef),
    ...paymentStatements(db, checked.payments, user, guard, [order.id, op]),
    db.prepare(`UPDATE order_items SET picked = 1 WHERE order_id = ?1 AND EXISTS (SELECT 1 FROM orders WHERE ${guard})`).bind(order.id, op),
    db
      .prepare(`INSERT INTO order_events (order_id, status, note, actor) SELECT ?1, 'completed', ?3, ?4 WHERE EXISTS (SELECT 1 FROM orders WHERE ${guard})`)
      .bind(order.id, op, `Collected and paid: ${checked.payments.map((p) => METHOD_LABEL[p.method]).join(" and ")}`, actor),
  ]);
  const after = await db.prepare("SELECT op_ref, receipt_no FROM orders WHERE id = ?1").bind(order.id).first<{ op_ref: string; receipt_no: number }>();
  if (after?.op_ref !== op) return { ok: false, error: `Order ${order.code} was just paid or cancelled on another till. Check it before taking money.` };
  return { ok: true, orderId: order.id, token: order.token, receiptNo: after.receipt_no, changeCents: checked.changeCents, totalCents: order.totalCents };
}

/* ───────────── Refunds ───────────── */

export type RefundInput = {
  orderId: number;
  /** Quantities to refund per order line, or "all" for everything not yet refunded. */
  lines: { itemId: number; quantity: number }[] | "all";
  method: PaymentMethod;
  reference: string;
  restock: boolean;
  reason: string;
  approvalPin?: string;
};

export async function refundSale(env: Env, request: Request, user: StaffUser, input: RefundInput) {
  const db = env.DB;
  let approver: StaffUser | null = null;
  if (!can(user, "refunds")) {
    if (!input.approvalPin) return { ok: false as const, error: "A manager's PIN is needed to give a refund.", needsApproval: true };
    const approval = await approveWithPin(env, request, String(input.approvalPin), "refunds");
    if (!approval.ok) return { ok: false as const, error: approval.error, needsApproval: true };
    approver = approval.user;
  }
  if (!PAYMENT_METHODS.includes(input.method)) return { ok: false as const, error: "Choose how the money goes back: cash, M-Pesa or card." };
  const order = await getOrder(db, Number(input.orderId));
  if (!order || order.receiptNo == null) return { ok: false as const, error: "Only paid sales can be refunded." };
  const left = order.totalCents - order.refundedCents;
  if (left <= 0) return { ok: false as const, error: "This sale has already been refunded in full." };

  const picks: { line: (typeof order.lines)[number]; qty: number }[] = [];
  if (input.lines === "all") {
    for (const line of order.lines) if (line.quantity > line.refundedQty) picks.push({ line, qty: line.quantity - line.refundedQty });
  } else {
    for (const want of input.lines ?? []) {
      const line = order.lines.find((l) => l.id === Number(want.itemId));
      const qty = Math.floor(Number(want.quantity));
      if (!line || !Number.isInteger(qty) || qty <= 0) continue;
      if (qty > line.quantity - line.refundedQty) return { ok: false as const, error: `Only ${line.quantity - line.refundedQty} × ${line.name} can still be refunded.` };
      picks.push({ line, qty });
    }
  }
  if (!picks.length) return { ok: false as const, error: "Choose what's being returned." };

  // A discount on the sale is shared across its lines, so each refunded item
  // gives back what was actually paid for it.
  const everything = order.lines.every((l) => {
    const p = picks.find((x) => x.line.id === l.id);
    return l.quantity - l.refundedQty === (p?.qty ?? 0);
  });
  const raw = picks.reduce((s, p) => s + p.line.unitPriceCents * p.qty, 0);
  const share = order.subtotalCents > 0 ? order.totalCents / order.subtotalCents : 1;
  const refund = everything ? left : Math.min(left, Math.round(raw * share));
  if (refund <= 0) return { ok: false as const, error: "There's nothing left to refund on those items." };

  const op = randomToken(12);
  const actor = actorLabel(user);
  const guard = "EXISTS (SELECT 1 FROM orders WHERE id = ?1 AND op_ref = ?2)";
  const reason = input.reason.trim().slice(0, 200);
  const reference = input.reference.trim().slice(0, 40);
  const label = `Receipt ${receiptLabel(order.receiptNo)}`;
  const statements: D1PreparedStatement[] = [
    db
      .prepare(
        `UPDATE orders SET refunded_cents = refunded_cents + ?3,
           payment_status = CASE WHEN refunded_cents + ?3 >= total_cents THEN 'refunded' ELSE 'partially_refunded' END,
           updated_at = datetime('now'), op_ref = ?2
         WHERE id = ?1 AND refunded_cents = ?4`,
      )
      .bind(order.id, op, refund, order.refundedCents),
  ];
  for (const { line, qty } of picks) {
    statements.push(
      db.prepare(`UPDATE order_items SET refunded_qty = refunded_qty + ?4 WHERE id = ?3 AND order_id = ?1 AND ${guard}`).bind(order.id, op, line.id, qty),
    );
    if (input.restock && line.productId != null) {
      statements.push(
        db.prepare(`UPDATE products SET stock = stock + ?4, updated_at = datetime('now') WHERE id = ?3 AND stock IS NOT NULL AND ${guard}`).bind(order.id, op, line.productId, qty),
        db
          .prepare(
            `INSERT INTO stock_movements (product_id, change, stock_after, reason, ref, note, actor)
             SELECT id, ?4, stock, 'refund', ?5, ?6, ?7 FROM products WHERE id = ?3 AND stock IS NOT NULL AND ${guard}`,
          )
          .bind(order.id, op, line.productId, qty, label, reason, actor),
      );
    }
  }
  statements.push(
    db
      .prepare(
        `INSERT INTO payments (order_id, kind, method, amount_cents, reference, staff_id, staff_name)
         SELECT ?1, 'refund', ?3, ?4, ?5, ?6, ?7 WHERE ${guard}`,
      )
      .bind(order.id, op, input.method, refund, reference, user.id, user.name),
    db
      .prepare(`INSERT INTO order_events (order_id, status, note, actor) SELECT ?1, 'refund', ?3, ?4 WHERE ${guard}`)
      .bind(order.id, op, `Refunded ${ksh(refund)} by ${METHOD_LABEL[input.method]}${reason ? `: ${reason}` : ""}${input.restock ? " (items back in stock)" : ""}`, actor),
    db
      .prepare(`INSERT INTO activity_log (actor, action, detail) SELECT ?3, ?4, ?5 WHERE ${guard}`)
      .bind(order.id, op, approver ? actorLabel(approver) : actor, approver ? `Approved a refund for ${user.name}` : "Gave a refund", `${ksh(refund)} on ${label}${reason ? `: ${reason}` : ""}`),
  );
  await db.batch(statements);
  const after = await db.prepare("SELECT op_ref FROM orders WHERE id = ?1").bind(order.id).first<{ op_ref: string }>();
  if (after?.op_ref !== op) return { ok: false as const, error: "Someone refunded this sale at the same moment. Check it before giving money back." };
  return { ok: true as const, message: `Refunded ${ksh(refund)}`, amountCents: refund };
}

/* ───────────── Receipts and sales lists ───────────── */

export type SalesFilter = {
  from?: string; // UTC "YYYY-MM-DD HH:MM:SS", inclusive
  to?: string; // exclusive
  channel?: string;
  method?: string;
  cashier?: string;
  refunds?: boolean;
  q?: string;
  limit?: number;
};

export type SaleSummary = OrderWithLines & { payments: Payment[] };

/** Paid sales (till and collected online orders), newest first. */
export async function listSales(db: D1Database, f: SalesFilter): Promise<SaleSummary[]> {
  const where = ["receipt_no IS NOT NULL"];
  const binds: unknown[] = [];
  const add = (sql: string, ...values: unknown[]) => {
    let out = sql;
    for (const v of values) {
      binds.push(v);
      // The next bare "?" (not one already numbered, like "?3").
      out = out.replace(/\?(?!\d)/, `?${binds.length}`);
    }
    where.push(out);
  };
  if (f.from) add("paid_at >= ?", f.from);
  if (f.to) add("paid_at < ?", f.to);
  if (f.channel === "online" || f.channel === "pos") add("channel = ?", f.channel);
  if (f.cashier) add("cashier_name = ?", f.cashier);
  if (f.method && (PAYMENT_METHODS as readonly string[]).includes(f.method)) {
    add("EXISTS (SELECT 1 FROM payments WHERE payments.order_id = orders.id AND payments.kind = 'payment' AND payments.method = ?)", f.method);
  }
  if (f.refunds) where.push("refunded_cents > 0");
  const q = (f.q ?? "").trim().replace(/[%_]/g, "");
  if (q) {
    // A receipt number, an order code, a name, or a phone number typed any way.
    const digits = q.replace(/\D/g, "");
    const receipt = /^\d{1,9}$/.test(q) ? Number(q) : -1;
    const phone = digits.length >= 6 ? `%${digits.slice(-9)}%` : "-";
    add("(receipt_no = ? OR code LIKE ? OR customer_name LIKE ? OR REPLACE(customer_phone, ' ', '') LIKE ?)", receipt, `%${q}%`, `%${q}%`, phone);
  }
  binds.push(Math.min(f.limit ?? 200, 1000));
  const { results } = await db
    .prepare(`SELECT * FROM orders WHERE ${where.join(" AND ")} ORDER BY paid_at DESC, id DESC LIMIT ?${binds.length}`)
    .bind(...binds)
    .all<Row>();
  const orders = results.map(toOrder);
  const ids = orders.map((o) => o.id);
  const [lines, pays] = await Promise.all([linesFor(db, ids), paymentsFor(db, ids)]);
  return orders.map((o) => ({ ...o, lines: lines.get(o.id) ?? [], payments: pays.get(o.id) ?? [] }));
}

/** Online orders the till can take payment for, soonest first. */
export async function getCollectable(db: D1Database): Promise<OrderWithLines[]> {
  const { results } = await db
    .prepare(
      `SELECT * FROM orders WHERE channel = 'online' AND status IN (${OPEN_STATUSES.map((s) => `'${s}'`).join(",")}) AND payment_status = 'unpaid'
       ORDER BY CASE status WHEN 'ready' THEN 0 WHEN 'picking' THEN 1 ELSE 2 END, promised_at ASC LIMIT 100`,
    )
    .all<Row>();
  const orders = results.map(toOrder);
  const lines = await linesFor(db, orders.map((o) => o.id));
  return orders.map((o) => ({ ...o, lines: lines.get(o.id) ?? [] }));
}

/** Names of everyone who has rung up a sale, for filters. */
export async function cashierNames(db: D1Database) {
  const { results } = await db
    .prepare("SELECT DISTINCT cashier_name FROM orders WHERE cashier_name != '' AND paid_at > datetime('now', '-120 days') ORDER BY cashier_name")
    .all<{ cashier_name: string }>();
  return results.map((r) => r.cashier_name);
}

/** The lines printed on a receipt for each payment: "M-Pesa SLK4H7XYZ1  1,000.00". */
export function paymentLines(payments: Payment[]) {
  return payments.map((p) => ({
    label: `${p.kind === "refund" ? "Refund, " : ""}${METHOD_LABEL[p.method]}${p.reference ? ` ${p.reference}` : ""}`,
    amount: p.kind === "refund" ? `−${amount(p.amountCents)}` : amount(p.amountCents),
    tendered: p.tenderedCents != null && p.changeCents > 0 ? amount(p.tenderedCents) : null,
    change: p.changeCents > 0 ? amount(p.changeCents) : null,
    at: iso(p.createdAt) ?? p.createdAt,
  }));
}
