// Team: everyone who signs in with their own PIN, and (for the owner) what
// managers and cashiers are allowed to do. A manager with the "cashiers"
// permission sees and manages cashiers only.

import { KeyRound, Pause, Pencil, Play, Plus, ShieldCheck, Trash2, UserRound } from "lucide-react";
import { useEffect, useState } from "react";
import { data, Form, redirect, useFetcher, type ShouldRevalidateFunctionArgs } from "react-router";
import { toast } from "sonner";
import { EmptyState, Field, PageHeader, Section, useActionToast } from "~/components/staff/common";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "~/components/ui/dialog";
import { Input } from "~/components/ui/input";
import { Switch } from "~/components/ui/switch";
import { requireStaff, suggestPin } from "~/lib/auth.server";
import { activityStmt, getSettings, saveSettingsStatements } from "~/lib/db.server";
import { fail, ok, str } from "~/lib/form.server";
import { actorLabel, BASE_PERMISSIONS, can, homeFor, OPTIONAL_PERMISSIONS, parseOptional, PERMISSION_INFO, ROLE_INFO, type Permission, type Role } from "~/lib/roles";
import { addStaff, getStaffMember, listStaff, removeStaff, resetPin, savePermissions, setStaffActive, updateStaff } from "~/lib/team.server";
import { stampLabel } from "~/lib/time";
import { cn } from "~/lib/utils";
import type { Route } from "./+types/team";

async function teamAccess(request: Request, env: Env) {
  const user = await requireStaff(request, env);
  const all = can(user, "team");
  if (!all && !can(user, "cashiers")) throw redirect(`${homeFor(user)}?denied=team`);
  return { user, all };
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const env = context.cloudflare.env;
  const { user, all } = await teamAccess(request, env);
  const [staff, settings, suggestion] = await Promise.all([listStaff(env.DB), getSettings(env.DB), suggestPin(env)]);
  return {
    all,
    me: user.id,
    staff: all ? staff : staff.filter((s) => s.role === "cashier"),
    optional: { manager: parseOptional("manager", settings.perm_manager), cashier: parseOptional("cashier", settings.perm_cashier) },
    ownerName: settings.owner_name || "Owner",
    suggestion,
    tz: settings.timezone,
    now: Date.now(),
  };
}

type TeamResult = { ok: true; message?: string; pin?: string; name?: string; suggestion?: string } | { ok: false; error: string; field?: string };

export async function action({ request, context }: Route.ActionArgs) {
  const env = context.cloudflare.env;
  const { user, all } = await teamAccess(request, env);
  const actor = actorLabel(user);
  const form = await request.formData();
  const intent = form.get("intent");

  if (intent === "suggest") return data<TeamResult>({ ok: true, suggestion: await suggestPin(env) });

  if (intent === "permissions" || intent === "owner-name") {
    if (!all) return fail("Only the owner can change this.", 403);
    if (intent === "owner-name") {
      const name = str(form, "ownerName", 40).replace(/\s+/g, " ");
      if (name.length < 2) return fail("Enter a name.", 400, "ownerName");
      await env.DB.batch([...saveSettingsStatements(env.DB, { owner_name: name }), activityStmt(env.DB, actor, "Renamed the owner code", name)]);
      return ok("Saved");
    }
    const pick = (role: "manager" | "cashier") => OPTIONAL_PERMISSIONS[role].filter((p) => form.get(`${role}:${p}`) === "on");
    await savePermissions(env.DB, { manager: pick("manager"), cashier: pick("cashier") }, actor);
    return ok("Saved. It applies straight away.");
  }

  if (intent === "add") {
    const role = all ? str(form, "role", 10) : "cashier";
    const pin = str(form, "pin", 4);
    const result = await addStaff(env, { name: str(form, "name", 40), role, pin }, actor);
    if (!result.ok) return fail(result.error, 400, result.field);
    return data<TeamResult>({ ok: true, message: result.message, pin, name: str(form, "name", 40) });
  }

  const id = Number(form.get("id"));
  const member = Number.isInteger(id) && id > 0 ? await getStaffMember(env.DB, id) : null;
  if (!member) return fail("That person isn't on the team.", 404);
  // Managers look after cashiers only.
  if (!all && member.role !== "cashier") return fail("Only the owner can change managers.", 403);
  const isMe = member.id === user.id;

  switch (intent) {
    case "edit": {
      // Nobody changes their own role (an owner could otherwise lock themselves out).
      const role = all && !isMe ? str(form, "role", 10) : member.role;
      const result = await updateStaff(env, id, { name: str(form, "name", 40), role }, actor);
      return result.ok ? ok(result.message) : fail(result.error, 400, result.field);
    }
    case "pin": {
      const pin = str(form, "pin", 4);
      const result = await resetPin(env, id, pin, actor);
      if (!result.ok) return fail(result.error, 400, result.field);
      return data<TeamResult>({ ok: true, message: result.message, pin, name: member.name });
    }
    case "pause":
    case "resume": {
      if (isMe) return fail("You can't pause yourself.");
      const result = await setStaffActive(env.DB, id, intent === "resume", actor);
      return result.ok ? ok(result.message) : fail(result.error);
    }
    case "remove": {
      if (isMe) return fail("You can't remove yourself.");
      const result = await removeStaff(env.DB, id, actor);
      return result.ok ? ok(result.message) : fail(result.error);
    }
  }
  return fail("Unknown action.");
}

