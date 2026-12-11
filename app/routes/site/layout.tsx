import { useEffect } from "react";
import { data, Outlet, useOutletContext } from "react-router";
import { toast } from "sonner";
import { CartSheet } from "~/components/site/cart-sheet";
import { SiteFooter } from "~/components/site/footer";
import { CartBar, SiteHeader } from "~/components/site/header";
import { Toaster } from "~/components/ui/sonner";
import { getStaff, takeToast } from "~/lib/auth.server";
import { CartProvider } from "~/lib/cart";
import { getAisles, getSchedule } from "~/lib/db.server";
import { guestState } from "~/lib/guest.server";
import { orderingConfig, scheduleOf } from "~/lib/ordering";
import { can, homeFor } from "~/lib/roles";
import { getOpenStatus } from "~/lib/time";
import { publicSettings } from "~/lib/types";
import type { Route } from "./+types/layout";

export async function loader({ request, context }: Route.LoaderArgs) {
  const env = context.cloudflare.env;
  const [{ settings, hours, special }, aisles, guest, staff, flash] = await Promise.all([
    getSchedule(env.DB),
    getAisles(env.DB),
    guestState(env.DB, request),
    getStaff(request, env),
    takeToast(request, env),
  ]);
  const schedule = scheduleOf(settings, hours, special);
  return data(
    {
      settings: publicSettings(settings),
      hours,
      special,
      status: getOpenStatus(schedule),
      ordering: orderingConfig(settings),
      aisles,
      guest,
      // Signed-in staff see a Dashboard (or Till) button instead of Staff.
      staff: staff ? { name: staff.name, home: homeFor(staff), homeLabel: can(staff, "dashboard") ? "Dashboard" : "Till" } : null,
      toast: flash.toast,
      year: new Date().getFullYear(),
    },
    { headers: flash.headers },
  );
}

export type SiteContext = Route.ComponentProps["loaderData"];

export function useSite() {
  return useOutletContext<SiteContext>();
}

export default function SiteLayout({ loaderData }: Route.ComponentProps) {
  const { settings, status, hours, year, guest, staff, aisles, ordering, toast: flash } = loaderData;

  useEffect(() => {
    if (flash) toast.success(flash.message, { id: flash.id });
  }, [flash?.id]);

  return (
    <CartProvider>
      {settings.preview_mode === "1" && <meta name="robots" content="noindex, nofollow" />}
      <div className="flex min-h-dvh flex-col">
        <a href="#main" className="sr-only z-[60] rounded-md bg-navy px-4 py-2 text-white focus:not-sr-only focus:fixed focus:top-4 focus:left-4">
          Skip to content
        </a>
        <SiteHeader settings={settings} status={status} guest={guest} staff={staff} aisles={aisles.map((a) => ({ slug: a.slug, name: a.name }))} />
        <main id="main" className="flex-1">
          <Outlet context={loaderData} />
        </main>
        <SiteFooter settings={settings} hours={hours} year={year} />
        <CartBar />
      </div>
      <CartSheet acceptingOrders={ordering.acceptingOrders} pauseMessage={ordering.pauseMessage} />
      <Toaster position="top-center" />
    </CartProvider>
  );
}
