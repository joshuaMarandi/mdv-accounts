"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { friendly, type ActionResult } from "@/lib/actions";

const schema = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9_]{2,12}$/, "Code: 2 to 12 capital letters, digits or _"),
  name: z.string().trim().min(1, "Enter the name"),
  description: z.string().trim().optional(),
  lead_id: z.string().uuid().nullable().optional(),
  active: z.boolean(),
  members: z.array(z.string().uuid()),
});
export type ProjectValues = z.input<typeof schema>;

/** Add (no id) or change a project, and set who works on it. */
export async function saveProject(id: string | null, values: ProjectValues): Promise<ActionResult<{ id: string }>> {
  const parsed = schema.safeParse(values);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the form." };
  const v = parsed.data;
  const supabase = await createClient();
  const row = { code: v.code, name: v.name, description: v.description || null, lead_id: v.lead_id || null, active: v.active };
  let projectId = id;
  if (id) {
    const { data, error } = await supabase.from("projects").update(row).eq("id", id).select("id");
    if (error) return friendly(error);
    if (!data?.length) return { ok: false, error: "You do not have permission to change this project." };
  } else {
    const { data, error } = await supabase.from("projects").insert(row).select("id").single();
    if (error) return friendly(error);
    projectId = (data as { id: string }).id;
  }
  // Members: add the new ones, remove the ones taken off.
  const { data: current, error: mErr } = await supabase.from("project_members").select("user_id").eq("project_id", projectId!);
  if (mErr) return friendly(mErr);
  const had = new Set(((current ?? []) as { user_id: string }[]).map((m) => m.user_id));
  const want = new Set(v.members);
  const add = [...want].filter((u) => !had.has(u)).map((user_id) => ({ project_id: projectId!, user_id }));
  const remove = [...had].filter((u) => !want.has(u));
  if (add.length) {
    const { error } = await supabase.from("project_members").insert(add);
    if (error) return friendly(error);
  }
  if (remove.length) {
    const { error } = await supabase.from("project_members").delete().eq("project_id", projectId!).in("user_id", remove);
    if (error) return friendly(error);
  }
  revalidatePath("/settings/projects");
  return { ok: true, data: { id: projectId! } };
}
