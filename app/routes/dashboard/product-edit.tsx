// Add or change a product: what it's called, where it lives, what it costs,
// and whether the website shows it.

import { Archive, ArchiveRestore, Loader2 } from "lucide-react";
import { data, Form, Link, useNavigation } from "react-router";
import { Field, ImageField, PageHeader, Section, useActionToast } from "~/components/staff/common";
import { Input } from "~/components/ui/input";
import { Textarea } from "~/components/ui/textarea";
import { redirectWithToast, requireStaff } from "~/lib/auth.server";
import { getCategories, getProduct } from "~/lib/db.server";
import { fail, ok } from "~/lib/form.server";
import { resolveImage } from "~/lib/media.server";
import { ksh } from "~/lib/money";
import { createProduct, readProductForm, setArchived, updateProduct } from "~/lib/products.server";
import { actorLabel, can } from "~/lib/roles";
import { productHref } from "~/lib/slug";
import { REASON_LABEL } from "~/lib/stock";
import { getMovements } from "~/lib/stock.server";
import { stampLabel } from "~/lib/time";
import { cn } from "~/lib/utils";
import type { Route } from "./+types/product-edit";

export async function loader({ request, params, context }: Route.LoaderArgs) {
  const env = context.cloudflare.env;
  const user = await requireStaff(request, env, "products");
  const id = "id" in params && params.id ? Number(params.id) : null;
  const [categories, product, movements] = await Promise.all([
    getCategories(env.DB, { includeHidden: true }),
    id ? getProduct(env.DB, id) : null,
    id && can(user, "stock") ? getMovements(env.DB, { productId: id, limit: 12 }) : [],
  ]);
  if (id && !product) throw data("That product doesn't exist.", { status: 404 });
  const showCost = can(user, "costs");
  return {
    product: product ? { ...product, costCents: showCost ? product.costCents : null } : null,
    categories: categories.map((c) => ({ id: c.id, name: c.name })),
    movements,
    showCost,
    canStock: can(user, "stock"),
    presetAisle: Number(new URL(request.url).searchParams.get("aisle")) || null,
    now: Date.now(),
  };
}

export async function action({ request, params, context }: Route.ActionArgs) {
  const env = context.cloudflare.env;
  const user = await requireStaff(request, env, "products");
  const actor = actorLabel(user);
  const id = "id" in params && params.id ? Number(params.id) : null;
  const form = await request.formData();
  const intent = form.get("intent");

  if (id && (intent === "archive" || intent === "restore")) {
    await setArchived(env.DB, id, intent === "archive", actor);
    return redirectWithToast(request, env, intent === "archive" ? "/dashboard/products" : `/dashboard/products/${id}`, intent === "archive" ? "Archived: off the website and the till" : "Restored");
  }

  const existing = id ? await getProduct(env.DB, id) : null;
  if (id && !existing) return fail("That product doesn't exist.", 404);
  const read = await readProductForm(env.DB, form, { exceptId: id ?? undefined, withCost: can(user, "costs"), existingCost: existing?.costCents ?? null });
  if (!read.ok) return fail(read.error, 400, read.field);
  const image = await resolveImage(env, form);
  if ("error" in image) return fail(image.error, 400, "imageUrl");
  const input = { ...read.input, imageUrl: image.imageUrl };

  if (!id) {
    const newId = await createProduct(env.DB, input, can(user, "stock") ? read.openingStock : null, actor);
    return redirectWithToast(request, env, form.get("another") === "1" ? `/dashboard/products/new?aisle=${input.categoryId}` : `/dashboard/products/${newId}`, `Added ${input.name}`);
  }
  const problem = await updateProduct(env.DB, id, input, actor);
  return problem ? fail(problem) : ok("Saved");
}

export const meta: Route.MetaFunction = ({ data }) => [{ title: data?.product ? `${data.product.name} | Products` : "Add a product | Laxmi Hari" }];

