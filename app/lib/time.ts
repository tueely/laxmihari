// Opening hours, "open now", pickup times and order slots. Runs on the server
// and in the browser. Every calculation happens in the shop's timezone
// (Africa/Nairobi), whatever the visitor's clock says.

import type { OpeningHours, SpecialHours } from "./types";
export const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0]; // Monday first, for display
const MINUTE = 60_000;

export function toMinutes(hhmm: string) {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

/** "21:00" -> "9pm", "11:30" -> "11:30am", "00:00" -> "midnight" */
export function formatTime(hhmm: string) {
  const [h, m] = hhmm.split(":").map(Number);
  if (h === 0 && m === 0) return "midnight";
  if (h === 12 && m === 0) return "noon";
  const suffix = h >= 12 ? "pm" : "am";
  const hour = h % 12 === 0 ? 12 : h % 12;
  return m === 0 ? `${hour}${suffix}` : `${hour}:${String(m).padStart(2, "0")}${suffix}`;
}

/** "09:00" -> "9 AM", "22:30" -> "10:30 PM" (the store's own style). */
export function formatTimeCaps(hhmm: string) {
  const [h, m] = hhmm.split(":").map(Number);
  const suffix = h >= 12 ? "PM" : "AM";
  const hour = h % 12 === 0 ? 12 : h % 12;
  return m === 0 ? `${hour} ${suffix}` : `${hour}:${String(m).padStart(2, "0")} ${suffix}`;
}

export function formatRange(h: { opens: string; closes: string; isClosed: boolean }) {
  return h.isClosed ? "Closed" : `${formatTime(h.opens)} – ${formatTime(h.closes)}`;
}

/** "Open Daily · 9 AM – 10 PM" when every day matches, otherwise null. */
export function dailyHoursLine(hours: OpeningHours[]) {
  if (hours.length !== 7) return null;
  const first = hours[0];
  const same = hours.every((h) => !h.isClosed && h.opens === first.opens && h.closes === first.closes);
  return same ? `Open Daily · ${formatTimeCaps(first.opens)} – ${formatTimeCaps(first.closes)}` : null;
}

/* ───────────── Timezone helpers ───────────── */

type Parts = { year: number; month: number; day: number; hour: number; minute: number; second: number; weekday: number };

const formatters = new Map<string, Intl.DateTimeFormat>();
function formatter(timeZone: string) {
  let f = formatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      weekday: "short",
      hourCycle: "h23",
    });
    formatters.set(timeZone, f);
  }
  return f;
}

export function zonedParts(date: Date, timeZone: string): Parts {
  const parts = formatter(timeZone).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "0";
  return {
    year: Number(get("year")),
    month: Number(get("month")),
    day: Number(get("day")),
    hour: Number(get("hour")) % 24,
    minute: Number(get("minute")),
    second: Number(get("second")),
    weekday: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(get("weekday")),
  };
}

/** Local calendar date, "YYYY-MM-DD", in the timezone. */
export function localDate(date: Date, timeZone: string) {
  const p = zonedParts(date, timeZone);
  return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}

/** Minutes since local midnight. */
export function localMinutes(date: Date, timeZone: string) {
  const p = zonedParts(date, timeZone);
  return p.hour * 60 + p.minute;
}

