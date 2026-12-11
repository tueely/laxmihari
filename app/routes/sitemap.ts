import { productHref } from "~/lib/slug";
import type { Route } from "./+types/sitemap";

// The home page, every aisle and every product sold online.
export async function loader({ request, context }: Route.LoaderArgs) {
  const db = context.cloudflare.env.DB;
  const origin = new URL(request.url).origin;
  const [aisles, products] = await db.batch<{ slug?: string; id?: number; name?: string }>([
    db.prepare("SELECT slug FROM categories WHERE is_visible = 1 ORDER BY sort_order"),
    db.prepare(
      `SELECT p.id, p.name FROM products p JOIN categories c ON c.id = p.category_id
       WHERE p.is_active = 1 AND p.is_online = 1 AND c.is_visible = 1 ORDER BY c.sort_order, p.sort_order LIMIT 5000`,
    ),
  ]);
  const paths = [
    "/",
    "/shop",
    ...aisles.results.map((a) => `/shop/${a.slug}`),
    ...products.results.map((p) => productHref({ id: p.id!, name: p.name! })),
  ];
  const xml = paths.map((p) => `<url><loc>${origin}${p}</loc></url>`).join("");
  return new Response(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${xml}</urlset>`, {
    headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "public, max-age=3600" },
  });
}
