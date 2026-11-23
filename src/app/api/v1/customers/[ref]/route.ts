import { apiRoute, callApi } from "@/lib/api/server";

/** PUT /api/v1/customers/{external_id}: create or update the customer the app knows by this id. */
export const PUT = apiRoute<{ ref: string }>(async (ctx, { body, params }) => ({
  body: await callApi(ctx, "api_upsert_customer", { p_external_id: decodeURIComponent(params.ref), p: body }),
}));
