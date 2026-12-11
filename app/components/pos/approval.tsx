// "A manager's PIN is needed": a cashier without the permission hands the
// till to someone who has it, who types their PIN here. The server checks it.

import { Delete, Loader2, ShieldCheck } from "lucide-react";
import { useEffect, useState } from "react";
import { cn } from "~/lib/utils";

export function ApprovalPad({
  title,
  detail,
  error,
  busy,
  onPin,
  onCancel,
}: {
  title: string;
  detail?: string;
  error?: string | null;
  busy?: boolean;
  onPin: (pin: string) => void;
  onCancel: () => void;
}) {
  const [digits, setDigits] = useState("");
  const [shake, setShake] = useState(0);

  useEffect(() => {
    if (digits.length === 4) {
      onPin(digits);
      setDigits("");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [digits]);

  useEffect(() => {
    if (error) setShake((n) => n + 1);
  }, [error]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (busy) return;
      if (/^\d$/.test(e.key)) {
        e.preventDefault();
        setDigits((d) => (d.length < 4 ? d + e.key : d));
      } else if (e.key === "Backspace") {
        e.preventDefault();
        setDigits((d) => d.slice(0, -1));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy]);

  const key = "pin-key flex h-14 items-center justify-center rounded-xl bg-white text-xl font-semibold text-navy ring-1 ring-line hover:bg-brand-soft disabled:opacity-50";

  return (
    <div className="mx-auto w-full max-w-[18rem] text-center">
      <ShieldCheck className="mx-auto size-8 text-brand" aria-hidden />
      <h3 className="stamp-sm mt-2 text-lg text-navy">{title}</h3>
      {detail && <p className="mt-1 text-sm text-steel">{detail}</p>}
      <div key={shake} className={cn("mt-4 flex justify-center gap-3", shake > 0 && "animate-shake")} aria-label={`${digits.length} of 4 digits entered`} role="status">
        {[0, 1, 2, 3].map((i) => (
          <span key={i} className={cn("size-3.5 rounded-full border-2", i < digits.length ? "border-brand bg-brand" : "border-steel/50")} />
        ))}
      </div>
      <p aria-live="assertive" className="mt-2 min-h-10 text-sm text-signal">
        {busy ? (
          <span className="inline-flex items-center gap-2 text-steel">
            <Loader2 className="size-4 animate-spin" aria-hidden />
            Checking
          </span>
        ) : (
          error
        )}
      </p>
      <div className="grid grid-cols-3 gap-2">
        {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => (
          <button key={d} type="button" className={key} disabled={busy} onClick={() => setDigits((cur) => (cur.length < 4 ? cur + d : cur))}>
            {d}
          </button>
        ))}
        <button type="button" className="pin-key h-14 rounded-xl text-sm text-steel hover:bg-brand-soft" onClick={onCancel}>
          Cancel
        </button>
        <button type="button" className={key} disabled={busy} onClick={() => setDigits((cur) => (cur.length < 4 ? `${cur}0` : cur))}>
          0
        </button>
        <button type="button" className="pin-key flex h-14 items-center justify-center rounded-xl text-navy hover:bg-brand-soft" onClick={() => setDigits((d) => d.slice(0, -1))} aria-label="Delete the last digit">
          <Delete className="size-5" aria-hidden />
        </button>
      </div>
    </div>
  );
}
