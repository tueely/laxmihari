// Products and prices: everything the shop sells, with quick price changes.

import { Check, PackagePlus, Pencil, Search } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Form, Link, useFetcher, useNavigation } from "react-router";
import { EmptyState, PageHeader } from "~/components/staff/common";
import { requireStaff } from "~/lib/auth.server";
import { getCategories, listProducts } from "~/lib/db.server";
import { fail, ok } from "~/lib/form.server";
import { ksh, parseKsh } from "~/lib/money";
import { setPrice } from "~/lib/products.server";
import { actorLabel, can } from "~/lib/roles";
import { cn } from "~/lib/utils";
import type { Route } from "./+types/products";

const VIEWS = [
  { value: "", label: "On sale" },
  { value: "low", label: "Running low" },
  { value: "out", label: "Out of stock" },
  { value: "uncounted", label: "Not counted" },
  { value: "hidden", label: "Till only" },
  { value: "archived", label: "Archived" },
];

export async function loader({ request, context }: Route.LoaderArgs) {
  const env = context.cloudflare.env;
  const user = await requireStaff(request, env, "products");
  const url = new URL(request.url);
  const q = (url.searchParams.get("q") ?? "").trim().slice(0, 60);
  const aisle = Number(url.searchParams.get("aisle")) || undefined;
  const view = url.searchParams.get("view") ?? "";
  const [products, categories] = await Promise.all([listProducts(env.DB, { q, categoryId: aisle, view }), getCategories(env.DB, { includeHidden: true })]);
  const showCost = can(user, "costs");
  return {
    q,
    aisle: aisle ?? null,
    view,
    categories: categories.map((c) => ({ id: c.id, name: c.name })),
    products: products.map((p) => ({ ...p, costCents: showCost ? p.costCents : null })),
    showCost,
  };
}

export async function action({ request, context }: Route.ActionArgs) {
  const env = context.cloudflare.env;
  const user = await requireStaff(request, env, "products");
  const form = await request.formData();
  if (form.get("intent") !== "price") return fail("Unknown action.");
  const price = parseKsh(String(form.get("price") ?? ""));
  if (price == null) return fail("Enter the price in shillings.");
  const problem = await setPrice(env.DB, Number(form.get("id")), price, actorLabel(user));
  return problem ? fail(problem) : ok(`Price changed to ${ksh(price)}`);
}

export const meta: Route.MetaFunction = () => [{ title: "Products and prices | Laxmi Hari" }];

