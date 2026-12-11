// The sales list as a spreadsheet (CSV), with the same filters as the page.

import { requireStaff } from "~/lib/auth.server";
import { getSettings } from "~/lib/db.server";
import { amount, METHOD_LABEL, receiptLabel } from "~/lib/money";
import { listSales } from "~/lib/pos.server";
import { parseRange } from "~/lib/reports.server";
import { localDate, zonedParts } from "~/lib/time";
import type { Route } from "./+types/sales-csv";

const cell = (v: unknown) => {
  const s = String(v ?? "");
  // Quote everything; stop spreadsheet formulas from running.
  return `"${(/^[=+\-@]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`;
};

export async function loader({ request, context }: Route.LoaderArgs) {
  const env = context.cloudflare.env;
  await requireStaff(request, env, "sales");
  const settings = await getSettings(env.DB);
  const tz = settings.timezone || "Africa/Nairobi";
  const url = new URL(request.url);
  const range = parseRange(url, tz, "today");
  const q = (url.searchParams.get("q") ?? "").trim();
  const sales = await listSales(env.DB, {
    from: q ? undefined : range.from,
    to: q ? undefined : range.to,
    channel: url.searchParams.get("channel") ?? "",
    method: url.searchParams.get("method") ?? "",
    cashier: url.searchParams.get("cashier") ?? "",
    refunds: url.searchParams.get("refunds") === "1",
    q,
    limit: 1000,
  });
  const header = ["Receipt", "Date", "Time", "Where", "Order", "Customer", "Phone", "Served by", "Items", "Subtotal", "Discount", "Total", "VAT included", "Refunded", "Paid by", "Test"];
  const rows = sales.map((s) => {
    const at = s.paidAt ? new Date(s.paidAt) : null;
    const p = at ? zonedParts(at, tz) : null;
    return [
      receiptLabel(s.receiptNo),
      at ? localDate(at, tz) : "",
      p ? `${String(p.hour).padStart(2, "0")}:${String(p.minute).padStart(2, "0")}` : "",
      s.channel === "online" ? "Online" : "Till",
      s.channel === "online" ? s.code : "",
      s.customerName,
      s.customerPhone,
      s.cashierName,
      s.lines.reduce((n, l) => n + l.quantity, 0),
      amount(s.subtotalCents),
      amount(s.discountCents),
      amount(s.totalCents),
      amount(s.vatCents),
      amount(s.refundedCents),
      s.payments
        .filter((x) => x.kind === "payment")
        .map((x) => `${METHOD_LABEL[x.method]} ${amount(x.amountCents)}${x.reference ? ` (${x.reference})` : ""}`)
        .join("; "),
      s.isTest ? "Yes" : "",
    ];
  });
  const csv = [header, ...rows].map((r) => r.map(cell).join(",")).join("\r\n");
  return new Response(`﻿${csv}`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="laxmi-hari-sales-${range.fromDate}-to-${range.toDate}.csv"`,
    },
  });
}
