// Online orders: a board of what to pick and hand over. Refreshes itself.
// Payment happens at the till (Collect tab), which closes the order.

import { Clock, Loader2 } from "lucide-react";
import { useEffect } from "react";
import { Link, useFetcher, useRevalidator } from "react-router";
import { EmptyState, PageHeader } from "~/components/staff/common";
import { Switch } from "~/components/ui/switch";
import { requireStaff } from "~/lib/auth.server";
import { getSettings, logActivity, saveSettings } from "~/lib/db.server";
import { fail, ok } from "~/lib/form.server";
import { ksh, productCount } from "~/lib/money";
import { NEXT_ACTION, nextStatus, statusLabel } from "~/lib/ordering";
import { advanceOrder, getOnlineBoard } from "~/lib/orders.server";
import { actorLabel } from "~/lib/roles";
import { whenLabel } from "~/lib/time";
import type { OrderStatus, OrderWithLines } from "~/lib/types";
import { cn } from "~/lib/utils";
import type { Route } from "./+types/orders";

export async function loader({ request, context }: Route.LoaderArgs) {
  const env = context.cloudflare.env;
  await requireStaff(request, env, "orders");
  const [board, settings] = await Promise.all([getOnlineBoard(env.DB), getSettings(env.DB)]);
  return {
    board,
    paused: settings.orders_paused === "1",
    enabled: settings.online_enabled === "1",
    tz: settings.timezone || "Africa/Nairobi",
    now: Date.now(),
  };
}

export async function action({ request, context }: Route.ActionArgs) {
  const env = context.cloudflare.env;
  const user = await requireStaff(request, env, "orders");
  const form = await request.formData();
  const intent = form.get("intent");
  if (intent === "pause") {
    const paused = form.get("paused") === "1";
    await saveSettings(env.DB, { orders_paused: paused ? "1" : "0" });
    await logActivity(env.DB, actorLabel(user), paused ? "Paused online ordering" : "Resumed online ordering");
    return ok(paused ? "Online ordering paused" : "Online ordering resumed");
  }
  if (intent === "advance") {
    const to = form.get("to");
    if (to !== "picking" && to !== "ready") return fail("Unknown step.");
    const problem = await advanceOrder(env.DB, Number(form.get("id")), String(form.get("from")) as OrderStatus, to, actorLabel(user));
    return problem ? fail(problem, 409) : ok(to === "picking" ? "Picking started" : "Marked ready. Let the customer know.");
  }
  return fail("Unknown action.");
}

export const meta: Route.MetaFunction = () => [{ title: "Online orders | Laxmi Hari" }];

const COLUMNS: { status: OrderStatus; title: string; empty: string }[] = [
  { status: "new", title: "New", empty: "No new orders." },
  { status: "picking", title: "Picking", empty: "Nothing being picked." },
  { status: "ready", title: "Ready for collection", empty: "Nothing waiting at the counter." },
];

