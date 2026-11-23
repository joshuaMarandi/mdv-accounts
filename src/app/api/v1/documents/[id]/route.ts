import { ApiError, apiRoute, callApi } from "@/lib/api/server";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** GET /api/v1/documents/{id}: an invoice or quotation of the app, with lines and balance. */
export const GET = apiRoute<{ id: string }>(async (ctx, { params }) => {
  if (!UUID.test(params.id)) throw new ApiError(404, "document_not_found", "document not found");
  return { body: await callApi(ctx, "api_get_document", { p_id: params.id }) };
});
