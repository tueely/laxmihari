import { Form, Link } from "react-router";
import { forgetGuest, listGuestOrders } from "~/lib/guest.server";
import { ksh, productCount } from "~/lib/money";
import { customerStatus } from "~/lib/ordering";
import { whenLabel } from "~/lib/time";
import { cn } from "~/lib/utils";
import type { Route } from "./+types/my-orders";
import { useSite } from "./layout";

export async function loader({ request, context }: Route.LoaderArgs) {
  return { orders: await listGuestOrders(context.cloudflare.env.DB, request), now: Date.now() };
}

export async function action({ request, context }: Route.ActionArgs) {
  const cookie = await forgetGuest(context.cloudflare.env.DB, request);
  return new Response(null, { status: 303, headers: { Location: "/orders", "Set-Cookie": cookie } });
}

export const meta: Route.MetaFunction = () => [{ title: "Your orders | Laxmi Hari" }, { name: "robots", content: "noindex" }];

export default function MyOrders({ loaderData }: Route.ComponentProps) {
  const { orders, now } = loaderData;
  const { ordering } = useSite();

  return (
    <div className="mx-auto max-w-3xl px-4 pt-8 pb-16 sm:px-6">
      <h1 className="stamp text-3xl text-navy sm:text-[2.6rem]">Your orders</h1>
      <p className="mt-2 text-steel">Orders placed on this phone or computer. Open one to see its progress.</p>

      {orders.length === 0 ? (
        <div className="mt-8 rounded-lg border border-dashed border-line bg-white px-6 py-10 text-center">
          <p className="font-semibold text-navy">No orders on this device yet</p>
          <p className="mt-1 text-steel">If you ordered on another phone, open the link from that order and it will appear here too.</p>
          <Link to="/shop" className="btn btn-primary mt-5">
            Browse the shop
          </Link>
        </div>
      ) : (
        <>
          <ul className="mt-8 divide-y divide-line rounded-lg border border-line bg-white">
            {orders.map((o) => (
              <li key={o.token}>
                <Link to={`/order/${o.token}`} className="flex items-center gap-4 px-5 py-4 hover:bg-brand-soft/50">
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-baseline gap-x-3">
                      <span className="stamp-sm text-lg text-navy">{o.code}</span>
                      <span
                        className={cn(
                          "text-sm font-medium",
                          o.status === "ready" ? "text-go" : o.status === "cancelled" ? "text-signal" : o.status === "completed" ? "text-steel" : "text-brand",
                        )}
                      >
                        {customerStatus(o.status)}
                      </span>
                    </p>
                    <p className="mt-0.5 truncate text-sm text-steel">
                      {productCount(o.itemCount)}: {o.summary}
                    </p>
                    <p className="spec mt-0.5 text-xs text-steel">Ordered {whenLabel(new Date(o.createdAt), new Date(now), ordering.timeZone)}</p>
                  </div>
                  <span className="price shrink-0 text-navy">{ksh(o.totalCents)}</span>
                </Link>
              </li>
            ))}
          </ul>
          <Form method="post" className="mt-6" onSubmit={(e) => !confirm("Remove these orders from this device? The orders themselves aren't cancelled.") && e.preventDefault()}>
            <button type="submit" className="text-sm text-steel underline underline-offset-4 hover:text-signal">
              Forget orders on this device
            </button>
          </Form>
        </>
      )}
    </div>
  );
}