export default function Products({ loaderData }: Route.ComponentProps) {
  const { q, aisle, view, categories, products, showCost } = loaderData;
  const nav = useNavigation();
  const qs = (patch: Record<string, string | null>) => {
    const p = new URLSearchParams();
    const merged = { q, aisle: aisle ? String(aisle) : "", view, ...patch };
    for (const [k, v] of Object.entries(merged)) if (v) p.set(k, v);
    const s = p.toString();
    return s ? `?${s}` : "?";
  };

  return (
    <>
      <PageHeader title="Products and prices" description="What the till and the website sell. Prices include VAT. Changes show on the website and the till at once.">
        <Link to="/dashboard/products/new" className="btn btn-primary">
          <PackagePlus className="size-4" aria-hidden />
          Add a product
        </Link>
      </PageHeader>

      <div className="no-print flex flex-wrap items-center gap-2">
        <Form method="get" className="relative min-w-60 flex-1 sm:max-w-sm">
          {aisle && <input type="hidden" name="aisle" value={aisle} />}
          {view && <input type="hidden" name="view" value={view} />}
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-steel" aria-hidden />
          <input name="q" defaultValue={q} placeholder="Name, size, code or barcode" aria-label="Search products" className="h-10 w-full rounded-md border border-line bg-white pl-9 text-sm" />
        </Form>
        <Form method="get">
          {q && <input type="hidden" name="q" value={q} />}
          {view && <input type="hidden" name="view" value={view} />}
          <select
            name="aisle"
            defaultValue={aisle ?? ""}
            onChange={(e) => e.currentTarget.form?.requestSubmit()}
            aria-label="Aisle"
            className="h-10 rounded-md border border-line bg-white px-2 text-sm text-navy"
          >
            <option value="">All aisles</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </Form>
      </div>
      <div className="no-print scroll-row mt-3">
        {VIEWS.map((v) => (
          <Link key={v.value} to={qs({ view: v.value || null })} className="chip" aria-current={view === v.value ? "page" : undefined}>
            {v.label}
          </Link>
        ))}
      </div>

      <div className={cn("mt-4", nav.state === "loading" && "opacity-60")}>
        {products.length === 0 ? (
          <EmptyState title="No products here">{q ? "Nothing matches that search." : "Add a product, or choose another filter."}</EmptyState>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-line bg-white">
            <table className="w-full min-w-[46rem] text-sm">
              <thead className="bg-paper text-left text-xs text-steel">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Product</th>
                  <th className="px-2 py-2.5 font-medium">Code</th>
                  <th className="px-2 py-2.5 font-medium">Stock</th>
                  {showCost && <th className="px-2 py-2.5 text-right font-medium">Cost</th>}
                  <th className="px-4 py-2.5 text-right font-medium">Price</th>
                  <th className="px-2 py-2.5">
                    <span className="sr-only">Edit</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {products.map((p) => (
                  <tr key={p.id} className="hover:bg-brand-soft/30">
                    <td className="px-4 py-2.5">
                      <Link to={`/dashboard/products/${p.id}`} className="font-medium text-navy hover:text-brand">
                        {p.name}
                      </Link>
                      <span className="block text-xs text-steel">
                        {p.categoryName}
                        {!p.isOnline && p.isActive ? ", till only" : ""}
                        {p.isFeatured ? ", on the home page" : ""}
                      </span>
                    </td>
                    <td className="spec px-2 py-2.5 text-steel">
                      {p.sku}
                      {p.binLocation && <span className="block text-xs">Shelf {p.binLocation}</span>}
                    </td>
                    <td className="px-2 py-2.5">
                      <StockCell stock={p.stock} low={p.lowStockAt} />
                    </td>
                    {showCost && <td className="spec px-2 py-2.5 text-right text-steel">{p.costCents != null ? ksh(p.costCents) : "Not set"}</td>}
                    <td className="px-4 py-2.5 text-right">
                      <PriceCell id={p.id} cents={p.priceCents} was={p.wasPriceCents} />
                    </td>
                    <td className="px-2 py-2.5 text-right">
                      <Link to={`/dashboard/products/${p.id}`} className="inline-flex size-9 items-center justify-center rounded-md text-steel hover:bg-brand-soft hover:text-navy" aria-label={`Edit ${p.name}`}>
                        <Pencil className="size-4" aria-hidden />
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="mt-2 text-xs text-steel">{products.length} products. Click a price to change it.</p>
      </div>
    </>
  );
}

function StockCell({ stock, low }: { stock: number | null; low: number }) {
  if (stock == null) return <span className="text-steel">Not counted</span>;
  return <span className={cn("spec font-semibold", stock <= 0 ? "text-signal" : stock <= low ? "text-warn" : "text-navy")}>{stock <= 0 ? `${stock} (out)` : stock}</span>;
}

/** The price, which turns into a box to type a new one. */
function PriceCell({ id, cents, was }: { id: number; cents: number; was: number | null }) {
  const fetcher = useFetcher<typeof action>();
  const [editing, setEditing] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (editing) input.current?.select();
  }, [editing]);
  useEffect(() => {
    if (fetcher.state === "idle" && fetcher.data?.ok) setEditing(false);
  }, [fetcher.state, fetcher.data]);

  const pending = fetcher.formData ? parseKsh(String(fetcher.formData.get("price"))) : null;
  if (!editing) {
    return (
      <button type="button" onClick={() => setEditing(true)} className="price rounded px-1.5 py-0.5 text-navy hover:bg-brand-soft" aria-label={`Change price, now ${ksh(cents)}`}>
        {ksh(pending ?? cents)}
        {was != null && was > cents && <s className="spec ml-1.5 text-xs font-normal text-steel">{ksh(was)}</s>}
      </button>
    );
  }
  return (
    <fetcher.Form method="post" className="inline-flex items-center gap-1">
      <input type="hidden" name="intent" value="price" />
      <input type="hidden" name="id" value={id} />
      <input
        ref={input}
        name="price"
        defaultValue={String(cents / 100)}
        inputMode="decimal"
        aria-label="New price in shillings"
        className="price h-9 w-28 rounded-md border border-brand px-2 text-right"
        onKeyDown={(e) => e.key === "Escape" && setEditing(false)}
      />
      <button type="submit" className="inline-flex size-9 items-center justify-center rounded-md bg-brand text-white" aria-label="Save the price">
        <Check className="size-4" aria-hidden />
      </button>
      {fetcher.data && !fetcher.data.ok && <span className="text-xs text-signal-deep">{fetcher.data.error}</span>}
    </fetcher.Form>
  );
}
