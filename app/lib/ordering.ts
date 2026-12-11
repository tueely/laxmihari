// Ordering rules read from settings, and how order statuses are worded.
// Shared by the website, the till, the dashboard and the server.

import type { Schedule, TimingConfig } from "./time";
import type { Channel, OpeningHours, OrderStatus, PaymentStatus, Settings, SpecialHours } from "./types";

export const num = (value: string | undefined, fallback = 0) => {
  const n = Number(value);
  return value != null && value !== "" && Number.isFinite(n) ? n : fallback;
};
export const flag = (value: string | undefined) => value === "1" || value === "true";

export function timingConfig(s: Settings): TimingConfig {
  return {
    prepMinutes: Math.max(5, num(s.prep_minutes, 30)),
    slotMinutes: Math.max(10, num(s.slot_minutes, 30)),
    scheduleDays: Math.min(14, Math.max(0, num(s.schedule_days, 3))),
    lastOrderMinutes: Math.max(0, num(s.last_order_minutes, 30)),
  };
}

export function orderingConfig(s: Settings) {
  const enabled = flag(s.online_enabled);
  const paused = flag(s.orders_paused);
  return {
    timing: timingConfig(s),
    enabled,
    paused,
    acceptingOrders: enabled && !paused,
    pauseMessage: s.pause_message || "We aren't taking online orders right now.",
    checkoutNote: s.checkout_note,
    timeZone: s.timezone || "Africa/Nairobi",
    vatRateBps: Math.max(0, num(s.vat_rate_bps, 1600)),
  };
}

export type OrderingConfig = ReturnType<typeof orderingConfig>;

export function scheduleOf(s: Settings, hours: OpeningHours[], special: SpecialHours[]): Schedule {
  return { hours, special, timeZone: s.timezone || "Africa/Nairobi" };
}

/* ───────────── Order status wording ───────────── */

/** Staff wording. */
export function statusLabel(status: OrderStatus, channel: Channel) {
  switch (status) {
    case "new":
      return "New";
    case "picking":
      return "Picking";
    case "ready":
      return "Ready for collection";
    case "completed":
      return channel === "online" ? "Collected" : "Sold";
    case "cancelled":
      return "Cancelled";
  }
}

/** The same, in the customer's words. */
export function customerStatus(status: OrderStatus) {
  switch (status) {
    case "new":
      return "Order received";
    case "picking":
      return "Being picked";
    case "ready":
      return "Ready for collection";
    case "completed":
      return "Collected";
    case "cancelled":
      return "Cancelled";
  }
}

export const PAYMENT_STATUS_LABEL: Record<PaymentStatus, string> = {
  unpaid: "Pay on collection",
  paid: "Paid",
  partially_refunded: "Part refunded",
  refunded: "Refunded",
};

/** Online orders still to hand over. */
export const OPEN_STATUSES: OrderStatus[] = ["new", "picking", "ready"];

/** The steps the customer sees on their order page. */
export const PROGRESS_STEPS = [
  { status: "new", label: "Order received" },
  { status: "picking", label: "Being picked" },
  { status: "ready", label: "Ready for collection" },
  { status: "completed", label: "Collected" },
] as const;

/** What staff can move an online order to next, before it's paid at the till. */
export function nextStatus(status: OrderStatus): "picking" | "ready" | null {
  if (status === "new") return "picking";
  if (status === "picking") return "ready";
  return null;
}

export const NEXT_ACTION: Record<"picking" | "ready", string> = {
  picking: "Start picking",
  ready: "Mark ready",
};

/** Date ranges offered on sales and reports pages. */
export const RANGES = [
  { value: "today", label: "Today" },
  { value: "yesterday", label: "Yesterday" },
  { value: "7d", label: "Last 7 days" },
  { value: "30d", label: "Last 30 days" },
  { value: "month", label: "This month" },
  { value: "lastmonth", label: "Last month" },
  { value: "custom", label: "Pick dates" },
] as const;

export type RangeKey = (typeof RANGES)[number]["value"];
