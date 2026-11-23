import { createClient } from "@/lib/supabase/server";
import { getSession } from "@/lib/auth/session";
import { appUrl } from "@/lib/app-url";
import { loadDocData } from "@/lib/data/documents";
import { documentPdf } from "@/lib/pdf/documents";
import { todayISO } from "@/lib/utils";

/** A document as a PDF, for someone who may see it. */
export async function GET(_req: Request, { params }: RouteContext<"/api/documents/[id]/pdf">) {
  const session = await getSession();
  if (!session) return new Response("Sign in first", { status: 401 });
  const { id } = await params;
  const data = await loadDocData(await createClient(), id, await appUrl());
  if (!data) return new Response("Not found", { status: 404 });
  const pdf = await documentPdf(data, todayISO());
  const name = `${data.document.number ?? `draft-${data.document.type}`}.pdf`;
  return new Response(pdf, { headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${name}"`, "Cache-Control": "private, no-store" } });
}
