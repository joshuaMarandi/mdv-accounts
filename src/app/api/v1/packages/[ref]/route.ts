import { apiRoute, callApi } from "@/lib/api/server";

/** PUT /api/v1/packages/{external_id}: create or update a package (price, included units, trial). */
export const PUT = apiRoute<{ ref: string }>(async (ctx, { body, params }) => ({
  body: await callApi(ctx, "api_upsert_package", { p_external_id: decodeURIComponent(params.ref), p: body }),
}));
