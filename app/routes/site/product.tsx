import { Clock, Phone } from "lucide-react";
import { data, Link, redirect } from "react-router";
import { AddToCart, Price, ProductPlate, StockLabel } from "~/components/site/product";
import { getPublicProduct, getRelated } from "~/lib/db.server";
import { telHref } from "~/lib/phone";
import { idFromSlug, orderableQuantity, productHref } from "~/lib/slug";
import type { Route } from "./+types/product";
import { useSite } from "./layout";

export async function loader({ params, request, context }: Route.LoaderArgs) {
  const db = context.cloudflare.env.DB;
  const id = idFromSlug(params.slug);
  const product = id ? await getPublicProduct(db, id) : null;
  if (!product) throw data("We don't sell that product online any more.", { status: 404 });
  // Old or shortened links: send them to the product's current address.
  const canonical = productHref(product);
  if (new URL(request.url).pathname !== canonical) throw redirect(canonical, 301);
  return { product, related: await getRelated(db, product, 4), origin: new URL(request.url).origin };
}

export const meta: Route.MetaFunction = ({ data }) => {
  if (!data) return [{ title: "Product not found | Laxmi Hari" }];
  const p = data.product;
  const out = p.stock != null && p.stock <= 0;
  return [
    { title: `${p.name} | Laxmi Hari, Mombasa` },
    { name: "description", content: `${p.name}${p.brand ? ` by ${p.brand}` : ""}${p.spec ? `, ${p.spec}` : ""}. Order online and collect from Laxmi Hari in Mombasa.` },
    { tagName: "link", rel: "canonical", href: `${data.origin}${productHref(p)}` },
    {
      "script:ld+json": {
        "@context": "https://schema.org",
        "@type": "Product",
        name: p.name,
        sku: p.sku,
        ...(p.brand ? { brand: { "@type": "Brand", name: p.brand } } : {}),
        ...(p.description ? { description: p.description } : {}),
        offers: {
          "@type": "Offer",
          priceCurrency: "KES",
          price: (p.priceCents / 100).toFixed(2),
          availability: out ? "https://schema.org/OutOfStock" : "https://schema.org/InStock",
          availableDeliveryMethod: "https://schema.org/OnSitePickup",
        },
      },
    },
  ];
};

export default function ProductPage({ loaderData }: Route.ComponentProps) {
  const { product: p, related } = loaderData;
  const { ordering, settings } = useSite();
  const max = orderableQuantity(p);

  return (
    <div className="mx-auto max-w-7xl px-4 pt-6 pb-16 sm:px-6">
      <nav aria-label="Breadcrumb" className="text-sm text-steel">
        <ol className="flex flex-wrap items-center gap-x-2">
          <li>
            <Link to="/shop" className="hover:text-brand">
              Shop
            </Link>
          </li>
          <li aria-hidden>/</li>
          <li>
            <Link to={`/shop/${p.categorySlug}`} className="hover:text-brand">
              {p.categoryName}
            </Link>
          </li>
        </ol>
      </nav>

      <div className="mt-6 grid gap-8 lg:grid-cols-[1fr_1.1fr] lg:gap-14">
        {/* A photo if the shop has added one; otherwise the product's rating plate. */}
        {p.imageUrl ? (
          <img src={p.imageUrl} alt={p.name} width={800} height={800} className="aspect-square w-full rounded-lg border border-line bg-white object-contain" />
        ) : (
          <div className="plate self-start">
            <div className="plate-head">
              <span>{p.categoryName}</span>
              <span>Laxmi Hari, Mombasa</span>
            </div>
            <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-3 px-5 py-6 sm:px-8 sm:py-8">
              <dt className="text-sm text-steel">Code</dt>
              <dd className="spec text-lg font-semibold text-navy">{p.sku}</dd>
              {p.brand && (
                <>
                  <dt className="text-sm text-steel">Make</dt>
                  <dd className="spec text-lg font-semibold text-navy">{p.brand}</dd>
                </>
              )}
              {p.spec && (
                <>
                  <dt className="text-sm text-steel">Spec</dt>
                  <dd className="spec text-lg font-semibold text-navy">{p.spec}</dd>
                </>
              )}
              <dt className="text-sm text-steel">Sold as</dt>
              <dd className="spec text-lg font-semibold text-navy">{p.unitLabel}</dd>
              {p.barcode && (
                <>
                  <dt className="text-sm text-steel">Barcode</dt>
                  <dd className="spec text-lg text-navy">{p.barcode}</dd>
                </>
              )}
            </dl>
            <div className="h-2 bg-[repeating-linear-gradient(135deg,var(--color-signal)_0_10px,#fff_10px_20px)]" aria-hidden />
          </div>
        )}

        <div>
          <h1 className="stamp-sm text-3xl text-navy sm:text-4xl">{p.name}</h1>
          {(p.brand || p.spec) && <p className="spec mt-2 text-lg text-steel">{[p.brand, p.spec].filter(Boolean).join(", ")}</p>}

          <div className="mt-6 flex flex-wrap items-end gap-x-6 gap-y-2">
            <Price cents={p.priceCents} was={p.wasPriceCents} className="text-4xl" />
            <span className="spec pb-1 text-steel">{p.unitLabel}, VAT included</span>
          </div>
          <StockLabel stock={p.stock} lowStockAt={p.lowStockAt} className="mt-3 text-base" />

          <div className="mt-6 flex flex-wrap items-center gap-3">
            {ordering.acceptingOrders ? <AddToCart product={p} size="lg" className="min-w-44" /> : <p className="rounded-md bg-warn-soft px-4 py-3 text-warn">{ordering.pauseMessage}</p>}
          </div>

          {max > 0 && ordering.acceptingOrders && (
            <p className="mt-4 flex items-center gap-2 text-sm text-steel">
              <Clock className="size-4" aria-hidden />
              Ready to collect in about {ordering.timing.prepMinutes} minutes while we're open. Pay when you collect.
            </p>
          )}

          {p.description && <p className="mt-8 max-w-prose leading-relaxed whitespace-pre-line text-navy">{p.description}</p>}

          <div className="mt-8 rounded-lg border border-line bg-white p-4 text-sm text-steel">
            {max > 0 && max === p.maxPerOrder ? `Online orders take up to ${p.maxPerOrder} of this. ` : ""}
            Need more, a different size or advice on what to buy? Ask the counter
            {settings.phone ? (
              <>
                {": "}
                <a href={telHref(settings.phone)} className="inline-flex items-center gap-1 font-semibold text-brand hover:underline">
                  <Phone className="size-3.5" aria-hidden />
                  {settings.phone}
                </a>
              </>
            ) : (
              "."
            )}
          </div>
        </div>
      </div>

      {related.length > 0 && (
        <section className="mt-16" aria-labelledby="related-title">
          <div className="flex items-end justify-between gap-4">
            <h2 id="related-title" className="stamp-sm text-2xl text-navy">
              More from {p.categoryName}
            </h2>
            <Link to={`/shop/${p.categorySlug}`} className="text-sm font-semibold text-brand hover:underline">
              See the aisle
            </Link>
          </div>
          <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {related.map((r) => (
              <ProductPlate key={r.id} product={r} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
