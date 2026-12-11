// Adding and changing products and aisles from the dashboard. Price changes
// and archiving go in the activity log, so the owner can see who changed what.

import { activityStmt, barcodeTaken, getProduct, skuTaken, type ProductInput } from "./db.server";
import { str } from "./form.server";
import { ksh, parseKsh } from "./money";
import { slugify } from "./slug";

export type ProductFormResult = { ok: true; input: ProductInput; openingStock: number | null } | { ok: false; error: string; field: string };

/** Reads and checks the product form. `withCost`: the person may see and set cost prices. */
export async function readProductForm(db: D1Database, form: FormData, opts: { exceptId?: number; withCost: boolean; existingCost?: number | null }): Promise<ProductFormResult> {
  const name = str(form, "name", 120).replace(/\s+/g, " ");
  if (name.length < 2) return { ok: false, error: "Give the product a name.", field: "name" };
  const categoryId = Number(form.get("categoryId"));
  if (!Number.isInteger(categoryId) || categoryId <= 0) return { ok: false, error: "Choose an aisle.", field: "categoryId" };
  const cat = await db.prepare("SELECT slug FROM categories WHERE id = ?1").bind(categoryId).first<{ slug: string }>();
  if (!cat) return { ok: false, error: "Choose an aisle.", field: "categoryId" };

  let sku = str(form, "sku", 40).toUpperCase().replace(/\s+/g, "-");
  if (!sku) sku = `${cat.slug.slice(0, 3).toUpperCase()}-${Date.now().toString(36).toUpperCase().slice(-5)}`;
  if (!/^[A-Z0-9][A-Z0-9._/-]*$/.test(sku)) return { ok: false, error: "Use letters, numbers and dashes for the code.", field: "sku" };
  if (await skuTaken(db, sku, opts.exceptId)) return { ok: false, error: `Another product already has the code ${sku}.`, field: "sku" };

  const barcode = str(form, "barcode", 40).replace(/\s+/g, "");
  if (barcode && !/^[0-9A-Za-z-]{4,40}$/.test(barcode)) return { ok: false, error: "A barcode is the numbers under the stripes, like 6161101560019.", field: "barcode" };
  if (await barcodeTaken(db, barcode, opts.exceptId)) return { ok: false, error: "Another product already has that barcode.", field: "barcode" };

  const price = parseKsh(str(form, "price", 20));
  if (price == null) return { ok: false, error: "Enter the selling price in shillings, VAT included.", field: "price" };
  const wasRaw = str(form, "wasPrice", 20);
  const was = wasRaw ? parseKsh(wasRaw) : null;
  if (wasRaw && was == null) return { ok: false, error: "Enter the old price in shillings, or leave it empty.", field: "wasPrice" };
  if (was != null && was <= price) return { ok: false, error: "The old price must be higher than the new one, or the sale won't show.", field: "wasPrice" };

  let costCents = opts.existingCost ?? null;
  if (opts.withCost) {
    const costRaw = str(form, "cost", 20);
    costCents = costRaw ? parseKsh(costRaw) : null;
    if (costRaw && costCents == null) return { ok: false, error: "Enter the cost price in shillings, or leave it empty.", field: "cost" };
  }

  const lowStockAt = Number(str(form, "lowStockAt", 6) || "5");
  if (!Number.isInteger(lowStockAt) || lowStockAt < 0) return { ok: false, error: "Enter a whole number for the alert level.", field: "lowStockAt" };
  const maxPerOrder = Number(str(form, "maxPerOrder", 6) || "50");
  if (!Number.isInteger(maxPerOrder) || maxPerOrder < 1) return { ok: false, error: "Enter how many one customer can order online, from 1.", field: "maxPerOrder" };

  let openingStock: number | null = null;
  const openingRaw = str(form, "openingStock", 8);
  if (openingRaw) {
    openingStock = Number(openingRaw);
    if (!Number.isInteger(openingStock) || openingStock < 0) return { ok: false, error: "Enter how many are on the shelf, or leave it empty.", field: "openingStock" };
  }

  return {
    ok: true,
    openingStock,
    input: {
      categoryId,
      sku,
      barcode,
      name,
      brand: str(form, "brand", 80),
      spec: str(form, "spec", 160),
      description: str(form, "description", 2000),
      unitLabel: str(form, "unitLabel", 40) || "each",
      priceCents: price,
      wasPriceCents: was,
      costCents,
      lowStockAt,
      binLocation: str(form, "binLocation", 30).toUpperCase(),
      imageUrl: null,
      isFeatured: form.get("isFeatured") === "on",
      isOnline: form.get("isOnline") === "on",
      maxPerOrder,
    },
  };
}

