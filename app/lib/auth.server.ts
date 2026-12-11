// Staff sign-in with a 4-digit PIN.
//
// The owner's code is the OWNER_PIN secret: it always signs in as the owner
// and can't be removed from inside the app. Everyone else gets their own PIN
// under Dashboard → Team, stored as a salted SHA-256 hash. A PIN names the
// person, so no two people can share one.
//
// A session is a random token in an HTTP-only cookie; the database keeps only
// its hash. The role and permissions are read again on every request, so a
// change under Team (or removing someone) applies at once.
//
// Four digits can be guessed, so wrong PINs are limited: IP_FAILURES from one
// connection pauses it for 15 minutes, and DAY_FAILURES from anywhere pauses
// sign-in for a day on devices that have never signed in. Devices that have
// (the shop's till, the owner's phone) keep working.

import { createCookieSessionStorage, redirect } from "react-router";
import { getConfig, type AppConfig } from "./config.server";
import { clientIp, randomToken, sha256, sha256Hex, timingSafeEqual } from "./crypto.server";
import { can, homeFor, parseOptional, permissionsFor, ROLES, type Permission, type Role, type StaffUser } from "./roles";

const SESSION_COOKIE = "lhl_staff";
const DEVICE_COOKIE = "lhl_device";
const SESSION_DAYS = 30;
const IDLE_HOURS = 12;
const IP_FAILURES = 8;
const DAY_FAILURES = 40;

/* ───────────── Cookies ───────────── */

function readCookie(request: Request, name: string) {
  for (const part of (request.headers.get("Cookie") ?? "").split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) {
      const value = decodeURIComponent(rest.join("="));
      return /^[A-Za-z0-9_-]{20,80}$/.test(value) ? value : null;
    }
  }
  return null;
}

function cookie(request: Request, name: string, value: string, maxAge: number) {
  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  return `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

/* ───────────── PINs ───────────── */

export const PIN_RE = /^\d{4}$/;

export async function pinHash(salt: string, pin: string) {
  return sha256Hex(`${salt}:${pin}`);
}

async function same(a: string, b: string) {
  const [x, y] = await Promise.all([sha256(a), sha256(b)]);
  return timingSafeEqual(x, y);
}

/** Fingerprint of the current owner code. Sessions made with an older code stop working. */
async function codePrint(config: AppConfig) {
  return (await sha256Hex(`${config.sessionSecret}|owner|${config.ownerPin}`)).slice(0, 16);
}

type StaffRow = { id: number; name: string; role: string; pin_salt: string; pin_hash: string; is_active: number };

/** The active staff member with this PIN, if any. */
async function staffWithPin(db: D1Database, pin: string, opts: { includeInactive?: boolean } = {}) {
  const { results } = await db
    .prepare(`SELECT id, name, role, pin_salt, pin_hash, is_active FROM staff ${opts.includeInactive ? "" : "WHERE is_active = 1"}`)
    .all<StaffRow>();
  for (const row of results) {
    if (await same(await pinHash(row.pin_salt, pin), row.pin_hash)) return row;
  }
  return null;
}

/** Why a new PIN can't be used, or null if it can. */
export async function pinProblem(env: Env, pin: string, exceptStaffId?: number) {
  if (!PIN_RE.test(pin)) return "A PIN is 4 digits.";
  if (/^(\d)\1{3}$/.test(pin) || "0123456789".includes(pin) || "9876543210".includes(pin)) {
    return "That PIN is too easy to guess. Avoid repeated digits and runs like 1234.";
  }
  const config = getConfig(env);
  if (config.ownerPin && (await same(pin, config.ownerPin))) return "Someone else already uses that PIN. Choose another.";
  const holder = await staffWithPin(env.DB, pin, { includeInactive: true });
  if (holder && holder.id !== exceptStaffId) return "Someone else already uses that PIN. Choose another.";
  return null;
}

/** A random PIN nobody has, for "Suggest a PIN". */
export async function suggestPin(env: Env) {
  for (let i = 0; i < 40; i++) {
    const n = crypto.getRandomValues(new Uint16Array(1))[0] % 10_000;
    const pin = String(n).padStart(4, "0");
    if (!(await pinProblem(env, pin))) return pin;
  }
  return "";
}

/* ───────────── Permissions ───────────── */

async function optionalPermissions(db: D1Database) {
  const { results } = await db
    .prepare("SELECT key, value FROM settings WHERE key IN ('perm_manager', 'perm_cashier', 'owner_name')")
    .all<{ key: string; value: string }>();
  const get = (k: string) => results.find((r) => r.key === k)?.value;
  return {
    manager: parseOptional("manager", get("perm_manager")),
    cashier: parseOptional("cashier", get("perm_cashier")),
    ownerName: get("owner_name") || "Owner",
  };
}

function toUser(id: number | null, name: string, role: Role, optional: { manager: Permission[]; cashier: Permission[] }): StaffUser {
  return { id, name, role, permissions: permissionsFor(role, optional) };
}

/* ───────────── Signing in ───────────── */

export type SignInResult = { ok: true; user: StaffUser; headers: Headers } | { ok: false; error: string };

async function failuresFrom(db: D1Database, ip: string) {
  const r = await db
    .prepare("SELECT COUNT(*) AS n FROM login_events WHERE ip = ?1 AND outcome = 'bad_pin' AND created_at > datetime('now', '-15 minutes')")
    .bind(ip)
    .first<{ n: number }>();
  return r?.n ?? 0;
}

async function failuresToday(db: D1Database) {
  const r = await db
    .prepare("SELECT COUNT(*) AS n FROM login_events WHERE outcome = 'bad_pin' AND created_at > datetime('now', '-1 day')")
    .first<{ n: number }>();
  return r?.n ?? 0;
}

async function deviceTrusted(db: D1Database, request: Request) {
  const token = readCookie(request, DEVICE_COOKIE);
  if (!token) return false;
  return Boolean(await db.prepare("SELECT 1 FROM trusted_devices WHERE id = ?1").bind(await sha256Hex(token)).first());
}

function logStmt(db: D1Database, staffId: number | null, outcome: string, ip: string) {
  return db.prepare("INSERT INTO login_events (staff_id, outcome, ip) VALUES (?1, ?2, ?3)").bind(staffId, outcome, ip);
}

/**
 * Checks a PIN against the limits above. On success returns who it belongs to;
 * the caller decides what to do (sign in, or approve a refund).
 */
async function checkPin(env: Env, request: Request, pin: string): Promise<{ ok: true; user: StaffUser } | { ok: false; error: string }> {
  const db = env.DB;
  const ip = clientIp(request);
  if (!PIN_RE.test(pin)) return { ok: false, error: "Enter the 4 digits of your PIN." };

  const fromHere = await failuresFrom(db, ip);
  if (fromHere >= IP_FAILURES) {
    await logStmt(db, null, "locked", ip).run();
    return { ok: false, error: "Too many wrong PINs from this device. Wait 15 minutes, then try again." };
  }
  if ((await failuresToday(db)) >= DAY_FAILURES && !(await deviceTrusted(db, request))) {
    await logStmt(db, null, "paused", ip).run();
    return {
      ok: false,
      error: "PIN sign-in is paused on new devices after too many wrong tries today. Use the shop's till or a device you've signed in on before.",
    };
  }

  const config = getConfig(env);
  const optional = await optionalPermissions(db);
  if (config.ownerPin && (await same(pin, config.ownerPin))) {
    return { ok: true, user: toUser(null, optional.ownerName, "owner", optional) };
  }
  const row = await staffWithPin(db, pin);
  if (row && (ROLES as string[]).includes(row.role)) {
    return { ok: true, user: toUser(row.id, row.name, row.role as Role, optional) };
  }

  await db.batch([logStmt(db, null, "bad_pin", ip), db.prepare("DELETE FROM login_events WHERE created_at < datetime('now', '-90 days')")]);
  const left = IP_FAILURES - fromHere - 1;
  return { ok: false, error: left <= 3 ? `That PIN didn't match. ${left} ${left === 1 ? "try" : "tries"} left before a 15-minute pause.` : "That PIN didn't match. Try again." };
}

