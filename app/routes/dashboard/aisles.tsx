// Aisles: the groups the website and the till sort products into.

import { ArrowDown, ArrowUp, EyeOff, Pencil, Plus, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { Form, Link, useFetcher } from "react-router";
import { Field, ImageField, PageHeader, useActionToast } from "~/components/staff/common";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "~/components/ui/dialog";
import { Input } from "~/components/ui/input";
import { Textarea } from "~/components/ui/textarea";
import { requireStaff } from "~/lib/auth.server";
import { toCategory } from "~/lib/db.server";
import { fail, ok, str } from "~/lib/form.server";
import { resolveImage } from "~/lib/media.server";
import { deleteCategory, moveCategory, saveCategory } from "~/lib/products.server";
import { actorLabel } from "~/lib/roles";
import type { Route } from "./+types/aisles";

export async function loader({ request, context }: Route.LoaderArgs) {
  const env = context.cloudflare.env;
  await requireStaff(request, env, "products");
  const { results } = await env.DB.prepare(
    `SELECT c.*, (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id AND p.is_active = 1) AS active,
       (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id AND p.is_active = 1 AND p.is_online = 1) AS online
     FROM categories c ORDER BY c.sort_order, c.id`,
  ).all<Record<string, unknown>>();
  return { aisles: results.map((r) => ({ ...toCategory(r), active: r.active as number, online: r.online as number })) };
}

export async function action({ request, context }: Route.ActionArgs) {
  const env = context.cloudflare.env;
  const user = await requireStaff(request, env, "products");
  const actor = actorLabel(user);
  const form = await request.formData();
  const intent = form.get("intent");
  const id = Number(form.get("id")) || undefined;
  if (intent === "move" && id) {
    await moveCategory(env.DB, id, form.get("direction") === "up" ? "up" : "down");
    return ok();
  }
  if (intent === "delete" && id) {
    const problem = await deleteCategory(env.DB, id, actor);
    return problem ? fail(problem) : ok("Aisle deleted");
  }
  if (intent === "save") {
    const image = await resolveImage(env, form);
    if ("error" in image) return fail(image.error);
    const problem = await saveCategory(env.DB, { id, name: str(form, "name", 60), description: str(form, "description", 300), imageUrl: image.imageUrl, isVisible: form.get("isVisible") === "on" }, actor);
    return problem ? fail(problem) : ok(id ? "Aisle saved" : "Aisle added");
  }
  return fail("Unknown action.");
}

export const meta: Route.MetaFunction = () => [{ title: "Aisles | Laxmi Hari" }];

type Aisle = Route.ComponentProps["loaderData"]["aisles"][number];

export default function Aisles({ loaderData, actionData }: Route.ComponentProps) {
  const { aisles } = loaderData;
  const [editing, setEditing] = useState<Aisle | "new" | null>(null);
  const saver = useFetcher<typeof action>();
  useActionToast(actionData);
  useActionToast(saver.data);
  // Close the dialog once the save worked; keep it open (with the typing) if it didn't.
  useEffect(() => {
    if (saver.state === "idle" && saver.data?.ok) setEditing(null);
  }, [saver.state, saver.data]);

  return (
    <>
      <PageHeader title="Aisles" description="The order here is the order on the website and the till. Hidden aisles stay on the till but leave the website.">
        <button type="button" className="btn btn-primary" onClick={() => setEditing("new")}>
          <Plus className="size-4" aria-hidden />
          Add an aisle
        </button>
      </PageHeader>

      <ul className="divide-y divide-line rounded-lg border border-line bg-white">
        {aisles.map((a, i) => (
          <li key={a.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
            <div className="flex flex-col">
              <Form method="post">
                <input type="hidden" name="intent" value="move" />
                <input type="hidden" name="id" value={a.id} />
                <input type="hidden" name="direction" value="up" />
                <button type="submit" disabled={i === 0} className="flex size-7 items-center justify-center rounded text-steel hover:bg-brand-soft disabled:opacity-30" aria-label={`Move ${a.name} up`}>
                  <ArrowUp className="size-4" aria-hidden />
                </button>
              </Form>
              <Form method="post">
                <input type="hidden" name="intent" value="move" />
                <input type="hidden" name="id" value={a.id} />
                <input type="hidden" name="direction" value="down" />
                <button type="submit" disabled={i === aisles.length - 1} className="flex size-7 items-center justify-center rounded text-steel hover:bg-brand-soft disabled:opacity-30" aria-label={`Move ${a.name} down`}>
                  <ArrowDown className="size-4" aria-hidden />
                </button>
              </Form>
            </div>
            <div className="size-14 shrink-0 overflow-hidden rounded-md bg-brand-soft">{a.imageUrl && <img src={a.imageUrl} alt="" className="size-full object-cover" />}</div>
            <div className="min-w-0 flex-1">
              <p className="font-semibold text-navy">
                {a.name}
                {!a.isVisible && (
                  <span className="ml-2 inline-flex items-center gap-1 rounded bg-paper px-1.5 py-0.5 text-xs font-normal text-steel">
                    <EyeOff className="size-3" aria-hidden />
                    Hidden from the website
                  </span>
                )}
              </p>
              <p className="text-sm text-steel">
                <Link to={`/dashboard/products?aisle=${a.id}`} className="hover:text-brand hover:underline">
                  {a.active} products
                </Link>
                , {a.online} on the website
              </p>
            </div>
            <div className="flex gap-1">
              <button type="button" className="btn btn-outline h-9 min-h-9 px-3 text-sm" onClick={() => setEditing(a)}>
                <Pencil className="size-3.5" aria-hidden />
                Edit
              </button>
              <Form method="post" onSubmit={(e) => !confirm(`Delete the aisle ${a.name}?`) && e.preventDefault()}>
                <input type="hidden" name="intent" value="delete" />
                <input type="hidden" name="id" value={a.id} />
                <button type="submit" className="flex size-9 items-center justify-center rounded-md text-steel hover:bg-signal-soft hover:text-signal" aria-label={`Delete ${a.name}`}>
                  <Trash2 className="size-4" aria-hidden />
                </button>
              </Form>
            </div>
          </li>
        ))}
      </ul>

      <Dialog open={editing != null} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent className="max-h-[92dvh] max-w-xl overflow-y-auto">
          <DialogTitle className="stamp-sm text-xl text-navy">{editing === "new" ? "Add an aisle" : `Edit ${editing?.name ?? ""}`}</DialogTitle>
          <DialogDescription className="text-steel">Customers browse the website by aisle.</DialogDescription>
          {editing && (
            <saver.Form method="post" encType="multipart/form-data" className="grid gap-4">
              <input type="hidden" name="intent" value="save" />
              {editing !== "new" && <input type="hidden" name="id" value={editing.id} />}
              <Field label="Name" htmlFor="aisle-name">
                <Input id="aisle-name" name="name" defaultValue={editing === "new" ? "" : editing.name} required maxLength={60} />
              </Field>
              <Field label="Description" htmlFor="aisle-description" hint="One or two sentences, shown at the top of the aisle">
                <Textarea id="aisle-description" name="description" defaultValue={editing === "new" ? "" : editing.description} rows={2} maxLength={300} />
              </Field>
              <ImageField defaultUrl={editing === "new" ? null : editing.imageUrl} idPrefix="aisle-" />
              <label className="flex items-center gap-2 text-sm text-navy">
                <input type="checkbox" name="isVisible" defaultChecked={editing === "new" ? true : editing.isVisible} className="size-4 accent-[var(--color-brand)]" />
                Show this aisle on the website
              </label>
              <button type="submit" className="btn btn-primary" disabled={saver.state !== "idle"}>
                {editing === "new" ? "Add aisle" : "Save"}
              </button>
            </saver.Form>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
