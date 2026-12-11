// Taking payment at the till: cash (with change), M-Pesa, card, or a split
// between them. Then the "done" screen with the receipt.

import { Banknote, Check, CreditCard, Loader2, MessageCircle, Plus, Printer, Smartphone, Trash2, Wallet } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { printReceipt, Receipt, type ReceiptShop } from "~/components/receipt";
import { cashSuggestions, ksh, METHOD_LABEL, parseKsh, receiptLabel } from "~/lib/money";
import { normalisePhone, whatsappHref } from "~/lib/phone";
import type { OrderDetail, PaymentMethod } from "~/lib/types";
import { cn } from "~/lib/utils";

export type TillPaymentDraft = { method: PaymentMethod; amountCents: number; tenderedCents?: number | null; reference?: string };

const METHODS: { method: PaymentMethod; label: string; icon: typeof Banknote }[] = [
  { method: "cash", label: "Cash", icon: Banknote },
  { method: "mpesa", label: "M-Pesa", icon: Smartphone },
  { method: "card", label: "Card", icon: CreditCard },
  { method: "other", label: "Other", icon: Wallet },
];

type SplitRow = { id: number; method: PaymentMethod; amount: string; reference: string };

export function PaymentPanel({
  totalCents,
  mpesaNote,
  busy,
  error,
  submitLabel,
  onSubmit,
}: {
  totalCents: number;
  mpesaNote: string;
  busy: boolean;
  error: string | null;
  submitLabel: string;
  onSubmit: (payments: TillPaymentDraft[], changeCents: number) => void;
}) {
  const [method, setMethod] = useState<PaymentMethod>("cash");
  const [tendered, setTendered] = useState("");
  const [reference, setReference] = useState("");
  const [split, setSplit] = useState(false);
  const [rows, setRows] = useState<SplitRow[]>([]);
  const nextId = useRef(1);
  const cashInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (method === "cash" && !split) cashInput.current?.focus();
  }, [method, split]);

  const tenderedCents = parseKsh(tendered);
  const changeCents = !split && method === "cash" && tenderedCents != null ? tenderedCents - totalCents : 0;
  const splitPaid = rows.reduce((s, r) => s + (parseKsh(r.amount) ?? 0), 0);
  const splitLeft = totalCents - splitPaid;

  const problem = useMemo(() => {
    if (totalCents === 0) return null;
    if (split) {
      if (rows.some((r) => !parseKsh(r.amount))) return "Enter an amount for each payment.";
      if (splitLeft > 0) return `${ksh(splitLeft)} still to pay.`;
      if (splitLeft < 0) return `That's ${ksh(-splitLeft)} more than the total.`;
      return null;
    }
    if (method === "cash" && tendered && tenderedCents == null) return "Enter the cash received as a number.";
    if (method === "cash" && tenderedCents != null && tenderedCents < totalCents) return `${ksh(totalCents - tenderedCents)} short.`;
    return null;
  }, [totalCents, split, rows, splitLeft, method, tendered, tenderedCents]);

  const startSplit = () => {
    setSplit(true);
    setRows([
      { id: nextId.current++, method: "mpesa", amount: "", reference: "" },
      { id: nextId.current++, method: "cash", amount: "", reference: "" },
    ]);
  };

  const submit = () => {
    if (problem || busy) return;
    if (totalCents === 0) return onSubmit([], 0);
    if (split) {
      onSubmit(
        rows.map((r) => ({ method: r.method, amountCents: parseKsh(r.amount) ?? 0, reference: r.reference.trim() })),
        0,
      );
    } else {
      onSubmit([{ method, amountCents: totalCents, tenderedCents: method === "cash" ? tenderedCents : null, reference: reference.trim() }], Math.max(0, changeCents));
    }
  };

  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <div className="text-center">
        <p className="text-sm text-steel">To pay</p>
        <p className="stamp text-5xl text-navy tabular-nums">{ksh(totalCents)}</p>
      </div>

      {totalCents > 0 && !split && (
        <>
          <div className="grid grid-cols-4 gap-2" role="radiogroup" aria-label="Payment method">
            {METHODS.map(({ method: m, label, icon: Icon }) => (
              <button
                key={m}
                type="button"
                role="radio"
                aria-checked={method === m}
                onClick={() => {
                  setMethod(m);
                  setReference("");
                }}
                className={cn(
                  "flex h-20 flex-col items-center justify-center gap-1.5 rounded-lg border text-sm font-semibold",
                  method === m ? "border-brand bg-brand text-white" : "border-line bg-white text-navy hover:border-brand",
                )}
              >
                <Icon className="size-6" aria-hidden />
                {label}
              </button>
            ))}
          </div>

          {method === "cash" && (
            <div>
              <label htmlFor="tendered" className="text-sm font-medium text-navy">
                Cash received
              </label>
              <input
                ref={cashInput}
                id="tendered"
                inputMode="decimal"
                autoComplete="off"
                value={tendered}
                onChange={(e) => setTendered(e.target.value)}
                placeholder={(totalCents / 100).toString()}
                className="price mt-1.5 h-14 w-full rounded-md border border-line bg-white px-4 text-2xl text-navy focus:border-brand"
              />
              <div className="mt-2 flex flex-wrap gap-2">
                <button type="button" className="chip" onClick={() => setTendered(String(totalCents / 100))}>
                  Exact
                </button>
                {cashSuggestions(totalCents).map((c) => (
                  <button key={c} type="button" className="chip tabular-nums" onClick={() => setTendered(String(c / 100))}>
                    {ksh(c)}
                  </button>
                ))}
              </div>
              {tenderedCents != null && changeCents >= 0 && (
                <p className="mt-4 flex items-baseline justify-between rounded-lg bg-go-soft px-4 py-3 text-go">
                  <span className="font-semibold">Change to give</span>
                  <span className="price text-3xl">{ksh(changeCents)}</span>
                </p>
              )}
            </div>
          )}

          {method === "mpesa" && (
            <div>
              {mpesaNote && <p className="mb-3 rounded-md bg-brand-soft px-3 py-2 text-sm text-navy">{mpesaNote}</p>}
              <label htmlFor="mpesa-ref" className="text-sm font-medium text-navy">
                M-Pesa code (optional)
              </label>
              <input
                id="mpesa-ref"
                value={reference}
                onChange={(e) => setReference(e.target.value.toUpperCase())}
                placeholder="SLK4H7XYZ1"
                maxLength={12}
                autoComplete="off"
                className="spec mt-1.5 h-12 w-full rounded-md border border-line bg-white px-3 text-lg tracking-wider text-navy uppercase focus:border-brand"
              />
              <p className="mt-1.5 text-xs text-steel">Check the payment has arrived on the shop's phone before completing.</p>
            </div>
          )}

          {(method === "card" || method === "other") && (
            <div>
              <label htmlFor="pay-ref" className="text-sm font-medium text-navy">
                {method === "card" ? "Card slip number (optional)" : "What was it? (optional)"}
              </label>
              <input
                id="pay-ref"
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                maxLength={40}
                autoComplete="off"
                placeholder={method === "card" ? "From the card machine slip" : "For example: cheque 004512"}
                className="mt-1.5 h-12 w-full rounded-md border border-line bg-white px-3 text-base text-navy focus:border-brand"
              />
            </div>
          )}

          <button type="button" className="self-start text-sm font-semibold text-brand hover:underline" onClick={startSplit}>
            Split between methods
          </button>
        </>
      )}

      {totalCents > 0 && split && (
        <div>
          <ul className="space-y-3">
            {rows.map((r, i) => (
              <li key={r.id} className="rounded-lg border border-line bg-white p-3">
                <div className="flex items-center gap-2">
                  <select
                    value={r.method}
                    onChange={(e) => setRows((rs) => rs.map((x) => (x.id === r.id ? { ...x, method: e.target.value as PaymentMethod } : x)))}
                    className="h-11 rounded-md border border-line bg-white px-2 text-sm font-semibold text-navy"
                    aria-label={`Payment ${i + 1} method`}
                  >
                    {METHODS.map((m) => (
                      <option key={m.method} value={m.method}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                  <input
                    inputMode="decimal"
                    value={r.amount}
                    onChange={(e) => setRows((rs) => rs.map((x) => (x.id === r.id ? { ...x, amount: e.target.value } : x)))}
                    placeholder="Amount"
                    aria-label={`Payment ${i + 1} amount`}
                    className="price h-11 min-w-0 flex-1 rounded-md border border-line px-3 text-lg text-navy"
                  />
                  {splitLeft > 0 && !parseKsh(r.amount) && (
                    <button
                      type="button"
                      className="chip shrink-0"
                      onClick={() => setRows((rs) => rs.map((x) => (x.id === r.id ? { ...x, amount: String(splitLeft / 100) } : x)))}
                    >
                      Rest
                    </button>
                  )}
                  {rows.length > 1 && (
                    <button
                      type="button"
                      className="flex size-11 shrink-0 items-center justify-center rounded-md text-steel hover:bg-signal-soft hover:text-signal"
                      onClick={() => setRows((rs) => rs.filter((x) => x.id !== r.id))}
                      aria-label={`Remove payment ${i + 1}`}
                    >
                      <Trash2 className="size-4" aria-hidden />
                    </button>
                  )}
                </div>
                {r.method !== "cash" && (
                  <input
                    value={r.reference}
                    onChange={(e) => setRows((rs) => rs.map((x) => (x.id === r.id ? { ...x, reference: r.method === "mpesa" ? e.target.value.toUpperCase() : e.target.value } : x)))}
                    placeholder={r.method === "mpesa" ? "M-Pesa code (optional)" : "Reference (optional)"}
                    aria-label={`Payment ${i + 1} reference`}
                    className="spec mt-2 h-10 w-full rounded-md border border-line px-3 text-sm text-navy"
                  />
                )}
              </li>
            ))}
          </ul>
          <div className="mt-3 flex items-center justify-between">
            <button
              type="button"
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-brand hover:underline"
              onClick={() => setRows((rs) => [...rs, { id: nextId.current++, method: "cash", amount: "", reference: "" }])}
              disabled={rows.length >= 6}
            >
              <Plus className="size-4" aria-hidden />
              Add a payment
            </button>
            <button type="button" className="text-sm text-steel hover:underline" onClick={() => setSplit(false)}>
              One method only
            </button>
          </div>
          <p className={cn("mt-3 text-sm font-semibold", splitLeft === 0 ? "text-go" : "text-navy")}>
            {splitLeft === 0 ? "Adds up to the total." : splitLeft > 0 ? `${ksh(splitLeft)} left to pay` : `${ksh(-splitLeft)} too much`}
          </p>
        </div>
      )}

      {(error || (problem && (split || tendered))) && (
        <p role="alert" className="rounded-md bg-signal-soft px-3 py-2 text-sm text-signal-deep">
          {error ?? problem}
        </p>
      )}

      <button type="submit" className="btn btn-primary btn-lg h-16 w-full text-lg" disabled={busy || Boolean(problem)}>
        {busy ? <Loader2 className="size-5 animate-spin" aria-hidden /> : <Check className="size-5" aria-hidden />}
        {busy ? "Saving" : submitLabel}
      </button>
    </form>
  );
}

export type DoneResult = {
  title: string;
  receiptNo: number;
  token: string;
  changeCents: number;
  receipt: Omit<OrderDetail, "token" | "customerEmail">;
};

/** After a sale or payment: change to give, print, send, next customer. */
export function SaleDone({ result, shop, onNext, nextLabel }: { result: DoneResult; shop: ReceiptShop; onNext: () => void; nextLabel: string }) {
  const [phone, setPhone] = useState(result.receipt.customerPhone ?? "");
  const next = useRef<HTMLButtonElement>(null);
  useEffect(() => next.current?.focus(), []);
  const normalised = normalisePhone(phone);
  const link = typeof window === "undefined" ? `/r/${result.token}` : `${window.location.origin}/r/${result.token}`;
  const methods = [...new Set(result.receipt.payments.filter((p) => p.kind === "payment").map((p) => METHOD_LABEL[p.method]))].join(" and ");

  return (
    <div className="grid gap-6 md:grid-cols-[1fr_17rem]">
      <div>
        <div className="flex items-center gap-3 text-go">
          <span className="flex size-10 items-center justify-center rounded-full bg-go text-white">
            <Check className="size-6" aria-hidden />
          </span>
          <div>
            <p className="stamp-sm text-xl text-navy">{result.title}</p>
            <p className="spec text-sm text-steel">
              Receipt {receiptLabel(result.receiptNo)}
              {methods ? `, paid by ${methods}` : ""}
            </p>
          </div>
        </div>
        {result.changeCents > 0 && (
          <p className="mt-5 flex items-baseline justify-between rounded-lg bg-go-soft px-4 py-4 text-go">
            <span className="text-lg font-semibold">Change to give</span>
            <span className="price text-4xl">{ksh(result.changeCents)}</span>
          </p>
        )}
        <div className="mt-6 grid gap-2">
          <button type="button" className="btn btn-outline btn-lg w-full" onClick={printReceipt}>
            <Printer className="size-5" aria-hidden />
            Print receipt
          </button>
          <div className="flex gap-2">
            <input
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              inputMode="tel"
              placeholder="Customer's phone"
              aria-label="Customer's phone, to send the receipt by WhatsApp"
              className="h-[3.25rem] min-w-0 flex-1 rounded-md border border-line bg-white px-3 text-base text-navy"
            />
            <a
              href={normalised ? whatsappHref(normalised, `Your receipt from Laxmi Hari: ${link}`) : undefined}
              target="_blank"
              rel="noreferrer"
              aria-disabled={!normalised}
              className={cn("btn btn-outline btn-lg shrink-0", !normalised && "pointer-events-none opacity-45")}
            >
              <MessageCircle className="size-5" aria-hidden />
              WhatsApp
            </a>
          </div>
        </div>
        <button ref={next} type="button" className="btn btn-primary btn-lg mt-6 h-16 w-full text-lg" onClick={onNext}>
          {nextLabel}
        </button>
      </div>
      <div className="max-h-[55vh] overflow-y-auto rounded-md border border-line bg-white p-2">
        <Receipt order={result.receipt} shop={shop} />
      </div>
    </div>
  );
}
