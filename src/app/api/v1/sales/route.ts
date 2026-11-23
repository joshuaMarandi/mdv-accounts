import { apiRoute, callApi, need } from "@/lib/api/server";

/** POST /api/v1/sales: a one-off sale. The customer (object, created if new) and lines; invoice: "draft" | "send" | "paid". */
export const POST = apiRoute(async (ctx, { body }) => {
  need(body, "customer");
  if (!Array.isArray(body.lines) || !body.lines.length) need({}, "lines");
  return { status: 201, body: await callApi(ctx, "api_record_sale", { p: body }) };
});
