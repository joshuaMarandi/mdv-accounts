import { ApiError, apiRoute, callApi } from "@/lib/api/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadDocData } from "@/lib/data/documents";
import { documentPdf } from "@/lib/pdf/documents";
import { todayISO } from "@/lib/utils";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** GET /api/v1/documents/{id}/pdf: the PDF of a document the app may see. */
export const GET = apiRoute<{ id: string }>(async (ctx, { params }) => {
  if (!UUID.test(params.id)) throw new ApiError(404, "document_not_found", "document not found");
  await callApi(ctx, "api_get_document", { p_id: params.id }); // may the app see it?
  const data = await loadDocData(createAdminClient(), params.id, process.env.NEXT_PUBLIC_APP_URL?.replace(/\/+$/, "") ?? null);
  if (!data) throw new ApiError(404, "document_not_found", "document not found");
  const pdf = await documentPdf(data, todayISO());
  const name = `${data.document.number ?? `draft-${data.document.type}`}.pdf`;
  return { body: null, raw: new Response(pdf, { headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${name}"`, "Cache-Control": "private, no-store" } }) };
});
