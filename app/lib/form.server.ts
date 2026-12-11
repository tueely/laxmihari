// Small helpers shared by route actions.

import { data } from "react-router";

export type ActionResult = { ok: true; message?: string } | { ok: false; error: string; field?: string };

export function ok(message?: string) {
  return { ok: true as const, message };
}

export function fail(error: string, status = 400, field?: string) {
  return data({ ok: false as const, error, field }, status);
}

export function str(form: FormData, key: string, max = 500) {
  return String(form.get(key) ?? "")
    .trim()
    .slice(0, max);
}

export function checked(form: FormData, key: string) {
  const v = form.get(key);
  return v === "on" || v === "true" || v === "1";
}

export function intParam(value: unknown) {
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0) throw data("Not found", { status: 404 });
  return n;
}

/** A whole number from a form field, or null when empty. NaN when it isn't one. */
export function intField(form: FormData, key: string): number | null {
  const raw = str(form, key, 20).replace(/[,\s]/g, "");
  if (raw === "") return null;
  return /^-?\d{1,9}$/.test(raw) ? Number(raw) : Number.NaN;
}

export const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** "Cables & conduit" -> "cables-conduit" */
export function slugify(input: string) {
  return input
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

/** Reads a JSON field posted by a page (the till posts its sale this way). */
export function jsonField<T>(form: FormData, key: string): T | null {
  try {
    return JSON.parse(String(form.get(key) ?? "null")) as T;
  } catch {
    return null;
  }
}
