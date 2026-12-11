// Checkout: when to collect, who's collecting, place the order. No payment
// here: the customer pays at the counter (M-Pesa, cash or card) and the till
// records it against the order.

import { AlertCircle, Loader2, ShoppingBag, Store } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { data, Form, Link, redirect, useActionData, useNavigation } from "react-router";
import { useCartCheck } from "~/components/site/cart-sheet";
import { useCart } from "~/lib/cart";
import { clientIp } from "~/lib/crypto.server";
import { getSchedule, rateLimited } from "~/lib/db.server";
import { linkOrder } from "~/lib/guest.server";
import { ksh, vatIncluded } from "~/lib/money";
import { orderingConfig, scheduleOf } from "~/lib/ordering";
import { placeOrder } from "~/lib/orders.server";
import { asap, buildSlots, clockLabel } from "~/lib/time";
import type { CartLineInput } from "~/lib/types";
import { cn } from "~/lib/utils";
import type { Route } from "./+types/checkout";
import { useSite } from "./layout";

export const meta: Route.MetaFunction = () => [{ title: "Pickup details | Laxmi Hari" }, { name: "robots", content: "noindex" }];

export async function loader({ context }: Route.LoaderArgs) {
  const { settings, hours, special } = await getSchedule(context.cloudflare.env.DB);
  const ordering = orderingConfig(settings);
  const schedule = scheduleOf(settings, hours, special);
  const now = new Date();
  const soonest = asap(now, schedule, ordering.timing);
  return {
    asap: soonest.ok ? { ok: true as const, label: clockLabel(soonest.readyAt, ordering.timeZone) } : { ok: false as const, reason: soonest.reason },
    days: buildSlots(now, schedule, ordering.timing),
  };
}

type ActionData = { ok: false; error: string; field?: string };

export async function action({ request, context }: Route.ActionArgs) {
  const db = context.cloudflare.env.DB;
  if (await rateLimited(db, "order", clientIp(request), 12, 10)) {
    return data<ActionData>({ ok: false, error: "Too many attempts from this connection. Wait a few minutes, or call the counter." }, 429);
  }
  const form = await request.formData();
  let lines: CartLineInput[] = [];
  try {
    lines = JSON.parse(String(form.get("cart") ?? "[]"));
  } catch {
    return data<ActionData>({ ok: false, error: "Your order couldn't be read. Refresh the page and try again." }, 400);
  }
  const s = (k: string) => String(form.get(k) ?? "");
  const result = await placeOrder(db, {
    when: s("when") || "asap",
    name: s("name"),
    phone: s("phone"),
    email: s("email"),
    notes: s("notes"),
    lines,
    expectedTotalCents: Number(s("expectedTotal")),
  });
  if (!result.ok) return data<ActionData>({ ok: false, error: result.error, field: result.field }, 400);
  const cookie = await linkOrder(db, request, result.order.id);
  return redirect(`/order/${result.order.token}?placed=1`, { headers: { "Set-Cookie": cookie } });
}

const DETAILS_KEY = "lhl-details";