export default function ProductEdit({ loaderData, actionData }: Route.ComponentProps) {
  const { product: p, categories, movements, showCost, canStock, presetAisle, now } = loaderData;
  const nav = useNavigation();
  const saving = nav.state === "submitting" && nav.formData?.get("intent") == null;
  useActionToast(actionData);
  const err = (field: string) => (actionData && !actionData.ok && "field" in actionData && actionData.field === field ? actionData.error : undefined);
  const formError = actionData && !actionData.ok && !("field" in actionData && actionData.field) ? actionData.error : null;

  return (
    <>
      <p className="mb-2 text-sm">
        <Link to="/dashboard/products" className="text-brand hover:underline">
          Products and prices
        </Link>
      </p>
      <PageHeader title={p ? p.name : "Add a product"} description={p ? `${p.sku}${p.isActive ? "" : ". Archived: not on the website or the till."}` : "It shows on the till straight away, and on the website if you leave that on."}>
        {p && p.isActive && p.isOnline && (
          <a href={productHref(p)} target="_blank" rel="noreferrer" className="btn btn-outline">
            See it on the website
          </a>
        )}
      </PageHeader>

      {formError && <p className="mb-4 rounded-md bg-signal-soft px-4 py-3 text-sm text-signal-deep">{formError}</p>}

      <Form method="post" encType="multipart/form-data" className="grid gap-6 xl:grid-cols-[1.5fr_1fr]" key={p?.updatedAt ?? "new"}>
        <div className="space-y-6">
          <Section title="What it is">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Name" htmlFor="name" error={err("name")} className="sm:col-span-2" hint="As customers ask for it, with the size: 2.5 mm² single-core cable">
                <Input id="name" name="name" defaultValue={p?.name} required maxLength={120} />
              </Field>
              <Field label="Aisle" htmlFor="categoryId" error={err("categoryId")}>
                <select id="categoryId" name="categoryId" defaultValue={p?.categoryId ?? presetAisle ?? ""} required className="h-9 rounded-md border border-input bg-white px-2 text-sm">
                  <option value="" disabled>
                    Choose an aisle
                  </option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Sold as" htmlFor="unitLabel" hint="each, 100 m roll, per metre, box of 100">
                <Input id="unitLabel" name="unitLabel" defaultValue={p?.unitLabel ?? "each"} maxLength={40} />
              </Field>
              <Field label="Make" htmlFor="brand">
                <Input id="brand" name="brand" defaultValue={p?.brand} maxLength={80} />
              </Field>
              <Field label="Spec line" htmlFor="spec" hint="One line: colours, rating, size">
                <Input id="spec" name="spec" defaultValue={p?.spec} maxLength={160} />
              </Field>
              <Field label="Description (optional)" htmlFor="description" className="sm:col-span-2">
                <Textarea id="description" name="description" defaultValue={p?.description} rows={3} maxLength={2000} />
              </Field>
            </div>
          </Section>

          <Section title="Price" description="Including VAT, in shillings.">
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="Selling price" htmlFor="price" error={err("price")}>
                <Input id="price" name="price" inputMode="decimal" defaultValue={p ? String(p.priceCents / 100) : ""} required className="price text-base" />
              </Field>
              <Field label="Was (optional)" htmlFor="wasPrice" error={err("wasPrice")} hint="Shows the price as reduced">
                <Input id="wasPrice" name="wasPrice" inputMode="decimal" defaultValue={p?.wasPriceCents != null ? String(p.wasPriceCents / 100) : ""} />
              </Field>
              {showCost && (
                <Field label="Cost price" htmlFor="cost" error={err("cost")} hint="Only you and those you allow see this">
                  <Input id="cost" name="cost" inputMode="decimal" defaultValue={p?.costCents != null ? String(p.costCents / 100) : ""} />
                </Field>
              )}
            </div>
          </Section>

          <Section title="Photo">
            <ImageField defaultUrl={p?.imageUrl ?? null} />
          </Section>
        </div>

        <div className="space-y-6">
          <Section title="Codes and shelf">
            <div className="grid gap-4">
              <Field label="Shop code" htmlFor="sku" error={err("sku")} hint="Typed or scanned at the till. Leave empty to make one up.">
                <Input id="sku" name="sku" defaultValue={p?.sku} maxLength={40} className="spec uppercase" />
              </Field>
              <Field label="Barcode (optional)" htmlFor="barcode" error={err("barcode")} hint="Click here and scan the product, or type the numbers">
                <Input id="barcode" name="barcode" defaultValue={p?.barcode} maxLength={40} className="spec" />
              </Field>
              <Field label="Shelf or bin" htmlFor="binLocation" hint="Printed on pick lists, like A1-02">
                <Input id="binLocation" name="binLocation" defaultValue={p?.binLocation} maxLength={30} className="spec uppercase" />
              </Field>
            </div>
          </Section>

          <Section title="Stock and the website">
            <div className="grid gap-4">
              {!p && canStock && (
                <Field label="On the shelf now (optional)" htmlFor="openingStock" error={err("openingStock")} hint="Leave empty if you don't count this one">
                  <Input id="openingStock" name="openingStock" inputMode="numeric" />
                </Field>
              )}
              {p && (
                <p className="text-sm text-navy">
                  {p.stock == null ? "Stock isn't counted." : `${p.stock} in stock.`}{" "}
                  {canStock && (
                    <Link to={`/dashboard/stock?product=${p.id}`} className="font-semibold text-brand hover:underline">
                      Receive or count
                    </Link>
                  )}
                </p>
              )}
              <div className="grid grid-cols-2 gap-4">
                <Field label="Alert when down to" htmlFor="lowStockAt" error={err("lowStockAt")}>
                  <Input id="lowStockAt" name="lowStockAt" inputMode="numeric" defaultValue={String(p?.lowStockAt ?? 5)} />
                </Field>
                <Field label="Most per online order" htmlFor="maxPerOrder" error={err("maxPerOrder")}>
                  <Input id="maxPerOrder" name="maxPerOrder" inputMode="numeric" defaultValue={String(p?.maxPerOrder ?? 50)} />
                </Field>
              </div>
              <label className="flex items-start gap-3">
                <input type="checkbox" name="isOnline" defaultChecked={p ? p.isOnline : true} className="mt-0.5 size-4 accent-[var(--color-brand)]" />
                <span className="text-sm">
                  <span className="block font-medium text-navy">Sell it on the website</span>
                  <span className="block text-xs text-steel">Untick for till-only items, like cut lengths or trade lines.</span>
                </span>
              </label>
              <label className="flex items-start gap-3">
                <input type="checkbox" name="isFeatured" defaultChecked={p?.isFeatured ?? false} className="mt-0.5 size-4 accent-[var(--color-brand)]" />
                <span className="text-sm">
                  <span className="block font-medium text-navy">Show on the home page</span>
                  <span className="block text-xs text-steel">Under “Popular at the counter”.</span>
                </span>
              </label>
            </div>
          </Section>

          <div className="flex flex-wrap gap-2">
            <button type="submit" className="btn btn-primary btn-lg flex-1" disabled={saving}>
              {saving && <Loader2 className="size-4 animate-spin" aria-hidden />}
              {p ? "Save changes" : "Add product"}
            </button>
            {!p && (
              <button type="submit" name="another" value="1" className="btn btn-outline btn-lg" disabled={saving}>
                Add and start another
              </button>
            )}
          </div>
        </div>
      </Form>

      {p && (
        <div className="mt-8 grid gap-6 xl:grid-cols-[1.5fr_1fr]">
          {movements.length > 0 ? (
            <Section title="Recent stock changes">
              <ul className="divide-y divide-line text-sm">
                {movements.map((m) => (
                  <li key={m.id} className="flex items-center justify-between gap-3 py-2">
                    <span>
                      <span className="text-navy">{REASON_LABEL[m.reason] ?? m.reason}</span>
                      <span className="block text-xs text-steel">
                        {[m.ref, m.note, m.actor].filter(Boolean).join(", ")}. {stampLabel(m.createdAt, new Date(now), "Africa/Nairobi")}
                      </span>
                    </span>
                    <span className={cn("spec font-semibold", m.change > 0 ? "text-go" : m.change < 0 ? "text-signal-deep" : "text-steel")}>
                      {m.change > 0 ? "+" : ""}
                      {m.change}
                      {m.stockAfter != null && <span className="ml-2 font-normal text-steel">= {m.stockAfter}</span>}
                    </span>
                  </li>
                ))}
              </ul>
            </Section>
          ) : (
            <div />
          )}
          <Section title={p.isActive ? "Stop selling it" : "Sell it again"}>
            <p className="text-sm text-steel">
              {p.isActive
                ? "Archiving takes it off the website and the till. Old receipts and reports keep it. You can restore it later."
                : `Restoring puts it back on the till${p.isOnline ? " and the website" : ""} at ${ksh(p.priceCents)}.`}
            </p>
            <Form method="post" className="mt-3">
              <input type="hidden" name="intent" value={p.isActive ? "archive" : "restore"} />
              <button type="submit" className="btn btn-outline">
                {p.isActive ? <Archive className="size-4" aria-hidden /> : <ArchiveRestore className="size-4" aria-hidden />}
                {p.isActive ? "Archive" : "Restore"}
              </button>
            </Form>
          </Section>
        </div>
      )}
    </>
  );
}
