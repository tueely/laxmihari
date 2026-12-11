// One online order: the pick list (with shelf locations), the customer, the
// next step, and its history. Printable on A4 as a pick list.

import { MessageCircle, Phone, Printer, ReceiptText } from "lucide-react";
import { useState } from "react";
import { data, Form, Link, useFetcher, useNavigation } from "react-router";
import { PageHeader, Section, useActionToast } from "~/components/staff/common";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "~/components/ui/dialog";
import { requireStaff } from "~/lib/auth.server";
import { getConfig, originFor } from "~/lib/config.server";
import { getSettings } from "~/lib/db.server";
import { fail, intParam, ok, str } from "~/lib/form.server";
import { ksh, METHOD_LABEL, receiptLabel } from "~/lib/money";
import { NEXT_ACTION, nextStatus, PAYMENT_STATUS_LABEL, statusLabel } from "~/lib/ordering";
import { advanceOrder, cancelOrder, getOrder, getOrderEvents, setPicked } from "~/lib/orders.server";
import { telHref, whatsappHref } from "~/lib/phone";
import { actorLabel, can } from "~/lib/roles";
import { stampLabel, whenLabel } from "~/lib/time";
import type { OrderStatus } from "~/lib/types";
import { cn } from "~/lib/utils";
import type { Route } from "./+types/order-detail";

export async function loader({ request, params, context }: Route.LoaderArgs) {
  const env = context.cloudflare.env;
  const user = await requireStaff(request, env, "orders");
  const id = intParam(params.id);
  const [order, events, settings] = await Promise.all([getOrder(env.DB, id), getOrderEvents(env.DB, id), getSettings(env.DB)]);
  if (!order || order.channel !== "online") throw data("That order doesn't exist.", { status: 404 });
  return {
    order,
    events,
    link: `${originFor(getConfig(env), request)}/order/${order.token}`,
    tz: settings.timezone || "Africa/Nairobi",
    now: Date.now(),
    canSales: can(user, "sales"),
  };
}

export async function action({ request, params, context }: Route.ActionArgs) {
  const env = context.cloudflare.env;
  const user = await requireStaff(request, env, "orders");
  const id = intParam(params.id);
  const form = await request.formData();
  const intent = form.get("intent");
  if (intent === "advance") {
    const to = form.get("to");
    if (to !== "picking" && to !== "ready") return fail("Unknown step.");
    const problem = await advanceOrder(env.DB, id, String(form.get("from")) as OrderStatus, to, actorLabel(user));
    return problem ? fail(problem, 409) : ok(to === "picking" ? "Picking started" : "Marked ready. Let the customer know.");
  }
  if (intent === "pick") {
    await setPicked(env.DB, id, Number(form.get("itemId")), form.get("picked") === "1");
    return ok();
  }
  if (intent === "cancel") {
    const reason = str(form, "reason", 300);
    if (!reason) return fail("Say why, so the customer knows.", 400, "reason");
    const problem = await cancelOrder(env.DB, id, reason, actorLabel(user));
    return problem ? fail(problem, 409) : ok("Order cancelled and stock put back");
  }
  return fail("Unknown action.");
}

export const meta: Route.MetaFunction = ({ data }) => [{ title: data ? `${data.order.code} | Online orders` : "Order" }];

