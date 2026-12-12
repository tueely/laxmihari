// Pieces shared by dashboard pages: headings, fields, stat tiles, switches,
// the photo picker and the date-range bar.

import { ImageIcon, Loader2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Form, Link, useSearchParams } from "react-router";
import { toast } from "sonner";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import { Switch } from "~/components/ui/switch";
import { RANGES } from "~/lib/ordering";
import { cn } from "~/lib/utils";

export function PageHeader({ title, description, children }: { title: string; description?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4 sm:mb-8">
      <div className="min-w-0">
        <h1 className="stamp-sm text-2xl text-navy sm:text-3xl">{title}</h1>
        {description && <p className="mt-1.5 max-w-2xl text-sm text-steel">{description}</p>}
      </div>
      {children && <div className="no-print flex flex-wrap gap-2">{children}</div>}
    </div>
  );
}

export function Section({ title, description, actions, children, className }: { title: string; description?: React.ReactNode; actions?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn("rounded-lg border border-line bg-white", className)}>
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line px-4 py-3 sm:px-5">
        <div>
          <h2 className="font-semibold text-navy">{title}</h2>
          {description && <p className="mt-0.5 text-sm text-steel">{description}</p>}
        </div>
        {actions}
      </div>
      <div className="p-4 sm:p-5">{children}</div>
    </section>
  );
}

export function Field({
  label,
  htmlFor,
  hint,
  error,
  className,
  children,
}: {
  label: string;
  htmlFor: string;
  hint?: React.ReactNode;
  error?: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={cn("grid content-start gap-1.5", className)}>
      <Label htmlFor={htmlFor} className="text-navy">
        {label}
      </Label>
      {children}
      {hint && !error && <p className="text-xs text-steel">{hint}</p>}
      {error && (
        <p role="alert" className="text-xs font-medium text-signal-deep">
          {error}
        </p>
      )}
    </div>
  );
}

/** Shows a toast for whatever a route action returned. */
export function useActionToast(result: { ok: boolean; message?: string; error?: string } | undefined) {
  useEffect(() => {
    if (!result) return;
    if (result.ok && result.message) toast.success(result.message);
    if (!result.ok && result.error) toast.error(result.error);
  }, [result]);
}

/** A figure with a label: today's takings, orders waiting, stock value. */
export function StatCard({
  label,
  value,
  sub,
  tone,
  to,
  className,
}: {
  label: string;
  value: React.ReactNode;
  sub?: React.ReactNode;
  tone?: "good" | "bad" | "warn";
  to?: string;
  className?: string;
}) {
  const body = (
    <>
      <p className="text-sm text-steel">{label}</p>
      <p className="price mt-2 break-words text-[clamp(1.3rem,5.4vw,1.75rem)] leading-tight text-navy">{value}</p>
      {sub && <p className={cn("mt-2 text-xs", tone === "good" ? "text-go" : tone === "bad" ? "text-signal-deep" : tone === "warn" ? "text-warn" : "text-steel")}>{sub}</p>}
    </>
  );
  const cls = cn("block min-w-0 rounded-lg border border-line bg-white p-4", to && "hover:border-brand", className);
  return to ? (
    <Link to={to} className={cls}>
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  );
}

export function EmptyState({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-dashed border-line bg-white px-6 py-10 text-center">
      <p className="font-semibold text-navy">{title}</p>
      {children && <div className="mx-auto mt-1.5 max-w-md text-sm text-steel">{children}</div>}
    </div>
  );
}

/** A labelled on/off switch that posts "on" when checked. */
export function Toggle({ name, label, hint, defaultChecked, disabled }: { name: string; label: string; hint?: React.ReactNode; defaultChecked: boolean; disabled?: boolean }) {
  return (
    <label htmlFor={name} className={cn("flex items-start justify-between gap-4", disabled && "opacity-60")}>
      <span>
        <span className="block text-sm font-medium text-navy">{label}</span>
        {hint && <span className="block text-xs text-steel">{hint}</span>}
      </span>
      <Switch id={name} name={name} defaultChecked={defaultChecked} disabled={disabled} />
    </label>
  );
}

