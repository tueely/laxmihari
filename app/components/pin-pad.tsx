// The staff PIN pad: in the site header's Staff button, on /login, and on the
// till when it's locked. Four digits sign in at once; a wrong PIN shakes and
// clears. Works with a keyboard too (digits, Backspace).

import { Delete, Loader2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useFetcher } from "react-router";
import { cn } from "~/lib/utils";

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9"];

export function PinPad({
  next,
  tone = "light",
  autoFocus = true,
  className,
}: {
  /** Where to go after signing in. Empty: the person's own home (dashboard or till). */
  next?: string;
  tone?: "light" | "dark";
  autoFocus?: boolean;
  className?: string;
}) {
  const fetcher = useFetcher<{ ok: false; error: string }>();
  const [digits, setDigits] = useState("");
  const [shake, setShake] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const busy = fetcher.state !== "idle";
  const padRef = useRef<HTMLDivElement>(null);

  const press = useCallback(
    (d: string) => {
      if (busy) return;
      setError(null);
      setDigits((cur) => (cur.length >= 4 ? cur : cur + d));
    },
    [busy],
  );
  const back = useCallback(() => {
    if (!busy) setDigits((cur) => cur.slice(0, -1));
  }, [busy]);

  // Four digits: send them.
  useEffect(() => {
    if (digits.length === 4 && fetcher.state === "idle") {
      fetcher.submit({ pin: digits, next: next ?? "" }, { method: "post", action: "/login" });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [digits]);

  // A wrong PIN: shake, say why, start again.
  useEffect(() => {
    if (fetcher.state === "idle" && fetcher.data && fetcher.data.ok === false) {
      setError(fetcher.data.error);
      setDigits("");
      setShake((n) => n + 1);
    }
  }, [fetcher.state, fetcher.data]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA") && !padRef.current?.contains(target)) return;
      if (/^\d$/.test(e.key)) {
        e.preventDefault();
        press(e.key);
      } else if (e.key === "Backspace") {
        e.preventDefault();
        back();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [press, back]);

  useEffect(() => {
    if (autoFocus) padRef.current?.focus();
  }, [autoFocus]);

  const dark = tone === "dark";
  const key = cn(
    "pin-key flex h-16 items-center justify-center rounded-xl text-2xl font-semibold tabular-nums select-none sm:h-[4.5rem]",
    dark ? "bg-white/10 text-white hover:bg-white/20 active:bg-white/25" : "bg-white text-navy shadow-[0_1px_0_var(--color-line)] ring-1 ring-line hover:bg-brand-soft active:bg-brand-soft",
  );

  return (
    <div ref={padRef} tabIndex={-1} className={cn("mx-auto w-full max-w-[19rem] outline-none", className)}>
      <div key={shake} className={cn("flex justify-center gap-4 py-2", shake > 0 && "animate-shake")} role="status" aria-label={`${digits.length} of 4 digits entered`}>
        {[0, 1, 2, 3].map((i) => (
          <span
            key={i}
            className={cn(
              "size-4 rounded-full border-2 transition-colors",
              i < digits.length ? (dark ? "border-white bg-white" : "border-brand bg-brand") : dark ? "border-white/50" : "border-steel/50",
            )}
          />
        ))}
      </div>
      <p aria-live="assertive" className={cn("min-h-10 px-2 pt-2 text-center text-sm leading-snug", dark ? "text-[#ffb4b4]" : "text-signal")}>
        {busy ? (
          <span className={cn("inline-flex items-center gap-2", dark ? "text-white/80" : "text-steel")}>
            <Loader2 className="size-4 animate-spin" aria-hidden />
            Checking
          </span>
        ) : (
          error
        )}
      </p>
      <div className="mt-2 grid grid-cols-3 gap-3">
        {KEYS.map((k) => (
          <button key={k} type="button" className={key} onClick={() => press(k)} aria-label={k} disabled={busy}>
            {k}
          </button>
        ))}
        <button
          type="button"
          className={cn("pin-key flex h-16 items-center justify-center rounded-xl text-sm font-medium sm:h-[4.5rem]", dark ? "text-white/80 hover:bg-white/10" : "text-steel hover:bg-brand-soft")}
          onClick={() => {
            setDigits("");
            setError(null);
          }}
          disabled={busy || digits.length === 0}
        >
          Clear
        </button>
        <button type="button" className={key} onClick={() => press("0")} aria-label="0" disabled={busy}>
          0
        </button>
        <button
          type="button"
          className={cn("pin-key flex h-16 items-center justify-center rounded-xl sm:h-[4.5rem]", dark ? "text-white hover:bg-white/10" : "text-navy hover:bg-brand-soft")}
          onClick={back}
          aria-label="Delete the last digit"
          disabled={busy || digits.length === 0}
        >
          <Delete className="size-6" aria-hidden />
        </button>
      </div>
    </div>
  );
}
