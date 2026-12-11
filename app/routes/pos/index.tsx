// The till, at /pos. Three tabs:
//   Sale     ring up what's on the counter (search, scan or tap), take payment
//   Collect  online orders waiting at the counter: hand over and take payment
//   Receipts find a sale, reprint or send it, refund it
// Every sale changes the same stock the website shows. Locked, it shows the
// PIN pad; it locks itself after 30 minutes without use.

import { ClipboardList, LayoutDashboard, Lock, Minus, Percent, Plus, ReceiptText, Search, ShoppingCart, Tag, Trash2, UserRound, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { data, Form, Link, useFetcher, useRevalidator, useSearchParams } from "react-router";
import { toast } from "sonner";
import { LogoMark } from "~/components/brand";
import { PinPad } from "~/components/pin-pad";
import { ApprovalPad } from "~/components/pos/approval";
import { PaymentPanel, SaleDone, type DoneResult, type TillPaymentDraft } from "~/components/pos/payment";
import { RefundDialog } from "~/components/pos/refund";
import { PrintableReceipt, printReceipt, Receipt, receiptShop, receiptTime } from "~/components/receipt";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "~/components/ui/dialog";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "~/components/ui/sheet";
import { Toaster } from "~/components/ui/sonner";
import { getStaff, takeToast } from "~/lib/auth.server";
import { getSettings, getTillCatalogue, type TillProduct } from "~/lib/db.server";
import { discountCents, ksh, METHOD_LABEL, productCount, receiptLabel, vatIncluded } from "~/lib/money";
import { num, statusLabel } from "~/lib/ordering";
import { getOrder } from "~/lib/orders.server";
import { collectOrder, getCollectable, listSales, recordSale, refundSale, type SaleSummary } from "~/lib/pos.server";
import { can, deniedMessage, ROLE_INFO } from "~/lib/roles";
import { matches, searchHaystack, searchTerms } from "~/lib/search";
import { whenLabel } from "~/lib/time";
import { publicSettings, type OrderWithLines } from "~/lib/types";
import { cn } from "~/lib/utils";
import type { Route } from "./+types/index";

export const meta: Route.MetaFunction = () => [{ title: "Till | Laxmi Hari" }, { name: "robots", content: "noindex" }];

export async function loader({ request, context }: Route.LoaderArgs) {
  const env = context.cloudflare.env;
  const [user, flash] = await Promise.all([getStaff(request, env), takeToast(request, env)]);
  if (!user || !can(user, "pos")) return data({ locked: true as const, toast: flash.toast }, { headers: flash.headers });
  const db = env.DB;
  const [catalogue, collectable, sales, settings] = await Promise.all([getTillCatalogue(db), getCollectable(db), listSales(db, { limit: 40 }), getSettings(db)]);
  return data(
    {
      locked: false as const,
      toast: flash.toast,
      user: {
        name: user.name,
        role: ROLE_INFO[user.role].label,
        canDashboard: can(user, "dashboard"),
        canDiscount: can(user, "discounts"),
        canRefund: can(user, "refunds"),
      },
      catalogue,
      collectable,
      sales,
      shop: receiptShop(publicSettings(settings)),
      mpesaNote: settings.mpesa_note,
      vatRateBps: Math.max(0, num(settings.vat_rate_bps, 1600)),
      timeZone: settings.timezone || "Africa/Nairobi",
      now: Date.now(),
    },
    { headers: flash.headers },
  );
}

type TillResponse =
  | ({ ok: true; kind: "sale" | "collect" } & DoneResult)
  | { ok: true; kind: "refund"; message: string }
  | { ok: false; error: string; needsApproval?: boolean; signedOut?: boolean };

export async function action({ request, context }: Route.ActionArgs) {
  const env = context.cloudflare.env;
  const user = await getStaff(request, env);
  if (!user || !can(user, "pos")) return data<TillResponse>({ ok: false, error: "The till is locked. Enter your PIN to carry on: the sale is kept.", signedOut: true }, 401);
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const intent = body?.intent;

  if (intent === "sale" || intent === "collect") {
    const result =
      intent === "sale"
        ? await recordSale(env, request, user, body as unknown as Parameters<typeof recordSale>[3])
        : await collectOrder(env, user, body as unknown as Parameters<typeof collectOrder>[2]);
    if (!result.ok) return data<TillResponse>(result, 400);
    const order = await getOrder(env.DB, result.orderId);
    if (!order) return data<TillResponse>({ ok: false, error: "The sale was saved but couldn't be read back. Find it under Receipts." }, 500);
    return data<TillResponse>({
      ok: true,
      kind: intent,
      title: intent === "sale" ? "Sale complete" : `Order ${order.code} collected`,
      receiptNo: result.receiptNo,
      token: result.token,
      changeCents: result.changeCents,
      receipt: order,
    });
  }
  if (intent === "refund") {
    const result = await refundSale(env, request, user, body as unknown as Parameters<typeof refundSale>[3]);
    if (!result.ok) return data<TillResponse>(result, 400);
    return data<TillResponse>({ ok: true, kind: "refund", message: result.message });
  }
  return data<TillResponse>({ ok: false, error: "The till sent something it shouldn't. Refresh the page." }, 400);
}

/* ───────────────────────── Page ───────────────────────── */

export default function Till({ loaderData }: Route.ComponentProps) {
  useEffect(() => {
    if (loaderData.toast) toast.success(loaderData.toast.message, { id: loaderData.toast.id });
  }, [loaderData.toast?.id]);

  return (
    <>
      {loaderData.locked ? <LockScreen /> : <TillScreen data={loaderData} />}
      <Toaster position="top-center" />
    </>
  );
}

function LockScreen() {
  return (
    <main className="on-dark flex min-h-dvh flex-col items-center justify-center bg-navy px-6 py-10 text-white">
      <LogoMark className="size-14" />
      <h1 className="stamp-sm mt-5 text-3xl">Till locked</h1>
      <p className="mt-2 text-white/70">Enter your PIN to start selling.</p>
      <PinPad next="/pos" tone="dark" className="mt-6" />
      <Link to="/" className="mt-10 text-sm text-white/70 underline underline-offset-4 hover:text-white">
        Back to the shop
      </Link>
    </main>
  );
}

type TillData = Extract<Route.ComponentProps["loaderData"], { locked: false }>;
type Tab = "sale" | "collect" | "receipts";
type Draft = {
  lines: { productId: number; quantity: number }[];
  discount: { type: "amount" | "percent"; value: number; reason: string } | null;
  customer: { name: string; phone: string };
};
const EMPTY_DRAFT: Draft = { lines: [], discount: null, customer: { name: "", phone: "" } };
const DRAFT_KEY = "lhl-till-sale-v1";
const IDLE_LOCK_MS = 30 * 60_000;

function newRef() {
  return `${Date.now().toString(36)}-${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
}

function TillScreen({ data: d }: { data: TillData }) {
  const [params, setParams] = useSearchParams();
  const initialOrder = Number(params.get("order")) || null;
  const [tab, setTab] = useState<Tab>(initialOrder ? "collect" : "sale");
  const revalidator = useRevalidator();
  const lockFetcher = useFetcher();
  const busyDialog = useRef(false);

  // Sent here from a dashboard page this person can't open: say why, once.
  useEffect(() => {
    const message = deniedMessage(params.get("denied"));
    if (!message) return;
    toast.error(message, { id: "denied" });
    const next = new URLSearchParams(params);
    next.delete("denied");
    setParams(next, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Fresh stock and online orders every 30 seconds while nobody's mid-payment.
  useEffect(() => {
    const t = setInterval(() => {
      if (document.visibilityState === "visible" && !busyDialog.current && revalidator.state === "idle") revalidator.revalidate();
    }, 30_000);
    return () => clearInterval(t);
  }, [revalidator]);

  // Lock after 30 minutes without a tap or key press.
  useEffect(() => {
    let last = Date.now();
    const touch = () => (last = Date.now());
    window.addEventListener("pointerdown", touch);
    window.addEventListener("keydown", touch);
    const t = setInterval(() => {
      if (Date.now() - last > IDLE_LOCK_MS && !busyDialog.current) lockFetcher.submit({ next: "/pos" }, { method: "post", action: "/logout" });
    }, 30_000);
    return () => {
      window.removeEventListener("pointerdown", touch);
      window.removeEventListener("keydown", touch);
      clearInterval(t);
    };
  }, [lockFetcher]);

  // ?order=12 from the dashboard opens that order once; drop it from the address.
  useEffect(() => {
    if (initialOrder) setParams({}, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const tabs: { id: Tab; label: string; icon: typeof ShoppingCart; count?: number }[] = [
    { id: "sale", label: "Sale", icon: ShoppingCart },
    { id: "collect", label: "Collect", icon: ClipboardList, count: d.collectable.length },
    { id: "receipts", label: "Receipts", icon: ReceiptText },
  ];

  return (
    <div className="flex h-dvh flex-col bg-paper">
      <header className="on-dark flex h-14 shrink-0 items-center gap-2 bg-navy px-3 text-white sm:gap-4 sm:px-4">
        <Link to="/" className="flex items-center gap-2" aria-label="Laxmi Hari shop">
          <LogoMark className="size-8" />
          <span className="stamp-sm hidden text-lg md:inline">Till</span>
        </Link>
        <nav className="flex flex-1 justify-center gap-1 sm:justify-start" aria-label="Till">
          {tabs.map(({ id, label, icon: Icon, count }) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              aria-current={tab === id ? "page" : undefined}
              className={cn(
                "relative inline-flex h-10 items-center gap-2 rounded-md px-3 text-sm font-semibold",
                tab === id ? "bg-white text-navy" : "text-white/80 hover:bg-white/10 hover:text-white",
              )}
            >
              <Icon className="size-4" aria-hidden />
              <span className={cn(id !== "sale" && "hidden sm:inline")}>{label}</span>
              {count ? (
                <span className={cn("rounded-full px-1.5 text-xs tabular-nums", tab === id ? "bg-signal text-white" : "bg-signal text-white")}>{count}</span>
              ) : null}
            </button>
          ))}
        </nav>
        <div className="flex items-center gap-1 sm:gap-2">
          <span className="hidden text-right text-xs leading-tight text-white/80 md:block">
            <span className="block font-semibold text-white">{d.user.name}</span>
            {d.user.role !== d.user.name && d.user.role}
          </span>
          {d.user.canDashboard && (
            <Link to="/dashboard" className="inline-flex h-10 items-center gap-2 rounded-md px-3 text-sm text-white/85 hover:bg-white/10 hover:text-white">
              <LayoutDashboard className="size-4" aria-hidden />
              <span className="hidden md:inline">Dashboard</span>
            </Link>
          )}
          <Form method="post" action="/logout">
            <input type="hidden" name="next" value="/pos" />
            <button type="submit" className="inline-flex h-10 items-center gap-2 rounded-md px-3 text-sm text-white/85 hover:bg-white/10 hover:text-white">
              <Lock className="size-4" aria-hidden />
              <span className="hidden md:inline">Lock</span>
            </button>
          </Form>
        </div>
      </header>

      <div className="min-h-0 flex-1">
        {tab === "sale" && <SaleTab d={d} busyDialog={busyDialog} />}
        {tab === "collect" && <CollectTab d={d} busyDialog={busyDialog} initialOrder={initialOrder} />}
        {tab === "receipts" && <ReceiptsTab d={d} />}
      </div>
    </div>
  );
}

/* ───────────────────────── Sale ───────────────────────── */

function useDraft(catalogue: TillProduct[]) {
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(DRAFT_KEY) ?? "null");
      if (saved && Array.isArray(saved.lines)) setDraft({ ...EMPTY_DRAFT, ...saved });
    } catch {
      /* start empty */
    }
    setReady(true);
  }, []);
  useEffect(() => {
    if (ready) localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
  }, [draft, ready]);

  const byId = useMemo(() => new Map(catalogue.map((p) => [p.id, p])), [catalogue]);
  const lines = draft.lines.map((l) => ({ ...l, product: byId.get(l.productId) })).filter((l): l is typeof l & { product: TillProduct } => Boolean(l.product));

  const add = useCallback((productId: number, quantity = 1) => {
    setDraft((s) => {
      const found = s.lines.find((l) => l.productId === productId);
      return {
        ...s,
        lines: found
          ? s.lines.map((l) => (l.productId === productId ? { ...l, quantity: Math.min(100_000, l.quantity + quantity) } : l))
          : [...s.lines, { productId, quantity }],
      };
    });
  }, []);
  const setQuantity = useCallback((productId: number, quantity: number) => {
    setDraft((s) => ({
      ...s,
      lines: s.lines.map((l) => (l.productId === productId ? { ...l, quantity: Math.max(0, Math.min(100_000, Math.floor(quantity))) } : l)).filter((l) => l.quantity > 0),
    }));
  }, []);
  return { draft, setDraft, lines, add, setQuantity, clear: () => setDraft(EMPTY_DRAFT) };
}

function SaleTab({ d, busyDialog }: { d: TillData; busyDialog: React.MutableRefObject<boolean> }) {
  const products = d.catalogue.products;
  const { draft, setDraft, lines, add, setQuantity, clear } = useDraft(products);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<number | null>(null);
  const [panelOpen, setPanelOpen] = useState(false); // phones: the sale as a sheet
  const [paying, setPaying] = useState(false);
  const [discountOpen, setDiscountOpen] = useState(false);
  const [flash, setFlash] = useState<number | null>(null);
  const search = useRef<HTMLInputElement>(null);

  const haystacks = useMemo(() => new Map(products.map((p) => [p.id, searchHaystack(p)])), [products]);
  const terms = searchTerms(query);
  const shown = products.filter((p) => (category == null || p.categoryId === category) && (!terms.length || matches(haystacks.get(p.id)!, terms)));

  const subtotal = lines.reduce((s, l) => s + l.product.priceCents * l.quantity, 0);
  const discount = discountCents(subtotal, draft.discount ? { type: draft.discount.type, value: draft.discount.type === "amount" ? draft.discount.value * 100 : draft.discount.value } : null);
  const total = subtotal - discount;
  const count = lines.length;

  const addProduct = (p: TillProduct) => {
    add(p.id);
    setFlash(p.id);
    setTimeout(() => setFlash((f) => (f === p.id ? null : f)), 350);
  };

  // Enter in the search box: a barcode or code adds that product (scanners type and press Enter).
  const onEnter = () => {
    const code = query.trim();
    if (!code) return;
    const exact = products.find((p) => (p.barcode && p.barcode === code) || p.sku.toLowerCase() === code.toLowerCase());
    const pick = exact ?? (shown.length === 1 ? shown[0] : null);
    if (pick) {
      addProduct(pick);
      setQuery("");
      toast.success(`Added ${pick.name}`, { duration: 1500 });
    } else if (!shown.length) {
      toast.error(`Nothing matches “${code}”`);
    }
  };

  // Desktop and scanner: keep the cursor in the search box.
  useEffect(() => {
    if (!window.matchMedia("(pointer: coarse)").matches) search.current?.focus();
  }, []);

  useEffect(() => {
    busyDialog.current = paying || discountOpen;
  }, [paying, discountOpen, busyDialog]);

  const panel = (
    <SalePanel
      lines={lines}
      draft={draft}
      setDraft={setDraft}
      setQuantity={setQuantity}
      subtotal={subtotal}
      discount={discount}
      total={total}
      vatRateBps={d.vatRateBps}
      onDiscount={() => setDiscountOpen(true)}
      onClear={() => {
        if (confirm("Clear this sale?")) clear();
      }}
      onPay={() => {
        setPanelOpen(false);
        setPaying(true);
      }}
    />
  );

  return (
    <div className="flex h-full">
      <section className="flex min-w-0 flex-1 flex-col" aria-label="Products">
        <div className="shrink-0 space-y-3 border-b border-line bg-white px-3 py-3 sm:px-4">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-5 -translate-y-1/2 text-steel" aria-hidden />
            <input
              ref={search}
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  onEnter();
                }
              }}
              placeholder="Search, or scan a barcode"
              aria-label="Search products or scan a barcode"
              autoComplete="off"
              className="h-12 w-full rounded-md border border-line bg-paper pr-10 pl-10 text-base text-navy focus:border-brand focus:bg-white"
            />
            {query && (
              <button
                type="button"
                className="absolute top-1/2 right-2 flex size-8 -translate-y-1/2 items-center justify-center rounded text-steel hover:bg-brand-soft"
                onClick={() => {
                  setQuery("");
                  search.current?.focus();
                }}
                aria-label="Clear the search"
              >
                <X className="size-4" aria-hidden />
              </button>
            )}
          </div>
          <div className="scroll-row">
            <button type="button" className="chip" aria-pressed={category == null} onClick={() => setCategory(null)}>
              All
            </button>
            {d.catalogue.categories.map((c) => (
              <button key={c.id} type="button" className="chip" aria-pressed={category === c.id} onClick={() => setCategory(category === c.id ? null : c.id)}>
                {c.name}
              </button>
            ))}
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-4">
          {shown.length === 0 ? (
            <p className="py-16 text-center text-steel">Nothing matches. Try fewer words, or check the code.</p>
          ) : (
            <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
              {shown.map((p) => {
                const inSale = lines.find((l) => l.productId === p.id)?.quantity ?? 0;
                const out = p.stock != null && p.stock <= 0;
                const low = p.stock != null && p.stock > 0 && p.stock <= p.lowStockAt;
                return (
                  <li key={p.id}>
                    <button
                      type="button"
                      onClick={() => addProduct(p)}
                      className={cn(
                        "relative flex h-full min-h-32 w-full flex-col rounded-lg border bg-white p-3 text-left transition-[box-shadow,border-color] hover:border-brand",
                        inSale ? "border-brand shadow-[inset_0_0_0_1px_var(--color-brand)]" : "border-line",
                        flash === p.id && "ring-4 ring-brand/25",
                      )}
                    >
                      {inSale > 0 && (
                        <span className="absolute -top-2 -right-2 flex h-6 min-w-6 items-center justify-center rounded-full bg-brand px-1.5 text-xs font-bold text-white tabular-nums">
                          {inSale}
                        </span>
                      )}
                      <span className="line-clamp-2 text-[0.95rem] leading-snug font-semibold text-navy">{p.name}</span>
                      <span className="spec mt-0.5 line-clamp-1 text-xs text-steel">{[p.brand, p.spec].filter(Boolean).join(", ") || p.unitLabel}</span>
                      <span className="mt-auto flex items-end justify-between gap-2 pt-2">
                        <span className="price text-lg text-navy">{ksh(p.priceCents)}</span>
                        <span className={cn("spec text-right text-xs", out ? "font-semibold text-signal" : low ? "font-semibold text-warn" : "text-steel")}>
                          {p.stock == null ? "Not counted" : out ? "None on count" : `${p.stock} left`}
                          {p.binLocation && <span className="block text-steel">{p.binLocation}</span>}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* Phones and small tablets: the sale opens as a sheet. */}
        <div className="shrink-0 border-t border-line bg-white p-3 lg:hidden">
          <button type="button" className="btn btn-primary btn-lg w-full justify-between" onClick={() => setPanelOpen(true)}>
            <span>Sale ({count})</span>
            <span className="price">{ksh(total)}</span>
          </button>
        </div>
      </section>

      <aside className="hidden w-[24rem] shrink-0 border-l border-line bg-white lg:flex xl:w-[27rem]" aria-label="This sale">
        {panel}
      </aside>

      <Sheet open={panelOpen} onOpenChange={setPanelOpen}>
        <SheetContent side="right" className="flex w-full flex-col gap-0 p-0 sm:max-w-md">
          <SheetTitle className="sr-only">This sale</SheetTitle>
          <SheetDescription className="sr-only">Items, discount and customer for this sale.</SheetDescription>
          {/* Room on the right for the sheet's own close button. */}
          <div className="flex h-full flex-col [&>div>div:first-child]:pr-14">{panel}</div>
        </SheetContent>
      </Sheet>

      <DiscountDialog
        open={discountOpen}
        onOpenChange={setDiscountOpen}
        current={draft.discount}
        subtotal={subtotal}
        canDiscount={d.user.canDiscount}
        onSave={(discount) => setDraft((s) => ({ ...s, discount }))}
      />

      <PayDialog
        open={paying}
        onOpenChange={setPaying}
        d={d}
        totalCents={total}
        title={`Take payment for ${productCount(count)}`}
        submitLabel={`Complete sale, ${ksh(total)}`}
        body={(payments) => ({
          intent: "sale",
          lines: draft.lines,
          discount: draft.discount && discount > 0 ? { type: draft.discount.type, value: draft.discount.type === "amount" ? draft.discount.value * 100 : draft.discount.value, reason: draft.discount.reason } : null,
          customerName: draft.customer.name,
          customerPhone: draft.customer.phone,
          payments,
        })}
        approvalDetail={`For a ${ksh(discount)} discount. Ask the owner or a manager to enter their PIN.`}
        onDone={clear}
        nextLabel="New sale"
      />
    </div>
  );
}

function SalePanel({
  lines,
  draft,
  setDraft,
  setQuantity,
  subtotal,
  discount,
  total,
  vatRateBps,
  onDiscount,
  onClear,
  onPay,
}: {
  lines: { productId: number; quantity: number; product: TillProduct }[];
  draft: Draft;
  setDraft: React.Dispatch<React.SetStateAction<Draft>>;
  setQuantity: (id: number, q: number) => void;
  subtotal: number;
  discount: number;
  total: number;
  vatRateBps: number;
  onDiscount: () => void;
  onClear: () => void;
  onPay: () => void;
}) {
  const [customerOpen, setCustomerOpen] = useState(Boolean(draft.customer.name || draft.customer.phone));
  return (
    <div className="flex h-full w-full flex-col">
      <div className="flex items-center justify-between border-b border-line px-4 py-3">
        <h2 className="stamp-sm text-lg text-navy">This sale</h2>
        {lines.length > 0 && (
          <button type="button" className="inline-flex items-center gap-1.5 text-sm text-steel hover:text-signal" onClick={onClear}>
            <Trash2 className="size-4" aria-hidden />
            Clear
          </button>
        )}
      </div>

      {lines.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center px-8 text-center text-steel">
          <ShoppingCart className="size-10 text-steel/50" aria-hidden />
          <p className="mt-3">Tap a product, search, or scan a barcode to start a sale.</p>
        </div>
      ) : (
        <ul className="min-h-0 flex-1 divide-y divide-line overflow-y-auto px-4">
          {lines.map((l) => {
            const over = l.product.stock != null && l.quantity > l.product.stock;
            return (
              <li key={l.productId} className="py-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[0.95rem] leading-snug font-semibold text-navy">{l.product.name}</p>
                    <p className="spec text-xs text-steel">
                      {ksh(l.product.priceCents)} {l.product.unitLabel === "each" ? "each" : `per ${l.product.unitLabel}`}
                      {l.product.binLocation ? `, shelf ${l.product.binLocation}` : ""}
                    </p>
                  </div>
                  <p className="price shrink-0 text-navy">{ksh(l.product.priceCents * l.quantity)}</p>
                </div>
                <div className="mt-2 flex items-center justify-between gap-2">
                  <div className="inline-flex h-10 items-center rounded-md border border-line">
                    <button
                      type="button"
                      className="flex h-full w-10 items-center justify-center text-navy hover:bg-brand-soft"
                      onClick={() => setQuantity(l.productId, l.quantity - 1)}
                      aria-label={`One less ${l.product.name}`}
                    >
                      <Minus className="size-4" aria-hidden />
                    </button>
                    <input
                      type="number"
                      inputMode="numeric"
                      min={1}
                      value={l.quantity}
                      onChange={(e) => {
                        const q = Number(e.target.value);
                        if (Number.isFinite(q) && q >= 1) setQuantity(l.productId, q);
                      }}
                      className="h-full w-14 border-x border-line text-center font-semibold tabular-nums [appearance:textfield] focus:bg-brand-soft [&::-webkit-inner-spin-button]:appearance-none"
                      aria-label={`Quantity of ${l.product.name}`}
                    />
                    <button
                      type="button"
                      className="flex h-full w-10 items-center justify-center text-navy hover:bg-brand-soft"
                      onClick={() => setQuantity(l.productId, l.quantity + 1)}
                      aria-label={`One more ${l.product.name}`}
                    >
                      <Plus className="size-4" aria-hidden />
                    </button>
                  </div>
                  <button
                    type="button"
                    className="flex size-10 items-center justify-center rounded-md text-steel hover:bg-signal-soft hover:text-signal"
                    onClick={() => setQuantity(l.productId, 0)}
                    aria-label={`Remove ${l.product.name}`}
                  >
                    <X className="size-4" aria-hidden />
                  </button>
                </div>
                {over && <p className="mt-1.5 text-xs text-warn">The count says {l.product.stock} left. Selling more will take it below zero: recount when you can.</p>}
              </li>
            );
          })}
        </ul>
      )}

      <div className="border-t border-line bg-paper px-4 py-3">
        <div className="flex flex-wrap gap-2">
          <button type="button" className="chip" onClick={onDiscount} disabled={!lines.length} data-active={discount > 0}>
            {discount > 0 ? <Tag className="size-3.5" aria-hidden /> : <Percent className="size-3.5" aria-hidden />}
            {discount > 0 ? `Discount ${ksh(discount)}` : "Discount"}
          </button>
          <button type="button" className="chip" onClick={() => setCustomerOpen((o) => !o)} aria-expanded={customerOpen} data-active={Boolean(draft.customer.name || draft.customer.phone)}>
            <UserRound className="size-3.5" aria-hidden />
            {draft.customer.name || draft.customer.phone || "Customer"}
          </button>
        </div>
        {customerOpen && (
          <div className="mt-3 grid grid-cols-2 gap-2">
            <input
              value={draft.customer.name}
              onChange={(e) => setDraft((s) => ({ ...s, customer: { ...s.customer, name: e.target.value } }))}
              placeholder="Name (optional)"
              aria-label="Customer's name"
              className="h-10 rounded-md border border-line bg-white px-3 text-sm"
              maxLength={80}
            />
            <input
              value={draft.customer.phone}
              onChange={(e) => setDraft((s) => ({ ...s, customer: { ...s.customer, phone: e.target.value } }))}
              placeholder="Phone (optional)"
              aria-label="Customer's phone"
              inputMode="tel"
              className="h-10 rounded-md border border-line bg-white px-3 text-sm"
            />
          </div>
        )}
        <dl className="mt-3 space-y-1 text-sm">
          {discount > 0 && (
            <>
              <div className="flex justify-between text-steel">
                <dt>Subtotal</dt>
                <dd className="tabular-nums">{ksh(subtotal)}</dd>
              </div>
              <div className="flex justify-between text-signal-deep">
                <dt>Discount{draft.discount?.reason ? ` (${draft.discount.reason})` : ""}</dt>
                <dd className="tabular-nums">−{ksh(discount)}</dd>
              </div>
            </>
          )}
          <div className="flex items-baseline justify-between">
            <dt className="font-semibold text-navy">Total</dt>
            <dd className="price text-3xl text-navy">{ksh(total)}</dd>
          </div>
          <div className="flex justify-between text-xs text-steel">
            <dt>VAT included</dt>
            <dd className="tabular-nums">{ksh(vatIncluded(total, vatRateBps))}</dd>
          </div>
        </dl>
        <button type="button" className="btn btn-primary btn-lg mt-3 h-14 w-full text-lg" disabled={!lines.length} onClick={onPay}>
          Take payment
        </button>
      </div>
    </div>
  );
}

function DiscountDialog({
  open,
  onOpenChange,
  current,
  subtotal,
  canDiscount,
  onSave,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  current: Draft["discount"];
  subtotal: number;
  canDiscount: boolean;
  onSave: (d: Draft["discount"]) => void;
}) {
  const [type, setType] = useState<"amount" | "percent">("amount");
  const [value, setValue] = useState("");
  const [reason, setReason] = useState("");
  useEffect(() => {
    if (!open) return;
    setType(current?.type ?? "amount");
    setValue(current ? String(current.value) : "");
    setReason(current?.reason ?? "");
  }, [open, current]);
  const n = Number(value.replace(/,/g, ""));
  const preview = discountCents(subtotal, Number.isFinite(n) && n > 0 ? { type, value: type === "amount" ? n * 100 : n } : null);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm bg-paper">
        <DialogTitle className="stamp-sm text-xl text-navy">Discount</DialogTitle>
        <DialogDescription className="text-steel">
          {canDiscount ? "Taken off the whole sale." : "Taken off the whole sale. A manager's PIN is asked for when you take payment."}
        </DialogDescription>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            onSave(preview > 0 ? { type, value: n, reason: reason.trim() } : null);
            onOpenChange(false);
          }}
        >
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className="chip justify-center" aria-pressed={type === "amount"} onClick={() => setType("amount")}>
              Shillings off
            </button>
            <button type="button" className="chip justify-center" aria-pressed={type === "percent"} onClick={() => setType("percent")}>
              Percent off
            </button>
          </div>
          <input
            autoFocus
            inputMode="decimal"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder={type === "amount" ? "500" : "10"}
            aria-label={type === "amount" ? "Shillings off" : "Percent off"}
            className="price h-14 w-full rounded-md border border-line bg-white px-4 text-2xl text-navy"
          />
          <input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Reason, for example: trade customer"
            aria-label="Reason for the discount"
            maxLength={120}
            className="h-11 w-full rounded-md border border-line bg-white px-3 text-sm"
          />
          <p className="text-sm text-steel">{preview > 0 ? `${ksh(preview)} off ${ksh(subtotal)}: the customer pays ${ksh(subtotal - preview)}.` : "Enter an amount."}</p>
          <div className="flex gap-2">
            {current && (
              <button
                type="button"
                className="btn btn-outline flex-1"
                onClick={() => {
                  onSave(null);
                  onOpenChange(false);
                }}
              >
                Remove discount
              </button>
            )}
            <button type="submit" className="btn btn-primary flex-1" disabled={preview <= 0}>
              Apply
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* ───────────────── Payment (sales and collections) ───────────────── */

function PayDialog({
  open,
  onOpenChange,
  d,
  totalCents,
  title,
  submitLabel,
  body,
  approvalDetail,
  onDone,
  nextLabel,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  d: TillData;
  totalCents: number;
  title: string;
  submitLabel: string;
  body: (payments: TillPaymentDraft[]) => Record<string, unknown>;
  approvalDetail: string;
  onDone: () => void;
  nextLabel: string;
}) {
  const fetcher = useFetcher<TillResponse>();
  const revalidator = useRevalidator();
  const ref = useRef<string | null>(null);
  const lastPayments = useRef<TillPaymentDraft[]>([]);
  const [done, setDone] = useState<DoneResult | null>(null);
  const [approving, setApproving] = useState(false);
  const busy = fetcher.state !== "idle";

  // One id per sale, kept across retries, so a double tap or a dropped
  // connection can't record it twice.
  useEffect(() => {
    if (open && !ref.current) ref.current = newRef();
  }, [open]);

  const result = fetcher.state === "idle" ? fetcher.data : undefined;
  useEffect(() => {
    if (!result) return;
    if (result.ok && result.kind !== "refund") {
      setDone(result);
      setApproving(false);
      ref.current = null;
      onDone();
    } else if (!result.ok && result.needsApproval) {
      setApproving(true);
    } else if (!result.ok && result.signedOut) {
      onOpenChange(false);
      revalidator.revalidate();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result]);

  const send = (payments: TillPaymentDraft[], approvalPin?: string) => {
    lastPayments.current = payments;
    fetcher.submit({ ...body(payments), clientRef: ref.current ?? newRef(), approvalPin: approvalPin ?? null } as never, { method: "post", action: "/pos", encType: "application/json" });
  };

  const close = (o: boolean) => {
    if (busy) return;
    onOpenChange(o);
    if (!o) {
      setDone(null);
      setApproving(false);
    }
  };

  const error = result && !result.ok ? result.error : null;

  return (
    <>
      <Dialog open={open} onOpenChange={close}>
        <DialogContent className={cn("max-h-[94dvh] overflow-y-auto bg-paper", done ? "max-w-3xl" : "max-w-md")}>
          <DialogTitle className={cn("stamp-sm text-xl text-navy", done && "sr-only")}>{done ? done.title : title}</DialogTitle>
          <DialogDescription className="sr-only">{done ? "The receipt, with ways to print or send it." : "Choose how the customer pays."}</DialogDescription>
          {done ? (
            <SaleDone
              result={done}
              shop={d.shop}
              nextLabel={nextLabel}
              onNext={() => {
                setDone(null);
                onOpenChange(false);
              }}
            />
          ) : approving ? (
            <ApprovalPad
              title="A manager's PIN is needed"
              detail={approvalDetail}
              error={error}
              busy={busy}
              onPin={(pin) => send(lastPayments.current, pin)}
              onCancel={() => setApproving(false)}
            />
          ) : (
            <PaymentPanel totalCents={totalCents} mpesaNote={d.mpesaNote} busy={busy} error={error} submitLabel={submitLabel} onSubmit={(payments) => send(payments)} />
          )}
        </DialogContent>
      </Dialog>
      {done && <PrintableReceipt order={done.receipt} shop={d.shop} />}
    </>
  );
}

/* ───────────────────────── Collect ───────────────────────── */

function CollectTab({ d, busyDialog, initialOrder }: { d: TillData; busyDialog: React.MutableRefObject<boolean>; initialOrder: number | null }) {
  const [selected, setSelected] = useState<number | null>(initialOrder);
  const [query, setQuery] = useState("");
  const [paying, setPaying] = useState(false);
  const order = d.collectable.find((o) => o.id === selected) ?? null;
  const now = new Date(d.now);
  const q = query.trim().toLowerCase();
  const digits = q.replace(/\D/g, "");
  const list = d.collectable.filter(
    (o) => !q || o.code.toLowerCase().includes(q) || o.customerName.toLowerCase().includes(q) || (digits.length >= 3 && o.customerPhone.replace(/\D/g, "").includes(digits)),
  );

  useEffect(() => {
    busyDialog.current = paying;
  }, [paying, busyDialog]);

  // The order was collected or cancelled elsewhere: close it.
  useEffect(() => {
    if (selected && !order && !paying) setSelected(null);
  }, [selected, order, paying]);

  return (
    <div className="flex h-full">
      <section className={cn("flex min-w-0 flex-1 flex-col", order && "hidden md:flex")} aria-label="Online orders to collect">
        <div className="shrink-0 border-b border-line bg-white px-3 py-3 sm:px-4">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-5 -translate-y-1/2 text-steel" aria-hidden />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Order number, name or phone"
              aria-label="Find an online order"
              className="h-12 w-full rounded-md border border-line bg-paper pl-10 text-base focus:border-brand focus:bg-white"
            />
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-4">
          {list.length === 0 ? (
            <p className="py-16 text-center text-steel">{d.collectable.length ? "No order matches." : "No online orders are waiting. New ones appear here by themselves."}</p>
          ) : (
            <ul className="space-y-2">
              {list.map((o) => (
                <li key={o.id}>
                  <button
                    type="button"
                    onClick={() => setSelected(o.id)}
                    className={cn(
                      "flex w-full items-center gap-4 rounded-lg border bg-white px-4 py-3 text-left hover:border-brand",
                      selected === o.id ? "border-brand shadow-[inset_0_0_0_1px_var(--color-brand)]" : "border-line",
                    )}
                  >
                    <div className="min-w-0 flex-1">
                      <p className="flex flex-wrap items-baseline gap-x-3">
                        <span className="stamp-sm text-lg text-navy">{o.code}</span>
                        <StatusPill status={o.status} />
                      </p>
                      <p className="truncate text-sm text-navy">
                        {o.customerName}, {o.customerPhone}
                      </p>
                      <p className="spec text-xs text-steel">
                        {productCount(o.lines.length)}. Collect {o.promisedAt ? whenLabel(new Date(o.promisedAt), now, d.timeZone) : "soon"}
                      </p>
                    </div>
                    <span className="price text-lg text-navy">{ksh(o.totalCents)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      {order && (
        <aside className="flex w-full flex-col border-l border-line bg-white md:w-[26rem]" aria-label={`Order ${order.code}`}>
          <div className="flex items-start justify-between gap-3 border-b border-line px-4 py-3">
            <div>
              <p className="stamp-sm text-2xl text-navy">{order.code}</p>
              <p className="text-sm text-navy">
                {order.customerName}, {order.customerPhone}
              </p>
            </div>
            <button type="button" className="flex size-10 items-center justify-center rounded-md text-steel hover:bg-brand-soft" onClick={() => setSelected(null)} aria-label="Close">
              <X className="size-5" aria-hidden />
            </button>
          </div>
          {order.notes && <p className="border-b border-line bg-warn-soft px-4 py-2 text-sm text-navy">Note: {order.notes}</p>}
          <ul className="min-h-0 flex-1 divide-y divide-line overflow-y-auto px-4">
            {order.lines.map((l) => (
              <li key={l.id} className="flex items-start justify-between gap-3 py-2.5">
                <span className="text-sm text-navy">
                  <span className="spec font-semibold">{l.quantity} ×</span> {l.name}
                  {l.binLocation && <span className="spec block text-xs text-steel">Shelf {l.binLocation}</span>}
                </span>
                <span className="price shrink-0 text-sm text-navy">{ksh(l.lineTotalCents)}</span>
              </li>
            ))}
          </ul>
          <div className="border-t border-line bg-paper px-4 py-3">
            <div className="flex items-baseline justify-between">
              <span className="font-semibold text-navy">To pay</span>
              <span className="price text-3xl text-navy">{ksh(order.totalCents)}</span>
            </div>
            {order.status !== "ready" && <p className="mt-1 text-xs text-warn">Not marked ready yet. Check everything is packed before handing it over.</p>}
            <button type="button" className="btn btn-primary btn-lg mt-3 h-14 w-full text-lg" onClick={() => setPaying(true)}>
              Take payment and hand over
            </button>
          </div>
        </aside>
      )}

      {order && (
        <PayDialog
          open={paying}
          onOpenChange={setPaying}
          d={d}
          totalCents={order.totalCents}
          title={`Order ${order.code}`}
          submitLabel={`Paid, hand over ${ksh(order.totalCents)}`}
          body={(payments) => ({ intent: "collect", orderId: order.id, payments })}
          approvalDetail=""
          onDone={() => {}}
          nextLabel="Back to orders"
        />
      )}
    </div>
  );
}

function StatusPill({ status }: { status: OrderWithLines["status"] }) {
  return (
    <span
      className={cn(
        "rounded-full px-2 py-0.5 text-xs font-semibold",
        status === "ready" ? "bg-go-soft text-go" : status === "picking" ? "bg-warn-soft text-warn" : "bg-signal-soft text-signal-deep",
      )}
    >
      {statusLabel(status, "online")}
    </span>
  );
}

/* ───────────────────────── Receipts ───────────────────────── */

function ReceiptsTab({ d }: { d: TillData }) {
  const search = useFetcher<{ q: string; sales: SaleSummary[] }>();
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [refunding, setRefunding] = useState(false);
  const term = query.trim();

  useEffect(() => {
    if (!term) return;
    const t = setTimeout(() => search.load(`/pos/sales?q=${encodeURIComponent(term)}`), 250);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [term]);

  const sales = term && search.data?.q === term ? search.data.sales : d.sales;
  const selected = sales.find((s) => s.id === selectedId) ?? d.sales.find((s) => s.id === selectedId) ?? null;

  return (
    <div className="flex h-full">
      <section className={cn("flex min-w-0 flex-1 flex-col", selected && "hidden md:flex")} aria-label="Receipts">
        <div className="shrink-0 border-b border-line bg-white px-3 py-3 sm:px-4">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-5 -translate-y-1/2 text-steel" aria-hidden />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Receipt number, order number, name or phone"
              aria-label="Find a receipt"
              className="h-12 w-full rounded-md border border-line bg-paper pl-10 text-base focus:border-brand focus:bg-white"
            />
          </div>
          {!term && <p className="mt-2 text-xs text-steel">The latest {d.sales.length} sales. Search to find older ones.</p>}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {sales.length === 0 ? (
            <p className="py-16 text-center text-steel">{term ? "No receipt matches." : "No sales yet."}</p>
          ) : (
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-paper text-left text-xs text-steel">
                <tr>
                  <th className="px-4 py-2 font-medium">Receipt</th>
                  <th className="px-2 py-2 font-medium">Time</th>
                  <th className="hidden px-2 py-2 font-medium sm:table-cell">Paid by</th>
                  <th className="hidden px-2 py-2 font-medium xl:table-cell">Served by</th>
                  <th className="px-4 py-2 text-right font-medium">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line bg-white">
                {sales.map((s) => (
                  <tr key={s.id} className={cn("cursor-pointer hover:bg-brand-soft/60", selectedId === s.id && "bg-brand-soft")} onClick={() => setSelectedId(s.id)}>
                    <td className="px-4 py-3">
                      <button type="button" className="spec font-semibold text-navy" onClick={() => setSelectedId(s.id)}>
                        {receiptLabel(s.receiptNo)}
                      </button>
                      {s.channel === "online" && <span className="ml-2 text-xs text-brand">{s.code}</span>}
                      {s.refundedCents > 0 && <span className="ml-2 rounded bg-signal-soft px-1.5 text-xs text-signal-deep">{s.paymentStatus === "refunded" ? "Refunded" : "Part refunded"}</span>}
                      {s.isTest && <span className="ml-2 rounded bg-warn-soft px-1.5 text-xs text-warn">Test</span>}
                    </td>
                    <td className="spec px-2 py-3 text-steel">{receiptTime(s.paidAt, d.timeZone)}</td>
                    <td className="hidden px-2 py-3 text-steel sm:table-cell">
                      {[...new Set(s.payments.filter((p) => p.kind === "payment").map((p) => METHOD_LABEL[p.method]))].join(", ")}
                    </td>
                    <td className="hidden px-2 py-3 text-steel xl:table-cell">{s.cashierName}</td>
                    <td className="price px-4 py-3 text-right text-navy">{ksh(s.totalCents)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>

      {selected && (
        <aside className="flex w-full flex-col border-l border-line bg-white md:w-[24rem]" aria-label={`Receipt ${receiptLabel(selected.receiptNo)}`}>
          <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-3">
            <p className="stamp-sm text-lg text-navy">Receipt {receiptLabel(selected.receiptNo)}</p>
            <button type="button" className="flex size-10 items-center justify-center rounded-md text-steel hover:bg-brand-soft" onClick={() => setSelectedId(null)} aria-label="Close">
              <X className="size-5" aria-hidden />
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-3">
            <Receipt order={{ ...selected, payments: selected.payments }} shop={d.shop} />
          </div>
          <div className="grid grid-cols-2 gap-2 border-t border-line bg-paper p-3">
            <button type="button" className="btn btn-outline" onClick={printReceipt}>
              Print
            </button>
            <button type="button" className="btn btn-outline" onClick={() => setRefunding(true)} disabled={selected.paymentStatus === "refunded"}>
              Refund
            </button>
          </div>
          <PrintableReceipt order={selected} shop={d.shop} />
          <RefundDialog
            order={selected}
            action="/pos"
            canRefund={d.user.canRefund}
            open={refunding}
            onOpenChange={setRefunding}
            onDone={(message) => {
              toast.success(message);
              if (term) search.load(`/pos/sales?q=${encodeURIComponent(term)}`);
            }}
          />
        </aside>
      )}
    </div>
  );
}
