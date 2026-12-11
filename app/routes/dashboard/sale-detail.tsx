// One sale: the receipt, what was paid and refunded, its history, and the
// refund button.

import { MessageCircle, Printer, Undo2 } from "lucide-react";
import { useState } from "react";
import { data, Link, useRevalidator } from "react-router";
import { toast } from "sonner";
import { RefundDialog } from "~/components/pos/refund";
import { PrintableReceipt, printReceipt, Receipt, receiptShop } from "~/components/receipt";
import { PageHeader, Section } from "~/components/staff/common";
import { requireStaff } from "~/lib/auth.server";
import { getConfig, originFor } from "~/lib/config.server";
import { getSettings } from "~/lib/db.server";
import { intParam } from "~/lib/form.server";
import { ksh, METHOD_LABEL, receiptLabel } from "~/lib/money";
import { PAYMENT_STATUS_LABEL } from "~/lib/ordering";
import { getOrder, getOrderEvents } from "~/lib/orders.server";
import { whatsappHref } from "~/lib/phone";
import { refundSale } from "~/lib/pos.server";
import { can } from "~/lib/roles";
import { stampLabel } from "~/lib/time";
import { publicSettings } from "~/lib/types";
import type { Route } from "./+types/sale-detail";

export async function loader({ request, params, context }: Route.LoaderArgs) {
  const env = context.cloudflare.env;
  const user = await requireStaff(request, env, "sales");
  const id = intParam(params.id);
  const [order, events, settings] = await Promise.all([getOrder(env.DB, id), getOrderEvents(env.DB, id), getSettings(env.DB)]);
  if (!order || order.receiptNo == null) throw data("That sale doesn't exist.", { status: 404 });
  return {
    order,
    events,
    shop: receiptShop(publicSettings(settings)),
    link: `${originFor(getConfig(env), request)}/r/${order.token}`,
    canRefund: can(user, "refunds"),
    tz: settings.timezone || "Africa/Nairobi",
    now: Date.now(),
  };
}

// Refunds arrive as JSON from the refund dialog.
export async function action({ request, params, context }: Route.ActionArgs) {
  const env = context.cloudflare.env;
  const user = await requireStaff(request, env, "sales");
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (body?.intent !== "refund") return data({ ok: false as const, error: "Unknown action." }, 400);
  const result = await refundSale(env, request, user, { ...(body as unknown as Parameters<typeof refundSale>[3]), orderId: intParam(params.id) });
  return data(result, result.ok ? 200 : 400);
}

export const meta: Route.MetaFunction = ({ data }) => [{ title: data ? `Receipt ${receiptLabel(data.order.receiptNo)} | Laxmi Hari` : "Sale" }];

export default function SaleDetail({ loaderData }: Route.ComponentProps) {
  const { order: o, events, shop, link, canRefund, tz, now } = loaderData;
  const [refunding, setRefunding] = useState(false);
  const revalidator = useRevalidator();
  const left = o.totalCents - o.refundedCents;

  return (
    <>
      <p className="no-print mb-2 text-sm">
        <Link to="/dashboard/sales" className="text-brand hover:underline">
          Sales and receipts
        </Link>
      </p>
      <PageHeader
        title={`Receipt ${receiptLabel(o.receiptNo)}`}
        description={`${o.channel === "online" ? `Online order ${o.code}` : "Till sale"}, ${o.paidAt ? stampLabel(o.paidAt, new Date(now), tz) : ""}. ${PAYMENT_STATUS_LABEL[o.paymentStatus]}.`}
      >
        <button type="button" className="btn btn-outline" onClick={printReceipt}>
          <Printer className="size-4" aria-hidden />
          Print
        </button>
        {o.customerPhone && (
          <a href={whatsappHref(o.customerPhone, `Your receipt from Laxmi Hari: ${link}`)} target="_blank" rel="noreferrer" className="btn btn-outline">
            <MessageCircle className="size-4" aria-hidden />
            Send by WhatsApp
          </a>
        )}
        {left > 0 && (
          <button type="button" className="btn btn-primary" onClick={() => setRefunding(true)}>
            <Undo2 className="size-4" aria-hidden />
            Refund
          </button>
        )}
      </PageHeader>

      <div className="grid gap-6 lg:grid-cols-[22rem_1fr]">
        <div className="self-start rounded-lg border border-line bg-white p-3">
          <Receipt order={o} shop={shop} />
        </div>
        <div className="space-y-6">
          <Section title="Payments and refunds">
            <ul className="divide-y divide-line text-sm">
              {o.payments.map((p) => (
                <li key={p.id} className="flex items-start justify-between gap-3 py-2">
                  <span>
                    <span className="text-navy">
                      {p.kind === "refund" ? "Refund by " : ""}
                      {METHOD_LABEL[p.method]}
                      {p.reference ? `, ${p.reference}` : ""}
                    </span>
                    <span className="block text-xs text-steel">
                      {p.staffName}, {stampLabel(p.createdAt, new Date(now), tz)}
                      {p.tenderedCents != null && p.changeCents > 0 ? `. Received ${ksh(p.tenderedCents)}, change ${ksh(p.changeCents)}` : ""}
                    </span>
                  </span>
                  <span className={p.kind === "refund" ? "price text-signal-deep" : "price text-navy"}>
                    {p.kind === "refund" ? "−" : ""}
                    {ksh(p.amountCents)}
                  </span>
                </li>
              ))}
            </ul>
            {o.discountCents > 0 && <p className="mt-3 text-sm text-steel">Discount of {ksh(o.discountCents)}{o.discountReason ? `: ${o.discountReason}` : ""}.</p>}
          </Section>
          <Section title="History">
            <ol className="space-y-2 text-sm">
              {events.map((e) => (
                <li key={e.id}>
                  <p className="text-navy">{e.note || e.status}</p>
                  <p className="text-xs text-steel">
                    {e.actor}, {stampLabel(e.createdAt, new Date(now), tz)}
                  </p>
                </li>
              ))}
            </ol>
          </Section>
          {o.channel === "online" && (
            <Link to={`/dashboard/orders/${o.id}`} className="text-sm font-semibold text-brand hover:underline">
              Open the online order
            </Link>
          )}
        </div>
      </div>

      <PrintableReceipt order={o} shop={shop} />
      <RefundDialog
        order={o}
        action={`/dashboard/sales/${o.id}`}
        canRefund={canRefund}
        open={refunding}
        onOpenChange={setRefunding}
        onDone={(message) => {
          toast.success(message);
          revalidator.revalidate();
        }}
      />
    </>
  );
}
