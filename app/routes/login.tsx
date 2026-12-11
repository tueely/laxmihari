// Staff sign-in. The PIN pad lives here, in the site header's Staff button,
// and on the locked till; all of them post to this action.

import { data, Link, redirect, useSearchParams } from "react-router";
import { LogoMark } from "~/components/brand";
import { PinPad } from "~/components/pin-pad";
import { getStaff, safeNext, signIn } from "~/lib/auth.server";
import { homeFor } from "~/lib/roles";
import type { Route } from "./+types/login";

export const meta: Route.MetaFunction = () => [{ title: "Staff sign-in | Laxmi Hari" }, { name: "robots", content: "noindex" }];

export async function loader({ request, context }: Route.LoaderArgs) {
  const user = await getStaff(request, context.cloudflare.env);
  if (user) throw redirect(safeNext(new URL(request.url).searchParams.get("next")) ?? homeFor(user));
  return null;
}

export async function action({ request, context }: Route.ActionArgs) {
  const env = context.cloudflare.env;
  const form = await request.formData();
  const pin = String(form.get("pin") ?? "");
  const result = await signIn(env, request, pin);
  if (!result.ok) return data({ ok: false as const, error: result.error }, { status: 400 });
  return redirect(safeNext(String(form.get("next") ?? "")) ?? homeFor(result.user), { headers: result.headers });
}

export default function Login() {
  const [params] = useSearchParams();
  const next = params.get("next") ?? "";
  return (
    <main className="on-dark flex min-h-dvh flex-col bg-brand text-white">
      <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center px-6 py-10">
        <div className="flex flex-col items-center text-center">
          <LogoMark className="size-14" />
          <h1 className="stamp-sm mt-5 text-3xl">Staff sign-in</h1>
          <p className="mt-2 text-white/75">Enter your 4-digit PIN.</p>
        </div>
        <PinPad next={next} tone="dark" className="mt-6" />
        <p className="mt-8 text-center text-sm text-white/65">Forgot your PIN? The owner can set a new one under Team.</p>
      </div>
      <p className="pb-8 text-center">
        <Link to="/" className="text-sm text-white/80 underline underline-offset-4 hover:text-white">
          Back to the shop
        </Link>
      </p>
    </main>
  );
}
