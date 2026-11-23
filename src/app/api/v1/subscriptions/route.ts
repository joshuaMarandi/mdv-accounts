import { apiRoute, callApi, need } from "@/lib/api/server";

/** POST /api/v1/subscriptions: start a subscription (customer and package by id or external id). */
export const POST = apiRoute(async (ctx, { body }) => {
  need(body, "customer");
  need(body, "package");
  return { status: 201, body: await callApi(ctx, "api_create_subscription", { p: body }) };
});
