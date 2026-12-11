// Activity: who changed what, newest first. Price changes, refunds,
// cancellations, stock adjustments, team and settings changes all land here.

import { Link } from "react-router";
import { EmptyState, PageHeader } from "~/components/staff/common";
import { requireStaff } from "~/lib/auth.server";
import { getActivity, getSettings } from "~/lib/db.server";
import { localDate, longDay, zonedParts } from "~/lib/time";
import type { Route } from "./+types/activity";

const PAGE = 80;

export async function loader({ request, context }: Route.LoaderArgs) {
  const env = context.cloudflare.env;
  await requireStaff(request, env, "team");
  const before = Number(new URL(request.url).searchParams.get("before")) || undefined;
  const [entries, settings] = await Promise.all([getActivity(env.DB, PAGE + 1, before), getSettings(env.DB)]);
  const tz = settings.timezone;
  const shown = entries.slice(0, PAGE);
  // Grouped by the shop's local day, with the time worked out here so it reads the same everywhere.
  const days: { date: string; label: string; entries: (Omit<(typeof shown)[number], "createdAt"> & { time: string })[] }[] = [];
  for (const e of shown) {
    const t = new Date(e.createdAt);
    const date = localDate(t, tz);
    const p = zonedParts(t, tz);
    let day = days[days.length - 1];
    if (!day || day.date !== date) {
      day = { date, label: longDay(date), entries: [] };
      days.push(day);
    }
    day.entries.push({ id: e.id, actor: e.actor, action: e.action, detail: e.detail, time: `${String(p.hour).padStart(2, "0")}:${String(p.minute).padStart(2, "0")}` });
  }
  return { days, older: entries.length > PAGE ? shown[shown.length - 1].id : null, paged: Boolean(before) };
}

export const meta: Route.MetaFunction = () => [{ title: "Activity | Laxmi Hari" }];

export default function Activity({ loaderData }: Route.ComponentProps) {
  const { days, older, paged } = loaderData;
  return (
    <>
      <PageHeader title="Activity" description="Who changed what: prices, stock, refunds, cancelled orders, the team and settings. Sales themselves are under Sales and receipts." />
      {days.length === 0 ? (
        <EmptyState title="Nothing yet">Changes made in the dashboard and at the till appear here.</EmptyState>
      ) : (
        <div className="grid gap-6">
          {days.map((d) => (
            <section key={d.date} aria-labelledby={`day-${d.date}`}>
              <h2 id={`day-${d.date}`} className="mb-2 text-sm font-semibold text-steel">
                {d.label}
              </h2>
              <ol className="divide-y divide-line rounded-lg border border-line bg-white">
                {d.entries.map((e) => (
                  <li key={e.id} className="grid grid-cols-[3.25rem_1fr] gap-x-3 px-4 py-2.5 text-sm sm:grid-cols-[3.25rem_14rem_1fr]">
                    <span className="spec text-steel">{e.time}</span>
                    <span className="truncate font-medium text-navy">{e.actor}</span>
                    <span className="col-start-2 text-navy sm:col-start-3">
                      {e.action}
                      {e.detail && <span className="block text-steel">{e.detail}</span>}
                    </span>
                  </li>
                ))}
              </ol>
            </section>
          ))}
        </div>
      )}
      <div className="mt-6 flex gap-2">
        {paged && (
          <Link to="/dashboard/activity" className="btn btn-outline">
            Back to the newest
          </Link>
        )}
        {older && (
          <Link to={`?before=${older}`} className="btn btn-outline">
            Show older
          </Link>
        )}
      </div>
    </>
  );
}
