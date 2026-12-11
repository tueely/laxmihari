// Refunding a sale, from the till's Receipts tab or the dashboard. Choose what
// came back, how the money goes back, and whether it goes back on the shelf.

import { Loader2, Minus, Plus, Undo2 } from "lucide-react";
import { useEffect, useState } from "react";
import { useFetcher } from "react-router";
import { ApprovalPad } from "~/components/pos/approval";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "~/components/ui/dialog";
import { ksh, METHOD_LABEL, receiptLabel } from "~/lib/money";
import type { OrderDetail, PaymentMethod } from "~/lib/types";
import { cn } from "~/lib/utils";

type RefundOrder = Pick<OrderDetail, "id" | "receiptNo" | "lines" | "payments" | "subtotalCents" | "totalCents" | "refundedCents">;
type RefundResponse = { ok: true; message: string } | { ok: false; error: string; needsApproval?: boolean };

export function RefundDialog({
  order,
  action,
  canRefund,
  open,
  onOpenChange,
  onDone,
}: {
  order: RefundOrder;
  /** The route whose action takes { intent: "refund", … } as JSON. */
  action: string;
  canRefund: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDone?: (message: string) => void;
}) {
  const fetcher = useFetcher<RefundResponse>();
  const remaining = (l: RefundOrder["lines"][number]) => l.quantity - l.refundedQty;
  const firstMethod = (order.payments.find((p) => p.kind === "payment")?.method ?? "cash") as PaymentMethod;
  const [qty, setQty] = useState<Record<number, number>>({});
  const [method, setMethod] = useState<PaymentMethod>(firstMethod);
  const [reference, setReference] = useState("");
  const [restock, setRestock] = useState(true);
  const [reason, setReason] = useState("");
  const [approving, setApproving] = useState(false);

  // Fresh form each time it opens: everything not yet refunded.
  useEffect(() => {
    if (!open) return;
    setQty(Object.fromEntries(order.lines.map((l) => [l.id, remaining(l)])));
    setMethod(firstMethod);
    setReference("");
    setRestock(true);
    setReason("");
    setApproving(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, order.id]);

  const result = fetcher.data;
  useEffect(() => {
    if (fetcher.state !== "idle" || !result) return;
    if (result.ok) {
      onOpenChange(false);
      onDone?.(result.message);
    } else if (result.needsApproval) {
      setApproving(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetcher.state, result]);

  const left = order.totalCents - order.refundedCents;
  const picks = order.lines.filter((l) => (qty[l.id] ?? 0) > 0);
  const everything = order.lines.every((l) => (qty[l.id] ?? 0) === remaining(l));
  const raw = picks.reduce((s, l) => s + l.unitPriceCents * (qty[l.id] ?? 0), 0);
  const share = order.subtotalCents > 0 ? order.totalCents / order.subtotalCents : 1;
  const amountCents = everything ? left : Math.min(left, Math.round(raw * share));
  const busy = fetcher.state !== "idle";

  const send = (approvalPin?: string) =>
    fetcher.submit(
      {
        intent: "refund",
        orderId: order.id,
        lines: picks.map((l) => ({ itemId: l.id, quantity: qty[l.id] })),
        method,
        reference,
        restock,
        reason,
        approvalPin: approvalPin ?? null,
      },
      { method: "post", action, encType: "application/json" },
    );

  const error = result && !result.ok && fetcher.state === "idle" ? result.error : null;

  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent className="max-h-[92dvh] max-w-lg overflow-y-auto bg-paper">
        <DialogTitle className="stamp-sm text-xl text-navy">Refund receipt {receiptLabel(order.receiptNo)}</DialogTitle>
        <DialogDescription className="text-steel">{ksh(left)} can still be refunded on this sale.</DialogDescription>

        {approving ? (
          <ApprovalPad
            title="A manager's PIN is needed"
            detail={`To refund ${ksh(amountCents)}. Ask the owner or a manager to enter their PIN.`}
            error={error}
            busy={busy}
            onPin={(pin) => send(pin)}
            onCancel={() => setApproving(false)}
          />
        ) : (
          <form
            className="space-y-5"
            onSubmit={(e) => {
              e.preventDefault();
              if (!busy) send();
            }}
          >
            <fieldset>
              <legend className="text-sm font-semibold text-navy">What's coming back?</legend>
              <ul className="mt-2 divide-y divide-line rounded-lg border border-line bg-white">
                {order.lines.map((l) => {
                  const max = remaining(l);
                  const q = qty[l.id] ?? 0;
                  return (
                    <li key={l.id} className={cn("flex items-center gap-3 px-3 py-2.5", max === 0 && "opacity-50")}>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-navy">{l.name}</p>
                        <p className="spec text-xs text-steel">
                          {ksh(l.unitPriceCents)} each, {max === 0 ? "all refunded" : `${max} of ${l.quantity} can come back`}
                        </p>
                      </div>
                      <div className="inline-flex h-10 items-center rounded-md border border-line">
                        <button
                          type="button"
                          className="flex h-full w-9 items-center justify-center text-navy hover:bg-brand-soft disabled:opacity-30"
                          disabled={q <= 0}
                          onClick={() => setQty((s) => ({ ...s, [l.id]: Math.max(0, q - 1) }))}
                          aria-label={`One less ${l.name}`}
                        >
                          <Minus className="size-4" aria-hidden />
                        </button>
                        <span className="w-8 text-center font-semibold tabular-nums">{q}</span>
                        <button
                          type="button"
                          className="flex h-full w-9 items-center justify-center text-navy hover:bg-brand-soft disabled:opacity-30"
                          disabled={q >= max}
                          onClick={() => setQty((s) => ({ ...s, [l.id]: Math.min(max, q + 1) }))}
                          aria-label={`One more ${l.name}`}
                        >
                          <Plus className="size-4" aria-hidden />
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </fieldset>

            <fieldset>
              <legend className="text-sm font-semibold text-navy">Money goes back by</legend>
              <div className="mt-2 flex flex-wrap gap-2">
                {(["cash", "mpesa", "card", "other"] as PaymentMethod[]).map((m) => (
                  <button key={m} type="button" className="chip" aria-pressed={method === m} onClick={() => setMethod(m)}>
                    {METHOD_LABEL[m]}
                  </button>
                ))}
              </div>
              {method !== "cash" && (
                <input
                  value={reference}
                  onChange={(e) => setReference(e.target.value)}
                  placeholder={method === "mpesa" ? "M-Pesa reversal or payment code (optional)" : "Reference (optional)"}
                  className="spec mt-2 h-11 w-full rounded-md border border-line bg-white px-3 text-sm text-navy"
                  maxLength={40}
                />
              )}
            </fieldset>

            <label className="flex items-start gap-3 rounded-lg border border-line bg-white px-3 py-3">
              <input type="checkbox" checked={restock} onChange={(e) => setRestock(e.target.checked)} className="mt-1 size-4 accent-[var(--color-brand)]" />
              <span>
                <span className="block text-sm font-semibold text-navy">Put the items back in stock</span>
                <span className="block text-xs text-steel">Untick for damaged or faulty goods that can't be sold again.</span>
              </span>
            </label>

            <div>
              <label htmlFor="refund-reason" className="text-sm font-semibold text-navy">
                Reason
              </label>
              <input
                id="refund-reason"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                required
                maxLength={200}
                placeholder="For example: wrong size, faulty, changed mind"
                className="mt-1.5 h-11 w-full rounded-md border border-line bg-white px-3 text-sm text-navy"
              />
            </div>

            {error && (
              <p role="alert" className="rounded-md bg-signal-soft px-3 py-2 text-sm text-signal-deep">
                {error}
              </p>
            )}
            {!canRefund && <p className="text-sm text-steel">You'll need a manager's PIN to finish this refund.</p>}

            <button type="submit" className="btn btn-primary btn-lg w-full" disabled={busy || !picks.length || amountCents <= 0 || !reason.trim()}>
              {busy ? <Loader2 className="size-5 animate-spin" aria-hidden /> : <Undo2 className="size-5" aria-hidden />}
              Refund {ksh(Math.max(0, amountCents))}
            </button>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
