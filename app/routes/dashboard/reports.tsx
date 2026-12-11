// Reports: what the shop took over any dates, the end-of-day cash-up, best
// sellers, aisles, people and (with the costs permission) gross profit.
// Prints on A4 for the books.

import { Printer } from "lucide-react";
import { Link, useLocation } from "react-router";
import { BarList, DailyColumns } from "~/components/staff/charts";
import { EmptyState, PageHeader, RangeBar, Section, StatCard } from "~/components/staff/common";
import { requireStaff } from "~/lib/auth.server";
import { getSettings } from "~/lib/db.server";
import { ksh, METHOD_LABEL, quantityLabel, ratePercent } from "~/lib/money";
import { byCashier, byCategory, byMethod, cashUp, grossProfit, parseRange, salesByDay, salesTotals, topProducts } from "~/lib/reports.server";
import { can } from "~/lib/roles";
import { longDay, shortDay, stampLabel } from "~/lib/time";
import { cn } from "~/lib/utils";
import type { Route } from "./+types/reports";

export async function loader({ request, context }: Route.LoaderArgs) {
  const env = context.cloudflare.env;
  const user = await requireStaff(request, env, "sales");
  const db = env.DB;
  const settings = await getSettings(db);
  const tz = settings.timezone || "Africa/Nairobi";
  const range = parseRange(new URL(request.url), tz, "7d");
  const costs = can(user, "costs");
  const [totals, days, methods, people, top, aisles, profit, drawer] = await Promise.all([
    salesTotals(db, range.from, range.to),
    range.days > 1 ? salesByDay(db, range, tz) : [],
    byMethod(db, range.from, range.to),
    byCashier(db, range.from, range.to),
    topProducts(db, range.from, range.to, 20),
    byCategory(db, range.from, range.to),
    costs ? grossProfit(db, range.from, range.to) : null,
    cashUp(db, range.from, range.to),
  ]);

  // Up to two months as days; longer ranges as months.
  const bars =
    range.days <= 62
      ? days.map((d) => ({ ...d, label: shortDay(d.date), cents: d.posCents + d.onlineCents }))
      : [...new Set(days.map((d) => d.date.slice(0, 7)))].map((month) => {
          const inMonth = days.filter((d) => d.date.startsWith(month));
          const posCents = inMonth.reduce((s, d) => s + d.posCents, 0);
          const onlineCents = inMonth.reduce((s, d) => s + d.onlineCents, 0);
          const label = new Date(`${month}-01T12:00:00Z`).toLocaleDateString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" });
          return { date: month, label, posCents, onlineCents, cents: posCents + onlineCents, count: inMonth.reduce((s, d) => s + d.count, 0) };
        });

  return {
    range: { key: range.key, fromDate: range.fromDate, toDate: range.toDate, label: range.label, days: range.days },
    dates: range.fromDate === range.toDate ? longDay(range.fromDate) : `${longDay(range.fromDate)} to ${longDay(range.toDate)}`,
    byMonth: range.days > 62,
    totals,
    bars,
    methods,
    people,
    top,
    aisles,
    profit,
    drawer,
    vatRate: ratePercent(Number(settings.vat_rate_bps) || 1600),
    shopName: settings.legal_name || settings.shop_name,
    madeBy: user.name,
    madeAt: stampLabel(new Date().toISOString(), new Date(), tz),
    canSettings: can(user, "settings"),
  };
}

export const meta: Route.MetaFunction = () => [{ title: "Reports | Laxmi Hari" }];

