import { ApiError, apiRoute, callApi } from "@/lib/api/server";
import { todayISO } from "@/lib/utils";

const ISO = /^\d{4}-\d{2}-\d{2}$/;

/** GET /api/v1/summary?from=YYYY-MM-DD&to=YYYY-MM-DD: invoiced, received, outstanding, subscriptions of the app's project. */
export const GET = apiRoute(async (ctx, { url }) => {
  const to = url.searchParams.get("to") ?? todayISO();
  const from = url.searchParams.get("from") ?? `${to.slice(0, 7)}-01`;
  if (!ISO.test(from) || !ISO.test(to)) throw new ApiError(422, "validation", "from and to are dates: YYYY-MM-DD");
  return { body: await callApi(ctx, "api_summary", { p_from: from, p_to: to }) };
});
