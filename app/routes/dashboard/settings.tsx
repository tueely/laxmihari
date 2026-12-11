// Shop settings: details shown on the website and receipts, opening hours,
// holidays, online ordering, receipts and VAT, and clearing test data.
// Each section saves on its own.

import { Trash2 } from "lucide-react";
import { useState } from "react";
import { data, Form, useNavigation } from "react-router";
import { Field, PageHeader, Section, Toggle, useActionToast } from "~/components/staff/common";
import { Input } from "~/components/ui/input";
import { Textarea } from "~/components/ui/textarea";
import { requireStaff } from "~/lib/auth.server";
import { activityStmt, deleteSpecialHours, getSchedule, saveHours, saveSettingsStatements, saveSpecialHours } from "~/lib/db.server";
import { checked, DATE_RE, fail, ok, str, TIME_RE } from "~/lib/form.server";
import { ratePercent } from "~/lib/money";
import { countTestOrders, deleteTestOrders } from "~/lib/orders.server";
import { flag, num } from "~/lib/ordering";
import { actorLabel } from "~/lib/roles";
import { addDays, DAY_NAMES, localDate, longDay, toMinutes, WEEK_ORDER } from "~/lib/time";
import type { OpeningHours, Settings } from "~/lib/types";
import { cn } from "~/lib/utils";
import type { Route } from "./+types/settings";

