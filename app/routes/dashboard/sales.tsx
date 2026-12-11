// Sales and receipts: every paid sale, from the till and online, with filters,
// totals for the period and a spreadsheet download.

import { Download, Search } from "lucide-react";
import { Form, Link, useNavigation } from "react-router";
import { EmptyState, PageHeader, RangeBar, StatCard } from "~/components/staff/common";
import { requireStaff } from "~/lib/auth.server";
import { getSettings } from "~/lib/db.server";
import { ksh, METHOD_LABEL, receiptLabel, vatIncluded } from "~/lib/money";
import { num } from "~/lib/ordering";
import { cashierNames, listSales } from "~/lib/pos.server";
import { parseRange, salesTotals } from "~/lib/reports.server";
import { stampLabel } from "~/lib/time";
import { cn } from "~/lib/utils";
import type { Route } from "./+types/sales";

export async function loader({ request, context }: Route.LoaderArgs) {
  const env = context.cloudflare.env;
  await requireStaff(request, env, "sales");
  const db = env.DB;
  const settings = await getSettings(db);
  const tz = settings.timezone || "Africa/Nairobi";
  const url = new URL(request.url);
  const range = parseRange(url, tz, "today");
  const f = {
    channel: url.searchParams.get("channel") ?? "",
    method: url.searchParams.get("method") ?? "",
    cashier: url.searchParams.get("cashier") ?? "",
    refunds: url.searchParams.get("refunds") === "1",
    q: (url.searchParams.get("q") ?? "").trim().slice(0, 60),
  };
  const [sales, totals, cashiers] = await Promise.all([
    listSales(db, { from: f.q ? undefined : range.from, to: f.q ? undefined : range.to, ...f, limit: 300 }),
    salesTotals(db, range.from, range.to),
    cashierNames(db),
  ]);
  return { range, f, sales, totals, cashiers, tz, now: Date.now(), vatRateBps: num(settings.vat_rate_bps, 1600), query: url.search };
}

export const meta: Route.MetaFunction = () => [{ title: "Sales and receipts | Laxmi Hari" }];

