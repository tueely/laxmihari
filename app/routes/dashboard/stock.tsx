// Stock: receive a delivery, count a shelf, write off damage. Scan or search
// products into a list, enter the numbers, save them all at once. Below:
// what's running low and every change, with who made it.

import { Boxes, ClipboardCheck, Loader2, PackageX, Search, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { data, Link, useFetcher, useSearchParams } from "react-router";
import { toast } from "sonner";
import { PageHeader, Section, StatCard } from "~/components/staff/common";
import { requireStaff } from "~/lib/auth.server";
import { getSettings, getTillCatalogue, type TillProduct } from "~/lib/db.server";
import { ksh } from "~/lib/money";
import { actorLabel, can } from "~/lib/roles";
import { matches, searchHaystack, searchTerms } from "~/lib/search";
import { REASON_LABEL } from "~/lib/stock";
import { adjustStock, getLowStock, getMovements, stockValue, type AdjustKind } from "~/lib/stock.server";
import { stampLabel } from "~/lib/time";
import { cn } from "~/lib/utils";
import type { Route } from "./+types/stock";

export async function loader({ request, context }: Route.LoaderArgs) {
  const env = context.cloudflare.env;
  const user = await requireStaff(request, env, "stock");
  const db = env.DB;
  const url = new URL(request.url);
  const history = url.searchParams.get("history") === "sales" ? "sales" : url.searchParams.get("history") === "all" ? undefined : "manual";
  const [catalogue, low, movements, value, settings] = await Promise.all([
    getTillCatalogue(db),
    getLowStock(db, 60),
    getMovements(db, { limit: 60, reason: history }),
    can(user, "costs") ? stockValue(db) : null,
    getSettings(db),
  ]);
  return { products: catalogue.products, low, movements, value, history: history ?? "all", tz: settings.timezone || "Africa/Nairobi", now: Date.now() };
}

type AdjustResponse = { ok: true; message: string; failed: string[] } | { ok: false; error: string };

export async function action({ request, context }: Route.ActionArgs) {
  const env = context.cloudflare.env;
  const user = await requireStaff(request, env, "stock");
  const body = (await request.json().catch(() => null)) as { kind?: AdjustKind; rows?: { productId: number; quantity: number }[]; note?: string } | null;
  const kind = body?.kind;
  if (kind !== "received" && kind !== "count" && kind !== "damaged") return data<AdjustResponse>({ ok: false, error: "Choose receive, count or write off." }, 400);
  const rows = (body?.rows ?? []).slice(0, 200);
  if (!rows.length) return data<AdjustResponse>({ ok: false, error: "Add at least one product." }, 400);
  const note = String(body?.note ?? "").slice(0, 200);
  if (kind === "damaged" && !note.trim()) return data<AdjustResponse>({ ok: false, error: "Say what happened, for the record." }, 400);
  const failed: string[] = [];
  let done = 0;
  for (const r of rows) {
    const result = await adjustStock(env.DB, Number(r.productId), kind, Math.floor(Number(r.quantity)), note, actorLabel(user));
    if (result.ok) done++;
    else failed.push(result.error);
  }
  const verb = kind === "received" ? "Received" : kind === "count" ? "Counted" : "Wrote off";
  return data<AdjustResponse>({ ok: true, message: `${verb} ${done} ${done === 1 ? "product" : "products"}`, failed });
}

export const meta: Route.MetaFunction = () => [{ title: "Stock | Laxmi Hari" }];

const MODES: { kind: AdjustKind; title: string; button: string; help: string; icon: typeof Boxes; qtyLabel: string }[] = [
  { kind: "received", title: "Receive a delivery", button: "Add to stock", help: "Scan or search each product in the delivery and enter how many came.", icon: Boxes, qtyLabel: "Received" },
  { kind: "count", title: "Count a shelf", button: "Save counts", help: "Enter what's actually on the shelf. The difference is recorded.", icon: ClipboardCheck, qtyLabel: "Counted" },
  { kind: "damaged", title: "Write off", button: "Write off", help: "Broken, faulty or missing stock. Say what happened.", icon: PackageX, qtyLabel: "To remove" },
];

export default function Stock({ loaderData }: Route.ComponentProps) {
  const { products, low, movements, value, history, tz, now } = loaderData;
  const [params, setParams] = useSearchParams();
  const initialKind = (["received", "count", "damaged"] as const).find((k) => k === params.get("adjust")) ?? null;
  const [kind, setKind] = useState<AdjustKind | null>(initialKind ?? (params.get("product") ? "received" : null));
  const preset = Number(params.get("product")) || null;

  return (
    <>
      <PageHeader title="Stock" description="Sales and online orders take stock off by themselves. Use this page when goods arrive, when you count, and when something's damaged." />

      <div className="grid gap-3 sm:grid-cols-3">
        {MODES.map((m) => (
          <button
            key={m.kind}
            type="button"
            onClick={() => setKind(kind === m.kind ? null : m.kind)}
            aria-pressed={kind === m.kind}
            className={cn("flex items-start gap-3 rounded-lg border bg-white p-4 text-left hover:border-brand", kind === m.kind ? "border-brand shadow-[inset_0_0_0_1px_var(--color-brand)]" : "border-line")}
          >
            <m.icon className="mt-0.5 size-6 shrink-0 text-brand" aria-hidden />
            <span>
              <span className="block font-semibold text-navy">{m.title}</span>
              <span className="block text-sm text-steel">{m.help}</span>
            </span>
          </button>
        ))}
      </div>

      {kind && (
        <AdjustPanel
          key={kind}
          mode={MODES.find((m) => m.kind === kind)!}
          products={products}
          preset={preset}
          onClose={() => {
            setKind(null);
            if (params.has("product") || params.has("adjust")) setParams({}, { replace: true });
          }}
        />
      )}

      {value && (
        <div className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatCard label="Stock at cost" value={ksh(value.atCostCents)} sub={value.missingCost ? `${value.missingCost} products have no cost price` : "Counted stock only"} />
          <StatCard label="Stock at selling price" value={ksh(value.atPriceCents)} />
          <StatCard label="Running low" value={value.lowCount} tone={value.lowCount ? "warn" : undefined} />
          <StatCard label="Out of stock" value={value.outCount} tone={value.outCount ? "bad" : undefined} />
        </div>
      )}

      <div className="mt-6 grid gap-6 xl:grid-cols-2">
        <Section title="Running low" description="At or under the alert level set on each product. Emptiest first.">
          {low.length === 0 ? (
            <p className="text-sm text-steel">Nothing is low.</p>
          ) : (
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-steel">
                <tr>
                  <th className="pb-2 font-medium">Product</th>
                  <th className="pb-2 font-medium">Shelf</th>
                  <th className="pb-2 text-right font-medium">Left</th>
                  <th className="pb-2 text-right font-medium">Alert at</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {low.map((p) => (
                  <tr key={p.id}>
                    <td className="py-2 pr-2">
                      <Link to={`/dashboard/products/${p.id}`} className="text-navy hover:text-brand">
                        {p.name}
                      </Link>
                      <span className="spec block text-xs text-steel">{p.sku}</span>
                    </td>
                    <td className="spec py-2 text-steel">{p.binLocation}</td>
                    <td className={cn("spec py-2 text-right font-semibold", p.stock <= 0 ? "text-signal" : "text-warn")}>{p.stock}</td>
                    <td className="spec py-2 text-right text-steel">{p.lowStockAt}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Section>

        <Section
          title="Stock changes"
          actions={
            <div className="flex gap-1">
              {[
                ["manual", "Deliveries and counts"],
                ["sales", "Sales and orders"],
                ["all", "Everything"],
              ].map(([v, l]) => (
                <Link key={v} to={`?history=${v}`} className="chip text-xs" aria-current={history === v ? "page" : undefined} preventScrollReset>
                  {l}
                </Link>
              ))}
            </div>
          }
        >
          {movements.length === 0 ? (
            <p className="text-sm text-steel">No changes yet.</p>
          ) : (
            <ul className="divide-y divide-line text-sm">
              {movements.map((m) => (
                <li key={m.id} className="flex items-start justify-between gap-3 py-2">
                  <span className="min-w-0">
                    <span className="block truncate text-navy">{m.productName}</span>
                    <span className="block text-xs text-steel">
                      {REASON_LABEL[m.reason] ?? m.reason}
                      {m.ref ? `, ${m.ref}` : ""}
                      {m.note ? `: ${m.note}` : ""}. {m.actor}, {stampLabel(m.createdAt, new Date(now), tz)}
                    </span>
                  </span>
                  <span className={cn("spec shrink-0 font-semibold", m.change > 0 ? "text-go" : m.change < 0 ? "text-signal-deep" : "text-steel")}>
                    {m.change > 0 ? "+" : ""}
                    {m.change}
                    {m.stockAfter != null && <span className="ml-1.5 font-normal text-steel">= {m.stockAfter}</span>}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Section>
      </div>
    </>
  );
}

function AdjustPanel({ mode, products, preset, onClose }: { mode: (typeof MODES)[number]; products: TillProduct[]; preset: number | null; onClose: () => void }) {
  const fetcher = useFetcher<AdjustResponse>();
  const [rows, setRows] = useState<{ productId: number; quantity: string }[]>(() => (preset ? [{ productId: preset, quantity: "" }] : []));
  const [query, setQuery] = useState("");
  const [note, setNote] = useState("");
  const search = useRef<HTMLInputElement>(null);
  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const haystacks = useMemo(() => new Map(products.map((p) => [p.id, searchHaystack(p)])), [products]);
  const terms = searchTerms(query);
  const results = terms.length ? products.filter((p) => matches(haystacks.get(p.id)!, terms)).slice(0, 8) : [];
  const busy = fetcher.state !== "idle";

  useEffect(() => search.current?.focus(), []);
  useEffect(() => {
    if (fetcher.state !== "idle" || !fetcher.data) return;
    if (fetcher.data.ok) {
      toast.success(fetcher.data.message);
      for (const f of fetcher.data.failed) toast.error(f);
      if (!fetcher.data.failed.length) {
        setRows([]);
        setNote("");
      }
    } else toast.error(fetcher.data.error);
  }, [fetcher.state, fetcher.data]);

  const addRow = (p: TillProduct) => {
    setRows((rs) => (rs.some((r) => r.productId === p.id) ? rs : [...rs, { productId: p.id, quantity: "" }]));
    setQuery("");
    setTimeout(() => document.getElementById(`qty-${p.id}`)?.focus(), 30);
  };

  const onEnter = () => {
    const code = query.trim();
    if (!code) return;
    const exact = products.find((p) => (p.barcode && p.barcode === code) || p.sku.toLowerCase() === code.toLowerCase());
    const pick = exact ?? (results.length === 1 ? results[0] : null);
    if (pick) addRow(pick);
    else toast.error(results.length ? "More than one product matches. Pick one from the list." : `Nothing matches “${code}”.`);
  };

  const valid = rows.length > 0 && rows.every((r) => /^\d+$/.test(r.quantity) && (mode.kind === "count" || Number(r.quantity) > 0)) && (mode.kind !== "damaged" || note.trim());

  return (
    <section className="mt-4 rounded-lg border border-brand bg-white" aria-label={mode.title}>
      <div className="flex items-center justify-between border-b border-line px-4 py-3">
        <h2 className="font-semibold text-navy">{mode.title}</h2>
        <button type="button" onClick={onClose} className="flex size-9 items-center justify-center rounded-md text-steel hover:bg-brand-soft" aria-label="Close">
          <X className="size-4" aria-hidden />
        </button>
      </div>
      <div className="p-4">
        <div className="relative max-w-xl">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-steel" aria-hidden />
          <input
            ref={search}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                onEnter();
              }
            }}
            placeholder="Scan a barcode, or search by name or code"
            aria-label="Find a product"
            className="h-11 w-full rounded-md border border-line pl-9 text-base"
          />
          {results.length > 0 && (
            <ul className="absolute inset-x-0 top-full z-10 mt-1 divide-y divide-line overflow-hidden rounded-md border border-line bg-white shadow-lg">
              {results.map((p) => (
                <li key={p.id}>
                  <button type="button" onClick={() => addRow(p)} className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-brand-soft">
                    <span>
                      <span className="text-navy">{p.name}</span>
                      <span className="spec block text-xs text-steel">
                        {p.sku}
                        {p.binLocation ? `, shelf ${p.binLocation}` : ""}
                      </span>
                    </span>
                    <span className="spec text-xs text-steel">{p.stock == null ? "Not counted" : `${p.stock} now`}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {rows.length > 0 && (
          <table className="mt-4 w-full text-sm">
            <thead className="text-left text-xs text-steel">
              <tr>
                <th className="pb-2 font-medium">Product</th>
                <th className="pb-2 text-right font-medium">Now</th>
                <th className="pb-2 text-right font-medium">{mode.qtyLabel}</th>
                <th className="pb-2 text-right font-medium">After</th>
                <th className="pb-2">
                  <span className="sr-only">Remove</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((r) => {
                const p = byId.get(r.productId);
                if (!p) return null;
                const q = /^\d+$/.test(r.quantity) ? Number(r.quantity) : null;
                const after = q == null ? null : mode.kind === "count" ? q : mode.kind === "received" ? (p.stock ?? 0) + q : (p.stock ?? 0) - q;
                return (
                  <tr key={r.productId}>
                    <td className="py-2 pr-2">
                      <span className="text-navy">{p.name}</span>
                      <span className="spec block text-xs text-steel">
                        {p.sku}
                        {p.binLocation ? `, shelf ${p.binLocation}` : ""}
                      </span>
                    </td>
                    <td className="spec py-2 text-right text-steel">{p.stock ?? "Not counted"}</td>
                    <td className="py-2 text-right">
                      <input
                        id={`qty-${p.id}`}
                        value={r.quantity}
                        onChange={(e) => setRows((rs) => rs.map((x) => (x.productId === r.productId ? { ...x, quantity: e.target.value.replace(/\D/g, "") } : x)))}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            search.current?.focus();
                          }
                        }}
                        inputMode="numeric"
                        aria-label={`${mode.qtyLabel}: ${p.name}`}
                        className="price h-10 w-24 rounded-md border border-line px-2 text-right"
                      />
                    </td>
                    <td className={cn("spec py-2 text-right font-semibold", after != null && after < 0 ? "text-signal" : "text-navy")}>{after ?? ""}</td>
                    <td className="py-2 text-right">
                      <button
                        type="button"
                        className="flex size-9 items-center justify-center rounded-md text-steel hover:bg-signal-soft hover:text-signal"
                        onClick={() => setRows((rs) => rs.filter((x) => x.productId !== r.productId))}
                        aria-label={`Remove ${p.name}`}
                      >
                        <X className="size-4" aria-hidden />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}

        <div className="mt-4 flex flex-wrap items-end gap-3">
          <label className="min-w-60 flex-1">
            <span className="text-sm font-medium text-navy">{mode.kind === "damaged" ? "What happened" : "Note (optional)"}</span>
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={200}
              placeholder={mode.kind === "received" ? "Supplier or delivery note number" : mode.kind === "count" ? "For example: month-end count" : "For example: dropped, faulty from supplier"}
              className="mt-1 h-10 w-full rounded-md border border-line px-3 text-sm"
            />
          </label>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!valid || busy}
            onClick={() =>
              fetcher.submit({ kind: mode.kind, note, rows: rows.map((r) => ({ productId: r.productId, quantity: Number(r.quantity) })) }, { method: "post", encType: "application/json" })
            }
          >
            {busy && <Loader2 className="size-4 animate-spin" aria-hidden />}
            {mode.button}
            {rows.length ? ` (${rows.length})` : ""}
          </button>
        </div>
      </div>
    </section>
  );
}