export async function signIn(env: Env, request: Request, pin: string): Promise<SignInResult> {
  const checked = await checkPin(env, request, pin);
  if (!checked.ok) return checked;
  const { user } = checked;
  const db = env.DB;
  const config = getConfig(env);
  const ip = clientIp(request);
  const token = randomToken(32);
  const device = readCookie(request, DEVICE_COOKIE) ?? randomToken(24);

  await db.batch([
    db
      .prepare(
        `INSERT INTO staff_sessions (id, staff_id, code_print, ip, user_agent, expires_at)
         VALUES (?1, ?2, ?3, ?4, ?5, datetime('now', ?6))`,
      )
      .bind(
        await sha256Hex(token),
        user.id,
        user.id == null ? await codePrint(config) : null,
        ip,
        request.headers.get("User-Agent")?.slice(0, 300) ?? null,
        `+${SESSION_DAYS} days`,
      ),
    db
      .prepare(
        `INSERT INTO trusted_devices (id) VALUES (?1)
         ON CONFLICT (id) DO UPDATE SET last_used_at = datetime('now')`,
      )
      .bind(await sha256Hex(device)),
    db.prepare("UPDATE staff SET last_login_at = datetime('now') WHERE id = ?1").bind(user.id ?? 0),
    logStmt(db, user.id, "success", ip),
    db.prepare(`DELETE FROM staff_sessions WHERE expires_at < datetime('now') OR last_seen_at < datetime('now', '-${IDLE_HOURS} hours')`),
  ]);

  const headers = new Headers();
  headers.append("Set-Cookie", cookie(request, SESSION_COOKIE, token, 60 * 60 * 24 * SESSION_DAYS));
  headers.append("Set-Cookie", cookie(request, DEVICE_COOKIE, device, 60 * 60 * 24 * 400));
  return { ok: true, user, headers };
}

