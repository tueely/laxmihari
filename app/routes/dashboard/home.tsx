// The dashboard home. The owner sees the whole business (takings, profit,
// stock value, the team's activity); managers see the day's work (orders to
// pick, what's running low, the latest receipts). The owner can look at the
// manager view too, and decides under Team what managers can see.

import { Boxes, PackagePlus, ShoppingBag, Store } from "lucide-react";
import { Link, useSearchParams } from "react-router";
import { BarList, DailyColumns } from "~/components/staff/charts";
import { EmptyState, PageHeader, Section, StatCard } from "~/components/staff/common";
import { requireStaff } from "~/lib/auth.server";
import { getActivity, getSettings } from "~/lib/db.server";
import { ksh, METHOD_LABEL, quantityLabel, receiptLabel } from "~/lib/money";
import { statusLabel } from "~/lib/ordering";
import { getOnlineBoard } from "~/lib/orders.server";
import { listSales } from "~/lib/pos.server";
import { awaitingCollection, byMethod, change, grossProfit, rangeFor, salesByDay, salesTotals, topProducts } from "~/lib/reports.server";
import { can, deniedMessage, ROLE_INFO, type Role } from "~/lib/roles";
import { getLowStock, stockValue } from "~/lib/stock.server";
import { addDays, localDate, longDay, shortDay, stampLabel, whenLabel } from "~/lib/time";
import { cn } from "~/lib/utils";
import type { Route } from "./+types/home";

export async function loader({ request, context }: Route.LoaderArgs) {
  const env = context.cloudflare.env;
  const user = await requireStaff(request, env, "dashboard");
  const db = env.DB;
  const settings = await getSettings(db);
  const tz = settings.timezone || "Africa/Nairobi";
  const isOwner = user.role === "owner";
  const view: "owner" | "manager" = isOwner && new URL(request.url).searchParams.get("view") !== "manager" ? "owner" : "manager";
  const now = new Date();
  const today = rangeFor("today", tz);
  const yesterday = rangeFor("yesterday", tz);
  const fortnight = rangeFor("custom", tz, { from: addDays(localDate(now, tz), -13), to: localDate(now, tz) });
  const week = rangeFor("7d", tz);
  const month = rangeFor("month", tz);
  const sales = can(user, "sales");
  const stock = can(user, "stock");
  const costs = can(user, "costs") && view === "owner";

  const [todayTotals, yesterdayTotals, days, methods, top, profit, value, low, awaiting, board, activity, recent, onShift] = await Promise.all([
    sales ? salesTotals(db, today.from, today.to) : null,
    sales ? salesTotals(db, yesterday.from, yesterday.to) : null,
    sales ? salesByDay(db, fortnight, tz) : [],
    sales ? byMethod(db, today.from, today.to) : [],
    sales ? topProducts(db, week.from, week.to, 6) : [],
    costs ? grossProfit(db, month.from, month.to) : null,
    costs && stock ? stockValue(db) : null,
    stock ? getLowStock(db, 500) : [],
    awaitingCollection(db),
    view === "manager" && can(user, "orders") ? getOnlineBoard(db) : [],
    view === "owner" && can(user, "team") ? getActivity(db, 8) : [],
    sales && view === "manager" ? listSales(db, { limit: 6 }) : [],
    view === "owner"
      ? db
          .prepare("SELECT name, role, last_login_at FROM staff WHERE is_active = 1 AND last_login_at >= ?1 ORDER BY last_login_at DESC")
          .bind(today.from)
          .all<{ name: string; role: string; last_login_at: string }>()
          .then((r) => r.results)
      : [],
  ]);

  return {
    view,
    isOwner,
    name: user.name,
    today: longDay(localDate(now, tz)),
    tz,
    now: now.getTime(),
    todayTotals,
    vsYesterday: todayTotals && yesterdayTotals ? change(todayTotals.netCents, yesterdayTotals.netCents) : null,
    yesterdayNet: yesterdayTotals?.netCents ?? 0,
    days: days.map((d) => ({ ...d, label: shortDay(d.date), cents: d.posCents + d.onlineCents })),
    methods,
    top,
    profit,
    monthLabel: month.label,
    value,
    low: low.slice(0, 8),
    lowCount: low.length,
    awaiting,
    toPick: board.filter((o) => o.status === "new" || o.status === "picking").slice(0, 6),
    activity,
    recent,
    onShift,
    can: { sales, stock, costs, orders: can(user, "orders"), products: can(user, "products"), team: can(user, "team") || can(user, "cashiers") },
  };
}

