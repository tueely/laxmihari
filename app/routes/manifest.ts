// Lets staff add the till to a tablet's home screen: it opens full screen at /pos.
export function loader() {
  return Response.json(
    {
      name: "Laxmi Hari",
      short_name: "Laxmi Hari",
      description: "Electrical and hardware supplies in Mombasa. Order online, collect at the counter.",
      start_url: "/",
      display: "standalone",
      background_color: "#f3f6fa",
      theme_color: "#1d3f9a",
      icons: [
        { src: "/favicon.svg", sizes: "any", type: "image/svg+xml" },
        { src: "/images/apple-touch-icon.png", sizes: "180x180", type: "image/png" },
        { src: "/images/icon-512.png", sizes: "512x512", type: "image/png" },
      ],
      shortcuts: [
        { name: "Till", url: "/pos" },
        { name: "Dashboard", url: "/dashboard" },
      ],
    },
    { headers: { "Content-Type": "application/manifest+json", "Cache-Control": "public, max-age=86400" } },
  );
}
