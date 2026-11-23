import type { PostgrestError } from "@supabase/supabase-js";

export type ActionResult<T = null> = { ok: true; data: T } | { ok: false; error: string };

/** A database error in plain words (permission, duplicates, the guards' own messages). */
export function friendly(error: PostgrestError | { message: string; code?: string; hint?: string } | null): { ok: false; error: string } {
  if (!error) return { ok: false, error: "Something went wrong." };
  if (error.code === "42501" && !error.message.startsWith("Only") && !error.message.startsWith("You")) return { ok: false, error: "You do not have permission to do that." };
  if (error.code === "23505") return { ok: false, error: "That already exists." };
  return { ok: false, error: error.message };
}