export default function Reports({ loaderData }: Route.ComponentProps) {
  const { range, dates, byMonth, totals, bars, methods, people, top, aisles, profit, drawer, vatRate } = loaderData;
  const { search } = useLocation();
  const empty = totals.count === 0 && totals.refundsCents === 0;
  const drawerTotal = drawer.reduce(
    (t, p) => ({ cashIn: t.cashIn + p.cashIn, cashOut: t.cashOut + p.cashOut, mpesa: t.mpesa + p.mpesa, card: t.card + p.card, other: t.other + p.other, count: t.count + p.count }),
    { cashIn: 0, cashOut: 0, mpesa: 0, card: 0, other: 0, count: 0 },
  );

  return (
    <>
      <PageHeader title="Reports" description={dates}>
        <Link to={`/dashboard/sales${search}`} className="btn btn-outline no-print">
          See each sale
        </Link>
        <button type="button" className="btn btn-outline no-print" onClick={() => window.print()}>
          <Printer className="size-4" aria-hidden />
          Print
        </button>
      </PageHeader>

      {/* On paper, say whose report it is and when it was made. */}
      <p className="mb-4 hidden text-sm text-steel print:block">
        Sales report for {loaderData.shopName}. Made {loaderData.madeAt} by {loaderData.madeBy}.
      </p>

      <div className="no-print">
        <RangeBar value={range.key} from={range.fromDate} to={range.toDate} />
      </div>

      {totals.testCount > 0 && (
        <p className="mt-4 rounded-md border border-warn/30 bg-warn-soft px-4 py-2.5 text-sm text-warn">
          These figures include {totals.testCount} test {totals.testCount === 1 ? "sale" : "sales"}.{" "}
          {loaderData.canSettings ? (
            <Link to="/dashboard/settings#test-orders" className="font-semibold underline">
              Delete test sales
            </Link>
          ) : (
            "Ask the owner to delete them."
          )}
        </p>
      )}

      {empty ? (
        <div className="mt-6">
          <EmptyState title="No sales in this period">Pick another period above. Till sales count when they're paid, online orders when they're collected.</EmptyState>
        </div>
      ) : (
        <>
          <div className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard label="Takings" value={ksh(totals.netCents)} sub={totals.refundsCents ? `${ksh(totals.grossCents)} before refunds` : `${totals.count} ${totals.count === 1 ? "sale" : "sales"}`} />
            <StatCard label="Sales" value={totals.count.toLocaleString("en-KE")} sub={`Average ${ksh(totals.averageCents)}`} />
            <StatCard
              label="Online orders collected"
              value={ksh(totals.online.cents)}
              sub={totals.grossCents ? `${totals.online.count} orders, ${Math.round((totals.online.cents / totals.grossCents) * 100)}% of sales` : `${totals.online.count} orders`}
            />
            <StatCard label="Refunds given" value={ksh(totals.refundsCents)} tone={totals.refundsCents ? "bad" : undefined} sub={totals.discountCents ? `Discounts given: ${ksh(totals.discountCents)}` : "No discounts given"} />
          </div>

          {bars.length > 1 && (
            <Section title={byMonth ? "Takings per month" : "Takings per day"} description="Paid sales, before refunds" className="mt-6">
              <DailyColumns days={bars} title={byMonth ? "Takings per month" : "Takings per day"} />
            </Section>
          )}

          <Section title="Cash-up" description="What each person took. Count the drawer at the end of the day: it should hold the expected cash plus the float you started with." className="mt-6">
            {drawer.length === 0 ? (
              <p className="text-sm text-steel">No payments taken in this period.</p>
            ) : (
              <div className="-mx-4 overflow-x-auto sm:-mx-5">
                <table className="w-full min-w-[40rem] text-sm">
                  <thead className="text-left text-xs text-steel">
                    <tr>
                      <th className="px-4 pb-2 font-medium sm:px-5">Person</th>
                      <th className="px-2 pb-2 text-right font-medium">Payments</th>
                      <th className="px-2 pb-2 text-right font-medium">Cash in</th>
                      <th className="px-2 pb-2 text-right font-medium">Cash refunds</th>
                      <th className="px-2 pb-2 text-right font-medium text-navy">Expected cash</th>
                      <th className="px-2 pb-2 text-right font-medium">M-Pesa</th>
                      <th className="px-4 pb-2 text-right font-medium sm:px-5">Card and other</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {drawer.map((p) => (
                      <CashRow key={p.name} name={p.name} row={p} />
                    ))}
                  </tbody>
                  {drawer.length > 1 && (
                    <tfoot className="border-t-2 border-navy/20">
                      <CashRow name="Everyone" row={drawerTotal} strong />
                    </tfoot>
                  )}
                </table>
              </div>
            )}
          </Section>

          <div className="mt-6 grid gap-6 lg:grid-cols-2">
            <Section title="By payment method">
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-steel">
                  <tr>
                    <th className="pb-2 font-medium">Method</th>
                    <th className="pb-2 text-right font-medium">Payments</th>
                    <th className="pb-2 text-right font-medium">Taken</th>
                    <th className="pb-2 text-right font-medium">Refunded</th>
                    <th className="pb-2 text-right font-medium">Net</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {methods.map((m) => (
                    <tr key={m.method}>
                      <td className="py-2 text-navy">{METHOD_LABEL[m.method]}</td>
                      <td className="spec py-2 text-right text-steel">{m.count}</td>
                      <td className="price py-2 text-right">{ksh(m.paidCents)}</td>
                      <td className={cn("price py-2 text-right", m.refundedCents ? "text-signal-deep" : "text-steel")}>{m.refundedCents ? `−${ksh(m.refundedCents)}` : ksh(0)}</td>
                      <td className="price py-2 text-right font-semibold text-navy">{ksh(m.netCents)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Section>

            <Section title="Summary" description="For the books">
              <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-2 text-sm">
                <SummaryRow label={`Sales at the till (${totals.pos.count})`} value={ksh(totals.pos.cents)} />
                <SummaryRow label={`Online orders collected (${totals.online.count})`} value={ksh(totals.online.cents)} />
                <SummaryRow label="Total sales" value={ksh(totals.grossCents)} strong />
                <SummaryRow label="Refunds given" value={totals.refundsCents ? `−${ksh(totals.refundsCents)}` : ksh(0)} />
                <SummaryRow label="Takings after refunds" value={ksh(totals.netCents)} strong />
                <SummaryRow label={`VAT included in sales (${vatRate})`} value={ksh(totals.vatCents)} muted />
                <SummaryRow label="Discounts given, already taken off" value={ksh(totals.discountCents)} muted />
              </dl>
            </Section>
          </div>

          <div className="mt-6 grid gap-6 lg:grid-cols-2">
            <Section title="Best sellers" description="By takings, after returns">
              {top.length === 0 ? (
                <p className="text-sm text-steel">Nothing sold in this period.</p>
              ) : (
                <table className="w-full text-sm">
                  <thead className="text-left text-xs text-steel">
                    <tr>
                      <th className="pb-2 font-medium">Product</th>
                      <th className="pb-2 text-right font-medium">Sold</th>
                      <th className="pb-2 text-right font-medium">Takings</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {top.map((p) => (
                      <tr key={`${p.productId ?? p.name}`}>
                        <td className="py-2 pr-2">
                          {p.productId ? (
                            <Link to={`/dashboard/products/${p.productId}`} className="text-navy hover:text-brand">
                              {p.name}
                            </Link>
                          ) : (
                            <span className="text-navy">{p.name}</span>
                          )}
                          {p.sku && <span className="spec block text-xs text-steel">{p.sku}</span>}
                        </td>
                        <td className="spec py-2 text-right whitespace-nowrap text-steel">{quantityLabel(p.quantity, p.unitLabel)}</td>
                        <td className="price py-2 text-right text-navy">{ksh(p.cents)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Section>

            <div className="grid content-start gap-6">
              <Section title="By aisle" description="Takings after returns">
                <BarList rows={aisles.map((a) => ({ key: a.name, label: a.name, value: a.cents, display: ksh(a.cents) }))} />
              </Section>

              <Section title="By person" description="Sales each person rang up, including online orders they handed over">
                {people.length === 0 ? (
                  <p className="text-sm text-steel">No sales in this period.</p>
                ) : (
                  <table className="w-full text-sm">
                    <thead className="text-left text-xs text-steel">
                      <tr>
                        <th className="pb-2 font-medium">Person</th>
                        <th className="pb-2 text-right font-medium">Sales</th>
                        <th className="pb-2 text-right font-medium">Takings</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {people.map((p) => (
                        <tr key={p.name}>
                          <td className="py-2 text-navy">{p.name}</td>
                          <td className="spec py-2 text-right text-steel">
                            {p.count}
                            {p.onlineCount ? <span className="block text-xs">{p.onlineCount} online</span> : null}
                          </td>
                          <td className="price py-2 text-right text-navy">{ksh(p.cents)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </Section>
            </div>
          </div>

          {profit && (
            <Section title="Gross profit" description="Selling price after discounts, minus cost price. Only products with a cost price count." className="mt-6">
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <StatCard label="Sales with a cost price" value={ksh(profit.revenueCents)} sub={`${profit.coveredPct}% of all sales`} tone={profit.coveredPct < 80 ? "warn" : undefined} />
                <StatCard label="Cost of those goods" value={ksh(profit.costCents)} />
                <StatCard label="Gross profit" value={ksh(profit.profitCents)} tone={profit.profitCents < 0 ? "bad" : undefined} sub={profit.profitCents < 0 ? "Selling below cost" : undefined} />
                <StatCard label="Margin" value={`${profit.marginPct}%`} />
              </div>
              {profit.coveredPct < 80 && (
                <p className="mt-3 text-sm text-warn">
                  Some products have no cost price, so this figure leaves them out.{" "}
                  <Link to="/dashboard/products" className="font-semibold underline">
                    Add cost prices
                  </Link>
                </p>
              )}
            </Section>
          )}
        </>
      )}
    </>
  );
}

function CashRow({ name, row, strong }: { name: string; row: { cashIn: number; cashOut: number; mpesa: number; card: number; other: number; count: number }; strong?: boolean }) {
  return (
    <tr className={cn(strong && "font-semibold")}>
      <td className="px-4 py-2.5 text-navy sm:px-5">{name}</td>
      <td className="spec px-2 py-2.5 text-right text-steel">{row.count}</td>
      <td className="price px-2 py-2.5 text-right">{ksh(row.cashIn)}</td>
      <td className={cn("price px-2 py-2.5 text-right", row.cashOut ? "text-signal-deep" : "text-steel")}>{row.cashOut ? `−${ksh(row.cashOut)}` : ksh(0)}</td>
      <td className="price bg-brand-soft/60 px-2 py-2.5 text-right font-semibold text-navy">{ksh(row.cashIn - row.cashOut)}</td>
      <td className="price px-2 py-2.5 text-right">{ksh(row.mpesa)}</td>
      <td className="price px-4 py-2.5 text-right sm:px-5">{ksh(row.card + row.other)}</td>
    </tr>
  );
}

function SummaryRow({ label, value, strong, muted }: { label: string; value: string; strong?: boolean; muted?: boolean }) {
  return (
    <>
      <dt className={cn(strong ? "font-semibold text-navy" : muted ? "text-steel" : "text-navy", strong && "border-t border-line pt-2")}>{label}</dt>
      <dd className={cn("price text-right", strong ? "border-t border-line pt-2 font-semibold text-navy" : muted ? "text-steel" : "text-navy")}>{value}</dd>
    </>
  );
}
