import { useEffect, useRef, useState } from "react";
import { data, Link, Outlet, useFetcher, useOutletContext } from "react-router";
import { toast } from "sonner";
import { DashboardShell } from "~/components/staff/shell";
import { requireStaff, takeToast } from "~/lib/auth.server";
import { getSettings } from "~/lib/db.server";
import { countOpenOnline } from "~/lib/orders.server";
import { can, ROLE_INFO } from "~/lib/roles";
import type { Route } from "./+types/layout";

export async function loader({ request, context }: Route.LoaderArgs) {
  const env = context.cloudflare.env;
  const user = await requireStaff(request, env);
  const db = env.DB;
  const [open, low, settings, flash] = await Promise.all([
    countOpenOnline(db),
    db.prepare("SELECT COUNT(*) AS n FROM products WHERE is_active = 1 AND stock IS NOT NULL AND stock <= low_stock_at").first<{ n: number }>(),
    getSettings(db),
    takeToast(request, env),
  ]);
  return data(
    {
      user: { id: user.id, name: user.name, role: user.role, roleLabel: ROLE_INFO[user.role].label, permissions: user.permissions },
      counts: { newOrders: open.new, openOrders: open.total, lowStock: can(user, "stock") ? (low?.n ?? 0) : 0 },
      paused: settings.orders_paused === "1",
      onlineEnabled: settings.online_enabled === "1",
      preview: settings.preview_mode === "1",
      toast: flash.toast,
    },
    { headers: flash.headers },
  );
}

export const meta: Route.MetaFunction = () => [{ title: "Dashboard | Laxmi Hari" }, { name: "robots", content: "noindex" }];

export type DashboardContext = Route.ComponentProps["loaderData"];
export function useDashboard() {
  return useOutletContext<DashboardContext>();
}

const SOUND_KEY = "lhl-order-sound";

/** A short two-note chime, made with Web Audio (no sound file needed). */
function chime(ctx: AudioContext) {
  const now = ctx.currentTime;
  [880, 1320].forEach((freq, i) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, now + i * 0.18);
    gain.gain.exponentialRampToValueAtTime(0.25, now + i * 0.18 + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.18 + 0.5);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now + i * 0.18);
    osc.stop(now + i * 0.18 + 0.55);
  });
}

export default function DashboardLayout({ loaderData }: Route.ComponentProps) {
  const { user, counts, paused, onlineEnabled, preview, toast: flash } = loaderData;
  const pulse = useFetcher<{ newOrders: number; openOrders: number }>();
  const [sound, setSound] = useState(false);
  const audio = useRef<AudioContext | null>(null);
  const lastNew = useRef(counts.newOrders);
  const newOrders = pulse.data?.newOrders ?? counts.newOrders;

  useEffect(() => {
    if (flash) toast.success(flash.message, { id: flash.id });
  }, [flash?.id]);
  useEffect(() => setSound(localStorage.getItem(SOUND_KEY) === "on"), []);

  // Every 20 seconds: any new online orders? (A small request; pages refresh themselves.)
  useEffect(() => {
    if (!can(user, "orders")) return;
    const t = setInterval(() => {
      if (document.visibilityState === "visible" && pulse.state === "idle") pulse.load("/dashboard/pulse");
    }, 20_000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (newOrders > lastNew.current) {
      const n = newOrders - lastNew.current;
      toast(`${n} new online order${n > 1 ? "s" : ""}`, {
        description: "Open Online orders to start picking.",
        action: { label: "View", onClick: () => (window.location.href = "/dashboard/orders") },
      });
      if (sound && audio.current) chime(audio.current);
    }
    lastNew.current = newOrders;
    document.title = newOrders > 0 ? `(${newOrders}) Dashboard | Laxmi Hari` : "Dashboard | Laxmi Hari";
  }, [newOrders, sound]);

  const toggleSound = () => {
    const next = !sound;
    setSound(next);
    localStorage.setItem(SOUND_KEY, next ? "on" : "off");
    if (next) {
      // Browsers only allow sound after a tap: create the audio context now.
      audio.current ??= new AudioContext();
      void audio.current.resume();
      chime(audio.current);
    }
  };

  const banners = (
    <>
      {preview && can(user, "settings") && (
        <p className="no-print border-b border-warn/20 bg-warn-soft px-4 py-2 text-center text-sm text-warn">
          Preview mode: the website says prices and contact details are samples.{" "}
          <Link to="/dashboard/settings" className="font-semibold underline underline-offset-4">
            Turn it off in Shop settings
          </Link>{" "}
          when they're confirmed.
        </p>
      )}
      {onlineEnabled && paused && can(user, "orders") && (
        <p className="no-print border-b border-signal/20 bg-signal-soft px-4 py-2 text-center text-sm text-signal-deep">
          Online ordering is paused: customers can browse but not order.{" "}
          <Link to="/dashboard/orders" className="font-semibold underline underline-offset-4">
            Resume it
          </Link>
        </p>
      )}
    </>
  );

  return (
    <DashboardShell user={user} counts={{ newOrders, lowStock: counts.lowStock }} sound={sound} onToggleSound={toggleSound} banners={banners}>
      <Outlet context={loaderData} />
    </DashboardShell>
  );
}