export async function createProduct(db: D1Database, input: ProductInput, openingStock: number | null, actor: string) {
  const [inserted] = await db.batch<{ id: number }>([
    db
      .prepare(
        `INSERT INTO products (category_id, sku, barcode, name, brand, spec, description, unit_label, price_cents, was_price_cents, cost_cents,
           stock, low_stock_at, bin_location, image_url, is_featured, is_online, max_per_order, sort_order)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18,
           (SELECT COALESCE(MAX(sort_order), 0) + 10 FROM products WHERE category_id = ?1))
         RETURNING id`,
      )
      .bind(
        input.categoryId,
        input.sku,
        input.barcode,
        input.name,
        input.brand,
        input.spec,
        input.description,
        input.unitLabel,
        input.priceCents,
        input.wasPriceCents,
        input.costCents,
        openingStock,
        input.lowStockAt,
        input.binLocation,
        input.imageUrl,
        input.isFeatured ? 1 : 0,
        input.isOnline ? 1 : 0,
        input.maxPerOrder,
      ),
    ...(openingStock != null
      ? [
          db
            .prepare("INSERT INTO stock_movements (product_id, change, stock_after, reason, actor) SELECT id, ?2, ?2, 'opening', ?3 FROM products WHERE sku = ?1")
            .bind(input.sku, openingStock, actor),
        ]
      : []),
    activityStmt(db, actor, "Added a product", `${input.name} (${input.sku}) at ${ksh(input.priceCents)}`),
  ]);
  return inserted.results[0].id;
}

export async function updateProduct(db: D1Database, id: number, input: ProductInput, actor: string) {
  const before = await getProduct(db, id);
  if (!before) return "That product doesn't exist.";
  const changes: string[] = [];
  if (before.priceCents !== input.priceCents) changes.push(`price ${ksh(before.priceCents)} to ${ksh(input.priceCents)}`);
  if ((before.costCents ?? null) !== (input.costCents ?? null)) changes.push("cost price");
  if (before.name !== input.name) changes.push(`name was “${before.name}”`);
  if (before.isOnline !== input.isOnline) changes.push(input.isOnline ? "now on the website" : "taken off the website");
  await db.batch([
    db
      .prepare(
        `UPDATE products SET category_id = ?2, sku = ?3, barcode = ?4, name = ?5, brand = ?6, spec = ?7, description = ?8, unit_label = ?9,
           price_cents = ?10, was_price_cents = ?11, cost_cents = ?12, low_stock_at = ?13, bin_location = ?14, image_url = ?15,
           is_featured = ?16, is_online = ?17, max_per_order = ?18, updated_at = datetime('now')
         WHERE id = ?1`,
      )
      .bind(
        id,
        input.categoryId,
        input.sku,
        input.barcode,
        input.name,
        input.brand,
        input.spec,
        input.description,
        input.unitLabel,
        input.priceCents,
        input.wasPriceCents,
        input.costCents,
        input.lowStockAt,
        input.binLocation,
        input.imageUrl,
        input.isFeatured ? 1 : 0,
        input.isOnline ? 1 : 0,
        input.maxPerOrder,
      ),
    ...(changes.length ? [activityStmt(db, actor, "Changed a product", `${input.name}: ${changes.join(", ")}`)] : []),
  ]);
  return null;
}

