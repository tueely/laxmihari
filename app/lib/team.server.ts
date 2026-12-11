// The team: everyone who signs in with their own PIN, and what managers and
// cashiers are allowed to do. The owner's own code (OWNER_PIN) isn't stored
// here and can't be changed from the app.

import { pinHash, pinProblem } from "./auth.server";
import { randomToken } from "./crypto.server";
import { activityStmt, bool, iso, saveSettingsStatements } from "./db.server";
import { OPTIONAL_PERMISSIONS, ROLE_INFO, ROLES, type Permission, type Role } from "./roles";

type Row = Record<string, unknown>;

export type StaffMember = {
  id: number;
  name: string;
  role: Role;
  isActive: boolean;
  addedBy: string;
  lastLoginAt: string | null;
  createdAt: string;
};

export async function listStaff(db: D1Database): Promise<StaffMember[]> {
  const { results } = await db
    .prepare("SELECT id, name, role, is_active, added_by, last_login_at, created_at FROM staff ORDER BY is_active DESC, CASE role WHEN 'owner' THEN 0 WHEN 'manager' THEN 1 ELSE 2 END, name")
    .all<Row>();
  return results.map((r) => ({
    id: r.id as number,
    name: r.name as string,
    role: r.role as Role,
    isActive: bool(r.is_active),
    addedBy: (r.added_by as string) ?? "",
    lastLoginAt: iso(r.last_login_at),
    createdAt: iso(r.created_at)!,
  }));
}

function cleanName(name: string) {
  return name.trim().replace(/\s+/g, " ").slice(0, 40);
}

export async function addStaff(env: Env, input: { name: string; role: string; pin: string }, actor: string) {
  const name = cleanName(input.name);
  if (name.length < 2) return { ok: false as const, error: "Enter their name, as it should appear on receipts.", field: "name" };
  if (!(ROLES as string[]).includes(input.role)) return { ok: false as const, error: "Choose a role.", field: "role" };
  const problem = await pinProblem(env, input.pin);
  if (problem) return { ok: false as const, error: problem, field: "pin" };
  const salt = randomToken(12);
  await env.DB.batch([
    env.DB.prepare("INSERT INTO staff (name, role, pin_salt, pin_hash, added_by) VALUES (?1, ?2, ?3, ?4, ?5)").bind(name, input.role, salt, await pinHash(salt, input.pin), actor),
    activityStmt(env.DB, actor, "Added to the team", `${name} (${ROLE_INFO[input.role as Role].label})`),
  ]);
  return { ok: true as const, message: `${name} can now sign in with their PIN.` };
}

export async function getStaffMember(db: D1Database, id: number) {
  return (await listStaff(db)).find((s) => s.id === id) ?? null;
}

export async function updateStaff(env: Env, id: number, input: { name: string; role: string }, actor: string) {
  const member = await getStaffMember(env.DB, id);
  if (!member) return { ok: false as const, error: "That person isn't on the team." };
  const name = cleanName(input.name);
  if (name.length < 2) return { ok: false as const, error: "Enter their name.", field: "name" };
  if (!(ROLES as string[]).includes(input.role)) return { ok: false as const, error: "Choose a role.", field: "role" };
  await env.DB.batch([
    env.DB.prepare("UPDATE staff SET name = ?2, role = ?3, updated_at = datetime('now') WHERE id = ?1").bind(id, name, input.role),
    activityStmt(
      env.DB,
      actor,
      "Changed a team member",
      member.role !== input.role ? `${name}: ${ROLE_INFO[member.role].label} → ${ROLE_INFO[input.role as Role].label}` : `${member.name} → ${name}`,
    ),
  ]);
  return { ok: true as const, message: `Saved ${name}.` };
}

export async function resetPin(env: Env, id: number, pin: string, actor: string) {
  const member = await getStaffMember(env.DB, id);
  if (!member) return { ok: false as const, error: "That person isn't on the team." };
  const problem = await pinProblem(env, pin, id);
  if (problem) return { ok: false as const, error: problem, field: "pin" };
  const salt = randomToken(12);
  await env.DB.batch([
    env.DB.prepare("UPDATE staff SET pin_salt = ?2, pin_hash = ?3, updated_at = datetime('now') WHERE id = ?1").bind(id, salt, await pinHash(salt, pin)),
    // Their old sessions end, so a lost or shared PIN stops working everywhere.
    env.DB.prepare("DELETE FROM staff_sessions WHERE staff_id = ?1").bind(id),
    activityStmt(env.DB, actor, "Changed a PIN", member.name),
  ]);
  return { ok: true as const, message: `${member.name}'s new PIN works now. They've been signed out elsewhere.` };
}

export async function setStaffActive(db: D1Database, id: number, active: boolean, actor: string) {
  const member = await getStaffMember(db, id);
  if (!member) return { ok: false as const, error: "That person isn't on the team." };
  await db.batch([
    db.prepare("UPDATE staff SET is_active = ?2, updated_at = datetime('now') WHERE id = ?1").bind(id, active ? 1 : 0),
    ...(active ? [] : [db.prepare("DELETE FROM staff_sessions WHERE staff_id = ?1").bind(id)]),
    activityStmt(db, actor, active ? "Let back in" : "Paused sign-in", member.name),
  ]);
  return { ok: true as const, message: active ? `${member.name} can sign in again.` : `${member.name} can't sign in until you let them back in.` };
}

export async function removeStaff(db: D1Database, id: number, actor: string) {
  const member = await getStaffMember(db, id);
  if (!member) return { ok: false as const, error: "That person isn't on the team." };
  await db.batch([
    db.prepare("DELETE FROM staff_sessions WHERE staff_id = ?1").bind(id),
    db.prepare("DELETE FROM staff WHERE id = ?1").bind(id),
    activityStmt(db, actor, "Removed from the team", `${member.name} (${ROLE_INFO[member.role].label})`),
  ]);
  return { ok: true as const, message: `${member.name} has been removed. Their past sales keep their name.` };
}

export async function savePermissions(db: D1Database, input: { manager: Permission[]; cashier: Permission[] }, actor: string) {
  const keep = (role: "manager" | "cashier") => OPTIONAL_PERMISSIONS[role].filter((p) => input[role].includes(p));
  await db.batch([
    ...saveSettingsStatements(db, { perm_manager: keep("manager").join(","), perm_cashier: keep("cashier").join(",") }),
    activityStmt(db, actor, "Changed what managers and cashiers can do", `Managers: ${keep("manager").join(", ") || "basics only"}. Cashiers: ${keep("cashier").join(", ") || "basics only"}.`),
  ]);
}
