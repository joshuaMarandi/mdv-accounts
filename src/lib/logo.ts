import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";

/** Where a company's logo lives in the private "files" bucket (always a PNG, made in the browser). */
export const logoPath = (companyId: string) => `companies/${companyId}/logo.png`;
/** Where a project's own logo lives (used on that project's documents instead of the company logo). */
export const projectLogoPath = (projectId: string) => `projects/${projectId}/logo.png`;

async function bytesAt(path: string): Promise<Uint8Array | null> {
  try {
    const { data, error } = await createAdminClient().storage.from("files").download(path);
    if (error || !data) return null;
    return new Uint8Array(await data.arrayBuffer());
  } catch {
    return null;
  }
}

/** The company logo's bytes, or null when there is none (or storage is not set up). */
export async function companyLogoBytes(companyId: string | null | undefined): Promise<Uint8Array | null> {
  return companyId ? bytesAt(logoPath(companyId)) : null;
}

/** A project's own logo, or null when it has none. */
export async function projectLogoBytes(projectId: string | null | undefined): Promise<Uint8Array | null> {
  return projectId ? bytesAt(projectLogoPath(projectId)) : null;
}

/** The logo for a document or email: the project's own when it has one, else the company's. */
export async function brandLogoBytes(companyId: string | null | undefined, projectId?: string | null): Promise<Uint8Array | null> {
  return (await projectLogoBytes(projectId)) ?? (await companyLogoBytes(companyId));
}

/** The logo as a data URL for PDFs, or null. With logoProjectId, the project's logo is used. */
export async function companyLogoDataUrl(companyId: string | null | undefined, hasLogo = true, logoProjectId?: string | null): Promise<string | null> {
  if (!hasLogo) return null;
  const bytes = logoProjectId ? await brandLogoBytes(companyId, logoProjectId) : await companyLogoBytes(companyId);
  return bytes ? `data:image/png;base64,${Buffer.from(bytes).toString("base64")}` : null;
}
