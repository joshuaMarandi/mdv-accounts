import { createClient } from "@/lib/supabase/server";
import { appUrl } from "@/lib/app-url";
import { docDataFromPublic } from "@/lib/data/documents";
import { documentPdf } from "@/lib/pdf/documents";
import { todayISO } from "@/lib/utils";

/** The customer's PDF from the public link (no sign-in). */
export async function GET(req: Request, { params }: RouteContext<"/p/[token]/pdf">) {
  const { token } = await params;
  // Opening or downloading the PDF is recorded in the document's history.
  const { data } = await (await createClient()).rpc("public_document", { p_token: token, p_via: "pdf" });
  if (!data) return new Response("This link is not valid any more.", { status: 404 });
  const doc = docDataFromPublic(data as Record<string, unknown>, await appUrl(), token);
  const pdf = await documentPdf(doc, todayISO());
  return new Response(pdf, { headers: { "Content-Type": "application/pdf", "Content-Disposition": `${new URL(req.url).searchParams.has("download") ? "attachment" : "inline"}; filename="${doc.document.number ?? "document"}.pdf"`, "Cache-Control": "private, no-store" } });
}