export default function Sales({ loaderData }: Route.ComponentProps) {
  const { range, f, sales, totals, cashiers, tz, now, query } = loaderData;
  const nav = useNavigation();
  const shownTotal = sales.reduce((s, x) => s + x.totalCents, 0);
  const filtered = Boolean(f.channel || f.method || f.cashier || f.refunds || f.q);

  return (
    <>
      <PageHeader title="Sales and receipts" description="Till sales and collected online orders, by the time they were paid.">
        <a href={`/dashboard/sales.csv${query}`} className="btn btn-outline">
          <Download className="size-4" aria-hidden />
          Download spreadsheet
        </a>
      </PageHeader>

      <RangeBar value={range.key} from={range.fromDate} to={range.toDate} keep={["channel", "method", "cashier", "refunds"]} />

      <div className={cn("mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4", nav.state === "loading" && "opacity-60")}>
        <StatCard label={`Takings, ${range.label.toLowerCase()}`} value={ksh(totals.netCents)} sub={totals.refundsCents ? `After ${ksh(totals.refundsCents)} refunded` : "No refunds"} />
        <StatCard label="Sales" value={totals.count} sub={totals.count ? `Average ${ksh(totals.averageCents)}` : undefined} />
        <StatCard label="Till and online" value={`${totals.pos.count} / ${totals.online.count}`} sub={`${ksh(totals.pos.cents)} till, ${ksh(totals.online.cents)} online`} />
        <StatCard label="VAT included" value={ksh(totals.vatCents)} sub={totals.discountCents ? `${ksh(totals.discountCents)} given in discounts` : undefined} />
      </div>
      {totals.testCount > 0 && (
        <p className="mt-3 text-sm text-warn">
          {totals.testCount} test {totals.testCount === 1 ? "sale is" : "sales are"} included. Delete them in{" "}
          <Link to="/dashboard/settings" className="underline underline-offset-4">
            Shop settings
          </Link>
          .
        </p>
      )}

      <Form method="get" className="no-print mt-6 flex flex-wrap items-end gap-2 rounded-lg border border-line bg-white p-3">
        <input type="hidden" name="range" value={range.key} />
        {range.key === "custom" && (
          <>
            <input type="hidden" name="from" value={range.fromDate} />
            <input type="hidden" name="to" value={range.toDate} />
          </>
        )}
        <div className="relative min-w-56 flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-steel" aria-hidden />
          <input name="q" defaultValue={f.q} placeholder="Receipt, order number, name or phone (any date)" aria-label="Search sales" className="h-10 w-full rounded-md border border-line pl-9 text-sm" />
        </div>
        <Select name="channel" value={f.channel} label="Where" options={[["", "Till and online"], ["pos", "Till"], ["online", "Online"]]} />
        <Select name="method" value={f.method} label="Paid by" options={[["", "Any payment"], ["cash", "Cash"], ["mpesa", "M-Pesa"], ["card", "Card"], ["other", "Other"]]} />
        <Select name="cashier" value={f.cashier} label="Served by" options={[["", "Anyone"], ...cashiers.map((c) => [c, c] as [string, string])]} />
        <label className="flex h-10 items-center gap-2 rounded-md border border-line px-3 text-sm">
          <input type="checkbox" name="refunds" value="1" defaultChecked={f.refunds} className="accent-[var(--color-brand)]" />
          Refunds only
        </label>
        <button type="submit" className="btn btn-primary h-10 min-h-10">
          Show
        </button>
        {filtered && (
          <Link to={`?range=${range.key}`} className="btn btn-ghost h-10 min-h-10">
            Clear filters
          </Link>
        )}
      </Form>

      <div className="mt-4">
        {sales.length === 0 ? (
          <EmptyState title={filtered ? "No sales match" : "No sales in this period"}>{filtered ? "Try another filter or a longer period." : "Sales from the till and collected online orders appear here."}</EmptyState>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-line bg-white">
            <table className="w-full min-w-[44rem] text-sm">
              <thead className="bg-paper text-left text-xs text-steel">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Receipt</th>
                  <th className="px-2 py-2.5 font-medium">Paid</th>
                  <th className="px-2 py-2.5 font-medium">Customer</th>
                  <th className="px-2 py-2.5 font-medium">Paid by</th>
                  <th className="px-2 py-2.5 font-medium">Served by</th>
                  <th className="px-4 py-2.5 text-right font-medium">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {sales.map((s) => (
                  <tr key={s.id} className="hover:bg-brand-soft/40">
                    <td className="px-4 py-2.5">
                      <Link to={`/dashboard/sales/${s.id}`} className="spec font-semibold text-brand hover:underline">
                        {receiptLabel(s.receiptNo)}
                      </Link>
                      {s.channel === "online" && <span className="ml-2 text-xs text-steel">Online {s.code}</span>}
                      {s.refundedCents > 0 && (
                        <span className="ml-2 rounded bg-signal-soft px-1.5 py-0.5 text-xs text-signal-deep">{s.paymentStatus === "refunded" ? "Refunded" : `${ksh(s.refundedCents)} refunded`}</span>
                      )}
                      {s.isTest && <span className="ml-2 rounded bg-warn-soft px-1.5 py-0.5 text-xs text-warn">Test</span>}
                    </td>
                    <td className="spec px-2 py-2.5 text-steel">{s.paidAt ? stampLabel(s.paidAt, new Date(now), tz) : ""}</td>
                    <td className="max-w-40 truncate px-2 py-2.5 text-navy">{s.customerName || <span className="text-steel">Walk-in</span>}</td>
                    <td className="px-2 py-2.5 text-steel">{[...new Set(s.payments.filter((p) => p.kind === "payment").map((p) => METHOD_LABEL[p.method]))].join(", ")}</td>
                    <td className="px-2 py-2.5 text-steel">{s.cashierName}</td>
                    <td className="price px-4 py-2.5 text-right text-navy">{ksh(s.totalCents)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="border-t border-line bg-paper text-sm">
                <tr>
                  <td colSpan={5} className="px-4 py-2.5 text-steel">
                    {sales.length} {sales.length === 1 ? "sale" : "sales"} shown{sales.length >= 300 ? " (the latest 300: narrow the dates to see more)" : ""}
                  </td>
                  <td className="price px-4 py-2.5 text-right text-navy">{ksh(shownTotal)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
        <p className="mt-2 text-xs text-steel">Totals above count refunds on the day they were given. VAT shown is included in prices ({ksh(vatIncluded(10_000, loaderData.vatRateBps))} in every KSh 100).</p>
      </div>
    </>
  );
}

function Select({ name, value, label, options }: { name: string; value: string; label: string; options: [string, string][] }) {
  return (
    <select name={name} defaultValue={value} aria-label={label} className="h-10 rounded-md border border-line bg-white px-2 text-sm text-navy">
      {options.map(([v, l]) => (
        <option key={v} value={v}>
          {l}
        </option>
      ))}
    </select>
  );
}
