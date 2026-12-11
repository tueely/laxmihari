// The customer's order page, from the link they get after ordering. It
// refreshes itself until the order is collected.

import { Check, MessageCircle, Phone, ReceiptText } from "lucide-react";
import { useEffect, useRef } from "react";
import { data, Link, useNavigate, useRevalidator, useSearchParams } from "react-router";
import { useCart } from "~/lib/cart";
import { linkOrder } from "~/lib/guest.server";
import { ksh, productCount } from "~/lib/money";
import { customerStatus, OPEN_STATUSES, PROGRESS_STEPS } from "~/lib/ordering";
import { getOrderByToken } from "~/lib/orders.server";
import { telHref, whatsappHref } from "~/lib/phone";
import { whenLabel } from "~/lib/time";
import { cn } from "~/lib/utils";
import type { Route } from "./+types/order-status";
import { useSite } from "./layout";

export async function loader({ params, request, context }: Route.LoaderArgs) {
  const db = context.cloudflare.env.DB;
  const order = await getOrderByToken(db, params.token);
  if (!order || order.channel !== "online") throw data("We couldn't find that order. Check the link, or look under Your orders.", { status: 404 });
  // Opening the link on another phone adds the order to that phone's list too.
  const cookie = await linkOrder(db, request, order.id);
  const { token: _t, customerEmail: _e, ...safe } = order;
  return data({ order: { ...safe, token: params.token }, now: Date.now() }, { headers: { "Set-Cookie": cookie } });
}

export const meta: Route.MetaFunction = ({ data }) => [
  { title: data ? `Order ${data.order.code} | Laxmi Hari` : "Order | Laxmi Hari" },
  { name: "robots", content: "noindex" },
];

