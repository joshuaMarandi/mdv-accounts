import { apiRoute, callApi, need } from "@/lib/api/server";

/** POST /api/v1/quotations: a quotation for a customer of the app; send: true numbers and sends it. */
export const POST = apiRoute(async (ctx, { body }) => {
  need(body, "customer");
  if (!Array.isArray(body.lines) || !body.lines.length) need({}, "lines");
  return { status: 201, body: await callApi(ctx, "api_create_document", { p_type: "quotation", p: body }) };
});
