import { readMedia } from "~/lib/media.server";
import type { Route } from "./+types/media";

/** Serves photos uploaded from the dashboard (from R2 or D1). */
export async function loader({ params, context }: Route.LoaderArgs) {
  const file = await readMedia(context.cloudflare.env, params["*"] ?? "");
  if (!file) return new Response("Not found", { status: 404 });
  return new Response(file.body, {
    headers: {
      "Content-Type": file.type,
      // Uploads get a new random name, so they can be cached for a long time.
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });
}