export default function DashboardHome({ loaderData: d }: Route.ComponentProps) {
  const [params] = useSearchParams();
  const denied = deniedMessage(params.get("denied"));
  const now = new Date(d.now);

  return (
    <>
      <PageHeader title={d.view === "owner" ? "Owner overview" : "Today in the shop"} description={d.today}>
        {d.isOwner && (
          <div className="inline-flex rounded-md border border-line bg-white p-1" role="group" aria-label="Which view">
            <Link to="/dashboard" className={cn("rounded px-3 py-1.5 text-sm font-medium", d.view === "owner" ? "bg-brand text-white" : "text-steel hover:text-navy")} aria-current={d.view === "owner" ? "page" : undefined}>
              Owner view
            </Link>
            <Link
              to="/dashboard?view=manager"
              className={cn("rounded px-3 py-1.5 text-sm font-medium", d.view === "manager" ? "bg-brand text-white" : "text-steel hover:text-navy")}
              aria-current={d.view === "manager" ? "page" : undefined}
            >
              Manager view
            </Link>
          </div>
        )}
      </PageHeader>

      {denied && <p className="mb-6 rounded-md bg-warn-soft px-4 py-3 text-sm text-warn">{denied}</p>}
      {d.isOwner && d.view === "manager" && (
        <p className="mb-6 rounded-md bg-brand-soft px-4 py-3 text-sm text-navy">
          This is what managers see. Choose what else they can do under{" "}
          <Link to="/dashboard/team" className="font-semibold text-brand underline underline-offset-4">
            Team
          </Link>
          .
        </p>
      )}

      {/* Figures */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {d.todayTotals ? (
          <>
            <StatCard
              label="Takings today"
              value={ksh(d.todayTotals.netCents)}
              sub={d.vsYesterday == null ? `Yesterday: ${ksh(d.yesterdayNet)}` : `${d.vsYesterday >= 0 ? "Up" : "Down"} ${Math.abs(d.vsYesterday)}% on yesterday`}
              tone={d.vsYesterday == null ? undefined : d.vsYesterday >= 0 ? "good" : "bad"}
              to="/dashboard/sales?range=today"
            />
            <StatCard
              label="Sales today"
              value={d.todayTotals.count}
              sub={d.todayTotals.count ? `Average ${ksh(d.todayTotals.averageCents)}. Till ${d.todayTotals.pos.count}, online ${d.todayTotals.online.count}` : "None yet"}
            />
          </>
        ) : null}
        {d.can.orders && (
          <StatCard
            label="Online orders waiting"
            value={d.awaiting.count}
            sub={d.awaiting.count ? `${ksh(d.awaiting.cents)} to collect at the counter` : "All collected"}
            tone={d.awaiting.count ? "warn" : undefined}
            to="/dashboard/orders"
          />
        )}
        {d.can.stock && <StatCard label="Running low" value={d.lowCount} sub={d.lowCount ? "Products at or under their alert level" : "Nothing low"} tone={d.lowCount ? "warn" : undefined} to="/dashboard/stock" />}
        {d.todayTotals && !d.can.stock && <StatCard label="Refunds today" value={ksh(d.todayTotals.refundsCents)} />}
      </div>

      {/* Quick actions for the manager view */}
      {d.view === "manager" && (
        <div className="mt-4 flex flex-wrap gap-2">
          <Link to="/pos" className="btn btn-primary">
            <Store className="size-4" aria-hidden />
            Open the till
          </Link>
          {d.can.orders && (
            <Link to="/dashboard/orders" className="btn btn-outline">
              <ShoppingBag className="size-4" aria-hidden />
              Online orders
            </Link>
          )}
          {d.can.stock && (
            <Link to="/dashboard/stock?adjust=received" className="btn btn-outline">
              <Boxes className="size-4" aria-hidden />
              Receive a delivery
            </Link>
          )}
          {d.can.products && (
            <Link to="/dashboard/products/new" className="btn btn-outline">
              <PackagePlus className="size-4" aria-hidden />
              Add a product
            </Link>
          )}
        </div>
      )}

      <div className="mt-6 grid gap-6 xl:grid-cols-[1.6fr_1fr]">
        {d.can.sales && (
          <Section title="Takings, last 14 days" description="Till sales and collected online orders, by the day they were paid." actions={<Link to="/dashboard/reports" className="text-sm font-semibold text-brand hover:underline">Reports</Link>}>
            <DailyColumns days={d.days} title="Takings per day for the last 14 days" />
          </Section>
        )}

        {d.view === "manager" && d.can.orders && (
          <Section title="Orders to pick" actions={<Link to="/dashboard/orders" className="text-sm font-semibold text-brand hover:underline">All orders</Link>}>
            {d.toPick.length === 0 ? (
              <p className="text-sm text-steel">Nothing to pick. New orders appear here and on the till.</p>
            ) : (
              <ul className="divide-y divide-line">
                {d.toPick.map((o) => (
                  <li key={o.id}>
                    <Link to={`/dashboard/orders/${o.id}`} className="flex items-center justify-between gap-3 py-2.5 hover:text-brand">
                      <span>
                        <span className="stamp-sm text-navy">{o.code}</span>
                        <span className="ml-2 text-sm text-steel">{o.customerName}</span>
                      </span>
                      <span className="text-right text-xs">
                        <span className={cn("font-semibold", o.status === "new" ? "text-signal" : "text-warn")}>{statusLabel(o.status, "online")}</span>
                        <span className="block text-steel">{o.promisedAt ? whenLabel(new Date(o.promisedAt), now, d.tz) : ""}</span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Section>
        )}

        {d.view === "owner" && d.can.sales && (
          <Section title="Today by payment method">
            <BarList
              rows={d.methods.map((m) => ({ key: m.method, label: METHOD_LABEL[m.method], value: m.netCents, display: ksh(m.netCents), note: `${m.count} ${m.count === 1 ? "payment" : "payments"}${m.refundedCents ? `, ${ksh(m.refundedCents)} refunded` : ""}` }))}
              empty="No payments yet today."
            />
          </Section>
        )}
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        {d.can.sales && (
          <Section title="Best sellers, last 7 days" description="By takings.">
            <BarList rows={d.top.map((t) => ({ key: `${t.productId ?? t.name}`, label: t.name, value: t.cents, display: ksh(t.cents), note: `${quantityLabel(t.quantity, t.unitLabel)} sold` }))} empty="No sales in the last 7 days." />
          </Section>
        )}

        {d.can.stock && (
          <Section title="Running low" actions={<Link to="/dashboard/stock" className="text-sm font-semibold text-brand hover:underline">Stock</Link>}>
            {d.low.length === 0 ? (
              <p className="text-sm text-steel">Everything counted is above its alert level.</p>
            ) : (
              <ul className="divide-y divide-line">
                {d.low.map((p) => (
                  <li key={p.id} className="flex items-center justify-between gap-3 py-2">
                    <span className="min-w-0">
                      <span className="block truncate text-sm text-navy">{p.name}</span>
                      <span className="spec text-xs text-steel">
                        {p.sku}
                        {p.binLocation ? `, shelf ${p.binLocation}` : ""}
                      </span>
                    </span>
                    <span className={cn("spec shrink-0 text-sm font-semibold", p.stock <= 0 ? "text-signal" : "text-warn")}>{p.stock <= 0 ? "Out" : `${p.stock} left`}</span>
                  </li>
                ))}
              </ul>
            )}
          </Section>
        )}

        {d.profit && (
          <Section title={`Gross profit, ${d.monthLabel.toLowerCase()}`} description="Selling price after discounts, less cost price.">
            <div className="grid grid-cols-3 gap-3">
              <Figure label="Sales" value={ksh(d.profit.revenueCents)} />
              <Figure label="Cost" value={ksh(d.profit.costCents)} />
              <Figure label="Profit" value={ksh(d.profit.profitCents)} sub={`${d.profit.marginPct}% margin`} />
            </div>
            {d.profit.coveredPct < 100 && <p className="mt-3 text-xs text-warn">{100 - d.profit.coveredPct}% of sales are for products without a cost price, so they're left out.</p>}
          </Section>
        )}

        {d.value && (
          <Section title="Stock on the shelves" description="Counted stock only.">
            <div className="grid grid-cols-2 gap-3">
              <Figure label="At cost" value={ksh(d.value.atCostCents)} />
              <Figure label="At selling price" value={ksh(d.value.atPriceCents)} />
            </div>
            <p className="mt-3 text-xs text-steel">
              {d.value.outCount} out of stock, {d.value.lowCount} running low
              {d.value.missingCost ? `, ${d.value.missingCost} without a cost price` : ""}.
            </p>
          </Section>
        )}

        {d.view === "owner" && d.can.team && (
          <Section title="Team today" actions={<Link to="/dashboard/team" className="text-sm font-semibold text-brand hover:underline">Team</Link>}>
            {d.onShift.length === 0 ? (
              <p className="text-sm text-steel">Nobody else has signed in today.</p>
            ) : (
              <ul className="space-y-1.5 text-sm">
                {d.onShift.map((s) => (
                  <li key={s.name} className="flex justify-between gap-3">
                    <span className="text-navy">
                      {s.name} <span className="text-steel">({ROLE_INFO[s.role as Role]?.label ?? s.role})</span>
                    </span>
                    <span className="spec text-steel">signed in {stampLabel(new Date(s.last_login_at.replace(" ", "T") + "Z").toISOString(), now, d.tz)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Section>
        )}

        {d.view === "owner" && d.activity.length > 0 && (
          <Section title="Recent activity" description="Discounts, refunds, price and team changes." actions={<Link to="/dashboard/activity" className="text-sm font-semibold text-brand hover:underline">All activity</Link>}>
            <ul className="space-y-2.5 text-sm">
              {d.activity.map((a) => (
                <li key={a.id}>
                  <p className="text-navy">
                    <span className="font-semibold">{a.actor}</span> {a.action.charAt(0).toLowerCase() + a.action.slice(1)}
                  </p>
                  <p className="text-xs text-steel">
                    {a.detail ? `${a.detail}. ` : ""}
                    {stampLabel(a.createdAt, now, d.tz)}
                  </p>
                </li>
              ))}
            </ul>
          </Section>
        )}

        {d.view === "manager" && d.can.sales && (
          <Section title="Latest receipts" actions={<Link to="/dashboard/sales" className="text-sm font-semibold text-brand hover:underline">All sales</Link>}>
            {d.recent.length === 0 ? (
              <EmptyState title="No sales yet" />
            ) : (
              <ul className="divide-y divide-line">
                {d.recent.map((s) => (
                  <li key={s.id}>
                    <Link to={`/dashboard/sales/${s.id}`} className="flex items-center justify-between gap-3 py-2 text-sm hover:text-brand">
                      <span>
                        <span className="spec font-semibold text-navy">{receiptLabel(s.receiptNo)}</span>
                        <span className="ml-2 text-steel">
                          {s.paidAt ? stampLabel(s.paidAt, now, d.tz) : ""}, {s.cashierName}
                        </span>
                      </span>
                      <span className="price text-navy">{ksh(s.totalCents)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Section>
        )}
      </div>
    </>
  );
}

function Figure({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div>
      <p className="text-xs text-steel">{label}</p>
      <p className="price mt-1 text-lg text-navy">{value}</p>
      {sub && <p className="text-xs text-steel">{sub}</p>}
    </div>
  );
}
