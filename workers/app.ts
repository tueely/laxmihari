import { createRequestHandler } from "react-router";

declare module "react-router" {
  export interface AppLoadContext {
    cloudflare: {
      env: Env;
      ctx: ExecutionContext;
    };
  }
}

const requestHandler = createRequestHandler(
  () => import("virtual:react-router/server-build"),
  import.meta.env.MODE,
);

// Staff pages, order pages and receipts are private: never cached or indexed.
const PRIVATE = /^\/(dashboard|pos|login|logout|checkout|order\/|orders|r\/)/;

export default {
  async fetch(request, env, ctx) {
    const response = await requestHandler(request, { cloudflare: { env, ctx } });
    const headers = new Headers(response.headers);
    headers.set("X-Content-Type-Options", "nosniff");
    headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
    headers.set("X-Frame-Options", "SAMEORIGIN");
    headers.set("Permissions-Policy", "camera=(self), microphone=(), geolocation=()");
    if (PRIVATE.test(new URL(request.url).pathname)) {
      headers.set("Cache-Control", "no-store");
      headers.set("X-Robots-Tag", "noindex, nofollow");
    }
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  },
} satisfies ExportedHandler<Env>;
