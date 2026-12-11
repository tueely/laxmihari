// Shop queries: settings, hours, the catalogue, rate limits and the activity
// log. D1 is SQLite, so booleans come back as 0/1 and are converted here.
// Sales live in orders.server.ts (online) and pos.server.ts (the till).

import { SQL_HAYSTACK, searchTerms } from "./search";
import {
  SETTING_KEYS,
  type Category,
  type CategoryWithProducts,
  type OpeningHours,
  type Product,
  type PublicProduct,
  type SettingKey,
  type Settings,
  type SpecialHours,
} from "./types";

type Row = Record<string, unknown>;
export const bool = (v: unknown) => v === 1 || v === true;
export const int = (v: boolean | undefined) => (v ? 1 : 0);
export const iso = (v: unknown) => (typeof v === "string" && v ? new Date(v.replace(" ", "T") + "Z").toISOString() : null);
export const sqlTime = (d: Date | number) => new Date(d).toISOString().slice(0, 19).replace("T", " ");

/* ───────────── Settings ───────────── */

export async function getSettings(db: D1Database): Promise<Settings> {
  const { results } = await db.prepare("SELECT key, value FROM settings").all<{ key: string; value: string }>();
  return settingsFrom(results);
}

function settingsFrom(rows: { key: string; value: string }[]): Settings {
  const settings = Object.fromEntries(SETTING_KEYS.map((k) => [k, ""])) as Settings;
  for (const row of rows) {
    if ((SETTING_KEYS as readonly string[]).includes(row.key)) settings[row.key as SettingKey] = row.value;
  }
  if (!settings.timezone) settings.timezone = "Africa/Nairobi";
  if (!settings.shop_name) settings.shop_name = "Laxmi Hari";
  return settings;
}

