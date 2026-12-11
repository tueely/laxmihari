import { cn } from "~/lib/utils";

/** The LHL mark: block letters on LHL red. Drawn, so it never waits for the font. */
export function LogoMark({ className, title }: { className?: string; title?: string }) {
  return (
    <svg viewBox="0 0 48 48" className={cn("shrink-0", className)} role={title ? "img" : undefined} aria-hidden={title ? undefined : true} aria-label={title}>
      <rect width="48" height="48" rx="7" fill="#d7262e" />
      <g fill="#fff">
        <rect x="6" y="13" width="4.5" height="22" />
        <rect x="6" y="30.5" width="10" height="4.5" />
        <rect x="18.5" y="13" width="4.5" height="22" />
        <rect x="25.5" y="13" width="4.5" height="22" />
        <rect x="18.5" y="21.75" width="11.5" height="4.5" />
        <rect x="32" y="13" width="4.5" height="22" />
        <rect x="32" y="30.5" width="10" height="4.5" />
      </g>
    </svg>
  );
}

/** Mark and name, for headers. `tone` is the background it sits on. */
export function Wordmark({ tone = "light", sub, className }: { tone?: "light" | "dark"; sub?: string | null; className?: string }) {
  return (
    <span className={cn("flex items-center gap-2.5", className)}>
      <LogoMark className="size-9 sm:size-10" />
      <span className="leading-none">
        <span className={cn("stamp-sm block text-[1.05rem] sm:text-lg", tone === "dark" ? "text-white" : "text-navy")}>Laxmi Hari</span>
        {sub !== null && (
          <span className={cn("spec mt-1 block text-[0.72rem] sm:text-xs", tone === "dark" ? "text-white/70" : "text-steel")}>{sub ?? "Electrical and hardware, Mombasa"}</span>
        )}
      </span>
    </span>
  );
}
