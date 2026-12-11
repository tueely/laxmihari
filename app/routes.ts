import { type RouteConfig, index, layout, prefix, route } from "@react-router/dev/routes";

export default [
  // 1. Customers: the shop and online ordering. No sign-in; "Your orders" is
  //    remembered per device with a cookie. The Staff button in the header
  //    opens the PIN pad.
  layout("routes/site/layout.tsx", [
    index("routes/site/home.tsx"),
    route("shop", "routes/site/shop.tsx", { id: "shop-all" }),
    route("shop/:aisle", "routes/site/shop.tsx", { id: "shop-aisle" }),
    route("p/:slug", "routes/site/product.tsx"),
    route("checkout", "routes/site/checkout.tsx"),
    route("order/:token", "routes/site/order-status.tsx"),
    route("orders", "routes/site/my-orders.tsx"),
    route("credits", "routes/site/credits.tsx"),
  ]),
  // A receipt, for the customer's phone or to print.
  route("r/:token", "routes/receipt.tsx"),

  // Staff sign-in: the PIN pad, on its own page and in the site header.
  route("login", "routes/login.tsx"),
  route("logout", "routes/logout.ts"),
  route("admin", "routes/redirects.ts", { id: "redirect-admin" }),
  route("staff", "routes/redirects.ts", { id: "redirect-staff" }),

  // 2. The till, for the counter: sales, online order pickups, receipts.
  route("pos", "routes/pos/index.tsx"),
  route("pos/sales", "routes/pos/sales.ts"),

  // 3. The dashboard: owner and manager home, online orders, sales, products,
  //    stock, reports, the team and settings. Each page checks permissions.
  ...prefix("dashboard", [
    route("sales.csv", "routes/dashboard/sales-csv.ts"),
    route("pulse", "routes/dashboard/pulse.ts"),
    layout("routes/dashboard/layout.tsx", [
      index("routes/dashboard/home.tsx"),
      route("orders", "routes/dashboard/orders.tsx"),
      route("orders/:id", "routes/dashboard/order-detail.tsx"),
      route("sales", "routes/dashboard/sales.tsx"),
      route("sales/:id", "routes/dashboard/sale-detail.tsx"),
      route("products", "routes/dashboard/products.tsx"),
      route("products/new", "routes/dashboard/product-edit.tsx", { id: "product-new" }),
      route("products/:id", "routes/dashboard/product-edit.tsx", { id: "product-edit" }),
      route("aisles", "routes/dashboard/aisles.tsx"),
      route("stock", "routes/dashboard/stock.tsx"),
      route("reports", "routes/dashboard/reports.tsx"),
      route("team", "routes/dashboard/team.tsx"),
      route("settings", "routes/dashboard/settings.tsx"),
      route("activity", "routes/dashboard/activity.tsx"),
    ]),
  ]),

  // Endpoints
  route("api/search", "routes/api/search.ts"),
  route("api/cart", "routes/api/cart.ts"),
  route("media/*", "routes/media.ts"),
  route("robots.txt", "routes/robots.ts"),
  route("sitemap.xml", "routes/sitemap.ts"),
  route("manifest.webmanifest", "routes/manifest.ts"),
] satisfies RouteConfig;
