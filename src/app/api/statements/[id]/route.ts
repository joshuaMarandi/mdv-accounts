import { createClient } from "@/lib/supabase/server";
import { getSession } from "@/lib/auth/session";
import { buildStatementPdf, type StatementRow } from "@/lib/data/payments";

const day = (v: string | null, fallback: string) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : fallback);

/** A customer's statement as a PDF for ?from=&to= (row security decides what it holds). */
export async function GET(req: Request, { params }: RouteContext<"/api/statements/[id]">) {
  if (!(await getSession())) return new Response("Sign in first", { status: 401 });
  const { id } = await params;
  const url = new URL(req.url);
  const today = new Date().toISOString().slice(0, 10);
  const from = day(url.searchParams.get("from"), `${today.slice(0, 4)}-01-01`);
  const to = day(url.searchParams.get("to"), today);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("customer_statement", { p_customer: id, p_from: from, p_to: to });
  if (error) return new Response(error.message, { status: 400 });
  const r = await buildStatementPdf(supabase, null, id, from, to, (data ?? []) as StatementRow[]);
  return new Response(r.pdf, { headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${r.name}"`, "Cache-Control": "private, no-store" } });
}
