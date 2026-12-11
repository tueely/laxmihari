// One place that turns Worker env vars and secrets into typed settings.

function read(env: Env, key: string) {
  const value = (env as unknown as Record<string, unknown>)[key];
  return typeof value === "string" ? value.trim() : "";
}

export function getConfig(env: Env) {
  const ownerPin = read(env, "OWNER_PIN");
  return {
    siteUrl: read(env, "SITE_URL").replace(/\/$/, ""),
    sessionSecret: read(env, "SESSION_SECRET"),
    // The owner's code: exactly 4 digits, or owner sign-in is off.
    ownerPin: /^\d{4}$/.test(ownerPin) ? ownerPin : "",
  };
}

export type AppConfig = ReturnType<typeof getConfig>;

/** The site's own origin: SITE_URL in production, the request's origin locally. */
export function originFor(config: AppConfig, request: Request) {
  const url = new URL(request.url);
  if (url.hostname === "localhost" || url.hostname === "127.0.0.1" || !config.siteUrl) return url.origin;
  return config.siteUrl;
}
