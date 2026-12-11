// The site header: a blue band with the name, a search box, "Your orders",
// the Staff button (opens the PIN pad, so staff sign in from the shop itself)
// and the basket. Above it: opening status and phone; below it, the aisles.

import { LayoutDashboard, Lock, Menu, MessageCircle, Phone, Search, ShoppingBag } from "lucide-react";
import { useEffect, useState } from "react";
import { Form, Link, NavLink, useLocation } from "react-router";
import { Wordmark } from "~/components/brand";
import { PinPad } from "~/components/pin-pad";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "~/components/ui/dialog";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "~/components/ui/sheet";
import { useCart } from "~/lib/cart";
import type { ActiveGuestOrder } from "~/lib/guest.server";
import { ksh } from "~/lib/money";
import { customerStatus } from "~/lib/ordering";
import { telHref, whatsappHref } from "~/lib/phone";
import type { OpenStatus } from "~/lib/time";
import type { PublicSettings } from "~/lib/types";
import { cn } from "~/lib/utils";

export type HeaderStaff = { name: string; home: string; homeLabel: string } | null;
type Guest = { hasOrders: boolean; active: ActiveGuestOrder | null };
type NavAisle = { slug: string; name: string };

export function SiteHeader({
  settings,
  status,
  guest,
  staff,
  aisles,
}: {
  settings: PublicSettings;
  status: OpenStatus;
  guest: Guest;
  staff: HeaderStaff;
  aisles: NavAisle[];
}) {
  const { pathname } = useLocation();
  const cart = useCart();
  const [menuOpen, setMenuOpen] = useState(false);
  const [pinOpen, setPinOpen] = useState(false);
  useEffect(() => {
    setMenuOpen(false);
    setPinOpen(false);
  }, [pathname]);

  const onHome = pathname === "/";
  const showAisles = !onHome && pathname !== "/checkout";
  const active = guest.active && pathname !== `/order/${guest.active.token}` ? guest.active : null;
  const ready = active?.status === "ready";

  const staffLink = staff ? (
    <Link to={staff.home} className="btn h-10 min-h-10 border border-white/35 px-3 text-white hover:bg-white/10">
      <LayoutDashboard className="size-4" aria-hidden />
      {staff.homeLabel}
    </Link>
  ) : (
    <button type="button" onClick={() => setPinOpen(true)} className="btn h-10 min-h-10 border border-white/35 px-3 text-white hover:bg-white/10">
      <Lock className="size-4" aria-hidden />
      Staff
    </button>
  );

  return (
    <>
      {settings.preview_mode === "1" && (
        <p className="bg-warn-soft px-4 py-1.5 text-center text-[0.8rem] text-warn">
          Preview: prices, stock and contact details are samples until Laxmi Hari confirms them.
        </p>
      )}

      {/* Open or closed, and how to reach the counter. */}
      <div className="bg-navy text-[0.8rem] text-white/85">
        <div className="mx-auto flex h-9 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
          <p className="flex min-w-0 items-center gap-2 truncate">
            <span className={cn("size-2 shrink-0 rounded-full", status.isOpen ? "bg-[#3ccf7e]" : "bg-[#ff6b6b]")} aria-hidden />
            <span className="truncate">
              {status.isOpen ? "Open now. " : "Closed now. "}
              {status.label}
              {status.note ? ` (${status.note})` : ""}
            </span>
          </p>
          {settings.phone && (
            <div className="flex shrink-0 items-center gap-4">
              <a href={telHref(settings.phone)} className="inline-flex items-center gap-1.5 hover:text-white">
                <Phone className="size-3.5" aria-hidden />
                <span className="hidden sm:inline">{settings.phone}</span>
                <span className="sm:hidden">Call</span>
              </a>
              {settings.whatsapp && (
                <a href={whatsappHref(settings.whatsapp)} className="hidden items-center gap-1.5 hover:text-white sm:inline-flex" target="_blank" rel="noreferrer">
                  <MessageCircle className="size-3.5" aria-hidden />
                  WhatsApp
                </a>
              )}
            </div>
          )}
        </div>
      </div>

      {settings.announcement && <p className="bg-signal px-4 py-2 text-center text-sm font-medium text-white">{settings.announcement}</p>}

      {active && (
        <Link
          to={`/order/${active.token}`}
          className={cn("block px-4 py-2 text-center text-sm font-medium", ready ? "bg-go text-white hover:bg-[#0f5c38]" : "bg-brand-soft text-navy hover:bg-[#d9e2f6]")}
        >
          Your order {active.code}: {customerStatus(active.status).toLowerCase()}.{" "}
          <span className="underline underline-offset-4">{ready ? "Show it at the counter" : "Track it"}</span>
        </Link>
      )}

      <header className="on-dark sticky top-0 z-40 bg-brand text-white shadow-[0_1px_0_rgba(11,31,75,0.25)]">
        <div className="mx-auto flex h-16 max-w-7xl items-center gap-3 px-4 sm:h-[4.5rem] sm:gap-4 sm:px-6">
          <Link to="/" className="min-w-0 shrink" aria-label={`${settings.shop_name || "Laxmi Hari"}, home`}>
            <Wordmark tone="dark" sub={`Electrical and hardware, ${settings.city || "Mombasa"}`} />
          </Link>

          {!onHome && (
            <Form method="get" action="/shop" role="search" className="relative ml-2 hidden max-w-md flex-1 md:block">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-steel" aria-hidden />
              <input
                type="search"
                name="q"
                placeholder="Search cable, breakers, bulbs"
                aria-label="Search the shop"
                className="h-10 w-full rounded-md border-0 bg-white pr-3 pl-9 text-[0.95rem] text-navy placeholder:text-steel/80 focus:outline-2 focus:outline-white"
              />
            </Form>
          )}

          <div className="ml-auto flex items-center gap-2">
            {guest.hasOrders && (
              <NavLink to="/orders" className="hidden rounded-md px-3 py-2 text-sm font-medium text-white/90 hover:bg-white/10 hover:text-white lg:inline-flex aria-[current=page]:bg-white/15">
                Your orders
              </NavLink>
            )}
            <div className="hidden sm:block">{staffLink}</div>
            <button
              type="button"
              onClick={() => cart.setOpen(true)}
              className="btn btn-light relative h-10 min-h-10 px-3"
              aria-label={cart.count ? `Your order: ${cart.count} item${cart.count === 1 ? "" : "s"}, ${ksh(cart.subtotalCents)}` : "Your order is empty"}
            >
              <ShoppingBag className="size-5" aria-hidden />
              {cart.ready && cart.count > 0 && (
                <>
                  <span className="price hidden text-[0.95rem] sm:inline">{ksh(cart.subtotalCents)}</span>
                  <span className="absolute -top-1.5 -right-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-signal px-1 text-[0.7rem] font-bold text-white tabular-nums">
                    {cart.count > 99 ? "99+" : cart.count}
                  </span>
                </>
              )}
            </button>
            <button type="button" onClick={() => setMenuOpen(true)} className="flex size-10 items-center justify-center rounded-md hover:bg-white/10 md:hidden" aria-label="Menu">
              <Menu className="size-6" aria-hidden />
            </button>
          </div>
        </div>
      </header>

      {showAisles && aisles.length > 0 && (
        <nav aria-label="Aisles" className="border-b border-line bg-white">
          <div className="scroll-row mx-auto max-w-7xl gap-1 px-2 sm:px-4">
            <AisleLink to="/shop" end>
              All products
            </AisleLink>
            {aisles.map((a) => (
              <AisleLink key={a.slug} to={`/shop/${a.slug}`}>
                {a.name}
              </AisleLink>
            ))}
          </div>
        </nav>
      )}

      {/* Phones: menu with search, aisles and staff sign-in. */}
      <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
        <SheetContent side="right" className="flex w-[86vw] max-w-sm flex-col gap-0 overflow-y-auto p-0">
          <div className="bg-brand px-5 pt-5 pb-4 text-white">
            <SheetTitle className="stamp-sm text-lg text-white">Laxmi Hari</SheetTitle>
            <SheetDescription className="text-sm text-white/75">{status.label}</SheetDescription>
            <Form method="get" action="/shop" role="search" className="relative mt-4" onSubmit={() => setMenuOpen(false)}>
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-steel" aria-hidden />
              <input
                type="search"
                name="q"
                placeholder="Search the shop"
                aria-label="Search the shop"
                className="h-11 w-full rounded-md border-0 bg-white pr-3 pl-9 text-base text-navy placeholder:text-steel/80"
              />
            </Form>
          </div>
          <nav aria-label="Menu" className="flex flex-col px-3 py-3">
            <MenuLink to="/shop">All products</MenuLink>
            {aisles.map((a) => (
              <MenuLink key={a.slug} to={`/shop/${a.slug}`}>
                {a.name}
              </MenuLink>
            ))}
            <div className="my-2 border-t border-line" />
            {guest.hasOrders && <MenuLink to="/orders">Your orders</MenuLink>}
            <MenuLink to="/#collection">How collection works</MenuLink>
            <MenuLink to="/#visit">Find the shop</MenuLink>
          </nav>
          <div className="mt-auto border-t border-line px-5 py-4">
            {staff ? (
              <Link to={staff.home} className="btn btn-primary w-full">
                <LayoutDashboard className="size-4" aria-hidden />
                {staff.homeLabel} ({staff.name})
              </Link>
            ) : (
              <button
                type="button"
                className="btn btn-outline w-full"
                onClick={() => {
                  setMenuOpen(false);
                  setPinOpen(true);
                }}
              >
                <Lock className="size-4" aria-hidden />
                Staff sign-in
              </button>
            )}
          </div>
        </SheetContent>
      </Sheet>

      <Dialog open={pinOpen} onOpenChange={setPinOpen}>
        <DialogContent className="max-w-[22rem] gap-2 bg-paper px-5 pt-7 pb-6 sm:px-7">
          <DialogTitle className="stamp-sm text-center text-xl text-navy">Staff sign-in</DialogTitle>
          <DialogDescription className="text-center text-sm text-steel">Enter your 4-digit PIN to open the dashboard or the till.</DialogDescription>
          <PinPad className="mt-2" />
        </DialogContent>
      </Dialog>
    </>
  );
}

