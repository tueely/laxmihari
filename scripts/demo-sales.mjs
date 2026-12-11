// Writes seed/demo-sales.sql: about a month of made-up sales so the reports,
// dashboards and receipts have something to show in a demo.
//
//   npm run db:demo:generate && npm run db:demo:local     (or db:demo:remote)
//
// Generate it right before loading: the dates count back from now. Every
// order is marked as a test (is_test = 1), so Shop settings → Test sales
// deletes the lot in one go. Completed sales don't change stock; the few open
// online orders take stock like real ones, so deleting them gives it back.

import { randomBytes } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { holidays, products } from "./seed.mjs";

const DAYS = 30;
const OFFSET_MIN = 180; // Nairobi is UTC+3 all year
const VAT_BPS = 1600;
const OPEN = { 1: [450, 1080], 2: [450, 1080], 3: [450, 1080], 4: [450, 1080], 5: [450, 1080], 6: [450, 960] }; // local minutes; Sunday closed

// Seeded, so the same day always gets the same story; tokens stay truly random.
let seed = 20261211;
const rand = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const between = (a, b) => a + Math.floor(rand() * (b - a + 1));
const pick = (list) => list[Math.floor(rand() * list.length)];
const weighted = (pairs) => {
  const total = pairs.reduce((s, [, w]) => s + w, 0);
  let r = rand() * total;
  for (const [v, w] of pairs) if ((r -= w) < 0) return v;
  return pairs[pairs.length - 1][0];
};
const q = (v) => (v == null ? "NULL" : typeof v === "number" ? String(v) : `'${String(v).replace(/'/g, "''")}'`);
const token = () => randomBytes(18).toString("base64url");
const ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
const codes = new Set();
const code = (prefix, n) => {
  for (;;) {
    const c = `${prefix}-${Array.from({ length: n }, () => pick(ALPHABET)).join("")}`;
    if (!codes.has(c)) return codes.add(c), c;
  }
};

/** Local date and minutes past midnight to a UTC SQL time. */
const sqlTime = (date, minutes) => {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d, 0, minutes - OFFSET_MIN, between(0, 59))).toISOString().slice(0, 19).replace("T", " ");
};
const addDays = (date, n) => {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};

const now = new Date();
const localNow = new Date(now.getTime() + OFFSET_MIN * 60_000);
const today = localNow.toISOString().slice(0, 10);
const nowMinutes = localNow.getUTCHours() * 60 + localNow.getUTCMinutes();
const closedDates = new Set(holidays.map(([d]) => d));

// What sells: cheap everyday items far more often than inverters and panels.
const catalogue = products.map(([cat, sku, name, , , unit, price]) => ({ cat, sku, name, unit, priceCents: price * 100, costCents: Math.round(price * 0.75) * 100 }));
const sellWeights = catalogue.map((p) => [p, p.unit === "per metre" ? 5 : Math.max(0.4, 14 / Math.sqrt(p.priceCents / 100))]);
const quantityFor = (p) => {
  if (p.unit === "per metre") return between(1, 12) * 5;
  const price = p.priceCents / 100;
  if (price < 500) return weighted([[1, 3], [2, 3], [4, 2], [6, 1], [10, 1]]);
  if (price < 3000) return weighted([[1, 6], [2, 3], [3, 1]]);
  return weighted([[1, 9], [2, 1]]);
};

const CUSTOMERS = [
  ["Hassan Mwinyi", "+254 700 000 101"],
  ["Fatma Said", "+254 700 000 102"],
  ["Peter Otieno", "+254 700 000 103"],
  ["Rukia Abdalla", "+254 700 000 104"],
  ["Suresh Patel", "+254 700 000 105"],
  ["Mary Wanjiru", "+254 700 000 106"],
  ["Kassim Juma", "+254 700 000 107"],
  ["Esther Achieng", "+254 700 000 108"],
  ["Coast Wiring Contractors", "+254 700 000 109"],
  ["Nyali Electrical Works", "+254 700 000 110"],
  ["Mwanaisha Omar", "+254 700 000 111"],
  ["Rajesh Shah", "+254 700 000 112"],
];
const MPESA = () => `S${pick("ABCDEFGHJKLMNPQRSTUVWXYZ")}${Array.from({ length: 8 }, () => pick("ABCDEFGHJKLMNPQRSTUVWXYZ0123456789")).join("")}`;
const cashierAt = (weekday, minutes) => (weekday === 6 ? pick(["Grace", "Grace", "Owner"]) : minutes < 780 ? pick(["Amina", "Amina", "Owner"]) : pick(["Joseph", "Joseph", "Amina"]));
// How the app names people in history and logs (see actorLabel in app/lib/roles.ts).
const ROLE_OF = { Amina: "Cashier", Joseph: "Cashier", Grace: "Manager", Owner: "Owner" };
const actorOf = (name) => (ROLE_OF[name] === name ? name : `${name} (${ROLE_OF[name]})`);

/** A minute of the day, busiest mid-morning and late afternoon. */
const saleMinute = ([open, close]) => {
  for (;;) {
    const peak = weighted([[600, 5], [960, 4], [780, 2]]);
    const m = Math.round(peak + (rand() + rand() + rand() - 1.5) * 150);
    if (m >= open + 5 && m <= close - 5) return m;
  }
};