/**
 * "A manager's PIN is needed": someone without the permission asks a person
 * who has it to type their PIN. Returns that person, or an error.
 */
export async function approveWithPin(env: Env, request: Request, pin: string, permission: Permission) {
  const checked = await checkPin(env, request, pin);
  if (!checked.ok) return checked;
  if (!can(checked.user, permission)) return { ok: false as const, error: `${checked.user.name} can't approve this. Ask the owner or a manager who can.` };
  return checked;
}

/* ───────────── Who is signed in ───────────── */

export async function getStaff(request: Request, env: Env): Promise<StaffUser | null> {
  const token = readCookie(request, SESSION_COOKIE);
  if (!token) return null;
  const id = await sha256Hex(token);
  const db = env.DB;
  const [session, settings] = await db.batch<Record<string, unknown>>([
    db
      .prepare(
        `SELECT s.staff_id, s.code_print, s.last_seen_at < datetime('now', '-10 minutes') AS stale, t.name, t.role, t.is_active
         FROM staff_sessions s LEFT JOIN staff t ON t.id = s.staff_id
         WHERE s.id = ?1 AND s.expires_at > datetime('now') AND s.last_seen_at > datetime('now', ?2)`,
      )
      .bind(id, `-${IDLE_HOURS} hours`),
    db.prepare("SELECT key, value FROM settings WHERE key IN ('perm_manager', 'perm_cashier', 'owner_name')"),
  ]);
  const row = session.results[0];
  if (!row) return null;
  const get = (k: string) => (settings.results as { key: string; value: string }[]).find((r) => r.key === k)?.value;
  const optional = { manager: parseOptional("manager", get("perm_manager")), cashier: parseOptional("cashier", get("perm_cashier")) };

  let user: StaffUser | null = null;
  if (row.staff_id == null) {
    const config = getConfig(env);
    if (config.ownerPin && row.code_print === (await codePrint(config))) user = toUser(null, get("owner_name") || "Owner", "owner", optional);
  } else if (row.is_active === 1 && (ROLES as string[]).includes(String(row.role))) {
    user = toUser(row.staff_id as number, row.name as string, row.role as Role, optional);
  }
  if (!user) return null;
  if (row.stale) await db.prepare("UPDATE staff_sessions SET last_seen_at = datetime('now') WHERE id = ?1").bind(id).run();
  return user;
}

/**
 * Call at the top of every staff loader and action. Not signed in: to the PIN
 * screen. Signed in without the permission: to their own home page.
 */
export async function requireStaff(request: Request, env: Env, permission?: Permission) {
  const user = await getStaff(request, env);
  if (!user) {
    const url = new URL(request.url);
    throw redirect(`/login?next=${encodeURIComponent(url.pathname + url.search)}`, {
      headers: readCookie(request, SESSION_COOKIE) ? { "Set-Cookie": cookie(request, SESSION_COOKIE, "", 0) } : undefined,
    });
  }
  if (permission && !can(user, permission)) {
    const home = homeFor(user);
    const here = new URL(request.url).pathname;
    // Avoid a loop when the home page itself needs the permission.
    throw redirect(here === home ? "/pos" : `${home}?denied=${permission}`);
  }
  return user;
}

export async function signOut(request: Request, env: Env) {
  const token = readCookie(request, SESSION_COOKIE);
  if (token) await env.DB.prepare("DELETE FROM staff_sessions WHERE id = ?1").bind(await sha256Hex(token)).run();
  return cookie(request, SESSION_COOKIE, "", 0);
}

/** Only send people back to staff pages after signing in. */
export function safeNext(next: string | null | undefined) {
  if (!next || next.startsWith("//") || next.startsWith("/\\")) return null;
  return /^\/(dashboard|pos)(\/|\?|$)/.test(next) ? next : null;
}

/* ───────────── Flash messages ("Saved", …) ───────────── */

function flashStorage(env: Env, request: Request) {
  const secret = getConfig(env).sessionSecret || "dev-only-not-secret";
  return createCookieSessionStorage<Record<string, never>, { toast: string }>({
    cookie: {
      name: "lhl_flash",
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      secure: new URL(request.url).protocol === "https:",
      secrets: [secret],
    },
  });
}

export async function redirectWithToast(request: Request, env: Env, to: string, message: string, init?: { headers?: Headers }) {
  const storage = flashStorage(env, request);
  const session = await storage.getSession(request.headers.get("Cookie"));
  session.flash("toast", `${Date.now()}|${message}`);
  const headers = new Headers(init?.headers);
  headers.append("Set-Cookie", await storage.commitSession(session));
  return redirect(to, { headers });
}

export async function takeToast(request: Request, env: Env) {
  const storage = flashStorage(env, request);
  const session = await storage.getSession(request.headers.get("Cookie"));
  const raw = session.get("toast") ?? null;
  const headers = new Headers();
  if (!raw) return { toast: null, headers };
  headers.set("Set-Cookie", await storage.commitSession(session));
  const [id, ...rest] = raw.split("|");
  return { toast: { id, message: rest.join("|") }, headers };
}
