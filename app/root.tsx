import { isRouteErrorResponse, Link, Links, Meta, Outlet, Scripts, ScrollRestoration } from "react-router";

import type { Route } from "./+types/root";
import { LogoMark } from "./components/brand";
import "./app.css";

export const links: Route.LinksFunction = () => [
  { rel: "icon", href: "/favicon.svg", type: "image/svg+xml" },
  { rel: "apple-touch-icon", href: "/images/apple-touch-icon.png" },
  { rel: "manifest", href: "/manifest.webmanifest" },
];

export function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-KE" suppressHydrationWarning>
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
        <meta name="theme-color" content="#1d3f9a" />
        <Meta />
        <Links />
      </head>
      <body>
        {children}
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}

export default function App() {
  return <Outlet />;
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  let title = "Something went wrong";
  let details = "The page couldn't be loaded. Refresh to try again.";
  let stack: string | undefined;

  if (isRouteErrorResponse(error) && error.status === 404) {
    title = "We don't stock that page";
    details = "The link may be old, or the product may have been moved. The shop is a good place to look.";
  } else if (isRouteErrorResponse(error)) {
    details = typeof error.data === "string" ? error.data : error.statusText || details;
  } else if (import.meta.env.DEV && error instanceof Error) {
    details = error.message;
    stack = error.stack;
  }

  return (
    <main className="min-h-dvh bg-brand text-white on-dark">
      <div className="mx-auto max-w-2xl px-6 py-20">
        <Link to="/" className="inline-flex items-center gap-3">
          <LogoMark className="size-11" />
          <span className="stamp-sm text-xl">Laxmi Hari</span>
        </Link>
        <h1 className="stamp mt-12 text-4xl sm:text-6xl">{title}</h1>
        <p className="mt-5 max-w-lg text-lg text-white/80">{details}</p>
        <div className="mt-10 flex flex-wrap gap-3">
          <Link to="/shop" className="btn btn-light btn-lg">
            Go to the shop
          </Link>
          <Link to="/" className="btn btn-lg border border-white/40 text-white hover:bg-white/10">
            Home page
          </Link>
        </div>
        {stack && (
          <pre className="mt-10 overflow-x-auto rounded-md bg-black/30 p-4 text-xs">
            <code>{stack}</code>
          </pre>
        )}
      </div>
    </main>
  );
}