export default function OrderDetail({ loaderData, actionData }: Route.ComponentProps) {
  const { order: o, events, link, tz, now } = loaderData;
  const nav = useNavigation();
  const [cancelling, setCancelling] = useState(false);
  useActionToast(actionData);
  const next = nextStatus(o.status);
  const open = o.status === "new" || o.status === "picking" || o.status === "ready";
  const picked = o.lines.filter((l) => l.picked).length;
  const readyText = `Hello ${o.customerName.split(" ")[0]}, your Laxmi Hari order ${o.code} is ready for collection. Total ${ksh(o.totalCents)}, pay at the counter by M-Pesa, cash or card. ${link}`;
  const busy = nav.state !== "idle";

  return (
    <>
      <p className="no-print mb-2 text-sm">
        <Link to="/dashboard/orders" className="text-brand hover:underline">
          Online orders
        </Link>
      </p>
      <PageHeader
        title={`Order ${o.code}`}
        description={`${statusLabel(o.status, "online")}. ${PAYMENT_STATUS_LABEL[o.paymentStatus]}. Placed ${stampLabel(o.createdAt, new Date(now), tz)}.`}
      >
        <button type="button" className="btn btn-outline" onClick={() => window.print()}>
          <Printer className="size-4" aria-hidden />
          Print pick list
        </button>
      </PageHeader>

      <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        <Section title={`Pick list, ${picked} of ${o.lines.length} picked`} description={o.promisedAt ? `Collect ${whenLabel(new Date(o.promisedAt), new Date(now), tz)}${o.scheduledFor ? " (the customer chose this time)" : ""}` : undefined}>
          <ul className="divide-y divide-line">
            {o.lines.map((l) => (
              <PickRow key={l.id} line={l} disabled={!open} />
            ))}
          </ul>
          <div className="mt-4 flex items-baseline justify-between border-t border-line pt-3">
            <span className="font-semibold text-navy">{o.paymentStatus === "unpaid" ? "To pay at collection" : "Paid"}</span>
            <span className="price text-2xl text-navy">{ksh(o.totalCents)}</span>
          </div>
          {o.notes && <p className="mt-3 rounded-md bg-warn-soft px-3 py-2 text-sm text-navy">Customer's note: {o.notes}</p>}
        </Section>

        <div className="space-y-6">
          <Section title="Customer">
            <p className="font-semibold text-navy">{o.customerName}</p>
            <p className="text-sm text-steel">{o.customerPhone}</p>
            {o.customerEmail && <p className="text-sm text-steel">{o.customerEmail}</p>}
            <div className="no-print mt-3 flex flex-wrap gap-2">
              <a href={telHref(o.customerPhone)} className="btn btn-outline h-10 min-h-10 text-sm">
                <Phone className="size-4" aria-hidden />
                Call
              </a>
              <a href={whatsappHref(o.customerPhone, o.status === "ready" ? readyText : `Hello ${o.customerName.split(" ")[0]}, this is Laxmi Hari about your order ${o.code}. `)} target="_blank" rel="noreferrer" className="btn btn-outline h-10 min-h-10 text-sm">
                <MessageCircle className="size-4" aria-hidden />
                {o.status === "ready" ? "Tell them it's ready" : "WhatsApp"}
              </a>
            </div>
          </Section>

          {open && (
            <Section title="Next step">
              <div className="no-print flex flex-col gap-2">
                {next && (
                  <Form method="post">
                    <input type="hidden" name="intent" value="advance" />
                    <input type="hidden" name="from" value={o.status} />
                    <input type="hidden" name="to" value={next} />
                    <button type="submit" className="btn btn-primary btn-lg w-full" disabled={busy}>
                      {NEXT_ACTION[next]}
                    </button>
                  </Form>
                )}
                <Link to={`/pos?order=${o.id}`} className={cn("btn btn-lg w-full", next ? "btn-outline" : "btn-primary")}>
                  Take payment at the till
                </Link>
                {o.paymentStatus === "unpaid" && (
                  <button type="button" className="mt-1 text-sm text-steel underline underline-offset-4 hover:text-signal" onClick={() => setCancelling(true)}>
                    Cancel this order
                  </button>
                )}
              </div>
            </Section>
          )}

          {o.receiptNo != null && (
            <Section title="Payment">
              <ul className="space-y-1 text-sm">
                {o.payments.map((p) => (
                  <li key={p.id} className="flex justify-between gap-3">
                    <span className="text-navy">
                      {p.kind === "refund" ? "Refund, " : ""}
                      {METHOD_LABEL[p.method]}
                      {p.reference ? ` ${p.reference}` : ""}
                    </span>
                    <span className="tabular-nums">{p.kind === "refund" ? "−" : ""}{ksh(p.amountCents)}</span>
                  </li>
                ))}
              </ul>
              <div className="no-print mt-3 flex flex-wrap gap-2">
                <Link to={`/r/${o.token}`} className="btn btn-outline h-10 min-h-10 text-sm" target="_blank">
                  <ReceiptText className="size-4" aria-hidden />
                  Receipt {receiptLabel(o.receiptNo)}
                </Link>
                {loaderData.canSales && (
                  <Link to={`/dashboard/sales/${o.id}`} className="btn btn-outline h-10 min-h-10 text-sm">
                    Sale details and refunds
                  </Link>
                )}
              </div>
            </Section>
          )}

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
        </div>
      </div>

      <Dialog open={cancelling} onOpenChange={setCancelling}>
        <DialogContent className="max-w-md bg-paper">
          <DialogTitle className="stamp-sm text-xl text-navy">Cancel order {o.code}?</DialogTitle>
          <DialogDescription className="text-steel">The items go back into stock. The customer sees the reason on their order page, so call or message them too.</DialogDescription>
          <Form method="post" className="space-y-3" onSubmit={() => setCancelling(false)}>
            <input type="hidden" name="intent" value="cancel" />
            <input name="reason" required maxLength={300} placeholder="For example: out of stock, customer asked to cancel" className="h-11 w-full rounded-md border border-line bg-white px-3 text-sm" aria-label="Reason" />
            <div className="flex gap-2">
              <button type="button" className="btn btn-outline flex-1" onClick={() => setCancelling(false)}>
                Keep the order
              </button>
              <button type="submit" className="btn flex-1 bg-signal text-white hover:bg-signal-deep">
                Cancel order
              </button>
            </div>
          </Form>
        </DialogContent>
      </Dialog>
    </>
  );
}

function PickRow({ line, disabled }: { line: Route.ComponentProps["loaderData"]["order"]["lines"][number]; disabled: boolean }) {
  const fetcher = useFetcher();
  const picked = fetcher.formData ? fetcher.formData.get("picked") === "1" : line.picked;
  return (
    <li className="flex items-center gap-3 py-2.5">
      <input
        type="checkbox"
        checked={picked}
        disabled={disabled}
        onChange={(e) => fetcher.submit({ intent: "pick", itemId: String(line.id), picked: e.target.checked ? "1" : "0" }, { method: "post" })}
        className="size-5 shrink-0 accent-[var(--color-brand)]"
        aria-label={`Picked ${line.name}`}
      />
      <span className={cn("min-w-0 flex-1", picked && "text-steel line-through decoration-steel/60")}>
        <span className="text-navy">
          <span className="spec font-semibold">{line.quantity} ×</span> {line.name}
        </span>
        <span className="spec block text-xs text-steel">
          {line.sku}
          {line.unitLabel ? `, ${line.unitLabel}` : ""}
        </span>
      </span>
      <span className="spec shrink-0 rounded bg-paper px-2 py-1 text-sm font-semibold text-navy">{line.binLocation || "No shelf"}</span>
    </li>
  );
}
