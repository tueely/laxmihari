import { Minus, Plus } from "lucide-react";
import { Link } from "react-router";
import { useCart } from "~/lib/cart";
import { ksh } from "~/lib/money";
import { orderableQuantity, productHref } from "~/lib/slug";
import type { PublicProduct } from "~/lib/types";
import { cn } from "~/lib/utils";

/** In stock / Only 3 left / Out of stock, in the customer's words. */
export function StockLabel({ stock, lowStockAt, className }: { stock: number | null; lowStockAt: number; className?: string }) {
  const [tone, text] =
    stock == null ? ["go", "Available"] : stock <= 0 ? ["out", "Out of stock"] : stock <= lowStockAt ? ["low", `Only ${stock} left`] : ["go", "In stock"];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 text-[0.8rem] font-medium",
        tone === "go" && "text-go",
        tone === "low" && "text-warn",
        tone === "out" && "text-signal",
        className,
      )}
    >
      <span className={cn("size-2 rounded-full", tone === "go" && "bg-go", tone === "low" && "bg-warn", tone === "out" && "bg-signal")} aria-hidden />
      {text}
    </span>
  );
}

export function Price({ cents, was, className }: { cents: number; was?: number | null; className?: string }) {
  return (
    <span className={cn("inline-flex flex-wrap items-baseline gap-x-2", className)}>
      <span className={cn("price", was && was > cents && "text-signal")}>{ksh(cents)}</span>
      {was != null && was > cents && (
        <s className="spec text-sm text-steel">
          <span className="sr-only">Was </span>
          {ksh(was)}
        </s>
      )}
    </span>
  );
}

/** "Add" until it's in the basket, then a − 2 + stepper. */
export function AddToCart({ product, size = "md", className }: { product: PublicProduct; size?: "md" | "lg"; className?: string }) {
  const cart = useCart();
  const max = orderableQuantity(product);
  const inCart = cart.ready ? cart.quantityOf(product.id) : 0;
  const h = size === "lg" ? "h-12" : "h-10";

  if (max === 0) {
    return (
      <span className={cn("inline-flex items-center justify-center rounded-md border border-dashed border-line px-3 text-sm text-steel", h, className)}>
        Out of stock
      </span>
    );
  }
  if (inCart === 0) {
    return (
      <button
        type="button"
        className={cn("btn btn-primary", size === "lg" ? "btn-lg" : "min-h-10 px-4", className)}
        onClick={() =>
          cart.add({ productId: product.id, name: product.name, sku: product.sku, unitLabel: product.unitLabel, priceCents: product.priceCents, maxQuantity: max })
        }
        aria-label={`Add ${product.name} to your order`}
      >
        <Plus className="size-4" aria-hidden />
        Add
      </button>
    );
  }
  return (
    <div className={cn("inline-flex items-center rounded-md border border-brand bg-brand-soft", h, className)}>
      <button
        type="button"
        className={cn("flex items-center justify-center text-brand hover:bg-white/60", size === "lg" ? "w-12" : "w-10", "h-full rounded-l-md")}
        onClick={() => cart.setQuantity(product.id, inCart - 1)}
        aria-label={inCart === 1 ? `Remove ${product.name}` : `One less ${product.name}`}
      >
        <Minus className="size-4" aria-hidden />
      </button>
      <span className="min-w-8 text-center font-semibold tabular-nums text-navy" aria-live="polite">
        {inCart}
        <span className="sr-only"> in your order</span>
      </span>
      <button
        type="button"
        className={cn("flex items-center justify-center text-brand hover:bg-white/60 disabled:opacity-40", size === "lg" ? "w-12" : "w-10", "h-full rounded-r-md")}
        onClick={() => cart.setQuantity(product.id, inCart + 1)}
        disabled={inCart >= max}
        aria-label={`One more ${product.name}`}
      >
        <Plus className="size-4" aria-hidden />
      </button>
    </div>
  );
}

/** A line of the price list: what most of the shop is made of. */
export function ProductRow({ product }: { product: PublicProduct }) {
  const out = product.stock != null && product.stock <= 0;
  return (
    <li className={cn("grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-2 border-t border-line py-4 sm:grid-cols-[1fr_9rem_8.5rem_7.5rem]", out && "opacity-75")}>
      <div className="min-w-0">
        <Link to={productHref(product)} className="font-semibold leading-snug text-navy decoration-brand/40 underline-offset-4 hover:text-brand hover:underline" prefetch="intent">
          {product.name}
        </Link>
        <p className="spec mt-0.5 text-sm text-steel">
          {[product.brand, product.spec].filter(Boolean).join(", ")}
        </p>
        <StockLabel stock={product.stock} lowStockAt={product.lowStockAt} className="mt-1 sm:hidden" />
      </div>
      <div className="hidden sm:block">
        <StockLabel stock={product.stock} lowStockAt={product.lowStockAt} />
      </div>
      <div className="text-right sm:text-left">
        <Price cents={product.priceCents} was={product.wasPriceCents} className="justify-end text-lg sm:justify-start" />
        <p className="spec text-xs text-steel">{product.unitLabel}</p>
      </div>
      <div className="col-span-2 flex justify-end sm:col-span-1">
        <AddToCart product={product} className="w-full sm:w-auto" />
      </div>
    </li>
  );
}

/** The rating plate: the product as a card, for featured and related products. */
export function ProductPlate({ product }: { product: PublicProduct }) {
  return (
    <article className="plate h-full">
      <div className="plate-head">
        <span>{product.sku}</span>
        <span>{product.unitLabel}</span>
      </div>
      <div className="flex flex-1 flex-col gap-3 p-4">
        <div>
          <h3 className="font-semibold leading-snug text-navy">
            <Link to={productHref(product)} className="hover:text-brand" prefetch="intent">
              {product.name}
            </Link>
          </h3>
          <p className="spec mt-1 text-sm text-steel">{[product.brand, product.spec].filter(Boolean).join(", ")}</p>
        </div>
        <div className="mt-auto flex items-end justify-between gap-3">
          <div>
            <Price cents={product.priceCents} was={product.wasPriceCents} className="text-xl" />
            <StockLabel stock={product.stock} lowStockAt={product.lowStockAt} className="mt-1 flex" />
          </div>
          <AddToCart product={product} />
        </div>
      </div>
    </article>
  );
}
