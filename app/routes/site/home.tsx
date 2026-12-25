import { Cable, Lightbulb, MessageCircle, Phone, Plug, Wrench } from "lucide-react";
import { Link } from "react-router";
import { CableSection } from "~/components/site/cable";
import { ProductPlate } from "~/components/site/product";
import { LiveSearch } from "~/components/site/search-box";
import { getFeatured } from "~/lib/db.server";
import { ksh } from "~/lib/money";
import { telHref, whatsappHref } from "~/lib/phone";
import { groupedHours } from "~/lib/time";
import type { Route } from "./+types/home";
import { useSite } from "./layout";

export async function loader({ context }: Route.LoaderArgs) {
  return { featured: await getFeatured(context.cloudflare.env.DB, 9) };
}

export const meta: Route.MetaFunction = () => [
  { title: "Laxmi Hari | Electrical and hardware supplies, Mombasa" },
  {
    name: "description",
    content: "Order cable, switches, breakers, lighting, fans, solar and tools from Laxmi Hari in Mombasa. Collect at the counter and pay by M-Pesa, cash or card.",
  },
];

const SUGGESTIONS = ["2.5mm cable", "13A socket", "MCB", "LED bulb", "Floodlight", "Ceiling fan"];

export default function Home({ loaderData }: Route.ComponentProps) {
  const { featured } = loaderData;
  const { settings, hours, aisles, ordering, status } = useSite();
  const prep = ordering.timing.prepMinutes;
  const mapUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(settings.map_query || `${settings.shop_name} ${settings.city}`)}`;

  return (
    <>
      {/* Hero: search first, because most visitors arrive knowing what they need. */}
      <section className="on-dark relative z-10 bg-brand text-white">
        <div className="mx-auto grid max-w-7xl gap-10 px-4 pt-10 pb-14 sm:px-6 sm:pt-14 lg:grid-cols-[1.35fr_1fr] lg:items-center lg:gap-14 lg:pb-20">
          <div>
            <h1 className="stamp text-[2.6rem] sm:text-6xl lg:text-[4.4rem]">
              Order ahead.
              <br />
              Collect at the counter.
            </h1>
            <p className="mt-5 max-w-xl text-lg leading-relaxed text-white/85">
              Cable, switches, breakers, lighting and tools from Laxmi Hari in {settings.city || "Mombasa"}. We pick your order in about {prep} minutes, and you pay when you
              collect.
            </p>
            {!ordering.acceptingOrders && (
              <p className="mt-5 max-w-xl rounded-md bg-white/10 px-4 py-3 text-white ring-1 ring-white/25">{ordering.pauseMessage} You can still browse prices and stock.</p>
            )}
            <div className="mt-8 max-w-2xl">
              <LiveSearch suggestions={SUGGESTIONS} />
            </div>
          </div>

          <figure className="mx-auto hidden w-full max-w-[22rem] sm:block lg:max-w-none">
            <CableSection className="w-full drop-shadow-[0_24px_40px_rgba(4,12,40,0.45)]" />
            <figcaption className="spec mt-4 text-center text-sm text-white/70">3-core flex, cut through: brown live, blue neutral, green and yellow earth.</figcaption>
          </figure>
        </div>
      </section>

      {/* Aisles */}
      <section className="mx-auto max-w-7xl px-4 py-14 sm:px-6" aria-labelledby="aisles-title">
        <div className="flex items-end justify-between gap-4">
          <h2 id="aisles-title" className="stamp-sm text-2xl text-navy sm:text-3xl">
            Shop by aisle
          </h2>
          <Link to="/shop" className="text-sm font-semibold text-brand hover:underline">
            All products
          </Link>
        </div>
        <ul className="mt-6 grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 lg:grid-cols-4">
          {aisles.map((a) => (
            <li key={a.id}>
              <Link to={`/shop/${a.slug}`} prefetch="intent" className="group block overflow-hidden rounded-lg border border-line bg-white hover:border-brand">
                <div className="aspect-[4/3] overflow-hidden bg-brand-soft">
                  {a.imageUrl && (
                    <img
                      src={a.imageUrl}
                      alt=""
                      loading="lazy"
                      width={450}
                      height={338}
                      className="size-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                    />
                  )}
                </div>
                <div className="px-3 py-3 sm:px-4">
                  <h3 className="leading-snug font-semibold text-navy group-hover:text-brand">{a.name}</h3>
                  <p className="spec mt-0.5 text-sm text-steel">
                    {a.productCount} {a.productCount === 1 ? "product" : "products"}
                    {a.fromCents != null ? `, from ${ksh(a.fromCents)}` : ""}
                  </p>
                </div>
              </Link>
            </li>
          ))}
          <li>
            <Link to="/shop" className="group flex h-full flex-col overflow-hidden rounded-lg border border-line bg-white hover:border-brand">
              <div className="flex aspect-[4/3] items-center justify-center bg-brand-soft text-brand/80 transition-colors duration-300 group-hover:text-brand" aria-hidden>
                <div className="grid grid-cols-2 gap-3 transition-transform duration-300 group-hover:scale-[1.03] sm:gap-4">
                  {[Cable, Lightbulb, Plug, Wrench].map((Icon, i) => (
                    <span key={i} className="flex size-10 items-center justify-center rounded-md bg-white/80 shadow-xs ring-1 ring-brand/10 sm:size-12">
                      <Icon className="size-5 sm:size-6" />
                    </span>
                  ))}
                </div>
              </div>
              <div className="px-3 py-3 sm:px-4">
                <h3 className="leading-snug font-semibold text-navy group-hover:text-brand">Everything</h3>
                <p className="spec mt-0.5 text-sm text-steel">The full price list, with stock</p>
              </div>
            </Link>
          </li>
        </ul>
      </section>

      {/* Popular */}
      {featured.length > 0 && (
        <section className="border-y border-line bg-white" aria-labelledby="popular-title">
          <div className="mx-auto max-w-7xl px-4 py-14 sm:px-6">
            <h2 id="popular-title" className="stamp-sm text-2xl text-navy sm:text-3xl">
              Popular at the counter
            </h2>
            <p className="mt-2 max-w-2xl text-steel">What electricians and homeowners pick up most. Prices include VAT.</p>
            <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {featured.map((p) => (
                <ProductPlate key={p.id} product={p} />
              ))}
            </div>
          </div>
        </section>
      )}

      {/* How collection works: a real sequence, so it's numbered. */}
      <section id="collection" className="mx-auto max-w-7xl px-4 py-14 sm:px-6" aria-labelledby="collection-title">
        <h2 id="collection-title" className="stamp-sm text-2xl text-navy sm:text-3xl">
          How collection works
        </h2>
        <ol className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { title: "Add what you need", body: "Search or browse the aisles. Stock is live, so what you see is on the shelf." },
            { title: "Choose a time", body: `As soon as possible (about ${prep} minutes while we're open), or a time in the next few days.` },
            { title: "We pick it", body: "Your order page shows when it's ready. Keep the link, or find it under Your orders." },
            { title: "Pay and collect", body: "Give your order number at the counter. Pay by M-Pesa, cash or card and take a receipt." },
          ].map((step, i) => (
            <li key={step.title} className="relative border-t-4 border-brand pt-4">
              <span className="spec text-sm font-semibold text-signal">Step {i + 1}</span>
              <h3 className="mt-1 text-lg font-semibold text-navy">{step.title}</h3>
              <p className="mt-1.5 text-steel">{step.body}</p>
            </li>
          ))}
        </ol>
        <div className="mt-10 flex flex-col gap-4 rounded-lg bg-navy p-6 text-white sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="stamp-sm text-xl">Buying for a site or a whole job?</h3>
            <p className="mt-1 max-w-xl text-white/75">Online orders have a limit on each item. For rolls by the dozen, trade quantities or anything we don't list, talk to the counter.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {settings.phone && (
              <a href={telHref(settings.phone)} className="btn btn-light">
                <Phone className="size-4" aria-hidden />
                Call the counter
              </a>
            )}
            {settings.whatsapp && (
              <a
                href={whatsappHref(settings.whatsapp, "Hello Laxmi Hari, I'd like a quote for: ")}
                target="_blank"
                rel="noreferrer"
                className="btn border border-white/40 text-white hover:bg-white/10"
              >
                <MessageCircle className="size-4" aria-hidden />
                WhatsApp a list
              </a>
            )}
          </div>
        </div>
      </section>

      {/* Visit */}
      <section id="visit" className="border-t border-line bg-white" aria-labelledby="visit-title">
        <div className="mx-auto grid max-w-7xl gap-8 px-4 py-14 sm:px-6 lg:grid-cols-2 lg:items-center">
          <img src="/images/counter.webp" alt="Shelves of a hardware shop" loading="lazy" width={900} height={675} className="aspect-[4/3] w-full rounded-lg object-cover" />
          <div>
            <h2 id="visit-title" className="stamp-sm text-2xl text-navy sm:text-3xl">
              Find the counter
            </h2>
            <p className="mt-2 text-steel">
              {[settings.address_line, settings.city].filter(Boolean).join(", ") || "Mombasa"}. {status.label}.
            </p>
            <dl className="mt-6 max-w-sm space-y-2">
              {groupedHours(hours).map((g) => (
                <div key={g.label} className="flex justify-between gap-6 border-b border-line pb-2">
                  <dt className="text-navy">{g.label}</dt>
                  <dd className="spec font-semibold text-navy">{g.text}</dd>
                </div>
              ))}
            </dl>
            <div className="mt-6 flex flex-wrap gap-2">
              <a href={mapUrl} target="_blank" rel="noreferrer" className="btn btn-primary">
                Get directions
              </a>
              {settings.phone && (
                <a href={telHref(settings.phone)} className="btn btn-outline">
                  <Phone className="size-4" aria-hidden />
                  {settings.phone}
                </a>
              )}
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
