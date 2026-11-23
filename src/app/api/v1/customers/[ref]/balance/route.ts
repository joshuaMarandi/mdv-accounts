import { apiRoute, callApi } from "@/lib/api/server";

/** GET /api/v1/customers/{id or external_id}/balance: outstanding, overdue, credit (TZS). */
export const GET = apiRoute<{ ref: string }>(async (ctx, { params }) => ({
  body: await callApi(ctx, "api_customer_balance", { p_ref: decodeURIComponent(params.ref) }),
}));