// Asking for another suggested PIN doesn't need the page reloaded.
export function shouldRevalidate({ formData, defaultShouldRevalidate }: ShouldRevalidateFunctionArgs) {
  return formData?.get("intent") === "suggest" ? false : defaultShouldRevalidate;
}

export const meta: Route.MetaFunction = () => [{ title: "Team | Laxmi Hari" }];

type Member = Route.ComponentProps["loaderData"]["staff"][number];
type Editing = { kind: "add" } | { kind: "edit"; member: Member } | { kind: "pin"; member: Member };

export default function Team({ loaderData, actionData }: Route.ComponentProps) {
  const { all, me, staff, optional, ownerName, suggestion, tz, now } = loaderData;
  const [editing, setEditing] = useState<Editing | null>(null);
  useActionToast(actionData);

  return (
    <>
      <PageHeader
        title="Team"
        description={all ? "Everyone signs in with their own 4-digit PIN, from the Staff button on the website or at the till. Their name goes on the receipts they ring up." : "Add and look after the cashiers. Each signs in with their own 4-digit PIN."}
      >
        <button type="button" className="btn btn-primary" onClick={() => setEditing({ kind: "add" })}>
          <Plus className="size-4" aria-hidden />
          {all ? "Add a person" : "Add a cashier"}
        </button>
      </PageHeader>

      {staff.length === 0 ? (
        <EmptyState title={all ? "Nobody else yet" : "No cashiers yet"}>Add each person who works the counter, so every sale shows who served.</EmptyState>
      ) : (
        <ul className="divide-y divide-line rounded-lg border border-line bg-white">
          {staff.map((m) => (
            <li key={m.id} className={cn("flex flex-wrap items-center gap-3 px-4 py-3", !m.isActive && "bg-paper")}>
              <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-full", m.isActive ? "bg-brand-soft text-brand" : "bg-line text-steel")}>
                <UserRound className="size-5" aria-hidden />
              </span>
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-navy">
                  {m.name}
                  {m.id === me && <span className="ml-1.5 font-normal text-steel">(you)</span>}
                  <span className={cn("ml-2 rounded px-1.5 py-0.5 text-xs font-medium", m.role === "owner" ? "bg-navy text-white" : m.role === "manager" ? "bg-brand-soft text-brand-deep" : "bg-paper text-steel")}>
                    {ROLE_INFO[m.role].label}
                  </span>
                  {!m.isActive && <span className="ml-2 rounded bg-warn-soft px-1.5 py-0.5 text-xs font-medium text-warn">Paused</span>}
                </p>
                <p className="text-sm text-steel">{m.lastLoginAt ? `Last signed in ${stampLabel(m.lastLoginAt, new Date(now), tz)}` : "Hasn't signed in yet"}</p>
              </div>
              <div className="flex flex-wrap gap-1">
                <button type="button" className="btn btn-outline h-9 min-h-9 px-3 text-sm" onClick={() => setEditing({ kind: "pin", member: m })}>
                  <KeyRound className="size-3.5" aria-hidden />
                  New PIN
                </button>
                <button type="button" className="btn btn-ghost h-9 min-h-9 px-3 text-sm" onClick={() => setEditing({ kind: "edit", member: m })}>
                  <Pencil className="size-3.5" aria-hidden />
                  Edit
                </button>
                {m.id !== me && (
                  <>
                    <Form method="post">
                      <input type="hidden" name="intent" value={m.isActive ? "pause" : "resume"} />
                      <input type="hidden" name="id" value={m.id} />
                      <button type="submit" className="btn btn-ghost h-9 min-h-9 px-3 text-sm">
                        {m.isActive ? <Pause className="size-3.5" aria-hidden /> : <Play className="size-3.5" aria-hidden />}
                        {m.isActive ? "Pause" : "Let back in"}
                      </button>
                    </Form>
                    <Form method="post" onSubmit={(e) => !confirm(`Remove ${m.name} from the team? Their past sales keep their name.`) && e.preventDefault()}>
                      <input type="hidden" name="intent" value="remove" />
                      <input type="hidden" name="id" value={m.id} />
                      <button type="submit" className="flex size-9 items-center justify-center rounded-md text-steel hover:bg-signal-soft hover:text-signal" aria-label={`Remove ${m.name}`}>
                        <Trash2 className="size-4" aria-hidden />
                      </button>
                    </Form>
                  </>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {all && <p className="mt-2 text-sm text-steel">Pausing stops someone signing in straight away, without losing their history. Use it for leave or a lost PIN.</p>}

      {all && (
        <>
          <Permissions optional={optional} />
          <Section title="The owner code" description="The code you were given (it never changes from here, and always signs in as the owner)." className="mt-6">
            <Form method="post" className="flex flex-wrap items-end gap-3">
              <input type="hidden" name="intent" value="owner-name" />
              <Field label="Name shown for the owner code" htmlFor="ownerName" hint="On receipts and in the activity log" className="min-w-60 flex-1">
                <Input id="ownerName" name="ownerName" defaultValue={ownerName} maxLength={40} required />
              </Field>
              <button type="submit" className="btn btn-outline">
                Save
              </button>
            </Form>
            <p className="mt-3 text-sm text-steel">To have a PIN of your own that you can change, add yourself above as an Owner.</p>
          </Section>
        </>
      )}

      <PersonDialog editing={editing} all={all} me={me} suggestion={suggestion} onClose={() => setEditing(null)} />
    </>
  );
}

function Permissions({ optional }: { optional: { manager: Permission[]; cashier: Permission[] } }) {
  const roles = ["manager", "cashier"] as const;
  return (
    <Section title="What managers and cashiers can do" description="Switch extras on or off for everyone in that role. The owner can always do everything." className="mt-6">
      <Form method="post">
        <input type="hidden" name="intent" value="permissions" />
        <div className="grid gap-6 md:grid-cols-2">
          {roles.map((role) => (
            <fieldset key={role}>
              <legend className="font-semibold text-navy">{role === "manager" ? "Managers" : "Cashiers"}</legend>
              <p className="text-sm text-steel">{ROLE_INFO[role].description}</p>
              <ul className="mt-3 divide-y divide-line rounded-md border border-line">
                {BASE_PERMISSIONS[role].map((p) => (
                  <li key={p} className="flex items-center justify-between gap-3 px-3 py-2.5 text-sm">
                    <span className="text-navy">{PERMISSION_INFO[p]}</span>
                    <span className="flex items-center gap-1 text-xs text-steel">
                      <ShieldCheck className="size-3.5" aria-hidden />
                      Always
                    </span>
                  </li>
                ))}
                {OPTIONAL_PERMISSIONS[role].map((p) => (
                  <li key={p}>
                    <label htmlFor={`${role}:${p}`} className="flex cursor-pointer items-center justify-between gap-3 px-3 py-2.5 text-sm">
                      <span className="text-navy">{PERMISSION_INFO[p]}</span>
                      <Switch id={`${role}:${p}`} name={`${role}:${p}`} defaultChecked={optional[role].includes(p)} />
                    </label>
                  </li>
                ))}
              </ul>
            </fieldset>
          ))}
        </div>
        <p className="mt-3 text-sm text-steel">Without refunds or discounts, a cashier can still give one when a manager or the owner types their PIN at the till.</p>
        <button type="submit" className="btn btn-primary mt-4">
          Save what they can do
        </button>
      </Form>
    </Section>
  );
}

function PersonDialog({ editing, all, me, suggestion, onClose }: { editing: Editing | null; all: boolean; me: number | null; suggestion: string; onClose: () => void }) {
  // The form unmounts when the dialog closes, so each opening starts fresh
  // (with its own fetcher, without the last attempt's errors).
  return (
    <Dialog open={editing != null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92dvh] max-w-lg overflow-y-auto">
        {editing && <PersonForm editing={editing} all={all} me={me} suggestion={suggestion} onClose={onClose} />}
      </DialogContent>
    </Dialog>
  );
}

function PersonForm({ editing, all, me, suggestion, onClose }: { editing: Editing; all: boolean; me: number | null; suggestion: string; onClose: () => void }) {
  const fetcher = useFetcher<TeamResult>();
  const suggester = useFetcher<TeamResult>();
  const [pin, setPin] = useState(editing.kind === "edit" ? "" : suggestion);
  const [role, setRole] = useState<Role>(editing.kind === "add" ? "cashier" : editing.member.role);
  const [done, setDone] = useState<{ name: string; pin: string } | null>(null);
  const busy = fetcher.state !== "idle";
  const fieldError = fetcher.state === "idle" && fetcher.data && !fetcher.data.ok ? fetcher.data : null;
  const isMe = editing.kind !== "add" && editing.member.id === me;

  useEffect(() => {
    if (fetcher.state !== "idle" || !fetcher.data) return;
    if (fetcher.data.ok) {
      if (fetcher.data.pin && fetcher.data.name) setDone({ name: fetcher.data.name, pin: fetcher.data.pin });
      else {
        if (fetcher.data.message) toast.success(fetcher.data.message);
        onClose();
      }
    } else if (!fetcher.data.field) toast.error(fetcher.data.error);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetcher.state, fetcher.data]);

  useEffect(() => {
    if (suggester.state === "idle" && suggester.data?.ok && suggester.data.suggestion) setPin(suggester.data.suggestion);
  }, [suggester.state, suggester.data]);

  const title = editing.kind === "add" ? (all ? "Add a person" : "Add a cashier") : editing.kind === "pin" ? `New PIN for ${editing.member.name}` : `Edit ${editing.member.name}`;
  const roles: Role[] = all ? ["cashier", "manager", "owner"] : ["cashier"];

  if (done) {
    return (
      <>
        <DialogTitle className="stamp-sm text-xl text-navy">Tell {done.name} their PIN</DialogTitle>
        <DialogDescription className="text-steel">Say it to them in person. It isn't shown again, but you can always give them a new one.</DialogDescription>
        <div className="grid gap-5">
          <p className="price rounded-lg bg-navy py-5 text-center text-5xl tracking-[0.3em] text-white" aria-label={`PIN ${done.pin.split("").join(" ")}`}>
            {done.pin}
          </p>
          <button type="button" className="btn btn-primary" onClick={onClose}>
            Done
          </button>
        </div>
      </>
    );
  }

  return (
    <>
      <DialogTitle className="stamp-sm text-xl text-navy">{title}</DialogTitle>
      <DialogDescription className="text-steel">
        {editing.kind === "pin" ? "Their old PIN stops working and they're signed out everywhere." : "PINs are 4 digits, different for everyone."}
      </DialogDescription>
      <fetcher.Form method="post" className="grid gap-4">
        <input type="hidden" name="intent" value={editing.kind} />
        {editing.kind !== "add" && <input type="hidden" name="id" value={editing.member.id} />}

        {editing.kind !== "pin" && (
          <Field label="Name" htmlFor="person-name" hint="As it should appear on receipts: Amina, or Amina W." error={fieldError?.field === "name" ? fieldError.error : undefined}>
            <Input id="person-name" name="name" defaultValue={editing.kind === "edit" ? editing.member.name : ""} required maxLength={40} autoComplete="off" />
          </Field>
        )}

        {editing.kind !== "pin" && roles.length > 1 && (
          <fieldset className="grid gap-2" disabled={isMe}>
            <legend className="mb-1 text-sm font-medium text-navy">Role{isMe ? " (you can't change your own)" : ""}</legend>
            {roles.map((r) => (
              <label key={r} className={cn("flex cursor-pointer items-start gap-3 rounded-md border p-3", role === r ? "border-brand bg-brand-soft/50" : "border-line", isMe && "cursor-default opacity-70")}>
                <input type="radio" name="role" value={r} checked={role === r} onChange={() => setRole(r)} className="mt-1 accent-[var(--color-brand)]" />
                <span>
                  <span className="block text-sm font-semibold text-navy">{ROLE_INFO[r].label}</span>
                  <span className="block text-xs text-steel">{ROLE_INFO[r].description}</span>
                </span>
              </label>
            ))}
          </fieldset>
        )}

        {editing.kind !== "edit" && (
          <Field label="PIN" htmlFor="person-pin" hint="We've suggested one nobody else has. You can type your own." error={fieldError?.field === "pin" ? fieldError.error : undefined}>
            <div className="flex gap-2">
              <Input
                id="person-pin"
                name="pin"
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 4))}
                inputMode="numeric"
                autoComplete="off"
                required
                pattern="\d{4}"
                className="price w-32 text-center text-2xl tracking-[0.3em]"
              />
              <button type="button" className="btn btn-outline" disabled={suggester.state !== "idle"} onClick={() => suggester.submit({ intent: "suggest" }, { method: "post" })}>
                Suggest another
              </button>
            </div>
          </Field>
        )}

        <button type="submit" className="btn btn-primary" disabled={busy}>
          {editing.kind === "add" ? "Add to the team" : editing.kind === "pin" ? "Change PIN" : "Save"}
        </button>
      </fetcher.Form>
    </>
  );
}