function AisleLink({ to, end, children }: { to: string; end?: boolean; children: React.ReactNode }) {
  return (
    <NavLink
      to={to}
      end={end}
      prefetch="intent"
      className={({ isActive }) =>
        cn(
          "relative shrink-0 px-3 py-3 text-sm font-medium whitespace-nowrap text-navy hover:text-brand",
          isActive && "text-brand after:absolute after:inset-x-3 after:bottom-0 after:h-[3px] after:rounded-t after:bg-signal",
        )
      }
    >
      {children}
    </NavLink>
  );
}

function MenuLink({ to, children }: { to: string; children: React.ReactNode }) {
  return (
    <NavLink
      to={to}
      end
      className={({ isActive }) => cn("rounded-md px-3 py-2.5 text-[0.95rem] font-medium text-navy hover:bg-brand-soft", isActive && "bg-brand-soft text-brand")}
    >
      {children}
    </NavLink>
  );
}

/** Phones: the basket as a bar at the bottom of the screen once something is in it. */
export function CartBar() {
  const cart = useCart();
  const { pathname } = useLocation();
  if (!cart.ready || cart.count === 0 || pathname === "/checkout") return null;
  return (
    <>
      <div className="h-20 md:hidden" aria-hidden />
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-white/95 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur md:hidden">
        <button type="button" onClick={() => cart.setOpen(true)} className="btn btn-primary btn-lg w-full justify-between">
          <span className="inline-flex items-center gap-2">
            <ShoppingBag className="size-5" aria-hidden />
            Your order ({cart.count})
          </span>
          <span className="price">{ksh(cart.subtotalCents)}</span>
        </button>
      </div>
    </>
  );
}