export function saveSettingsStatements(db: D1Database, values: Partial<Settings>) {
  const stmt = db.prepare(
    `INSERT INTO settings (key, value, updated_at) VALUES (?1, ?2, datetime('now'))
     ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
  );
  return Object.entries(values)
    .filter(([k]) => (SETTING_KEYS as readonly string[]).includes(k))
    .map(([k, v]) => stmt.bind(k, v ?? ""));
}

export async function saveSettings(db: D1Database, values: Partial<Settings>) {
  const statements = saveSettingsStatements(db, values);
  if (statements.length) await db.batch(statements);
}

/* ───────────── Hours ───────────── */

function toHours(r: Row): OpeningHours {
  return { day: r.day as number, opens: r.opens as string, closes: r.closes as string, isClosed: bool(r.is_closed) };
}

function toSpecial(r: Row): SpecialHours {
  return {
    date: r.date as string,
    isClosed: bool(r.is_closed),
    opens: (r.opens as string | null) ?? null,
    closes: (r.closes as string | null) ?? null,
    note: (r.note as string) ?? "",
  };
}

export async function saveHours(db: D1Database, hours: OpeningHours[]) {
  const stmt = db.prepare(
    `INSERT INTO opening_hours (day, opens, closes, is_closed) VALUES (?1, ?2, ?3, ?4)
     ON CONFLICT (day) DO UPDATE SET opens = excluded.opens, closes = excluded.closes, is_closed = excluded.is_closed`,
  );
  await db.batch(hours.map((h) => stmt.bind(h.day, h.opens, h.closes, int(h.isClosed))));
}

export async function saveSpecialHours(db: D1Database, s: SpecialHours) {
  await db
    .prepare(
      `INSERT INTO special_hours (date, is_closed, opens, closes, note) VALUES (?1, ?2, ?3, ?4, ?5)
       ON CONFLICT (date) DO UPDATE SET is_closed = excluded.is_closed, opens = excluded.opens, closes = excluded.closes, note = excluded.note`,
    )
    .bind(s.date, int(s.isClosed), s.opens, s.closes, s.note)
    .run();
}

export async function deleteSpecialHours(db: D1Database, date: string) {
  await db.prepare("DELETE FROM special_hours WHERE date = ?1").bind(date).run();
}

/** Settings, weekly hours and special dates from yesterday on, in one round trip. */
export async function getSchedule(db: D1Database) {
  const [s, h, sp] = await db.batch<Row>([
    db.prepare("SELECT key, value FROM settings"),
    db.prepare("SELECT * FROM opening_hours ORDER BY day"),
    db.prepare("SELECT * FROM special_hours WHERE date >= date('now', '-2 days') ORDER BY date"),
  ]);
  return {
    settings: settingsFrom(s.results as { key: string; value: string }[]),
    hours: h.results.map(toHours),
    special: sp.results.map(toSpecial),
  };
}

/* ───────────── Catalogue ───────────── */

export function toCategory(r: Row): Category {
  return {
    id: r.id as number,
    slug: r.slug as string,
    name: r.name as string,
    description: (r.description as string) ?? "",
    imageUrl: (r.image_url as string | null) || null,
    sortOrder: r.sort_order as number,
    isVisible: bool(r.is_visible),
  };
}

export function toProduct(r: Row): Product {
  return {
    id: r.id as number,
    categoryId: r.category_id as number,
    sku: r.sku as string,
    barcode: (r.barcode as string) ?? "",
    name: r.name as string,
    brand: (r.brand as string) ?? "",
    spec: (r.spec as string) ?? "",
    description: (r.description as string) ?? "",
    unitLabel: (r.unit_label as string) || "each",
    priceCents: r.price_cents as number,
    wasPriceCents: (r.was_price_cents as number | null) ?? null,
    costCents: (r.cost_cents as number | null) ?? null,
    stock: (r.stock as number | null) ?? null,
    lowStockAt: (r.low_stock_at as number) ?? 5,
    binLocation: (r.bin_location as string) ?? "",
    imageUrl: (r.image_url as string | null) || null,
    isFeatured: bool(r.is_featured),
    isOnline: bool(r.is_online),
    isActive: bool(r.is_active),
    maxPerOrder: (r.max_per_order as number) || 50,
    sortOrder: r.sort_order as number,
    updatedAt: iso(r.updated_at) ?? "",
  };
}

function toPublic(r: Row): PublicProduct {
  const { costCents: _c, binLocation: _b, isActive: _a, isOnline: _o, updatedAt: _u, ...rest } = toProduct(r);
  return { ...rest, categorySlug: (r.category_slug as string) ?? "", categoryName: (r.category_name as string) ?? "" };
}

/** Products the website may show: on sale online, not archived, in a visible aisle. */
const PUBLIC_FROM = `FROM products p JOIN categories c ON c.id = p.category_id
  WHERE p.is_active = 1 AND p.is_online = 1 AND c.is_visible = 1`;
const PUBLIC_COLS = "p.*, c.slug AS category_slug, c.name AS category_name";

export async function getCategories(db: D1Database, opts: { includeHidden?: boolean } = {}): Promise<Category[]> {
  const { results } = await db
    .prepare(`SELECT * FROM categories ${opts.includeHidden ? "" : "WHERE is_visible = 1"} ORDER BY sort_order, id`)
    .all<Row>();
  return results.map(toCategory);
}

/** Aisles with how many products each has online, and the lowest price. */
export async function getAisles(db: D1Database) {
  const { results } = await db
    .prepare(
      `SELECT c.*, COUNT(p.id) AS product_count, MIN(p.price_cents) AS from_cents
       FROM categories c LEFT JOIN products p ON p.category_id = c.id AND p.is_active = 1 AND p.is_online = 1
       WHERE c.is_visible = 1 GROUP BY c.id
       HAVING COUNT(p.id) > 0 -- an aisle with nothing on the website yet stays out of the menus
       ORDER BY c.sort_order, c.id`,
    )
    .all<Row>();
  return results.map((r) => ({ ...toCategory(r), productCount: (r.product_count as number) ?? 0, fromCents: (r.from_cents as number | null) ?? null }));
}

export type Aisle = Awaited<ReturnType<typeof getAisles>>[number];

/** The shop: every aisle with its products, optionally one aisle or a search. */
export async function getShop(db: D1Database, opts: { categorySlug?: string; q?: string } = {}): Promise<CategoryWithProducts[]> {
  const where: string[] = [];
  const binds: unknown[] = [];
  if (opts.categorySlug) {
    binds.push(opts.categorySlug);
    where.push(`c.slug = ?${binds.length}`);
  }
  for (const term of searchTerms(opts.q ?? "")) {
    binds.push(`%${term.replace(/[%_]/g, "")}%`);
    where.push(`${SQL_HAYSTACK} LIKE ?${binds.length}`);
  }
  const [cats, prods] = await db.batch<Row>([
    db.prepare("SELECT * FROM categories WHERE is_visible = 1 ORDER BY sort_order, id"),
    db
      .prepare(`SELECT ${PUBLIC_COLS} ${PUBLIC_FROM} ${where.map((w) => `AND ${w}`).join(" ")} ORDER BY c.sort_order, p.sort_order, p.id LIMIT 1000`)
      .bind(...binds),
  ]);
  const products = prods.results.map(toPublic);
  return cats.results.map(toCategory).map((c) => ({ ...c, products: products.filter((p) => p.categoryId === c.id) }));
}

export async function getFeatured(db: D1Database, limit = 8): Promise<PublicProduct[]> {
  const { results } = await db
    .prepare(`SELECT ${PUBLIC_COLS} ${PUBLIC_FROM} AND p.is_featured = 1 ORDER BY c.sort_order, p.sort_order LIMIT ?1`)
    .bind(limit)
    .all<Row>();
  return results.map(toPublic);
}

export async function getPublicProduct(db: D1Database, id: number): Promise<PublicProduct | null> {
  const row = await db.prepare(`SELECT ${PUBLIC_COLS} ${PUBLIC_FROM} AND p.id = ?1`).bind(id).first<Row>();
  return row ? toPublic(row) : null;
}

/** Others from the same aisle, for "More from this aisle". */
export async function getRelated(db: D1Database, product: PublicProduct, limit = 4): Promise<PublicProduct[]> {
  const { results } = await db
    .prepare(`SELECT ${PUBLIC_COLS} ${PUBLIC_FROM} AND p.category_id = ?1 AND p.id != ?2 ORDER BY p.is_featured DESC, p.sort_order LIMIT ?3`)
    .bind(product.categoryId, product.id, limit)
    .all<Row>();
  return results.map(toPublic);
}

/** The quick search under the home page's search box. */
export async function searchPublic(db: D1Database, q: string, limit = 8): Promise<PublicProduct[]> {
  const terms = searchTerms(q);
  if (!terms.length) return [];
  const binds = terms.map((t) => `%${t.replace(/[%_]/g, "")}%`);
  const { results } = await db
    .prepare(
      `SELECT ${PUBLIC_COLS} ${PUBLIC_FROM} ${binds.map((_, i) => `AND ${SQL_HAYSTACK} LIKE ?${i + 1}`).join(" ")}
       ORDER BY (p.stock IS NULL OR p.stock > 0) DESC, p.is_featured DESC, c.sort_order, p.sort_order LIMIT ${Math.min(limit, 30)}`,
    )
    .bind(...binds)
    .all<Row>();
  return results.map(toPublic);
}

/** Current price and stock of what's in a cart (online products only). */
export async function getCartProducts(db: D1Database, ids: number[]) {
  const unique = [...new Set(ids.filter((n) => Number.isInteger(n) && n > 0))].slice(0, 90);
  if (!unique.length) return new Map<number, PublicProduct>();
  const { results } = await db
    .prepare(`SELECT ${PUBLIC_COLS} ${PUBLIC_FROM} AND p.id IN (${unique.map((_, i) => `?${i + 1}`).join(",")})`)
    .bind(...unique)
    .all<Row>();
  return new Map(results.map((r) => [r.id as number, toPublic(r)]));
}

/* ───────────── Staff: products ───────────── */

export type StaffProduct = Product & { categoryName: string };

export type ProductFilter = { q?: string; categoryId?: number; view?: string };

export async function listProducts(db: D1Database, f: ProductFilter = {}): Promise<StaffProduct[]> {
  const where: string[] = [];
  const binds: unknown[] = [];
  if (f.categoryId) {
    binds.push(f.categoryId);
    where.push(`p.category_id = ?${binds.length}`);
  }
  switch (f.view) {
    case "archived":
      where.push("p.is_active = 0");
      break;
    case "hidden":
      where.push("p.is_active = 1 AND p.is_online = 0");
      break;
    case "low":
      where.push("p.is_active = 1 AND p.stock IS NOT NULL AND p.stock > 0 AND p.stock <= p.low_stock_at");
      break;
    case "out":
      where.push("p.is_active = 1 AND p.stock IS NOT NULL AND p.stock <= 0");
      break;
    case "uncounted":
      where.push("p.is_active = 1 AND p.stock IS NULL");
      break;
    default:
      where.push("p.is_active = 1");
  }
  for (const term of searchTerms(f.q ?? "")) {
    binds.push(`%${term.replace(/[%_]/g, "")}%`);
    where.push(`${SQL_HAYSTACK} LIKE ?${binds.length}`);
  }
  const { results } = await db
    .prepare(
      `SELECT p.*, c.name AS category_name FROM products p JOIN categories c ON c.id = p.category_id
       WHERE ${where.join(" AND ")} ORDER BY c.sort_order, p.sort_order, p.id LIMIT 2000`,
    )
    .bind(...binds)
    .all<Row>();
  return results.map((r) => ({ ...toProduct(r), categoryName: r.category_name as string }));
}

export async function getProduct(db: D1Database, id: number): Promise<StaffProduct | null> {
  const r = await db
    .prepare("SELECT p.*, c.name AS category_name FROM products p JOIN categories c ON c.id = p.category_id WHERE p.id = ?1")
    .bind(id)
    .first<Row>();
  return r ? { ...toProduct(r), categoryName: r.category_name as string } : null;
}

/** Everything the till sells: active products, in or out of stock. */
export async function getTillCatalogue(db: D1Database) {
  const [cats, prods] = await db.batch<Row>([
    db.prepare("SELECT * FROM categories ORDER BY sort_order, id"),
    db.prepare(
      `SELECT p.id, p.category_id, p.sku, p.barcode, p.name, p.brand, p.spec, p.unit_label, p.price_cents, p.stock, p.low_stock_at, p.bin_location, c.name AS category_name
       FROM products p JOIN categories c ON c.id = p.category_id WHERE p.is_active = 1 ORDER BY c.sort_order, p.sort_order, p.id`,
    ),
  ]);
  return {
    categories: cats.results.map(toCategory).map((c) => ({ id: c.id, name: c.name })),
    products: prods.results.map((r) => ({
      id: r.id as number,
      categoryId: r.category_id as number,
      categoryName: r.category_name as string,
      sku: r.sku as string,
      barcode: (r.barcode as string) ?? "",
      name: r.name as string,
      brand: (r.brand as string) ?? "",
      spec: (r.spec as string) ?? "",
      unitLabel: (r.unit_label as string) || "each",
      priceCents: r.price_cents as number,
      stock: (r.stock as number | null) ?? null,
      lowStockAt: (r.low_stock_at as number) ?? 5,
      binLocation: (r.bin_location as string) ?? "",
    })),
  };
}

export type TillProduct = Awaited<ReturnType<typeof getTillCatalogue>>["products"][number];

export type ProductInput = {
  categoryId: number;
  sku: string;
  barcode: string;
  name: string;
  brand: string;
  spec: string;
  description: string;
  unitLabel: string;
  priceCents: number;
  wasPriceCents: number | null;
  costCents: number | null;
  lowStockAt: number;
  binLocation: string;
  imageUrl: string | null;
  isFeatured: boolean;
  isOnline: boolean;
  maxPerOrder: number;
};

export async function skuTaken(db: D1Database, sku: string, exceptId?: number) {
  const r = await db.prepare("SELECT id FROM products WHERE sku = ?1 COLLATE NOCASE AND id != ?2").bind(sku, exceptId ?? 0).first();
  return Boolean(r);
}

export async function barcodeTaken(db: D1Database, barcode: string, exceptId?: number) {
  if (!barcode) return false;
  const r = await db.prepare("SELECT id FROM products WHERE barcode = ?1 AND id != ?2").bind(barcode, exceptId ?? 0).first();
  return Boolean(r);
}

/* ───────────── Rate limiting ───────────── */

/** Cheap limit for searches and basket checks (Workers rate limiting, no database writes). */
export async function overPublicLimit(env: Env, ip: string) {
  const limiter = (env as unknown as { PUBLIC_LIMIT?: { limit(o: { key: string }): Promise<{ success: boolean }> } }).PUBLIC_LIMIT;
  if (!limiter) return false;
  try {
    return !(await limiter.limit({ key: ip })).success;
  } catch {
    return false;
  }
}

/** True when this IP has done `bucket` `limit` times in the last `minutes`. Otherwise records one more. */
export async function rateLimited(db: D1Database, bucket: string, ip: string, limit: number, minutes: number) {
  const r = await db
    .prepare(`SELECT COUNT(*) AS n FROM rate_events WHERE bucket = ?1 AND ip = ?2 AND created_at > datetime('now', ?3)`)
    .bind(bucket, ip, `-${minutes} minutes`)
    .first<{ n: number }>();
  if ((r?.n ?? 0) >= limit) return true;
  await db.batch([
    db.prepare("INSERT INTO rate_events (bucket, ip) VALUES (?1, ?2)").bind(bucket, ip),
    db.prepare("DELETE FROM rate_events WHERE created_at < datetime('now', '-1 day')"),
  ]);
  return false;
}

/* ───────────── Activity log ───────────── */

export function activityStmt(db: D1Database, actor: string, action: string, detail = "") {
  return db.prepare("INSERT INTO activity_log (actor, action, detail) VALUES (?1, ?2, ?3)").bind(actor, action.slice(0, 200), detail.slice(0, 1000));
}

export async function logActivity(db: D1Database, actor: string, action: string, detail = "") {
  await activityStmt(db, actor, action, detail).run();
}

export async function getActivity(db: D1Database, limit = 50, before?: number) {
  const { results } = await db
    .prepare(`SELECT * FROM activity_log ${before ? "WHERE id < ?2" : ""} ORDER BY id DESC LIMIT ?1`)
    .bind(...(before ? [limit, before] : [limit]))
    .all<Row>();
  return results.map((r) => ({
    id: r.id as number,
    actor: r.actor as string,
    action: r.action as string,
    detail: (r.detail as string) ?? "",
    createdAt: iso(r.created_at)!,
  }));
}

export type ActivityEntry = Awaited<ReturnType<typeof getActivity>>[number];
