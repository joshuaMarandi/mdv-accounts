import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";

/** Where a company's logo lives in the private "files" bucket (always a PNG, made in the browser). */
export const logoPath = (companyId: string) => `companies/${companyId}/logo.png`;

/** The company logo's bytes, or null when there is none (or storage is not set up). */
export async function companyLogoBytes(companyId: string | null | undefined): Promise<Uint8Array | null> {
  if (!companyId) return null;
  try {
    const { data, error } = await createAdminClient().storage.from("files").download(logoPath(companyId));
    if (error || !data) return null;
    return new Uint8Array(await data.arrayBuffer());
  } catch {
    return null;
  }
}

/** The logo as a data URL for PDFs, or null. */
export async function companyLogoDataUrl(companyId: string | null | undefined, hasLogo = true): Promise<string | null> {
  if (!hasLogo) return null;
  const bytes = await companyLogoBytes(companyId);
  return bytes ? `data:image/png;base64,${Buffer.from(bytes).toString("base64")}` : null;
}
