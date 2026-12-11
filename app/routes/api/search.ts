// GET /api/search?q=2.5mm cable: the quick results under the home page search.

import { data } from "react-router";
import { clientIp } from "~/lib/crypto.server";
import { overPublicLimit, searchPublic } from "~/lib/db.server";
import type { Route } from "./+types/search";

export async function loader({ request, context }: Route.LoaderArgs) {
  const db = context.cloudflare.env.DB;
  const q = (new URL(request.url).searchParams.get("q") ?? "").trim().slice(0, 80);
  if (q.length < 2) return { q, results: [] };
  if (await overPublicLimit(context.cloudflare.env, clientIp(request))) throw data("Too many searches. Wait a minute and try again.", { status: 429 });
  return { q, results: await searchPublic(db, q, 6) };
}
