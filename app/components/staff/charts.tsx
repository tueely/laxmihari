// Charts for the dashboard and reports. One series each, in --color-chart
// (checked for lightness, chroma and contrast on white), so no legend is
// needed: the heading says what's plotted. Each has a hover/focus readout and
// a table view, so no number depends on hovering.

import { useId, useState } from "react";
import { ksh, shillings } from "~/lib/money";
import { cn } from "~/lib/utils";

export type DayBar = { date: string; label: string; cents: number; count: number; posCents: number; onlineCents: number };

/** 0, 25K, 50K… : clean steps that cover the largest value. */
function ticksFor(maxCents: number) {
  const max = Math.max(1, maxCents / 100);
  const raw = max / 4;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= raw) ?? raw;
  const top = Math.ceil(max / step) * step;
  const ticks: number[] = [];
  for (let v = 0; v <= top + step / 2; v += step) ticks.push(v);
  return { ticks, top };
}

function tickLabel(v: number, compact: boolean) {
  if (!compact) return v.toLocaleString("en-KE");
  if (v >= 1_000_000) return `${+(v / 1_000_000).toFixed(1)}M`;
  return `${+(v / 1000).toFixed(1)}K`;
}

/** Takings per day, as columns. The best day carries its value; the rest are in the tooltip and table. */
export function DailyColumns({ days, title }: { days: DayBar[]; title: string }) {
  const [active, setActive] = useState<number | null>(null);
  const tableId = useId();
  const max = Math.max(0, ...days.map((d) => d.cents));
  const { ticks, top } = ticksFor(max);
  const compact = top >= 10_000;
  const best = max > 0 ? days.findIndex((d) => d.cents === max) : -1;
  // Fewer date labels when the days get narrow.
  const every = days.length <= 8 ? 1 : days.length <= 16 ? 2 : 7;
  const shown = active != null ? days[active] : null;

  return (
    <figure>
      <figcaption className="sr-only">{title}</figcaption>
      <div className="relative h-56 select-none">
        {/* Grid and axis labels */}
        {ticks.map((t) => (
          <div key={t} className="absolute inset-x-0 flex items-center" style={{ bottom: `${(t / top) * 100}%` }} aria-hidden>
            <span className="spec w-12 -translate-y-1/2 pr-2 text-right text-[0.7rem] text-steel">{tickLabel(t, compact)}</span>
            <span className="h-px flex-1 -translate-y-1/2 bg-chart-grid" />
          </div>
        ))}
        <div className="absolute inset-y-0 right-0 left-12 flex items-end" onPointerLeave={() => setActive(null)}>
          {days.map((d, i) => {
            const h = top > 0 ? (d.cents / 100 / top) * 100 : 0;
            return (
              <button
                key={d.date}
                type="button"
                className="group relative flex h-full min-w-0 flex-1 cursor-default items-end justify-center px-[1px] outline-none"
                onPointerEnter={() => setActive(i)}
                onFocus={() => setActive(i)}
                onBlur={() => setActive(null)}
                aria-label={`${d.label}: ${ksh(d.cents)} from ${d.count} ${d.count === 1 ? "sale" : "sales"}`}
              >
                {d.cents > 0 && (
                  <span
                    className={cn(
                      "relative w-full max-w-6 rounded-t-[4px] bg-chart transition-opacity",
                      active != null && active !== i && "opacity-55",
                      "group-focus-visible:outline-2 group-focus-visible:outline-offset-2 group-focus-visible:outline-brand",
                    )}
                    style={{ height: `${h}%` }}
                  >
                    {i === best && active == null && (
                      <span className="spec absolute bottom-full left-1/2 mb-1 -translate-x-1/2 text-[0.7rem] font-semibold whitespace-nowrap text-navy">{tickLabel(d.cents / 100, true)}</span>
                    )}
                  </span>
                )}
              </button>
            );
          })}
          {shown && active != null && (
            <div
              className="pointer-events-none absolute top-0 z-10 w-48 rounded-md border border-line bg-white px-3 py-2 text-xs shadow-lg"
              style={{ left: `${((active + 0.5) / days.length) * 100}%`, transform: `translateX(${active > days.length / 2 ? "calc(-100% - 10px)" : "10px"})` }}
              role="status"
            >
              <p className="price text-base text-navy">{ksh(shown.cents)}</p>
              <p className="text-steel">{shown.label}</p>
              <p className="mt-1 flex justify-between text-navy">
                <span>Till</span>
                <span className="tabular-nums">{ksh(shown.posCents)}</span>
              </p>
              <p className="flex justify-between text-navy">
                <span>Online</span>
                <span className="tabular-nums">{ksh(shown.onlineCents)}</span>
              </p>
              <p className="mt-1 text-steel">
                {shown.count} {shown.count === 1 ? "sale" : "sales"}
              </p>
            </div>
          )}
        </div>
      </div>
      <div className="mt-1.5 ml-12 flex" aria-hidden>
        {days.map((d, i) => (
          <span key={d.date} className="spec min-w-0 flex-1 truncate text-center text-[0.7rem] text-steel">
            {/* Counted back from the latest day, so it's always labelled and the spacing stays even. */}
            {(days.length - 1 - i) % every === 0 ? d.label.replace(/^\w+ /, "") : ""}
          </span>
        ))}
      </div>
      <details className="mt-3 text-sm">
        <summary className="cursor-pointer text-steel hover:text-navy" aria-controls={tableId}>
          Show as a table
        </summary>
        <table id={tableId} className="mt-2 w-full text-sm">
          <thead className="text-left text-xs text-steel">
            <tr>
              <th className="py-1 font-medium">Day</th>
              <th className="py-1 text-right font-medium">Sales</th>
              <th className="py-1 text-right font-medium">Till</th>
              <th className="py-1 text-right font-medium">Online</th>
              <th className="py-1 text-right font-medium">Total</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {days.map((d) => (
              <tr key={d.date}>
                <td className="py-1 text-navy">{d.label}</td>
                <td className="py-1 text-right tabular-nums">{d.count}</td>
                <td className="py-1 text-right tabular-nums">{shillings(d.posCents)}</td>
                <td className="py-1 text-right tabular-nums">{shillings(d.onlineCents)}</td>
                <td className="py-1 text-right font-semibold tabular-nums text-navy">{shillings(d.cents)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}

/** Ranked horizontal bars: name, bar, one value at the tip. */
export function BarList({ rows, empty = "Nothing in this period." }: { rows: { key: string; label: string; value: number; display: string; note?: string }[]; empty?: string }) {
  const max = Math.max(0, ...rows.map((r) => r.value));
  const total = rows.reduce((s, r) => s + Math.max(0, r.value), 0);
  if (!rows.length || max <= 0) return <p className="text-sm text-steel">{empty}</p>;
  return (
    <ul className="space-y-2.5">
      {rows.map((r) => (
        <li key={r.key} className="group grid grid-cols-[minmax(0,9.5rem)_1fr] items-center gap-3 sm:grid-cols-[minmax(0,12rem)_1fr]" title={total > 0 ? `${r.label}: ${r.display}, ${Math.round((r.value / total) * 100)}% of the total` : undefined}>
          <span className="min-w-0">
            <span className="block truncate text-sm text-navy">{r.label}</span>
            {r.note && <span className="spec block truncate text-xs text-steel">{r.note}</span>}
          </span>
          <span className="flex min-w-0 items-center gap-2">
            <span className="h-3.5 rounded-r-[4px] bg-chart transition-opacity group-hover:opacity-80" style={{ width: `${Math.max(1, (Math.max(0, r.value) / max) * 85)}%` }} />
            <span className="spec shrink-0 text-sm font-semibold text-navy tabular-nums">{r.display}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}
