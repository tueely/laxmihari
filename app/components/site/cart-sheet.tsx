import { Minus, Plus, ShoppingBag, Trash2 } from "lucide-react";
import { useEffect, useRef } from "react";
import { Link, useFetcher } from "react-router";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "~/components/ui/sheet";
import { useCart } from "~/lib/cart";
import { ksh } from "~/lib/money";
import { productHref } from "~/lib/slug";
import { cn } from "~/lib/utils";
import type { CartCheckResponse } from "~/routes/api/cart";

/** Asks the server for today's prices and stock of what's in the basket. */
export function useCartCheck(active: boolean) {
  const cart = useCart();
  const fetcher = useFetcher<CartCheckResponse>();
  const key = cart.lines.map((l) => `${l.productId}:${l.quantity}`).join(",");
  const last = useRef("");

  useEffect(() => {
    if (!active || !cart.ready || !cart.lines.length || key === last.current) return;
    last.current = key;
    const t = setTimeout(() => {
      fetcher.submit({ lines: cart.lines.map((l) => ({ productId: l.productId, quantity: l.quantity })) }, { method: "post", action: "/api/cart", encType: "application/json" });
    }, 250);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, cart.ready, key]);

  // Keep names, prices and limits current in the stored basket.
  useEffect(() => {
    if (!fetcher.data) return;
    cart.refresh(
      fetcher.data.lines.filter((l) => l.product).map((l) => ({ productId: l.productId, name: l.product!.name, priceCents: l.product!.priceCents, maxQuantity: l.maxQuantity })),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetcher.data]);

  const issues = new Map((fetcher.data?.lines ?? []).filter((l) => l.issue).map((l) => [l.productId, l.issue!]));
  return { checked: fetcher.data ?? null, issues, checking: fetcher.state !== "idle" };
}

export function CartSheet({ acceptingOrders, pauseMessage }: { acceptingOrders: boolean; pauseMessage: string }) {
  const cart = useCart();
  const { issues } = useCartCheck(cart.open);
  const blocked = issues.size > 0;

  return (
    <Sheet open={cart.open} onOpenChange={cart.setOpen}>
      <SheetContent side="right" className="flex w-full flex-col gap-0 p-0 sm:max-w-md">
        <div className="border-b border-line px-5 py-4">
          <SheetTitle className="stamp-sm text-xl text-navy">Your order</SheetTitle>
          <SheetDescription className="text-sm text-steel">For collection at the counter. You pay when you collect.</SheetDescription>
        </div>

        {cart.lines.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-4 px-8 text-center">
            <ShoppingBag className="size-10 text-steel/60" aria-hidden />
            <p className="text-steel">Nothing here yet. Find what you need in the shop and tap Add.</p>
            <Link to="/shop" className="btn btn-primary" onClick={() => cart.setOpen(false)}>
              Browse the shop
            </Link>
          </div>
        ) : (
          <>
            <ul className="flex-1 overflow-y-auto px-5">
              {cart.lines.map((line) => {
                const issue = issues.get(line.productId);
                return (
                  <li key={line.productId} className="border-b border-line py-4 last:border-b-0">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <Link to={productHref({ id: line.productId, name: line.name })} className="font-semibold leading-snug text-navy hover:text-brand" onClick={() => cart.setOpen(false)}>
                          {line.name}
                        </Link>
                        <p className="spec text-sm text-steel">
                          {ksh(line.priceCents)} {line.unitLabel === "each" ? "each" : `/ ${line.unitLabel}`}
                        </p>
                      </div>
                      <p className="price shrink-0 text-navy">{ksh(line.priceCents * line.quantity)}</p>
                    </div>
                    <div className="mt-3 flex items-center justify-between gap-3">
                      <div className="inline-flex h-10 items-center rounded-md border border-line bg-white">
                        <button
                          type="button"
                          className="flex h-full w-10 items-center justify-center rounded-l-md text-navy hover:bg-brand-soft"
                          onClick={() => cart.setQuantity(line.productId, line.quantity - 1)}
                          aria-label={`One less ${line.name}`}
                        >
                          <Minus className="size-4" aria-hidden />
                        </button>
                        <input
                          type="number"
                          inputMode="numeric"
                          min={1}
                          max={line.maxQuantity || undefined}
                          value={line.quantity}
                          onChange={(e) => {
                            const q = Number(e.target.value);
                            if (Number.isFinite(q) && q >= 1) cart.setQuantity(line.productId, q);
                          }}
                          className="h-full w-14 border-x border-line text-center font-semibold tabular-nums outline-none [appearance:textfield] focus:bg-brand-soft [&::-webkit-inner-spin-button]:appearance-none"
                          aria-label={`Quantity of ${line.name}`}
                        />
                        <button
                          type="button"
                          className="flex h-full w-10 items-center justify-center rounded-r-md text-navy hover:bg-brand-soft disabled:opacity-40"
                          onClick={() => cart.setQuantity(line.productId, line.quantity + 1)}
                          disabled={line.maxQuantity > 0 && line.quantity >= line.maxQuantity}
                          aria-label={`One more ${line.name}`}
                        >
                          <Plus className="size-4" aria-hidden />
                        </button>
                      </div>
                      <button type="button" className="inline-flex items-center gap-1.5 text-sm text-steel hover:text-signal" onClick={() => cart.remove(line.productId)}>
                        <Trash2 className="size-4" aria-hidden />
                        Remove
                      </button>
                    </div>
                    {issue && (
                      <p role="alert" className="mt-2 rounded-md bg-signal-soft px-3 py-2 text-sm text-signal-deep">
                        {issue}
                      </p>
                    )}
                  </li>
                );
              })}
            </ul>
            <div className="border-t border-line bg-paper px-5 py-4">
              <div className="flex items-baseline justify-between">
                <span className="font-semibold text-navy">Total</span>
                <span className="price text-2xl text-navy">{ksh(cart.subtotalCents)}</span>
              </div>
              <p className="mt-1 text-xs text-steel">Prices include VAT. Pay by M-Pesa, cash or card when you collect.</p>
              {!acceptingOrders ? (
                <p className="mt-3 rounded-md bg-warn-soft px-3 py-2 text-sm text-warn">{pauseMessage}</p>
              ) : (
                <Link
                  to="/checkout"
                  className={cn("btn btn-primary btn-lg mt-4 w-full", blocked && "pointer-events-none opacity-45")}
                  aria-disabled={blocked}
                  onClick={() => cart.setOpen(false)}
                >
                  Continue to pickup details
                </Link>
              )}
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
