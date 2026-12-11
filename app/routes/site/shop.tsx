// The shop: a price list grouped by aisle, with live stock. /shop shows every
// aisle, /shop/cables one, and ?q= searches (2.5mm, 2.5 mm² and 2,5mm all match).

import { Search, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { data, Form, Link, useNavigation, useSubmit } from "react-router";
import { ProductRow } from "~/components/site/product";
import { getShop } from "~/lib/db.server";
import { telHref } from "~/lib/phone";
import { cn } from "~/lib/utils";
import type { Route } from "./+types/shop";
import { useSite } from "./layout";

export async function loader({ request, params, context }: Route.LoaderArgs) {
  const db = context.cloudflare.env.DB;
  const q = (new URL(request.url).searchParams.get("q") ?? "").trim().slice(0, 80);
  const slug = "aisle" in params ? params.aisle : undefined;
  const shop = await getShop(db, { categorySlug: slug, q });
  const aisle = slug ? (shop.find((c) => c.slug === slug) ?? null) : null;
  if (slug && !aisle) throw data("That aisle doesn't exist.", { status: 404 });
  const sections = aisle ? [aisle] : shop.filter((c) => c.products.length > 0);
  return {
    q,
    aisle: aisle ? { slug: aisle.slug, name: aisle.name, description: aisle.description, imageUrl: aisle.imageUrl } : null,
    sections,
    total: sections.reduce((n, c) => n + c.products.length, 0),
  };
}

export const meta: Route.MetaFunction = ({ data }) => {
  const name = data?.aisle?.name ?? (data?.q ? `“${data.q}”` : "All products");
  return [
    { title: `${name} | Laxmi Hari, Mombasa` },
    { name: "description", content: data?.aisle?.description || "Prices and live stock for everything Laxmi Hari sells online. Order ahead and collect in Mombasa." },
    ...(data?.q ? [{ name: "robots", content: "noindex" }] : []),
  ];
};

export default function Shop({ loaderData }: Route.ComponentProps) {
  const { q, aisle, sections, total } = loaderData;
  const { aisles, settings } = useSite();
  const submit = useSubmit();
  const navigation = useNavigation();
  const [value, setValue] = useState(q);
  const form = useRef<HTMLFormElement>(null);
  const searching = navigation.state === "loading" && navigation.location?.pathname === (aisle ? `/shop/${aisle.slug}` : "/shop");

  // Keep the box in step with Back and Forward.
  useEffect(() => setValue(q), [q]);

  // Search as you type, without filling the history.
  useEffect(() => {
    if (value.trim() === q) return;
    const t = setTimeout(() => form.current && submit(form.current, { replace: true, preventScrollReset: true }), 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  const title = aisle?.name ?? "All products";
  const here = aisle ? `/shop/${aisle.slug}` : "/shop";

  return (
    <div className="mx-auto max-w-7xl px-4 pt-8 pb-16 sm:px-6">
      <div className="grid gap-10 lg:grid-cols-[14rem_1fr]">
        {/* Aisles, on wide screens. Phones use the row under the header. */}
        <nav aria-label="Aisles" className="hidden lg:block">
          <div className="sticky top-24">
            <h2 className="text-sm font-semibold text-steel">Aisles</h2>
            <ul className="mt-2 space-y-0.5">
              <li>
                <AisleItem to={q ? `/shop?q=${encodeURIComponent(q)}` : "/shop"} active={!aisle}>
                  All products
                </AisleItem>
              </li>
              {aisles.map((a) => (
                <li key={a.slug}>
                  <AisleItem to={`/shop/${a.slug}${q ? `?q=${encodeURIComponent(q)}` : ""}`} active={aisle?.slug === a.slug} count={a.productCount}>
                    {a.name}
                  </AisleItem>
                </li>
              ))}
            </ul>
          </div>
        </nav>

        <div className="min-w-0">
          <h1 className="stamp text-3xl text-navy sm:text-[2.6rem]">{title}</h1>
          {aisle?.description && <p className="mt-3 max-w-2xl text-steel">{aisle.description}</p>}

          <Form ref={form} method="get" action={here} role="search" className="relative mt-6 max-w-xl" preventScrollReset>
            <Search className="pointer-events-none absolute top-1/2 left-3.5 size-5 -translate-y-1/2 text-steel" aria-hidden />
            <input
              type="search"
              name="q"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder={aisle ? `Search ${aisle.name.toLowerCase()}` : "Search by name, size, brand or code"}
              aria-label={aisle ? `Search ${aisle.name}` : "Search all products"}
              className="h-12 w-full rounded-md border border-line bg-white pr-11 pl-11 text-base text-navy placeholder:text-steel/80 focus:border-brand"
            />
            {value && (
              <Link
                to={here}
                replace
                preventScrollReset
                onClick={() => setValue("")}
                className="absolute top-1/2 right-2 flex size-8 -translate-y-1/2 items-center justify-center rounded-md text-steel hover:bg-brand-soft hover:text-navy"
                aria-label="Clear the search"
              >
                <X className="size-4" aria-hidden />
              </Link>
            )}
          </Form>
          <p className="mt-3 text-sm text-steel" aria-live="polite">
            {searching ? "Searching" : q ? `${total} ${total === 1 ? "product matches" : "products match"} “${q}”` : `${total} ${total === 1 ? "product" : "products"}. Prices include VAT.`}
          </p>

          {total === 0 ? (
            <div className="mt-8 rounded-lg border border-dashed border-line bg-white px-6 py-10 text-center">
              <p className="text-lg font-semibold text-navy">{q ? `Nothing matches “${q}”` : "Nothing in this aisle online yet"}</p>
              <p className="mx-auto mt-2 max-w-md text-steel">
                {q ? "Check the spelling or try fewer words. " : ""}We stock more than we list online, so ask the counter
                {settings.phone ? (
                  <>
                    {" on "}
                    <a href={telHref(settings.phone)} className="font-semibold text-brand underline-offset-4 hover:underline">
                      {settings.phone}
                    </a>
                  </>
                ) : null}
                .
              </p>
              {q && (
                <Link to={here} className="btn btn-outline mt-5" onClick={() => setValue("")}>
                  Clear the search
                </Link>
              )}
            </div>
          ) : (
            <div className={cn("mt-6 space-y-12 transition-opacity", searching && "opacity-60")}>
              {sections.map((c) =>
                c.products.length === 0 ? null : (
                  <section key={c.id} aria-labelledby={`aisle-${c.slug}`}>
                    {!aisle && (
                      <div className="mb-1 flex items-baseline justify-between gap-4">
                        <h2 id={`aisle-${c.slug}`} className="stamp-sm text-xl text-navy">
                          <Link to={`/shop/${c.slug}`} className="hover:text-brand">
                            {c.name}
                          </Link>
                        </h2>
                        <span className="spec text-sm text-steel">{c.products.length}</span>
                      </div>
                    )}
                    {aisle && (
                      <h2 id={`aisle-${c.slug}`} className="sr-only">
                        {c.name}
                      </h2>
                    )}
                    <div className="hidden grid-cols-[1fr_9rem_8.5rem_7.5rem] gap-x-4 pb-2 text-xs font-medium text-steel sm:grid">
                      <span>Product</span>
                      <span>Stock</span>
                      <span>Price</span>
                      <span className="sr-only">Add</span>
                    </div>
                    <ul className="border-b border-line">
                      {c.products.map((p) => (
                        <ProductRow key={p.id} product={p} />
                      ))}
                    </ul>
                  </section>
                ),
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function AisleItem({ to, active, count, children }: { to: string; active: boolean; count?: number; children: React.ReactNode }) {
  return (
    <Link
      to={to}
      prefetch="intent"
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex items-center justify-between gap-2 rounded-md px-3 py-2 text-[0.95rem] text-navy hover:bg-white",
        active && "bg-white font-semibold text-brand shadow-[inset_3px_0_0_var(--color-signal)]",
      )}
    >
      <span>{children}</span>
      {count != null && <span className="spec text-xs text-steel">{count}</span>}
    </Link>
  );
}
