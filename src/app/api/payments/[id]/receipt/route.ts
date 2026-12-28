import { createClient } from "@/lib/supabase/server";
import { getSession } from "@/lib/auth/session";
import { appUrl } from "@/lib/app-url";
import { buildReceiptPdf } from "@/lib/data/payments";

/** A payment's receipt as a PDF, for someone who may see the payment. */
export async function GET(_req: Request, { params }: RouteContext<"/api/payments/[id]/receipt">) {
  if (!(await getSession())) return new Response("Sign in first", { status: 401 });
  const { id } = await params;
  const r = await buildReceiptPdf(await createClient(), id, await appUrl());
  if (!r) return new Response("Not found", { status: 404 });
  return new Response(r.pdf, { headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${r.name}"`, "Cache-Control": "private, no-store" } });
}
