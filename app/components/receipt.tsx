// The receipt, laid out for an 80 mm till roll: on the till after a sale, on
// the customer's phone (/r/…) and in the dashboard. printReceipt() prints just
// the receipt at roll width; a normal printer gets the same narrow column.

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { LogoMark } from "~/components/brand";
import { amount, METHOD_LABEL, ratePercent, receiptLabel } from "~/lib/money";
import { zonedParts } from "~/lib/time";
import type { OrderDetail, PublicSettings } from "~/lib/types";
import { cn } from "~/lib/utils";

export type ReceiptShop = Pick<
  PublicSettings,
  "shop_name" | "legal_name" | "address_line" | "city" | "phone" | "email" | "kra_pin" | "receipt_header" | "receipt_footer" | "vat_rate_bps" | "timezone"
>;

export function receiptShop(s: PublicSettings): ReceiptShop {
  return {
    shop_name: s.shop_name,
    legal_name: s.legal_name,
    address_line: s.address_line,
    city: s.city,
    phone: s.phone,
    email: s.email,
    kra_pin: s.kra_pin,
    receipt_header: s.receipt_header,
    receipt_footer: s.receipt_footer,
    vat_rate_bps: s.vat_rate_bps,
    timezone: s.timezone,
  };
}

/** "11/12/2026 14:32" in the shop's timezone (the same on server and browser). */
export function receiptTime(isoTime: string | null | undefined, timeZone: string) {
  if (!isoTime) return "";
  const p = zonedParts(new Date(isoTime), timeZone || "Africa/Nairobi");
  const two = (n: number) => String(n).padStart(2, "0");
  return `${two(p.day)}/${two(p.month)}/${p.year} ${two(p.hour)}:${two(p.minute)}`;
}

type ReceiptOrder = Pick<
  OrderDetail,
  | "channel"
  | "code"
  | "receiptNo"
  | "status"
  | "customerName"
  | "customerPhone"
  | "subtotalCents"
  | "discountCents"
  | "discountReason"
  | "totalCents"
  | "vatCents"
  | "refundedCents"
  | "cashierName"
  | "paidAt"
  | "createdAt"
  | "lines"
  | "payments"
  | "isTest"
>;

export function Receipt({ order, shop, id, className }: { order: ReceiptOrder; shop: ReceiptShop; id?: string; className?: string }) {
  const tz = shop.timezone || "Africa/Nairobi";
  const rate = Number(shop.vat_rate_bps) || 0;
  const address = [shop.address_line, shop.city].filter(Boolean).join(", ");
  const rule = <div className="my-2 border-t border-dashed border-black/60" />;

  return (
    <div id={id} className={cn("receipt mx-auto w-full max-w-[72mm] bg-white px-1 py-2", className)}>
      <div className="text-center">
        <LogoMark className="mx-auto size-9" />
        <p className="mt-1.5 text-[14px] font-bold uppercase tracking-wide">{shop.legal_name || shop.shop_name || "Laxmi Hari Limited"}</p>
        {address && <p>{address}</p>}
        {shop.phone && <p>Tel {shop.phone}</p>}
        {shop.kra_pin && <p>KRA PIN {shop.kra_pin}</p>}
        {shop.receipt_header && <p className="mt-1 whitespace-pre-line">{shop.receipt_header}</p>}
      </div>
      {rule}
      {order.isTest && <p className="text-center font-bold">TEST, NOT A REAL SALE</p>}
      <Row left={`Receipt ${receiptLabel(order.receiptNo)}`} right={receiptTime(order.paidAt ?? order.createdAt, tz)} bold />
      {order.channel === "online" && <p>Online order {order.code}</p>}
      {order.cashierName && <p>Served by {order.cashierName}</p>}
      {order.customerName && (
        <p>
          Customer {order.customerName}
          {order.customerPhone ? `, ${order.customerPhone}` : ""}
        </p>
      )}
      {rule}
      <ul className="space-y-1">
        {order.lines.map((l) => (
          <li key={l.id}>
            <p className="font-semibold">{l.name}</p>
            <Row left={`  ${l.quantity} × ${amount(l.unitPriceCents)}${l.unitLabel && l.unitLabel !== "each" ? ` (${l.unitLabel})` : ""}`} right={amount(l.lineTotalCents)} />
            {l.refundedQty > 0 && <p className="pl-2 italic">{l.refundedQty} returned</p>}
          </li>
        ))}
      </ul>
      {rule}
      {order.discountCents > 0 && (
        <>
          <Row left="Subtotal" right={amount(order.subtotalCents)} />
          <Row left={`Discount${order.discountReason ? ` (${order.discountReason})` : ""}`} right={`−${amount(order.discountCents)}`} />
        </>
      )}
      <Row left="TOTAL KSh" right={amount(order.totalCents)} bold large />
      {rate > 0 && <Row left={`VAT ${ratePercent(rate)} included`} right={amount(order.vatCents)} />}
      {order.payments.length > 0 && (
        <>
          {rule}
          {order.payments.map((p) => (
            <div key={p.id}>
              <Row
                left={`${p.kind === "refund" ? "Refund, " : ""}${METHOD_LABEL[p.method] ?? p.method}${p.reference ? ` ${p.reference}` : ""}`}
                right={p.kind === "refund" ? `−${amount(p.amountCents)}` : amount(p.amountCents)}
              />
              {p.tenderedCents != null && p.changeCents > 0 && (
                <>
                  <Row left="  Cash received" right={amount(p.tenderedCents)} />
                  <Row left="  Change" right={amount(p.changeCents)} />
                </>
              )}
              {p.kind === "refund" && <p className="pl-2">{receiptTime(p.createdAt, tz)}</p>}
            </div>
          ))}
          {order.refundedCents > 0 && <Row left="Net paid" right={amount(order.totalCents - order.refundedCents)} bold />}
        </>
      )}
      {order.status === "cancelled" && <p className="mt-2 text-center font-bold">CANCELLED</p>}
      {rule}
      <div className="text-center">
        {/* The shop's own words (Shop settings), or a plain thank-you. */}
        <p className="whitespace-pre-line">{shop.receipt_footer || "Thank you for shopping with us."}</p>
      </div>
    </div>
  );
}

function Row({ left, right, bold, large }: { left: string; right: string; bold?: boolean; large?: boolean }) {
  return (
    <div className={cn("flex items-baseline justify-between gap-3", bold && "font-bold", large && "text-[14px]")}>
      <span className="min-w-0 whitespace-pre-wrap">{left}</span>
      <span className="shrink-0 tabular-nums">{right}</span>
    </div>
  );
}

/**
 * The copy that goes to the printer: put straight into <body> (outside
 * dialogs and scrolling panels), hidden on screen.
 */
export function PrintableReceipt({ order, shop }: { order: ReceiptOrder; shop: ReceiptShop }) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  if (!mounted) return null;
  return createPortal(
    <div className="print-root">
      <Receipt id="print-receipt" order={order} shop={shop} />
    </div>,
    document.body,
  );
}

/** Prints the PrintableReceipt on the page, at till-roll width. */
export function printReceipt() {
  const style = document.createElement("style");
  style.textContent = "@page { size: 80mm auto; margin: 3mm; }";
  document.head.appendChild(style);
  const cleanup = () => {
    style.remove();
    window.removeEventListener("afterprint", cleanup);
  };
  window.addEventListener("afterprint", cleanup);
  window.print();
  setTimeout(cleanup, 60_000);
}
