// The home page's search: results appear as you type, each with its price,
// stock and an Add button. Enter (or "See all") opens the full results.

import { Loader2, Search } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { Form, Link, useFetcher } from "react-router";
import { AddToCart, Price, StockLabel } from "~/components/site/product";
import { productHref } from "~/lib/slug";
import type { PublicProduct } from "~/lib/types";

export function LiveSearch({ suggestions }: { suggestions: string[] }) {
  const fetcher = useFetcher<{ q: string; results: PublicProduct[] }>();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const listId = useId();
  const term = q.trim();

  useEffect(() => {
    if (term.length < 2) return;
    const t = setTimeout(() => fetcher.load(`/api/search?q=${encodeURIComponent(term)}`), 180);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [term]);

  // Close when clicking elsewhere.
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, []);

  const results = term.length >= 2 && fetcher.data?.q === term ? fetcher.data.results : null;
  const loading = fetcher.state !== "idle";
  const show = open && term.length >= 2;

  return (
    <div ref={box} className="relative" onKeyDown={(e) => e.key === "Escape" && setOpen(false)}>
      <Form method="get" action="/shop" role="search" className="relative">
        <label htmlFor="hero-search" className="sr-only">
          Search the shop
        </label>
        <Search className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-steel" aria-hidden />
        <input
          id="hero-search"
          type="search"
          name="q"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          autoComplete="off"
          placeholder="Try 2.5mm cable, 20A breaker or LED bulb"
          aria-controls={listId}
          aria-expanded={show}
          className="h-14 w-full rounded-lg border-0 bg-white pr-28 pl-12 text-base text-navy shadow-[0_10px_30px_-12px_rgba(5,15,45,0.55)] placeholder:text-steel/80 focus:outline-3 focus:outline-signal sm:h-16 sm:text-lg"
        />
        <button type="submit" className="btn btn-primary absolute top-1/2 right-2 h-10 min-h-10 -translate-y-1/2 sm:h-12">
          {loading ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}
          Search
        </button>
      </Form>

      {show && (
        <div id={listId} className="absolute inset-x-0 top-full z-30 mt-2 overflow-hidden rounded-lg bg-white text-navy shadow-xl ring-1 ring-line">
          {results == null ? (
            <p className="px-4 py-4 text-sm text-steel">Searching</p>
          ) : results.length === 0 ? (
            <p className="px-4 py-4 text-sm text-steel">
              Nothing matches “{term}”. Try fewer words, or call us: we stock more than we list.
            </p>
          ) : (
            <>
              <ul className="max-h-[60vh] divide-y divide-line overflow-y-auto">
                {results.map((p) => (
                  <li key={p.id} className="flex items-center gap-3 px-4 py-3">
                    <div className="min-w-0 flex-1">
                      <Link to={productHref(p)} className="block truncate font-semibold hover:text-brand">
                        {p.name}
                      </Link>
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-3 text-sm">
                        <Price cents={p.priceCents} was={p.wasPriceCents} />
                        <span className="spec text-steel">{p.unitLabel}</span>
                        <StockLabel stock={p.stock} lowStockAt={p.lowStockAt} />
                      </div>
                    </div>
                    <AddToCart product={p} />
                  </li>
                ))}
              </ul>
              <Link to={`/shop?q=${encodeURIComponent(term)}`} className="block border-t border-line bg-paper px-4 py-3 text-sm font-semibold text-brand hover:bg-brand-soft">
                See everything matching “{term}”
              </Link>
            </>
          )}
        </div>
      )}

      {suggestions.length > 0 && (
        <div className="mt-4 flex flex-wrap items-center gap-2 text-sm">
          <span className="text-white/75">Often asked for:</span>
          {suggestions.map((s) => (
            <Link key={s} to={`/shop?q=${encodeURIComponent(s)}`} className="rounded-full border border-white/30 px-3 py-1 text-white hover:border-white hover:bg-white/10">
              {s}
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
