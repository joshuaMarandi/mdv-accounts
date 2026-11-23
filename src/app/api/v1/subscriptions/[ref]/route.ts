import { apiRoute, callApi } from "@/lib/api/server";

/** GET /api/v1/subscriptions/{id or external_id}: the subscription and its invoices. */
export const GET = apiRoute<{ ref: string }>(async (ctx, { params }) => ({
  body: await callApi(ctx, "api_get_subscription", { p_ref: decodeURIComponent(params.ref) }),
}));

/** PATCH /api/v1/subscriptions/{id or external_id}: change package, quantity or cycle (prorated), or { action: "cancel" | "resume" }. */
export const PATCH = apiRoute<{ ref: string }>(async (ctx, { body, params }) => ({
  body: await callApi(ctx, "api_update_subscription", { p_ref: decodeURIComponent(params.ref), p: body }),
}));