function offsetMinutes(date: Date, timeZone: string) {
  const p = zonedParts(date, timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return Math.round((asUtc - Math.floor(date.getTime() / 1000) * 1000) / MINUTE);
}

/** The instant at which the local clock in `timeZone` reads `date` + `minutes`. */
export function zonedToUtc(date: string, minutes: number, timeZone: string) {
  const [y, m, d] = date.split("-").map(Number);
  const guess = Date.UTC(y, m - 1, d) + minutes * MINUTE;
  const first = offsetMinutes(new Date(guess), timeZone);
  let t = guess - first * MINUTE;
  const second = offsetMinutes(new Date(t), timeZone);
  if (second !== first) t = guess - second * MINUTE;
  return new Date(t);
}

export function addDays(date: string, n: number) {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

export function weekdayOf(date: string) {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/* ───────────── Opening spans ───────────── */

export type Span = { start: number; end: number }; // epoch ms

export type Schedule = {
  hours: OpeningHours[];
  special: SpecialHours[];
  timeZone: string;
};

/** Opening hours that apply to one local date: a special date overrides the weekday. */
export function hoursFor(date: string, s: Schedule): { opens: string; closes: string; isClosed: boolean; note?: string } {
  const special = s.special.find((x) => x.date === date);
  if (special) {
    if (special.isClosed || !special.opens || !special.closes) return { opens: "00:00", closes: "00:00", isClosed: true, note: special.note };
    return { opens: special.opens, closes: special.closes, isClosed: false, note: special.note };
  }
  const h = s.hours.find((x) => x.day === weekdayOf(date));
  return h ? { opens: h.opens, closes: h.closes, isClosed: h.isClosed } : { opens: "00:00", closes: "00:00", isClosed: true };
}

/** The open span that starts on this local date, if any. Handles closing after midnight. */
export function spanFor(date: string, s: Schedule): Span | null {
  const h = hoursFor(date, s);
  if (h.isClosed) return null;
  const open = toMinutes(h.opens);
  let close = toMinutes(h.closes);
  if (close <= open) close += 24 * 60;
  return {
    start: zonedToUtc(date, open, s.timeZone).getTime(),
    end: zonedToUtc(date, close, s.timeZone).getTime(),
  };
}

/** The span the store is in right now, including last night's late shift. */
export function currentSpan(now: Date, s: Schedule): Span | null {
  const today = localDate(now, s.timeZone);
  for (const date of [addDays(today, -1), today]) {
    const span = spanFor(date, s);
    if (span && now.getTime() >= span.start && now.getTime() < span.end) return span;
  }
  return null;
}

export function nextSpan(now: Date, s: Schedule, days = 14): Span | null {
  const today = localDate(now, s.timeZone);
  for (let i = 0; i <= days; i++) {
    const span = spanFor(addDays(today, i), s);
    if (span && span.start > now.getTime()) return span;
  }
  return null;
}

/** "Today", "Tomorrow", "Friday", "Dec 24". */
export function dayLabel(instant: number | Date, now: Date, timeZone: string) {
  const date = localDate(new Date(instant), timeZone);
  const today = localDate(now, timeZone);
  if (date === today) return "Today";
  if (date === addDays(today, 1)) return "Tomorrow";
  const diff = (Date.parse(date) - Date.parse(today)) / 86_400_000;
  if (diff > 1 && diff < 7) return DAY_NAMES[weekdayOf(date)];
  return new Date(instant).toLocaleDateString("en-KE", { month: "short", day: "numeric", timeZone });
}

/** "6:45pm" */
export function clockLabel(instant: number | Date, timeZone: string) {
  const p = zonedParts(new Date(instant), timeZone);
  return formatTime(`${String(p.hour).padStart(2, "0")}:${String(p.minute).padStart(2, "0")}`);
}

/** "Today 6:45pm", "Tomorrow 9am" */
export function whenLabel(instant: number | Date, now: Date, timeZone: string) {
  return `${dayLabel(instant, now, timeZone)} ${clockLabel(instant, timeZone)}`;
}

export type OpenStatus = { isOpen: boolean; label: string; today: number; note?: string };

export function getOpenStatus(s: Schedule, now = new Date()): OpenStatus {
  const today = localDate(now, s.timeZone);
  const weekday = weekdayOf(today);
  const note = s.special.find((x) => x.date === today)?.note || undefined;
  const span = currentSpan(now, s);
  if (span) return { isOpen: true, label: `Open until ${clockLabel(span.end, s.timeZone)}`, today: weekday, note };
  const next = nextSpan(now, s);
  if (!next) return { isOpen: false, label: "Closed", today: weekday, note };
  const day = dayLabel(next.start, now, s.timeZone);
  return {
    isOpen: false,
    label: `Opens ${day === "Today" ? "today" : day === "Tomorrow" ? "tomorrow" : day} at ${clockLabel(next.start, s.timeZone)}`,
    today: weekday,
    note,
  };
}

/* ───────────── Pickup times ───────────── */

export type TimingConfig = {
  prepMinutes: number; // picking and packing an order
  slotMinutes: number;
  scheduleDays: number;
  lastOrderMinutes: number; // no "as soon as possible" orders this close to closing
};

export type AsapResult = { ok: true; readyAt: number } | { ok: false; reason: string };

/** Can the customer order for "as soon as possible" right now? */
export function asap(now: Date, s: Schedule, t: TimingConfig): AsapResult {
  const span = currentSpan(now, s);
  if (!span) return { ok: false, reason: "We're closed right now. Choose a pickup time when we're open." };
  if (now.getTime() > span.end - t.lastOrderMinutes * MINUTE) {
    return { ok: false, reason: "It's too close to closing time to pick an order today. Choose a pickup time." };
  }
  const readyAt = now.getTime() + t.prepMinutes * MINUTE;
  if (readyAt > span.end) return { ok: false, reason: "We can't have it ready before we close today. Choose a pickup time." };
  return { ok: true, readyAt };
}

export type SlotDay = { date: string; label: string; slots: { value: string; label: string }[] };

/** Times a customer can choose to collect, grouped by day. Values are ISO instants. */
export function buildSlots(now: Date, s: Schedule, t: TimingConfig): SlotDay[] {
  const lead = t.prepMinutes * MINUTE;
  const step = Math.max(10, t.slotMinutes) * MINUTE;
  const today = localDate(now, s.timeZone);
  const days: SlotDay[] = [];
  for (let i = 0; i <= t.scheduleDays; i++) {
    const date = addDays(today, i);
    const span = spanFor(date, s);
    if (!span) continue;
    const earliest = Math.max(span.start + lead, now.getTime() + lead);
    let cursor = Math.ceil(earliest / step) * step;
    const slots: SlotDay["slots"] = [];
    // The last slot leaves 15 minutes to collect before closing.
    while (cursor <= span.end - 15 * MINUTE) {
      slots.push({ value: new Date(cursor).toISOString(), label: clockLabel(cursor, s.timeZone) });
      cursor += step;
    }
    if (slots.length) days.push({ date, label: dayLabel(span.start, now, s.timeZone), slots });
  }
  return days;
}

/** Server-side check of a pickup time sent by the browser. */
export function isValidPickupTime(instant: number, now: Date, s: Schedule, t: TimingConfig) {
  const lead = t.prepMinutes * MINUTE;
  const grace = 5 * MINUTE; // the customer may have sat on the page for a moment
  if (instant < now.getTime() + lead - grace) return false;
  if (instant > now.getTime() + (t.scheduleDays + 1) * 86_400_000) return false;
  const today = localDate(now, s.timeZone);
  for (let i = 0; i <= t.scheduleDays; i++) {
    const span = spanFor(addDays(today, i), s);
    if (span && instant >= span.start && instant <= span.end) return true;
  }
  return false;
}

/** "Mon–Fri", "Saturday": groups days with the same hours, for the footer. */
export function groupedHours(hours: OpeningHours[]) {
  const SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const ordered = WEEK_ORDER.map((d) => hours.find((h) => h.day === d)).filter((h): h is OpeningHours => Boolean(h));
  const groups: { days: number[]; text: string }[] = [];
  for (const h of ordered) {
    const text = formatRange(h);
    const last = groups[groups.length - 1];
    if (last && last.text === text) last.days.push(h.day);
    else groups.push({ days: [h.day], text });
  }
  return groups.map((g) => ({
    label: g.days.length === 1 ? DAY_NAMES[g.days[0]] : `${SHORT[g.days[0]]} to ${SHORT[g.days[g.days.length - 1]]}`,
    text: g.text,
  }));
}

/** Minutes the timezone is ahead of UTC at that moment (Nairobi: 180). */
export function utcOffsetMinutes(date: Date, timeZone: string) {
  const p = zonedParts(date, timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return Math.round((asUtc - Math.floor(date.getTime() / 1000) * 1000) / MINUTE);
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-12-11" -> "Thu 11 Dec" (the same on server and browser). */
export function shortDay(date: string) {
  const [y, m, d] = date.split("-").map(Number);
  const weekday = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  return `${weekday} ${d} ${MONTHS[m - 1]}`;
}

/** "Thursday 11 December 2026" for page headings. */
export function longDay(date: string) {
  const [y, m, d] = date.split("-").map(Number);
  const full = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  return `${DAY_NAMES[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]} ${d} ${full[m - 1]} ${y}`;
}

/** "14:32" or "11 Dec 14:32" when it isn't today, in the shop's timezone. */
export function stampLabel(isoTime: string, now: Date, timeZone: string) {
  const t = new Date(isoTime);
  const p = zonedParts(t, timeZone);
  const clock = `${String(p.hour).padStart(2, "0")}:${String(p.minute).padStart(2, "0")}`;
  return localDate(t, timeZone) === localDate(now, timeZone) ? clock : `${p.day} ${MONTHS[p.month - 1]} ${clock}`;
}