export async function loader({ request, context }: Route.LoaderArgs) {
  const env = context.cloudflare.env;
  await requireStaff(request, env, "settings");
  const [{ settings, hours, special }, testOrders] = await Promise.all([getSchedule(env.DB), countTestOrders(env.DB)]);
  const { perm_manager: _m, perm_cashier: _c, ...shop } = settings;
  const today = localDate(new Date(), settings.timezone);
  return { settings: shop, hours, special: special.filter((s) => s.date >= today), today, testOrders };
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function action({ request, context }: Route.ActionArgs) {
  const env = context.cloudflare.env;
  const user = await requireStaff(request, env, "settings");
  const actor = actorLabel(user);
  const db = env.DB;
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");
  const save = async (values: Partial<Settings>, what: string, message = "Saved") => {
    await db.batch([...saveSettingsStatements(db, values), activityStmt(db, actor, "Changed shop settings", what)]);
    return ok(message);
  };

  switch (intent) {
    case "shop": {
      const v = {
        shop_name: str(form, "shop_name", 60),
        legal_name: str(form, "legal_name", 80),
        tagline: str(form, "tagline", 120),
        phone: str(form, "phone", 30),
        whatsapp: str(form, "whatsapp", 30),
        email: str(form, "email", 120),
        address_line: str(form, "address_line", 160),
        city: str(form, "city", 60),
        map_query: str(form, "map_query", 160),
        kra_pin: str(form, "kra_pin", 20).toUpperCase(),
      };
      if (v.shop_name.length < 2) return fail("Enter the shop's name.", 400, "shop_name");
      if (v.email && !EMAIL_RE.test(v.email)) return fail("That email address doesn't look right.", 400, "email");
      if (v.kra_pin && !/^[A-Z]\d{9}[A-Z]$/.test(v.kra_pin)) return fail("A KRA PIN looks like P051234567X: a letter, 9 digits and a letter.", 400, "kra_pin");
      return save(v, "Shop details");
    }
    case "website":
      return save(
        { preview_mode: checked(form, "preview_mode") ? "1" : "0", announcement: str(form, "announcement", 200), seo_description: str(form, "seo_description", 300) },
        "Website",
      );
    case "hours": {
      const hours: OpeningHours[] = [];
      for (let day = 0; day < 7; day++) {
        const isClosed = !checked(form, `open-${day}`);
        const opens = str(form, `opens-${day}`, 5) || "08:00";
        const closes = str(form, `closes-${day}`, 5) || "17:00";
        if (!isClosed && (!TIME_RE.test(opens) || !TIME_RE.test(closes))) return fail(`Check the times for ${DAY_NAMES[day]}.`);
        if (!isClosed && toMinutes(closes) <= toMinutes(opens)) return fail(`On ${DAY_NAMES[day]}, closing time must be after opening time.`);
        hours.push({ day, opens, closes, isClosed });
      }
      await saveHours(db, hours);
      await db.batch([activityStmt(db, actor, "Changed opening hours")]);
      return ok("Opening hours saved");
    }
    case "special-add": {
      const date = str(form, "date", 10);
      const isClosed = form.get("kind") !== "open";
      const opens = str(form, "opens", 5);
      const closes = str(form, "closes", 5);
      const note = str(form, "note", 60);
      if (!DATE_RE.test(date)) return fail("Choose a date.", 400, "date");
      if (!isClosed && (!TIME_RE.test(opens) || !TIME_RE.test(closes) || toMinutes(closes) <= toMinutes(opens))) return fail("Enter the hours for that day: closing after opening.");
      await saveSpecialHours(db, { date, isClosed, opens: isClosed ? null : opens, closes: isClosed ? null : closes, note });
      await db.batch([activityStmt(db, actor, "Set special hours", `${date}: ${isClosed ? "closed" : `${opens} to ${closes}`}${note ? ` (${note})` : ""}`)]);
      return ok(`${longDay(date)} saved`);
    }
    case "special-delete": {
      const date = str(form, "date", 10);
      if (!DATE_RE.test(date)) return fail("Unknown date.");
      await deleteSpecialHours(db, date);
      await db.batch([activityStmt(db, actor, "Removed special hours", date)]);
      return ok("Removed. Normal hours apply that day.");
    }
    case "ordering": {
      const prep = Number(form.get("prep_minutes"));
      const slot = Number(form.get("slot_minutes"));
      const days = Number(form.get("schedule_days"));
      const last = Number(form.get("last_order_minutes"));
      if (!Number.isInteger(prep) || prep < 5 || prep > 480) return fail("Getting an order ready: between 5 and 480 minutes.", 400, "prep_minutes");
      if (![15, 20, 30, 60].includes(slot)) return fail("Choose a collection time step.", 400, "slot_minutes");
      if (!Number.isInteger(days) || days < 0 || days > 14) return fail("Days ahead: between 0 and 14.", 400, "schedule_days");
      if (!Number.isInteger(last) || last < 0 || last > 240) return fail("Last orders: between 0 and 240 minutes before closing.", 400, "last_order_minutes");
      return save(
        {
          online_enabled: checked(form, "online_enabled") ? "1" : "0",
          orders_paused: checked(form, "orders_paused") ? "1" : "0",
          pause_message: str(form, "pause_message", 200),
          prep_minutes: String(prep),
          slot_minutes: String(slot),
          schedule_days: String(days),
          last_order_minutes: String(last),
          checkout_note: str(form, "checkout_note", 300),
        },
        "Online ordering",
      );
    }
    case "receipts": {
      const vat = Number(str(form, "vat_rate", 6).replace(",", "."));
      if (!Number.isFinite(vat) || vat < 0 || vat > 30) return fail("VAT is a percentage between 0 and 30.", 400, "vat_rate");
      return save(
        {
          receipt_header: str(form, "receipt_header", 120),
          receipt_footer: str(form, "receipt_footer", 300),
          vat_rate_bps: String(Math.round(vat * 100)),
          mpesa_note: str(form, "mpesa_note", 160),
        },
        "Receipts and VAT",
      );
    }
    case "delete-tests": {
      const n = await deleteTestOrders(db, actor);
      return ok(n ? `Deleted ${n} test ${n === 1 ? "sale" : "sales"}` : "There were no test sales");
    }
  }
  return data({ ok: false as const, error: "Unknown action." }, 400);
}

export const meta: Route.MetaFunction = () => [{ title: "Shop settings | Laxmi Hari" }];

const SECTIONS = [
  ["shop", "Shop details"],
  ["website", "Website"],
  ["hours", "Opening hours"],
  ["special", "Holidays"],
  ["ordering", "Online ordering"],
  ["receipts", "Receipts and VAT"],
  ["test-orders", "Test sales"],
] as const;

export default function SettingsPage({ loaderData, actionData }: Route.ComponentProps) {
  const { settings: s, hours, special, today, testOrders } = loaderData;
  const navigation = useNavigation();
  const savingIntent = navigation.state === "submitting" ? String(navigation.formData?.get("intent") ?? "") : null;
  useActionToast(actionData);
  const fieldError = (name: string) => (actionData && !actionData.ok && "field" in actionData && actionData.field === name ? actionData.error : undefined);
  const SaveButton = ({ intent, label = "Save" }: { intent: string; label?: string }) => (
    <button type="submit" className="btn btn-primary mt-5" disabled={savingIntent === intent}>
      {savingIntent === intent ? "Saving…" : label}
    </button>
  );

  return (
    <>
      <PageHeader title="Shop settings" description="What customers see on the website and their receipts, and how online ordering works." />

      <nav aria-label="Settings sections" className="no-print scroll-row mb-6 flex gap-2">
        {SECTIONS.map(([id, label]) => (
          <a key={id} href={`#${id}`} className="chip shrink-0">
            {label}
          </a>
        ))}
      </nav>

      <div className="grid gap-6">
        <Section title="Shop details" description="On the website, receipts and the order confirmation." className="scroll-mt-20" >
          <Form method="post" id="shop" className="scroll-mt-24">
            <input type="hidden" name="intent" value="shop" />
            <div className="grid gap-4 md:grid-cols-2">
              <Field label="Shop name" htmlFor="shop_name" error={fieldError("shop_name")}>
                <Input id="shop_name" name="shop_name" defaultValue={s.shop_name} required maxLength={60} />
              </Field>
              <Field label="Registered company name" htmlFor="legal_name" hint="Printed on receipts">
                <Input id="legal_name" name="legal_name" defaultValue={s.legal_name} maxLength={80} />
              </Field>
              <Field label="Tagline" htmlFor="tagline" className="md:col-span-2">
                <Input id="tagline" name="tagline" defaultValue={s.tagline} maxLength={120} />
              </Field>
              <Field label="Phone" htmlFor="phone" hint="For calls, as customers should dial it">
                <Input id="phone" name="phone" defaultValue={s.phone} inputMode="tel" maxLength={30} />
              </Field>
              <Field label="WhatsApp" htmlFor="whatsapp" hint="Leave empty to hide the WhatsApp buttons">
                <Input id="whatsapp" name="whatsapp" defaultValue={s.whatsapp} inputMode="tel" maxLength={30} />
              </Field>
              <Field label="Email" htmlFor="email" error={fieldError("email")}>
                <Input id="email" name="email" type="email" defaultValue={s.email} maxLength={120} />
              </Field>
              <Field label="KRA PIN" htmlFor="kra_pin" hint="Printed on receipts" error={fieldError("kra_pin")}>
                <Input id="kra_pin" name="kra_pin" defaultValue={s.kra_pin} maxLength={20} className="uppercase" placeholder="P051234567X" />
              </Field>
              <Field label="Street address" htmlFor="address_line" hint="Building, road and landmark">
                <Input id="address_line" name="address_line" defaultValue={s.address_line} maxLength={160} />
              </Field>
              <Field label="Town" htmlFor="city">
                <Input id="city" name="city" defaultValue={s.city} maxLength={60} />
              </Field>
              <Field label="Map search" htmlFor="map_query" hint="What to search on Google Maps for directions. Check it finds the shop." className="md:col-span-2">
                <div className="flex gap-2">
                  <Input id="map_query" name="map_query" defaultValue={s.map_query} maxLength={160} />
                  <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(s.map_query)}`} target="_blank" rel="noreferrer" className="btn btn-outline shrink-0">
                    Test
                  </a>
                </div>
              </Field>
            </div>
            <SaveButton intent="shop" />
          </Form>
        </Section>

        <Section title="Website" className="scroll-mt-20">
          <Form method="post" id="website" className="grid gap-5 scroll-mt-24">
            <input type="hidden" name="intent" value="website" />
            <Toggle
              name="preview_mode"
              label="Sample details"
              hint="Shows a strip saying the details are samples and keeps the site out of Google. Switch off once the phone, prices and hours are real."
              defaultChecked={flag(s.preview_mode)}
            />
            <Field label="Announcement" htmlFor="announcement" hint="A red strip across the top of every page. Leave empty to hide it.">
              <Input id="announcement" name="announcement" defaultValue={s.announcement} maxLength={200} placeholder="For example: New stock of Tronic sockets now in" />
            </Field>
            <Field label="Search engine description" htmlFor="seo_description" hint="The two lines Google shows under the shop's name">
              <Textarea id="seo_description" name="seo_description" defaultValue={s.seo_description} rows={2} maxLength={300} />
            </Field>
            <div>
              <SaveButton intent="website" />
            </div>
          </Form>
        </Section>

        <Section title="Opening hours" description="Online orders can only be collected while you're open." className="scroll-mt-20">
          <Form method="post" id="hours" className="scroll-mt-24">
            <input type="hidden" name="intent" value="hours" />
            <ul className="divide-y divide-line">
              {WEEK_ORDER.map((day) => (
                <HoursRow key={day} day={day} hours={hours.find((h) => h.day === day)} />
              ))}
            </ul>
            <SaveButton intent="hours" label="Save opening hours" />
          </Form>
        </Section>

        <Section title="Holidays and special days" description="Closed for a holiday, or different hours for a day. These replace the normal hours." className="scroll-mt-20">
          <div id="special" className="scroll-mt-24">
            {special.length > 0 && (
              <ul className="mb-5 divide-y divide-line rounded-md border border-line">
                {special.map((d) => (
                  <li key={d.date} className="flex items-center justify-between gap-3 px-3 py-2.5 text-sm">
                    <span>
                      <span className="font-medium text-navy">{longDay(d.date)}</span>
                      {d.note && <span className="text-steel">, {d.note}</span>}
                    </span>
                    <span className="flex items-center gap-2">
                      <span className={cn("rounded px-1.5 py-0.5 text-xs font-medium", d.isClosed ? "bg-signal-soft text-signal-deep" : "bg-brand-soft text-brand-deep")}>
                        {d.isClosed ? "Closed" : `${d.opens} to ${d.closes}`}
                      </span>
                      <Form method="post">
                        <input type="hidden" name="intent" value="special-delete" />
                        <input type="hidden" name="date" value={d.date} />
                        <button type="submit" className="flex size-8 items-center justify-center rounded-md text-steel hover:bg-signal-soft hover:text-signal" aria-label={`Remove ${longDay(d.date)}`}>
                          <Trash2 className="size-4" aria-hidden />
                        </button>
                      </Form>
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <SpecialDayForm today={today} saving={savingIntent === "special-add"} dateError={fieldError("date")} />
          </div>
        </Section>

        <Section title="Online ordering" className="scroll-mt-20">
          <Form method="post" id="ordering" className="grid gap-5 scroll-mt-24">
            <input type="hidden" name="intent" value="ordering" />
            <Toggle name="online_enabled" label="Take orders on the website" hint="Off: the website shows prices and stock, but no basket or checkout." defaultChecked={flag(s.online_enabled)} />
            <Toggle name="orders_paused" label="Pause online orders for now" hint="For a busy day or a stock-take. The same switch is on the Online orders page." defaultChecked={flag(s.orders_paused)} />
            <Field label="Message while paused" htmlFor="pause_message">
              <Input id="pause_message" name="pause_message" defaultValue={s.pause_message} maxLength={200} />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <Field label="Time to get an order ready" htmlFor="prep_minutes" hint="Minutes. The earliest collection time." error={fieldError("prep_minutes")}>
                <Input id="prep_minutes" name="prep_minutes" type="number" min={5} max={480} defaultValue={num(s.prep_minutes, 30)} required />
              </Field>
              <Field label="Collection times every" htmlFor="slot_minutes" error={fieldError("slot_minutes")}>
                <select id="slot_minutes" name="slot_minutes" defaultValue={String(num(s.slot_minutes, 30))} className="h-9 rounded-md border border-line bg-white px-3 text-sm">
                  {[15, 20, 30, 60].map((m) => (
                    <option key={m} value={m}>
                      {m === 60 ? "Hour" : `${m} minutes`}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Book collection up to" htmlFor="schedule_days" hint="Days ahead. 0 means today only." error={fieldError("schedule_days")}>
                <Input id="schedule_days" name="schedule_days" type="number" min={0} max={14} defaultValue={num(s.schedule_days, 3)} required />
              </Field>
              <Field label="Last orders" htmlFor="last_order_minutes" hint="Minutes before closing" error={fieldError("last_order_minutes")}>
                <Input id="last_order_minutes" name="last_order_minutes" type="number" min={0} max={240} defaultValue={num(s.last_order_minutes, 30)} required />
              </Field>
            </div>
            <Field label="Note at checkout" htmlFor="checkout_note" hint="Shown above the Place order button">
              <Textarea id="checkout_note" name="checkout_note" defaultValue={s.checkout_note} rows={2} maxLength={300} />
            </Field>
            <div>
              <SaveButton intent="ordering" />
            </div>
          </Form>
        </Section>

        <Section title="Receipts and VAT" className="scroll-mt-20">
          <Form method="post" id="receipts" className="grid gap-4 scroll-mt-24 md:grid-cols-2">
            <input type="hidden" name="intent" value="receipts" />
            <Field label="Line under the name" htmlFor="receipt_header">
              <Input id="receipt_header" name="receipt_header" defaultValue={s.receipt_header} maxLength={120} />
            </Field>
            <Field label="VAT rate" htmlFor="vat_rate" hint={`Prices include VAT. Now ${ratePercent(num(s.vat_rate_bps, 1600))}.`} error={fieldError("vat_rate")}>
              <div className="flex items-center gap-2">
                <Input id="vat_rate" name="vat_rate" defaultValue={num(s.vat_rate_bps, 1600) / 100} inputMode="decimal" className="w-24" required />
                <span className="text-sm text-steel">%</span>
              </div>
            </Field>
            <Field label="At the bottom" htmlFor="receipt_footer" hint="Returns policy and thanks" className="md:col-span-2">
              <Textarea id="receipt_footer" name="receipt_footer" defaultValue={s.receipt_footer} rows={2} maxLength={300} />
            </Field>
            <Field label="M-Pesa instructions" htmlFor="mpesa_note" hint="Shown at the till when a customer pays by M-Pesa" className="md:col-span-2">
              <Input id="mpesa_note" name="mpesa_note" defaultValue={s.mpesa_note} maxLength={160} placeholder="For example: Buy Goods till 123456, Laxmi Hari Limited" />
            </Field>
            <div className="md:col-span-2">
              <SaveButton intent="receipts" />
            </div>
          </Form>
        </Section>

        <Section title="Test sales" className="scroll-mt-20">
          <div id="test-orders" className="flex flex-wrap items-center justify-between gap-3 scroll-mt-24">
            <p className="max-w-prose text-sm text-steel">
              {testOrders
                ? `There ${testOrders === 1 ? "is 1 test sale" : `are ${testOrders} test sales`} (demo data, or orders with “Test” as the customer's name). Delete them before you go live so they don't count in the figures.`
                : "No test sales. Orders with “Test” as the customer's name are marked as tests, so you can try the website without changing the figures."}
            </p>
            {testOrders > 0 && (
              <Form method="post" onSubmit={(e) => !confirm(`Delete ${testOrders} test sales? This can't be undone.`) && e.preventDefault()}>
                <input type="hidden" name="intent" value="delete-tests" />
                <button type="submit" className="btn btn-outline text-signal-deep" disabled={savingIntent === "delete-tests"}>
                  <Trash2 className="size-4" aria-hidden />
                  Delete test sales
                </button>
              </Form>
            )}
          </div>
        </Section>
      </div>
    </>
  );
}

