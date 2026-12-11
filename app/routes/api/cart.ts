// POST /api/cart: today's price and stock for what's in a basket. The basket
// drawer and the checkout call it as the customer changes quantities.

import { data } from "react-router";
import { clientIp } from "~/lib/crypto.server";
import { getSettings, overPublicLimit } from "~/lib/db.server";
import { vatIncluded } from "~/lib/money";
import { num } from "~/lib/ordering";
import { checkCart } from "~/lib/orders.server";
import type { CartLineInput } from "~/lib/types";
import type { Route } from "./+types/cart";

export type CartCheckResponse = Awaited<ReturnType<typeof action>> extends infer R ? (R extends { data: infer D } ? D : R) : never;

export async function action({ request, context }: Route.ActionArgs) {
  const db = context.cloudflare.env.DB;
  if (await overPublicLimit(context.cloudflare.env, clientIp(request))) throw data("Too many requests. Wait a minute and try again.", { status: 429 });
  const body = (await request.json().catch(() => null)) as { lines?: CartLineInput[] } | null;
  const [lines, settings] = await Promise.all([checkCart(db, body?.lines ?? []), getSettings(db)]);
  const subtotalCents = lines.reduce((s, l) => s + (l.product ? l.product.priceCents * l.quantity : 0), 0);
  return {
    lines: lines.map((l) => ({
      productId: l.productId,
      quantity: l.quantity,
      maxQuantity: l.maxQuantity,
      issue: l.issue,
      product: l.product ? { name: l.product.name, priceCents: l.product.priceCents, unitLabel: l.product.unitLabel, sku: l.product.sku } : null,
    })),
    subtotalCents,
    vatCents: vatIncluded(subtotalCents, num(settings.vat_rate_bps, 1600)),
  };
}