/** Today, last 7 days, this month… and custom dates. Keeps other query parameters. */
export function RangeBar({ value, from, to, keep = [] }: { value: string; from: string; to: string; keep?: string[] }) {
  const [params] = useSearchParams();
  const [custom, setCustom] = useState(value === "custom");
  const hidden = keep.filter((k) => params.get(k)).map((k) => <input key={k} type="hidden" name={k} value={params.get(k) ?? ""} />);
  return (
    <div className="no-print flex flex-wrap items-center gap-2">
      <div className="scroll-row">
        {RANGES.filter((r) => r.value !== "custom").map((r) => {
          const next = new URLSearchParams(params);
          next.set("range", r.value);
          next.delete("from");
          next.delete("to");
          return (
            <Link key={r.value} to={`?${next}`} className="chip" aria-current={value === r.value ? "page" : undefined} preventScrollReset>
              {r.label}
            </Link>
          );
        })}
        <button type="button" className="chip" aria-pressed={custom || value === "custom"} onClick={() => setCustom((c) => !c)}>
          Pick dates
        </button>
      </div>
      {(custom || value === "custom") && (
        <Form method="get" className="flex flex-wrap items-center gap-2" preventScrollReset>
          {hidden}
          <input type="hidden" name="range" value="custom" />
          <input type="date" name="from" defaultValue={from} aria-label="From" className="h-9 rounded-md border border-line bg-white px-2 text-sm" />
          <span className="text-sm text-steel">to</span>
          <input type="date" name="to" defaultValue={to} aria-label="To" className="h-9 rounded-md border border-line bg-white px-2 text-sm" />
          <button type="submit" className="btn btn-primary h-9 min-h-9 px-3 text-sm">
            Show
          </button>
        </Form>
      )}
    </div>
  );
}

/** Shrinks a photo in the browser (longest side 1600px, WebP) before it is uploaded. */
async function shrink(file: File): Promise<File> {
  if (!file.type.startsWith("image/") || file.type === "image/gif") return file;
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", 0.82));
  if (!blob) return file;
  return new File([blob], file.name.replace(/\.\w+$/, "") + ".webp", { type: "image/webp" });
}

/** Photo picker. Posts imageUrl, and imageFile (the form needs encType="multipart/form-data"). */
export function ImageField({ defaultUrl, allowRemove = true, idPrefix = "" }: { defaultUrl: string | null; allowRemove?: boolean; idPrefix?: string }) {
  const [url, setUrl] = useState(defaultUrl ?? "");
  const [preview, setPreview] = useState<string | null>(defaultUrl);
  const [remove, setRemove] = useState(false);
  const [working, setWorking] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  return (
    <div className="grid gap-4 sm:grid-cols-[120px_1fr]">
      <div className="flex size-[120px] items-center justify-center overflow-hidden rounded-lg border border-line bg-paper">
        {working ? (
          <Loader2 className="size-6 animate-spin text-steel" />
        ) : preview && !remove ? (
          <img src={preview} alt="" className="size-full object-contain" />
        ) : (
          <ImageIcon className="size-8 text-steel" aria-hidden />
        )}
      </div>
      <div className="grid content-start gap-3">
        <Field label="Upload a photo" htmlFor={`${idPrefix}imageFile`} hint="JPG, PNG or WebP. Large photos are shrunk automatically.">
          <Input
            ref={fileRef}
            id={`${idPrefix}imageFile`}
            name="imageFile"
            type="file"
            accept="image/jpeg,image/png,image/webp,image/heic"
            onChange={async (e) => {
              const input = e.currentTarget;
              const file = input.files?.[0];
              if (!file) return;
              setWorking(true);
              try {
                const small = await shrink(file);
                const dt = new DataTransfer();
                dt.items.add(small);
                input.files = dt.files;
                setPreview(URL.createObjectURL(small));
                setRemove(false);
              } catch {
                toast.error("That photo couldn't be read. Try a JPG or PNG.");
                input.value = "";
              } finally {
                setWorking(false);
              }
            }}
          />
        </Field>
        <Field label="Or use an image link" htmlFor={`${idPrefix}imageUrl`} hint="A link starting with https://, or a path like /images/aisles/cables.webp. Leave empty for no photo.">
          <Input
            id={`${idPrefix}imageUrl`}
            name="imageUrl"
            value={url}
            onChange={(e) => {
              setUrl(e.target.value);
              setPreview(e.target.value || null);
              if (fileRef.current) fileRef.current.value = "";
            }}
            placeholder="https://"
          />
        </Field>
        {allowRemove && defaultUrl && (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="removeImage" checked={remove} onChange={(e) => setRemove(e.target.checked)} className="size-4 accent-[var(--color-brand)]" />
            Remove the photo
          </label>
        )}
      </div>
    </div>
  );
}