export default function Checkout({ loaderData }: Route.ComponentProps) {
  const { asap: soonest, days } = loaderData;
  const { ordering } = useSite();
  const cart = useCart();
  const { issues, checking } = useCartCheck(true);
  const actionData = useActionData<typeof action>();
  const navigation = useNavigation();
  const placing = navigation.state !== "idle" && navigation.formMethod === "POST";

  const [mode, setMode] = useState<"asap" | "later">(soonest.ok ? "asap" : "later");
  const [day, setDay] = useState(days[0]?.date ?? "");
  const [slot, setSlot] = useState("");
  const [details, setDetails] = useState({ name: "", phone: "", email: "" });

  // Remember the customer's details on this device for next time.
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(DETAILS_KEY) ?? "null");
      if (saved && typeof saved === "object") setDetails((d) => ({ ...d, ...saved }));
    } catch {
      /* nothing saved */
    }
  }, []);

  const slotsForDay = useMemo(() => days.find((d) => d.date === day)?.slots ?? [], [days, day]);
  useEffect(() => {
    if (!slotsForDay.some((s) => s.value === slot)) setSlot(slotsForDay[0]?.value ?? "");
  }, [slotsForDay, slot]);

  const when = mode === "asap" ? "asap" : slot;
  const canChooseTime = soonest.ok || days.length > 0;
  const blocked = issues.size > 0 || !cart.lines.length || !canChooseTime || (mode === "later" && !slot);
  const error = actionData && !actionData.ok ? actionData : null;
  const vat = vatIncluded(cart.subtotalCents, ordering.vatRateBps);

  if (!cart.ready) return <div className="min-h-[60vh]" />;

  if (!cart.lines.length) {
    return (
      <div className="mx-auto flex max-w-lg flex-col items-center px-4 py-20 text-center">
        <ShoppingBag className="size-12 text-steel/60" aria-hidden />
        <h1 className="stamp-sm mt-4 text-3xl text-navy">Your order is empty</h1>
        <p className="mt-2 text-steel">Add what you need from the shop, then come back here to choose a pickup time.</p>
        <Link to="/shop" className="btn btn-primary btn-lg mt-6">
          Browse the shop
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl px-4 pt-8 pb-16 sm:px-6">
      <h1 className="stamp text-3xl text-navy sm:text-[2.6rem]">Pickup details</h1>
      <p className="mt-2 text-steel">You pay when you collect, by M-Pesa, cash or card. Nothing is charged now.</p>

      {!ordering.acceptingOrders && <p className="mt-6 rounded-md bg-warn-soft px-4 py-3 text-warn">{ordering.pauseMessage}</p>}

      {error && (
        <div role="alert" className="mt-6 flex gap-3 rounded-md border border-signal/30 bg-signal-soft px-4 py-3 text-signal-deep">
          <AlertCircle className="mt-0.5 size-5 shrink-0" aria-hidden />
          <p>{error.error}</p>
        </div>
      )}

      <Form
        method="post"
        className="mt-8 grid gap-10 lg:grid-cols-[1fr_24rem] lg:items-start"
        onSubmit={() => {
          try {
            localStorage.setItem(DETAILS_KEY, JSON.stringify(details));
          } catch {
            /* private mode */
          }
        }}
      >
        <input type="hidden" name="cart" value={JSON.stringify(cart.lines.map((l) => ({ productId: l.productId, quantity: l.quantity })))} />
        <input type="hidden" name="expectedTotal" value={cart.subtotalCents} />
        <input type="hidden" name="when" value={when} />

        <div className="space-y-10">
          {/* When */}
          <fieldset>
            <legend className="stamp-sm text-xl text-navy">When will you collect?</legend>
            {!canChooseTime ? (
              <p className="mt-3 rounded-md bg-warn-soft px-4 py-3 text-warn">There are no pickup times in the next few days. Call the counter to arrange a collection.</p>
            ) : (
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <ChoiceCard
                  checked={mode === "asap"}
                  disabled={!soonest.ok}
                  onSelect={() => setMode("asap")}
                  title="As soon as possible"
                  body={soonest.ok ? `Ready about ${soonest.label}` : soonest.reason}
                />
                <ChoiceCard checked={mode === "later"} disabled={!days.length} onSelect={() => setMode("later")} title="Choose a time" body="Today or in the next few days" />
              </div>
            )}
            {error?.field === "when" && <FieldError>{error.error}</FieldError>}

            {mode === "later" && days.length > 0 && (
              <div className="mt-5 rounded-lg border border-line bg-white p-4">
                <div className="scroll-row" role="radiogroup" aria-label="Day">
                  {days.map((d) => (
                    <button key={d.date} type="button" role="radio" aria-checked={day === d.date} data-active={day === d.date} className="chip" onClick={() => setDay(d.date)}>
                      {d.label}
                    </button>
                  ))}
                </div>
                <div className="mt-4 grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-6" role="radiogroup" aria-label="Time">
                  {slotsForDay.map((s) => (
                    <button
                      key={s.value}
                      type="button"
                      role="radio"
                      aria-checked={slot === s.value}
                      onClick={() => setSlot(s.value)}
                      className={cn(
                        "spec h-11 rounded-md border text-[0.95rem] font-semibold",
                        slot === s.value ? "border-brand bg-brand text-white" : "border-line bg-white text-navy hover:border-brand",
                      )}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </fieldset>

          {/* Who */}
          <fieldset>
            <legend className="stamp-sm text-xl text-navy">Who's collecting?</legend>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <TextField
                label="Name"
                name="name"
                autoComplete="name"
                required
                value={details.name}
                onChange={(v) => setDetails((d) => ({ ...d, name: v }))}
                error={error?.field === "name" ? error.error : undefined}
              />
              <TextField
                label="Phone"
                name="phone"
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                placeholder="0712 345 678"
                required
                hint="We call this number if there's a problem with your order."
                value={details.phone}
                onChange={(v) => setDetails((d) => ({ ...d, phone: v }))}
                error={error?.field === "phone" ? error.error : undefined}
              />
              <TextField
                label="Email (optional)"
                name="email"
                type="email"
                autoComplete="email"
                value={details.email}
                onChange={(v) => setDetails((d) => ({ ...d, email: v }))}
                error={error?.field === "email" ? error.error : undefined}
              />
              <div className="sm:col-span-2">
                <label htmlFor="notes" className="text-sm font-medium text-navy">
                  Notes for the counter (optional)
                </label>
                <textarea
                  id="notes"
                  name="notes"
                  rows={3}
                  maxLength={500}
                  placeholder="For example: cut 15 m from a roll, or someone else is collecting"
                  className="mt-1.5 w-full rounded-md border border-line bg-white px-3 py-2.5 text-base text-navy placeholder:text-steel/70 focus:border-brand"
                />
              </div>
            </div>
          </fieldset>
        </div>

        {/* Summary */}
        <aside className="rounded-lg border border-line bg-white lg:sticky lg:top-24">
          <div className="flex items-center justify-between border-b border-line px-5 py-4">
            <h2 className="font-semibold text-navy">Your order</h2>
            <button type="button" className="text-sm font-semibold text-brand hover:underline" onClick={() => cart.setOpen(true)}>
              Change
            </button>
          </div>
          <ul className="max-h-80 divide-y divide-line overflow-y-auto px-5">
            {cart.lines.map((l) => (
              <li key={l.productId} className="py-3">
                <div className="flex justify-between gap-3 text-[0.95rem]">
                  <span className="text-navy">
                    <span className="spec font-semibold">{l.quantity} ×</span> {l.name}
                  </span>
                  <span className="price shrink-0 text-navy">{ksh(l.priceCents * l.quantity)}</span>
                </div>
                {issues.get(l.productId) && <p className="mt-1 text-sm text-signal-deep">{issues.get(l.productId)}</p>}
              </li>
            ))}
          </ul>
          <div className="space-y-1 border-t border-line px-5 py-4">
            <div className="flex items-baseline justify-between">
              <span className="font-semibold text-navy">To pay at collection</span>
              <span className="price text-2xl text-navy">{ksh(cart.subtotalCents)}</span>
            </div>
            <p className="text-xs text-steel">Includes VAT of {ksh(vat)}.</p>
            {ordering.checkoutNote && <p className="pt-2 text-sm text-steel">{ordering.checkoutNote}</p>}
          </div>
          <div className="border-t border-line px-5 py-4">
            <button type="submit" className="btn btn-primary btn-lg w-full" disabled={blocked || placing || checking || !ordering.acceptingOrders}>
              {placing ? <Loader2 className="size-5 animate-spin" aria-hidden /> : <Store className="size-5" aria-hidden />}
              {placing ? "Placing your order" : "Place order for collection"}
            </button>
            {issues.size > 0 && <p className="mt-2 text-sm text-signal-deep">Fix the items marked above to continue.</p>}
          </div>
        </aside>
      </Form>
    </div>
  );
}

function ChoiceCard({ checked, disabled, onSelect, title, body }: { checked: boolean; disabled?: boolean; onSelect: () => void; title: string; body: string }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={checked}
      disabled={disabled}
      onClick={onSelect}
      className={cn(
        "flex items-start gap-3 rounded-lg border bg-white p-4 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-60",
        checked ? "border-brand shadow-[inset_0_0_0_1px_var(--color-brand)]" : "border-line hover:border-brand",
      )}
    >
      <span className={cn("mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full border-2", checked ? "border-brand" : "border-steel/50")} aria-hidden>
        {checked && <span className="size-2.5 rounded-full bg-brand" />}
      </span>
      <span>
        <span className="block font-semibold text-navy">{title}</span>
        <span className="mt-0.5 block text-sm text-steel">{body}</span>
      </span>
    </button>
  );
}

function TextField({
  label,
  name,
  value,
  onChange,
  error,
  hint,
  ...input
}: {
  label: string;
  name: string;
  value: string;
  onChange: (v: string) => void;
  error?: string;
  hint?: string;
} & Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "name">) {
  const id = `f-${name}`;
  return (
    <div>
      <label htmlFor={id} className="text-sm font-medium text-navy">
        {label}
      </label>
      <input
        id={id}
        name={name}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : hint ? `${id}-hint` : undefined}
        className={cn(
          "mt-1.5 h-12 w-full rounded-md border bg-white px-3 text-base text-navy placeholder:text-steel/70 focus:border-brand",
          error ? "border-signal" : "border-line",
        )}
        {...input}
      />
      {error ? <FieldError id={`${id}-error`}>{error}</FieldError> : hint ? <p id={`${id}-hint`} className="mt-1 text-xs text-steel">{hint}</p> : null}
    </div>
  );
}

function FieldError({ id, children }: { id?: string; children: React.ReactNode }) {
  return (
    <p id={id} className="mt-1.5 text-sm text-signal-deep">
      {children}
    </p>
  );
}
