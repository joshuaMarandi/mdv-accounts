import "server-only";
import { createClient } from "@/lib/supabase/server";
import { friendly, type ActionResult } from "@/lib/actions";

/** Calls a database function with the user's session; errors in plain words. */
export async function rpc<T = unknown>(fn: string, args: Record<string, unknown>): Promise<ActionResult<T>> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc(fn, args);
  if (error) return friendly(error);
  return { ok: true, data: data as T };
}
