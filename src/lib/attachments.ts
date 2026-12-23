import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";

/** Files people attach (proof of payment): PDF or a photo, at most 5 MB. */
export const PROOF_TYPES = ["application/pdf", "image/png", "image/jpeg", "image/webp", "image/heic", "image/heif"];
export const PROOF_MAX = 5 * 1024 * 1024;

export function checkProof(file: unknown): { ok: true; file: File } | { ok: false; error: string } {
  if (!(file instanceof File) || !file.size) return { ok: false, error: "Attach the proof of payment (a PDF or a photo)." };
  if (!PROOF_TYPES.includes(file.type)) return { ok: false, error: "Proof of payment must be a PDF or an image (PNG, JPG, WebP, HEIC)." };
  if (file.size > PROOF_MAX) return { ok: false, error: "Proof of payment must be under 5 MB." };
  return { ok: true, file };
}

/**
 * Stores a file in the private "files" bucket and records it in attachments. Callers check the user's
 * permission first (with their own client); this writes with the service key.
 */
export async function storeAttachment(a: { companyId: string; table: string; rowId: string; label: string; file: File; userId: string }): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const admin = createAdminClient();
  const safe = a.file.name.replace(/[^\w.\-]+/g, "_").slice(-80) || "file";
  const path = `${a.table}/${a.companyId}/${a.rowId}/${crypto.randomUUID()}-${safe}`;
  const { error: upErr } = await admin.storage.from("files").upload(path, a.file, { contentType: a.file.type, upsert: false });
  if (upErr) return { ok: false, error: upErr.message };
  const { data, error } = await admin
    .from("attachments")
    .insert({ company_id: a.companyId, table_name: a.table, row_id: a.rowId, label: a.label, file_name: a.file.name.slice(0, 200), path, mime_type: a.file.type, size_bytes: a.file.size, created_by: a.userId, updated_by: a.userId })
    .select("id")
    .single();
  if (error) {
    await admin.storage.from("files").remove([path]);
    return { ok: false, error: error.message };
  }
  return { ok: true, id: (data as { id: string }).id };
}