function HoursRow({ day, hours }: { day: number; hours?: OpeningHours }) {
  const [open, setOpen] = useState(hours ? !hours.isClosed : day !== 0);
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 py-2.5">
      <label className="flex w-36 items-center gap-2 text-sm font-medium text-navy">
        <input type="checkbox" name={`open-${day}`} checked={open} onChange={(e) => setOpen(e.target.checked)} className="size-4 accent-[var(--color-brand)]" />
        {DAY_NAMES[day]}
      </label>
      {open ? (
        <span className="flex items-center gap-2 text-sm text-steel">
          <Input type="time" name={`opens-${day}`} defaultValue={hours?.opens ?? "08:00"} aria-label={`${DAY_NAMES[day]} opens`} className="w-32" required />
          to
          <Input type="time" name={`closes-${day}`} defaultValue={hours?.closes ?? "17:00"} aria-label={`${DAY_NAMES[day]} closes`} className="w-32" required />
        </span>
      ) : (
        <span className="text-sm text-steel">
          Closed
          <input type="hidden" name={`opens-${day}`} value={hours?.opens ?? "08:00"} />
          <input type="hidden" name={`closes-${day}`} value={hours?.closes ?? "17:00"} />
        </span>
      )}
    </li>
  );
}

function SpecialDayForm({ today, saving, dateError }: { today: string; saving: boolean; dateError?: string }) {
  const [kind, setKind] = useState<"closed" | "open">("closed");
  return (
    <Form method="post" className="grid gap-4 rounded-md bg-paper p-4 sm:grid-cols-2 lg:grid-cols-4">
      <input type="hidden" name="intent" value="special-add" />
      <Field label="Date" htmlFor="special-date" error={dateError}>
        <Input id="special-date" name="date" type="date" min={today} max={addDays(today, 400)} required />
      </Field>
      <Field label="That day" htmlFor="special-kind">
        <select id="special-kind" name="kind" value={kind} onChange={(e) => setKind(e.target.value as "closed" | "open")} className="h-9 rounded-md border border-line bg-white px-3 text-sm">
          <option value="closed">Closed all day</option>
          <option value="open">Open, different hours</option>
        </select>
      </Field>
      {kind === "open" ? (
        <Field label="Hours" htmlFor="special-opens">
          <span className="flex items-center gap-2 text-sm text-steel">
            <Input id="special-opens" name="opens" type="time" defaultValue="09:00" required className="w-28" />
            to
            <Input name="closes" type="time" defaultValue="13:00" required aria-label="Closes" className="w-28" />
          </span>
        </Field>
      ) : (
        <div className="hidden lg:block" />
      )}
      <Field label="Reason" htmlFor="special-note" hint="Shown to customers">
        <Input id="special-note" name="note" maxLength={60} placeholder="For example: Madaraka Day" />
      </Field>
      <div className="sm:col-span-2 lg:col-span-4">
        <button type="submit" className="btn btn-primary" disabled={saving}>
          Add this day
        </button>
      </div>
    </Form>
  );
}
