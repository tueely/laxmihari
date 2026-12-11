// A receipt the customer can keep: the till sends this link by WhatsApp, and
// online orders link to it once they're paid.

import { Printer } from "lucide-react";
import { data, Link } from "react-router";
import { PrintableReceipt, printReceipt, Receipt, receiptShop } from "~/components/receipt";
import { getSettings } from "~/lib/db.server";
import { getOrderByToken } from "~/lib/orders.server";
import { publicSettings } from "~/lib/types";
import type { Route } from "./+types/receipt";

export async function loader({ params, context }: Route.LoaderArgs) {
  const db = context.cloudflare.env.DB;
  const [order, settings] = await Promise.all([getOrderByToken(db, params.token), getSettings(db)]);
  if (!order || order.receiptNo == null) throw data("There's no receipt at this address. Ask the counter to send it again.", { status: 404 });
  const { token: _t, customerEmail: _e, ...safe } = order;
  return { order: safe, orderLink: order.channel === "online" ? `/order/${params.token}` : null, shop: receiptShop(publicSettings(settings)) };
}

export const meta: Route.MetaFunction = ({ data }) => [
  { title: data ? `Receipt ${String(data.order.receiptNo).padStart(6, "0")} | Laxmi Hari` : "Receipt | Laxmi Hari" },
  { name: "robots", content: "noindex" },
];

export default function ReceiptPage({ loaderData }: Route.ComponentProps) {
  const { order, orderLink, shop } = loaderData;
  return (
    <main className="min-h-dvh bg-paper px-4 py-8">
      <div className="no-print mx-auto mb-5 flex max-w-sm flex-wrap items-center justify-between gap-2">
        <Link to="/" className="text-sm font-semibold text-brand hover:underline">
          Laxmi Hari shop
        </Link>
        <div className="flex gap-2">
          {orderLink && (
            <Link to={orderLink} className="btn btn-outline h-10 min-h-10">
              Order page
            </Link>
          )}
          <button type="button" className="btn btn-primary h-10 min-h-10" onClick={printReceipt}>
            <Printer className="size-4" aria-hidden />
            Print
          </button>
        </div>
      </div>
      <div className="mx-auto max-w-sm rounded-md bg-white p-4 shadow-sm ring-1 ring-line">
        <Receipt order={order} shop={shop} />
      </div>
      <PrintableReceipt order={order} shop={shop} />
    </main>
  );
}