export default function OrdersBoard({ loaderData }: Route.ComponentProps) {
  const { board, paused, enabled, tz, now } = loaderData;
  const revalidator = useRevalidator();
  const pause = useFetcher<typeof action>();
  const pausedNow = pause.formData ? pause.formData.get("paused") === "1" : paused;

  useEffect(() => {
    const t = setInterval(() => {
      if (document.visibilityState === "visible" && revalidator.state === "idle") revalidator.revalidate();
    }, 20_000);
    return () => clearInterval(t);
  }, [revalidator]);

  const open = board.filter((o) => o.status === "new" || o.status === "picking" || o.status === "ready");
  const done = board.filter((o) => o.status === "completed" || o.status === "cancelled");

  return (
    <>
      <PageHeader title="Online orders" description="Pick, pack and mark ready. Customers pay at the till when they collect, which closes the order.">
        {enabled ? (
          <label className="flex items-center gap-3 rounded-md border border-line bg-white px-3 py-2">
            <span className="text-sm">
              <span className="block font-medium text-navy">{pausedNow ? "Ordering paused" : "Taking orders"}</span>
              <span className="block text-xs text-steel">{pausedNow ? "Customers can browse only" : "Switch off when you're too busy"}</span>
            </span>
            <Switch
              checked={!pausedNow}
              onCheckedChange={(on) => pause.submit({ intent: "pause", paused: on ? "0" : "1" }, { method: "post" })}
              aria-label="Take online orders"
            />
          </label>
        ) : (
          <Link to="/dashboard/settings" className="btn btn-outline">
            Online ordering is off
          </Link>
        )}
      </PageHeader>

      {open.length === 0 && done.length === 0 ? (
        <EmptyState title="No online orders yet">New orders appear here within 20 seconds, with a chime if you turn sound on in the menu.</EmptyState>
      ) : (
        <div className="grid gap-4 lg:grid-cols-3">
          {COLUMNS.map((col) => {
            const orders = open.filter((o) => o.status === col.status);
            return (
              <section key={col.status} aria-labelledby={`col-${col.status}`} className="rounded-lg bg-white/60 p-2 ring-1 ring-line">
                <h2 id={`col-${col.status}`} className="flex items-center justify-between px-2 py-1.5 font-semibold text-navy">
                  {col.title}
                  <span className={cn("rounded-full px-2 text-sm tabular-nums", col.status === "new" && orders.length ? "bg-signal text-white" : "bg-paper text-steel")}>{orders.length}</span>
                </h2>
                {orders.length === 0 ? (
                  <p className="px-2 py-6 text-center text-sm text-steel">{col.empty}</p>
                ) : (
                  <ul className="space-y-2">
                    {orders.map((o) => (
                      <OrderCard key={o.id} order={o} tz={tz} now={now} />
                    ))}
                  </ul>
                )}
              </section>
            );
          })}
        </div>
      )}

      {done.length > 0 && (
        <section className="mt-8" aria-labelledby="done-title">
          <h2 id="done-title" className="mb-2 font-semibold text-navy">
            Finished in the last 12 hours
          </h2>
          <ul className="divide-y divide-line rounded-lg border border-line bg-white">
            {done.map((o) => (
              <li key={o.id}>
                <Link to={`/dashboard/orders/${o.id}`} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm hover:bg-brand-soft/50">
                  <span>
                    <span className="stamp-sm text-navy">{o.code}</span>
                    <span className="ml-2 text-steel">{o.customerName}</span>
                  </span>
                  <span className="flex items-center gap-3">
                    <span className={o.status === "cancelled" ? "text-signal" : "text-go"}>{statusLabel(o.status, "online")}</span>
                    <span className="price text-navy">{ksh(o.totalCents)}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

function OrderCard({ order: o, tz, now }: { order: OrderWithLines; tz: string; now: number }) {
  const fetcher = useFetcher<typeof action>();
  const next = nextStatus(o.status);
  const late = o.promisedAt && Date.parse(o.promisedAt) < now && o.status !== "ready";
  return (
    <li className="rounded-md border border-line bg-white p-3 shadow-[0_1px_0_var(--color-line)]">
      <Link to={`/dashboard/orders/${o.id}`} className="block">
        <div className="flex items-baseline justify-between gap-2">
          <span className="stamp-sm text-lg text-navy">{o.code}</span>
          <span className="price text-navy">{ksh(o.totalCents)}</span>
        </div>
        <p className="truncate text-sm text-navy">{o.customerName}</p>
        <p className="mt-1 truncate text-xs text-steel">
          {productCount(o.lines.length)}: {o.lines.map((l) => l.name).join(", ")}
        </p>
        <p className={cn("mt-1.5 inline-flex items-center gap-1 text-xs font-medium", late ? "text-signal" : "text-steel")}>
          <Clock className="size-3.5" aria-hidden />
          {o.promisedAt ? `${late ? "Due " : ""}${whenLabel(new Date(o.promisedAt), new Date(now), tz)}` : "As soon as possible"}
          {o.scheduledFor ? ", chosen time" : ""}
        </p>
      </Link>
      <div className="mt-3 flex gap-2">
        {next && (
          <fetcher.Form method="post" className="flex-1">
            <input type="hidden" name="intent" value="advance" />
            <input type="hidden" name="id" value={o.id} />
            <input type="hidden" name="from" value={o.status} />
            <input type="hidden" name="to" value={next} />
            <button type="submit" className="btn btn-primary h-10 min-h-10 w-full text-sm" disabled={fetcher.state !== "idle"}>
              {fetcher.state !== "idle" && <Loader2 className="size-4 animate-spin" aria-hidden />}
              {NEXT_ACTION[next]}
            </button>
          </fetcher.Form>
        )}
        {o.status === "ready" && (
          <Link to={`/pos?order=${o.id}`} className="btn btn-primary h-10 min-h-10 flex-1 text-sm">
            Take payment at the till
          </Link>
        )}
      </div>
      {fetcher.data && !fetcher.data.ok && <p className="mt-2 text-xs text-signal-deep">{fetcher.data.error}</p>}
    </li>
  );
}
