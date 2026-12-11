// GET /dashboard/pulse: how many online orders are new, for the chime and
// the badges. Polled every 20 seconds by open dashboards.

import { data } from "react-router";
import { getStaff } from "~/lib/auth.server";
import { countOpenOnline } from "~/lib/orders.server";
import { can } from "~/lib/roles";
import type { Route } from "./+types/pulse";

export async function loader({ request, context }: Route.LoaderArgs) {
  const env = context.cloudflare.env;
  const user = await getStaff(request, env);
  if (!user || !can(user, "orders")) throw data("Signed out", { status: 401 });
  const open = await countOpenOnline(env.DB);
  return { newOrders: open.new, openOrders: open.total };
}
