"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getSession } from "@/lib/auth/session";
import { friendly, type ActionResult } from "@/lib/actions";

const PNG = /^data:image\/png;base64,[A-Za-z0-9+/=]+$/;

/** Saves the user's signature (a PNG, drawn or uploaded). It is placed on documents they sign or approve. */
export async function saveSignature(image: string | null): Promise<ActionResult> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Sign in again." };
  if (image !== null) {
    if (!PNG.test(image)) return { ok: false, error: "The signature must be a PNG image." };
    if (image.length > 400_000) return { ok: false, error: "The signature image is too large. Draw it again or use a smaller picture." };
  }
  const supabase = await createClient();
  const { error } = await supabase.from("profiles").update({ signature_image: image }).eq("id", session.userId);
  if (error) return friendly(error);
  revalidatePath("/profile");
  return { ok: true, data: null };
}
