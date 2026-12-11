export function loader({ request }: { request: Request }) {
  const origin = new URL(request.url).origin;
  return new Response(
    [
      "User-agent: *",
      "Disallow: /dashboard",
      "Disallow: /pos",
      "Disallow: /login",
      "Disallow: /checkout",
      "Disallow: /order/",
      "Disallow: /orders",
      "Disallow: /r/",
      "Disallow: /api/",
      `Sitemap: ${origin}/sitemap.xml`,
      "",
    ].join("\n"),
    { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=3600" } },
  );
}
