import { createClient } from "@/lib/supabase/server";
import { appUrl } from "@/lib/app-url";
import { receiptFromPublic } from "@/lib/data/payments";
import { receiptPdf } from "@/lib/pdf/documents";
import { todayISO } from "@/lib/utils";

/** The receipt's PDF from its public link (no sign-in). */
export async function GET(req: Request, { params }: RouteContext<"/rc/[token]/pdf">) {
  const { token } = await params;
  const { data } = await (await createClient()).rpc("public_receipt", { p_token: token });
  if (!data) return new Response("This link is not valid any more.", { status: 404 });
  const r = receiptFromPublic(data as Record<string, unknown>, await appUrl(), token);
  const pdf = await receiptPdf(r, todayISO());
  return new Response(pdf, { headers: { "Content-Type": "application/pdf", "Content-Disposition": `${new URL(req.url).searchParams.has("download") ? "attachment" : "inline"}; filename="${r.payment.receipt_number ?? "receipt"}.pdf"`, "Cache-Control": "private, no-store" } });
}
