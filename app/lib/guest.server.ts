// Customers don't sign in. The browser that places (or opens) an order gets a
// random token in an HTTP-only cookie, and the order is linked to that token's
// hash. The customer can then find their orders again under "Your orders",
// and the site shows an order in progress at the top of every page. Anyone
// with the order's private link can still open it on another device; doing so
// adds it to that device too.

import { randomToken, sha256Hex } from "./crypto.server";
import { iso } from "./db.server";
import { OPEN_STATUSES } from "./ordering";
import type { OrderStatus } from "./types";

const COOKIE = "lhl_guest";
const MAX_AGE = 60 * 60 * 24 * 365; // a year, renewed with each order

function readToken(request: Request) {
  for (const part of (request.headers.get("Cookie") ?? "").split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === COOKIE) {
      const value = decodeURIComponent(rest.join("="));
      return /^[A-Za-z0-9_-]{24,64}$/.test(value) ? value : null;
    }
  }
  return null;
}

function cookie(request: Request, value: string, maxAge: number) {
  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  return `${COOKIE}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

async function hashOf(request: Request) {
  const token = readToken(request);
  return token ? sha256Hex(token) : null;
}

/** Links an order to this browser. Returns the Set-Cookie header to send. */
export async function linkOrder(db: D1Database, request: Request, orderId: number) {
  const token = readToken(request) ?? randomToken(24);
  await db
    .prepare("INSERT INTO guest_orders (guest_hash, order_id) VALUES (?1, ?2) ON CONFLICT DO NOTHING")
    .bind(await sha256Hex(token), orderId)
    .run();
  return cookie(request, token, MAX_AGE);
}

export type GuestOrderSummary = {
  token: string;
  code: string;
  status: OrderStatus;
  promisedAt: string | null;
  createdAt: string;
  totalCents: number;
  itemCount: number;
  summary: string;
};

/** This browser's orders, newest first. */
export async function listGuestOrders(db: D1Database, request: Request, limit = 30): Promise<GuestOrderSummary[]> {
  const hash = await hashOf(request);
  if (!hash) return [];
  const { results } = await db
    .prepare(
      `SELECT o.token, o.code, o.status, o.promised_at, o.created_at, o.total_cents,
         (SELECT COUNT(*) FROM order_items WHERE order_id = o.id) AS item_count,
         (SELECT GROUP_CONCAT(name, ', ') FROM (SELECT name FROM order_items WHERE order_id = o.id ORDER BY id LIMIT 4)) AS summary
       FROM guest_orders g JOIN orders o ON o.id = g.order_id
       WHERE g.guest_hash = ?1 AND o.channel = 'online'
       ORDER BY o.created_at DESC LIMIT ?2`,
    )
    .bind(hash, limit)
    .all<Record<string, string | number | null>>();
  return results.map((r) => ({
    token: r.token as string,
    code: r.code as string,
    status: r.status as OrderStatus,
    promisedAt: iso(r.promised_at),
    createdAt: iso(r.created_at)!,
    totalCents: r.total_cents as number,
    itemCount: r.item_count as number,
    summary: (r.summary as string) ?? "",
  }));
}

export type ActiveGuestOrder = { token: string; code: string; status: OrderStatus; promisedAt: string | null };

/** For the site header: does this browser have orders, and is one in progress? */
export async function guestState(db: D1Database, request: Request): Promise<{ hasOrders: boolean; active: ActiveGuestOrder | null }> {
  const hash = await hashOf(request);
  if (!hash) return { hasOrders: false, active: null };
  const { results } = await db
    .prepare(
      // An order counts as in progress for four days at most, in case the
      // shop forgets to mark it collected.
      `SELECT o.token, o.code, o.status, o.promised_at,
         (o.status IN (${OPEN_STATUSES.map((s) => `'${s}'`).join(",")}) AND o.created_at > datetime('now', '-4 days')) AS live
       FROM guest_orders g JOIN orders o ON o.id = g.order_id
       WHERE g.guest_hash = ?1 AND o.channel = 'online'
       ORDER BY live DESC, o.promised_at ASC
       LIMIT 1`,
    )
    .bind(hash)
    .all<{ token: string; code: string; status: string; promised_at: string | null; live: number }>();
  const row = results[0];
  if (!row) return { hasOrders: false, active: null };
  return {
    hasOrders: true,
    active: row.live ? { token: row.token, code: row.code, status: row.status as OrderStatus, promisedAt: iso(row.promised_at) } : null,
  };
}

/** "Forget this device": unlinks its orders and removes the cookie. */
export async function forgetGuest(db: D1Database, request: Request) {
  const hash = await hashOf(request);
  if (hash) await db.prepare("DELETE FROM guest_orders WHERE guest_hash = ?1").bind(hash).run();
  return cookie(request, "", 0);
}