/** The quick price change from the products list. */
export async function setPrice(db: D1Database, id: number, priceCents: number, actor: string) {
  const before = await db.prepare("SELECT name, price_cents FROM products WHERE id = ?1").bind(id).first<{ name: string; price_cents: number }>();
  if (!before) return "That product doesn't exist.";
  if (before.price_cents === priceCents) return null;
  await db.batch([
    // A was-price at or under the new price would show a fake sale: drop it.
    db
      .prepare(
        `UPDATE products SET price_cents = ?2, was_price_cents = CASE WHEN was_price_cents > ?2 THEN was_price_cents ELSE NULL END, updated_at = datetime('now') WHERE id = ?1`,
      )
      .bind(id, priceCents),
    activityStmt(db, actor, "Changed a price", `${before.name}: ${ksh(before.price_cents)} to ${ksh(priceCents)}`),
  ]);
  return null;
}

export async function setArchived(db: D1Database, id: number, archived: boolean, actor: string) {
  const p = await db.prepare("SELECT name FROM products WHERE id = ?1").bind(id).first<{ name: string }>();
  if (!p) return;
  await db.batch([
    db.prepare("UPDATE products SET is_active = ?2, updated_at = datetime('now') WHERE id = ?1").bind(id, archived ? 0 : 1),
    activityStmt(db, actor, archived ? "Archived a product" : "Restored a product", p.name),
  ]);
}

/* ───────────── Aisles ───────────── */

export async function saveCategory(db: D1Database, input: { id?: number; name: string; description: string; imageUrl: string | null; isVisible: boolean }, actor: string) {
  const name = input.name.trim().slice(0, 60);
  if (name.length < 2) return "Give the aisle a name.";
  if (input.id) {
    await db.batch([
      db
        .prepare("UPDATE categories SET name = ?2, description = ?3, image_url = ?4, is_visible = ?5, updated_at = datetime('now') WHERE id = ?1")
        .bind(input.id, name, input.description.slice(0, 300), input.imageUrl, input.isVisible ? 1 : 0),
      activityStmt(db, actor, "Changed an aisle", name),
    ]);
    return null;
  }
  let slug = slugify(name) || "aisle";
  if (await db.prepare("SELECT id FROM categories WHERE slug = ?1").bind(slug).first()) slug = `${slug}-${Date.now().toString(36).slice(-4)}`;
  await db.batch([
    db
      .prepare(
        `INSERT INTO categories (slug, name, description, image_url, is_visible, sort_order)
         VALUES (?1, ?2, ?3, ?4, ?5, (SELECT COALESCE(MAX(sort_order), 0) + 10 FROM categories))`,
      )
      .bind(slug, name, input.description.slice(0, 300), input.imageUrl, input.isVisible ? 1 : 0),
    activityStmt(db, actor, "Added an aisle", name),
  ]);
  return null;
}

/** Swaps an aisle with its neighbour, to change the order on the website and the till. */
export async function moveCategory(db: D1Database, id: number, direction: "up" | "down") {
  const { results } = await db.prepare("SELECT id, sort_order FROM categories ORDER BY sort_order, id").all<{ id: number; sort_order: number }>();
  const i = results.findIndex((c) => c.id === id);
  const j = direction === "up" ? i - 1 : i + 1;
  if (i < 0 || j < 0 || j >= results.length) return;
  // Renumber everything so equal sort orders can't get stuck.
  const order = results.map((c) => c.id);
  [order[i], order[j]] = [order[j], order[i]];
  await db.batch(order.map((cid, k) => db.prepare("UPDATE categories SET sort_order = ?2 WHERE id = ?1").bind(cid, (k + 1) * 10)));
}

export async function deleteCategory(db: D1Database, id: number, actor: string) {
  const r = await db.prepare("SELECT name, (SELECT COUNT(*) FROM products WHERE category_id = ?1) AS n FROM categories WHERE id = ?1").bind(id).first<{ name: string; n: number }>();
  if (!r) return "That aisle doesn't exist.";
  if (r.n > 0) return `Move or archive the ${r.n} products in ${r.name} first. Archived products still count, because old receipts use them.`;
  await db.batch([db.prepare("DELETE FROM categories WHERE id = ?1").bind(id), activityStmt(db, actor, "Deleted an aisle", r.name)]);
  return null;
}
