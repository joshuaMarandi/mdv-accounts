import { apiRoute, callApi, need } from "@/lib/api/server";

/** POST /api/v1/payments: a payment the app took. Pending until confirmed, unless the app is trusted for payments. */
export const POST = apiRoute(async (ctx, { body }) => {
  need(body, "customer");
  need(body, "amount");
  return { status: 201, body: await callApi(ctx, "api_report_payment", { p: body }) };
});
