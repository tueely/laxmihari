// The dashboard's frame: a sidebar on wide screens, a menu sheet on phones.
// Each person sees only the pages their role allows.

import {
  BarChart3,
  Bell,
  BellOff,
  Boxes,
  ExternalLink,
  History,
  LayoutGrid,
  LayoutList,
  LogOut,
  Menu as MenuIcon,
  Package,
  ReceiptText,
  Settings,
  ShoppingBag,
  Store,
  Users,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { Form, Link, NavLink, useLocation } from "react-router";
import { LogoMark } from "~/components/brand";
import { Sheet, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from "~/components/ui/sheet";
import { Toaster } from "~/components/ui/sonner";
import { can, type Permission } from "~/lib/roles";
import { cn } from "~/lib/utils";

type NavItem = { to: string; label: string; icon: LucideIcon; end?: boolean; badge?: number; badgeTone?: "red" | "amber"; show: boolean };

export function DashboardShell({
  user,
  counts,
  sound,
  onToggleSound,
  banners,
  children,
}: {
  user: { name: string; roleLabel: string; permissions: Permission[] };
  counts: { newOrders: number; lowStock: number };
  sound: boolean;
  onToggleSound: () => void;
  banners?: ReactNode;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const location = useLocation();
  useEffect(() => setOpen(false), [location.pathname]);

  const nav: NavItem[] = [
    { to: "/dashboard", label: "Overview", icon: LayoutGrid, end: true, show: can(user, "dashboard") },
    { to: "/dashboard/orders", label: "Online orders", icon: ShoppingBag, badge: counts.newOrders, show: can(user, "orders") },
    { to: "/dashboard/sales", label: "Sales and receipts", icon: ReceiptText, show: can(user, "sales") },
    { to: "/dashboard/reports", label: "Reports", icon: BarChart3, show: can(user, "sales") },
    { to: "/dashboard/products", label: "Products and prices", icon: Package, show: can(user, "products") },
    { to: "/dashboard/stock", label: "Stock", icon: Boxes, badge: counts.lowStock, badgeTone: "amber" as const, show: can(user, "stock") },
    { to: "/dashboard/aisles", label: "Aisles", icon: LayoutList, show: can(user, "products") },
    { to: "/dashboard/team", label: "Team", icon: Users, show: can(user, "team") || can(user, "cashiers") },
    { to: "/dashboard/settings", label: "Shop settings", icon: Settings, show: can(user, "settings") },
    { to: "/dashboard/activity", label: "Activity", icon: History, show: can(user, "team") },
  ].filter((n) => n.show);

  const side = (
    <>
      {can(user, "pos") && (
        <Link to="/pos" className="btn btn-primary w-full justify-start">
          <Store className="size-4" aria-hidden />
          Open the till
        </Link>
      )}
      <nav aria-label="Dashboard" className="flex flex-1 flex-col gap-0.5 overflow-y-auto">
        {nav.map(({ to, label, icon: Icon, end, badge, badgeTone }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            prefetch="intent"
            className={({ isActive }) =>
              cn(
                "flex items-center gap-3 rounded-md px-3 py-2.5 text-sm font-medium text-steel transition-colors hover:bg-brand-soft hover:text-navy",
                isActive && "bg-brand-soft text-brand",
              )
            }
          >
            <Icon className="size-4" aria-hidden />
            {label}
            {badge ? (
              <span className={cn("ml-auto rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums", badgeTone === "amber" ? "bg-warn-soft text-warn" : "bg-signal text-white")}>
                {badge}
                <span className="sr-only">{badgeTone === "amber" ? " running low" : " new"}</span>
              </span>
            ) : null}
          </NavLink>
        ))}
      </nav>
      <div className="space-y-0.5 border-t border-line pt-3">
        {can(user, "orders") && (
          <button
            type="button"
            onClick={onToggleSound}
            className="flex w-full items-center gap-3 rounded-md px-3 py-2 text-sm font-medium text-steel hover:bg-brand-soft hover:text-navy"
            aria-pressed={sound}
          >
            {sound ? <Bell className="size-4" aria-hidden /> : <BellOff className="size-4" aria-hidden />}
            {sound ? "Sound on for new orders" : "Sound off for new orders"}
          </button>
        )}
        <a href="/" target="_blank" rel="noreferrer" className="flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium text-steel hover:bg-brand-soft hover:text-navy">
          <ExternalLink className="size-4" aria-hidden />
          View the website
        </a>
        <Form method="post" action="/logout">
          <button type="submit" className="flex w-full items-center gap-3 rounded-md px-3 py-2 text-sm font-medium text-steel hover:bg-brand-soft hover:text-navy">
            <LogOut className="size-4" aria-hidden />
            Sign out
          </button>
        </Form>
        <p className="truncate px-3 pt-2 text-xs text-steel">
          {user.name === user.roleLabel ? user.roleLabel : `${user.name}, ${user.roleLabel.toLowerCase()}`}
        </p>
      </div>
    </>
  );

  return (
    <div className="min-h-dvh bg-paper lg:grid lg:grid-cols-[260px_1fr]">
      <aside className="no-print sticky top-0 hidden h-dvh flex-col gap-4 border-r border-line bg-white p-4 lg:flex">
        <Link to="/dashboard" className="flex items-center gap-3 px-1 pt-1">
          <LogoMark className="size-10" />
          <span>
            <span className="stamp-sm block text-lg text-navy">Laxmi Hari</span>
            <span className="block text-xs text-steel">Dashboard</span>
          </span>
        </Link>
        {side}
      </aside>

      <div className="min-w-0">
        <header className="no-print sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-line bg-white px-3 lg:hidden">
          <Sheet open={open} onOpenChange={setOpen}>
            <SheetTrigger className="inline-flex size-10 items-center justify-center rounded-md hover:bg-brand-soft" aria-label="Open the dashboard menu">
              <MenuIcon className="size-5" />
            </SheetTrigger>
            <SheetContent side="left" className="flex w-72 flex-col gap-4 p-4">
              <SheetTitle className="stamp-sm px-1 pt-1 text-lg text-navy">Laxmi Hari</SheetTitle>
              <SheetDescription className="sr-only">Dashboard pages</SheetDescription>
              {side}
            </SheetContent>
          </Sheet>
          <LogoMark className="size-8" />
          <span className="stamp-sm text-navy">Dashboard</span>
          {counts.newOrders > 0 && can(user, "orders") && (
            <Link to="/dashboard/orders" className="ml-auto rounded-full bg-signal px-3 py-1 text-xs font-semibold text-white">
              {counts.newOrders} new
            </Link>
          )}
        </header>
        {banners}
        <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-10 lg:py-8">{children}</main>
      </div>
      <Toaster position="bottom-right" closeButton />
    </div>
  );
}
