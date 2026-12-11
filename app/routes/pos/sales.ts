// GET /pos/sales?q=… : receipts for the till's Receipts tab, by receipt
// number, order code, customer name or phone.

import { data } from "react-router";
import { getStaff } from "~/lib/auth.server";
import { listSales } from "~/lib/pos.server";
import { can } from "~/lib/roles";
import type { Route } from "./+types/sales";

export async function loader({ request, context }: Route.LoaderArgs) {
  const env = context.cloudflare.env;
  const user = await getStaff(request, env);
  if (!user || !can(user, "pos")) throw data("Signed out", { status: 401 });
  const q = (new URL(request.url).searchParams.get("q") ?? "").trim().slice(0, 60);
  return { q, sales: await listSales(env.DB, { q, limit: 40 }) };
}
