"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { friendly, type ActionResult } from "@/lib/actions";
import { ACTIONS, SCOPES } from "@/lib/permissions";

const grantSchema = z.object({ resource_key: z.string(), actions: z.array(z.enum(ACTIONS)), scope: z.enum(SCOPES) });

/** Saves a role's grants: a resource with no action ticked loses its grant (it then follows its parent). */
export async function saveRoleGrants(roleId: string, grants: z.input<typeof grantSchema>[]): Promise<ActionResult> {
  const parsed = z.array(grantSchema).safeParse(grants);
  if (!parsed.success) return { ok: false, error: "Check the permissions." };
  const supabase = await createClient();
  const keep = parsed.data.filter((g) => g.actions.length > 0);
  const drop = parsed.data.filter((g) => g.actions.length === 0).map((g) => g.resource_key);
  if (keep.length) {
    const { error } = await supabase.from("role_grants").upsert(keep.map((g) => ({ role_id: roleId, ...g })), { onConflict: "role_id,resource_key" });
    if (error) return friendly(error);
  }
  if (drop.length) {
    const { error } = await supabase.from("role_grants").delete().eq("role_id", roleId).in("resource_key", drop);
    if (error) return friendly(error);
  }
  revalidatePath("/settings/roles");
  revalidatePath("/", "layout");
  return { ok: true, data: null };
}
