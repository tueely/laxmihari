import { redirect } from "react-router";
import { redirectWithToast, signOut } from "~/lib/auth.server";
import type { Route } from "./+types/logout";

// Signing out is a POST (a form button), so a link can't sign anyone out.
export async function loader() {
  return redirect("/");
}

export async function action({ request, context }: Route.ActionArgs) {
  const env = context.cloudflare.env;
  const form = await request.formData().catch(() => new FormData());
  // The till signs out to its own lock screen; everywhere else goes to the shop.
  const to = form.get("next") === "/pos" ? "/pos" : "/";
  const headers = new Headers();
  headers.append("Set-Cookie", await signOut(request, env));
  return redirectWithToast(request, env, to, "Signed out", { headers });
}