const out = [];
const stats = { pos: 0, online: 0, open: 0, refunds: 0 };
let n = 0;

function lines() {
  const count = weighted([[1, 45], [2, 30], [3, 17], [4, 8]]);
  const chosen = new Map();
  while (chosen.size < count) {
    const p = weighted(sellWeights);
    if (!chosen.has(p.sku)) chosen.set(p.sku, { p, qty: quantityFor(p) });
  }
  return [...chosen.values()];
}

function payFor(total) {
  const method = total > 50_000_00 ? weighted([["mpesa", 60], ["card", 25], ["cash", 15]]) : weighted([["mpesa", 55], ["cash", 38], ["card", 7]]);
  if (rand() < 0.03 && total > 2_000_00) {
    const cash = Math.floor((total * (0.3 + rand() * 0.4)) / 100_00) * 100_00;
    return [
      { method: "cash", amount: cash, tendered: cash, change: 0, ref: "" },
      { method: "mpesa", amount: total - cash, tendered: null, change: 0, ref: MPESA() },
    ];
  }
  if (method === "cash") {
    const step = weighted([[0, 4], [100_00, 3], [500_00, 2], [1000_00, 2]]);
    const tendered = step ? Math.ceil(total / step) * step : total;
    return [{ method, amount: total, tendered, change: tendered - total, ref: "" }];
  }
  return [{ method, amount: total, tendered: null, change: 0, ref: method === "mpesa" ? MPESA() : String(between(100000, 999999)) }];
}

function writeSale({ channel, date, minute, status, weekday, placed }) {
  n++;
  const ref = `demo-${today}-${n}`;
  const items = lines();
  const subtotal = items.reduce((s, l) => s + l.p.priceCents * l.qty, 0);
  const trade = channel === "pos" && subtotal > 5_000_00 && rand() < 0.08;
  const discount = trade ? Math.floor((subtotal * 0.05) / 100) * 100 : 0;
  const total = subtotal - discount;
  const vat = Math.round((total * VAT_BPS) / (10_000 + VAT_BPS));
  const customer = channel === "online" || rand() < 0.22 ? pick(CUSTOMERS) : ["", ""];
  const cashier = cashierAt(weekday, minute);
  const paid = status === "completed";
  const paidAt = sqlTime(date, minute);
  // Online: placed earlier, picked a few minutes later, ready before collection.
  const placedMinute = channel === "online" ? (placed ?? Math.max(OPEN[weekday]?.[0] ?? 450, minute - between(40, 200))) : minute;
  const placedAt = sqlTime(date, placedMinute);
  const pickingAt = sqlTime(date, placedMinute + 4);
  const readyAt = sqlTime(date, placedMinute + 22);
  const staff = actorOf(cashier);
  const orderCode = channel === "online" ? code("LH", 4) : code("S", 6);
  const t = token();
  const find = `(SELECT id FROM orders WHERE client_ref = ${q(ref)})`;

  out.push(
    `INSERT INTO orders (channel, code, token, client_ref, status, customer_name, customer_phone, subtotal_cents, discount_cents, discount_reason, total_cents, vat_cents, paid_cents, payment_status, receipt_no, cashier_name, is_test, created_at, picking_at, ready_at, completed_at, paid_at, promised_at, updated_at) VALUES (` +
      [
        q(channel),
        q(orderCode),
        q(t),
        q(ref),
        q(status),
        q(customer[0]),
        q(customer[1]),
        subtotal,
        discount,
        q(trade ? "Trade customer" : ""),
        total,
        vat,
        paid ? total : 0,
        q(paid ? "paid" : "unpaid"),
        paid ? "(SELECT COALESCE(MAX(receipt_no), 0) + 1 FROM orders)" : "NULL",
        q(paid ? cashier : ""),
        1,
        q(placedAt),
        channel === "online" && status !== "new" ? q(pickingAt) : "NULL",
        channel === "online" && (status === "ready" || paid) ? q(readyAt) : "NULL",
        paid ? q(paidAt) : "NULL",
        paid ? q(paidAt) : "NULL",
        channel === "online" ? q(sqlTime(date, minute)) : "NULL",
        q(paid ? paidAt : placedAt),
      ].join(", ") +
      ");",
  );
  for (const { p, qty } of items) {
    out.push(
      `INSERT INTO order_items (order_id, product_id, sku, name, unit_label, bin_location, unit_price_cents, cost_cents, quantity, line_total_cents, picked) VALUES (${find}, (SELECT id FROM products WHERE sku = ${q(p.sku)}), ${q(p.sku)}, ${q(p.name)}, ${q(p.unit)}, COALESCE((SELECT bin_location FROM products WHERE sku = ${q(p.sku)}), ''), ${p.priceCents}, ${p.costCents}, ${qty}, ${p.priceCents * qty}, ${paid ? 1 : 0});`,
    );
    // Open online orders hold their stock, like real ones.
    if (!paid) {
      out.push(`UPDATE products SET stock = stock - ${qty} WHERE sku = ${q(p.sku)} AND stock IS NOT NULL;`);
      out.push(
        `INSERT INTO stock_movements (product_id, change, stock_after, reason, ref, actor, created_at) SELECT id, ${-qty}, stock, 'online_order', ${q(orderCode)}, 'Website', ${q(placedAt)} FROM products WHERE sku = ${q(p.sku)};`,
      );
    }
  }
  const events =
    channel === "pos"
      ? [["completed", "Sold at the till", staff, paidAt]]
      : [
          ["new", "Order placed on the website", "Customer", placedAt],
          ...(status !== "new" ? [["picking", "", staff, pickingAt]] : []),
          ...(status === "ready" || paid ? [["ready", "", staff, readyAt]] : []),
          ...(paid ? [["completed", "Collected and paid", staff, paidAt]] : []),
        ];
  for (const [s, note, actor, at] of events) out.push(`INSERT INTO order_events (order_id, status, note, actor, created_at) VALUES (${find}, ${q(s)}, ${q(note)}, ${q(actor)}, ${q(at)});`);

  if (paid) {
    for (const pay of payFor(total)) {
      out.push(
        `INSERT INTO payments (order_id, kind, method, amount_cents, tendered_cents, change_cents, reference, staff_name, created_at) VALUES (${find}, 'payment', ${q(pay.method)}, ${pay.amount}, ${pay.tendered ?? "NULL"}, ${pay.change}, ${q(pay.ref)}, ${q(cashier)}, ${q(paidAt)});`,
      );
    }
    // Now and then something comes back: one of the first line, refunded in cash or M-Pesa.
    if (channel === "pos" && date !== today && rand() < 0.025) {
      const line = items[0];
      const back = 1;
      const amount = Math.round((line.p.priceCents * back * total) / subtotal);
      const at = sqlTime(date, Math.min((OPEN[weekday]?.[1] ?? 1080) - 5, minute + between(20, 180)));
      out.push(`UPDATE order_items SET refunded_qty = ${back} WHERE order_id = ${find} AND sku = ${q(line.p.sku)};`);
      out.push(
        `INSERT INTO payments (order_id, kind, method, amount_cents, reference, staff_name, created_at) VALUES (${find}, 'refund', ${q(rand() < 0.6 ? "cash" : "mpesa")}, ${amount}, '', 'Owner', ${q(at)});`,
      );
      out.push(
        `UPDATE orders SET refunded_cents = ${amount}, payment_status = ${q(amount >= total ? "refunded" : "partially_refunded")} WHERE id = ${find};`,
      );
      out.push(`INSERT INTO order_events (order_id, status, note, actor, created_at) VALUES (${find}, 'refund', ${q("Refunded: wrong size")}, 'Owner', ${q(at)});`);
      stats.refunds++;
    }
  }
  stats[paid ? channel : "open"]++;
}