export default function OrderStatus({ loaderData }: Route.ComponentProps) {
  const { order, now } = loaderData;
  const { settings, ordering } = useSite();
  const cart = useCart();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const revalidator = useRevalidator();
  const placed = params.get("placed") === "1";
  const cleared = useRef(false);
  const tz = ordering.timeZone;
  const live = (OPEN_STATUSES as string[]).includes(order.status);

  // Just placed: empty the basket, and drop ?placed from the address.
  useEffect(() => {
    if (!placed || !cart.ready || cleared.current) return;
    cleared.current = true;
    cart.clear();
    const t = setTimeout(() => navigate(`/order/${order.token}`, { replace: true, preventScrollReset: true }), 6000);
    return () => clearTimeout(t);
  }, [placed, cart, navigate, order.token]);

  // Keep the status fresh while the order is in progress.
  useEffect(() => {
    if (!live) return;
    const t = setInterval(() => {
      if (document.visibilityState === "visible" && revalidator.state === "idle") revalidator.revalidate();
    }, 20_000);
    return () => clearInterval(t);
  }, [live, revalidator]);

  const stepIndex = PROGRESS_STEPS.findIndex((s) => s.status === order.status);
  const when = order.promisedAt ? whenLabel(new Date(order.promisedAt), new Date(now), tz) : null;
  const paid = order.paymentStatus !== "unpaid";
  const dueCents = Math.max(0, order.totalCents - order.paidCents);
  const message = `Hello Laxmi Hari, about my order ${order.code}: `;

  return (
    <div className="mx-auto max-w-3xl px-4 pt-8 pb-16 sm:px-6">
      {placed && (
        <div role="status" className="mb-6 flex items-start gap-3 rounded-lg bg-go-soft px-4 py-3 text-go">
          <Check className="mt-0.5 size-5 shrink-0" aria-hidden />
          <p>
            <strong className="font-semibold">Order placed.</strong> Keep this page: it updates as we pick your order. You can find it again under Your orders.
          </p>
        </div>
      )}

      <p className="text-sm text-steel">Your order number</p>
      <h1 className="stamp mt-1 text-5xl text-navy sm:text-6xl">{order.code}</h1>
      <p className="mt-3 text-lg text-navy">
        {order.status === "cancelled"
          ? "This order was cancelled."
          : order.status === "completed"
            ? "Collected. Thank you for shopping with us."
            : order.status === "ready"
              ? "Ready for collection. Give your order number at the counter."
              : `We'll have it ready ${order.scheduledFor ? "for" : "about"} ${when ?? "soon"}.`}
      </p>

      {order.status === "cancelled" ? (
        <div className="mt-6 rounded-lg border border-signal/30 bg-signal-soft px-4 py-3 text-signal-deep">
          {order.cancelReason ? `Reason: ${order.cancelReason}. ` : ""}Nothing was charged. Call the counter if this is a surprise.
        </div>
      ) : (
        <ol className="mt-8 grid grid-cols-4 gap-2" aria-label="Progress">
          {PROGRESS_STEPS.map((step, i) => {
            const done = i < stepIndex || order.status === "completed";
            const current = i === stepIndex && order.status !== "completed";
            return (
              <li key={step.status} aria-current={current ? "step" : undefined}>
                <div className={cn("h-2 rounded-full", done ? "bg-brand" : current ? "bg-signal" : "bg-line")} />
                <p className={cn("mt-2 text-xs leading-snug sm:text-sm", done || current ? "font-semibold text-navy" : "text-steel")}>{step.label}</p>
              </li>
            );
          })}
        </ol>
      )}

      <section className="mt-10 rounded-lg border border-line bg-white" aria-labelledby="items-title">
        <div className="flex items-center justify-between border-b border-line px-5 py-4">
          <h2 id="items-title" className="font-semibold text-navy">
            {productCount(order.lines.length)}
          </h2>
          {when && order.status !== "completed" && order.status !== "cancelled" && <p className="spec text-sm text-steel">Collect {when}</p>}
        </div>
        <ul className="divide-y divide-line px-5">
          {order.lines.map((l) => (
            <li key={l.id} className="flex justify-between gap-4 py-3">
              <span className="text-navy">
                <span className="spec font-semibold">{l.quantity} ×</span> {l.name}
                <span className="spec block text-sm text-steel">{l.unitLabel}</span>
              </span>
              <span className="price shrink-0 text-navy">{ksh(l.lineTotalCents)}</span>
            </li>
          ))}
        </ul>
        <div className="flex items-baseline justify-between border-t border-line bg-paper px-5 py-4">
          <span className="font-semibold text-navy">{paid ? "Paid" : "To pay at collection"}</span>
          <span className="price text-2xl text-navy">{ksh(paid ? order.paidCents : dueCents)}</span>
        </div>
        {paid && order.receiptNo != null && (
          <div className="border-t border-line px-5 py-3">
            <Link to={`/r/${order.token}`} className="inline-flex items-center gap-2 text-sm font-semibold text-brand hover:underline">
              <ReceiptText className="size-4" aria-hidden />
              View your receipt
            </Link>
          </div>
        )}
      </section>

      {!paid && order.status !== "cancelled" && (
        <p className="mt-4 text-sm text-steel">
          {customerStatus(order.status)}. Pay by M-Pesa, cash or card at the counter. Prices include VAT.
        </p>
      )}

      {order.notes && (
        <p className="mt-4 rounded-md bg-white px-4 py-3 text-sm text-navy ring-1 ring-line">
          <span className="font-semibold">Your note:</span> {order.notes}
        </p>
      )}

      <div className="mt-8 flex flex-wrap gap-2">
        {settings.whatsapp && (
          <a href={whatsappHref(settings.whatsapp, message)} target="_blank" rel="noreferrer" className="btn btn-outline">
            <MessageCircle className="size-4" aria-hidden />
            WhatsApp the counter
          </a>
        )}
        {settings.phone && (
          <a href={telHref(settings.phone)} className="btn btn-outline">
            <Phone className="size-4" aria-hidden />
            Call {settings.phone}
          </a>
        )}
        <Link to="/shop" className="btn btn-ghost">
          Keep shopping
        </Link>
      </div>
    </div>
  );
}