out.push("-- Demo sales for Laxmi Hari, generated " + now.toISOString() + ". Every order here is a test (is_test = 1).");
for (let d = DAYS; d >= 0; d--) {
  const date = addDays(today, -d);
  const weekday = new Date(`${date}T12:00:00Z`).getUTCDay();
  const hours = OPEN[weekday];
  if (!hours || closedDates.has(date)) continue;
  const day = Number(date.slice(8));
  const base = { 1: 22, 2: 18, 3: 18, 4: 20, 5: 26, 6: 30 }[weekday];
  const count = Math.round(base * (0.75 + rand() * 0.5) * (day >= 25 ? 1.2 : 1));
  const minutes = Array.from({ length: count }, () => saleMinute(hours))
    .filter((m) => d > 0 || m < nowMinutes - 5)
    .sort((a, b) => a - b);
  for (const minute of minutes) writeSale({ channel: rand() < 0.12 ? "online" : "pos", date, minute, status: "completed", weekday });
}

// Today's open online orders, for the orders board: placed in the last two hours.
// Outside opening hours they're placed in the last two hours before closing instead.
const todayWeekday = new Date(`${today}T12:00:00Z`).getUTCDay();
const [opens, closes] = OPEN[todayWeekday] ?? [450, 1080];
const anchor = Math.min(Math.max(nowMinutes, opens + 120), closes - 35);
for (const [status, ago] of [["ready", 95], ["picking", 40], ["new", 12], ["new", 4]]) {
  writeSale({ channel: "online", date: today, minute: anchor - ago + 30, placed: anchor - ago, status, weekday: todayWeekday });
}

out.push(
  `INSERT INTO activity_log (actor, action, detail) VALUES ('Demo data', 'Loaded demo sales', ${q(`${stats.pos + stats.online + stats.open} test sales over ${DAYS} days, to delete under Shop settings`)});`,
);

const file = fileURLToPath(new URL("../seed/demo-sales.sql", import.meta.url));
mkdirSync(fileURLToPath(new URL("../seed/", import.meta.url)), { recursive: true });
writeFileSync(file, out.join("\n") + "\n");
console.log(`Wrote ${file}: ${stats.pos} till sales, ${stats.online} collected online orders, ${stats.open} open online orders, ${stats.refunds} refunds.`);
