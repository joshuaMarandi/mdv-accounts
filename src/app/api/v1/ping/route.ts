import { apiRoute } from "@/lib/api/server";

/** GET /api/v1/ping: checks the key. */
export const GET = apiRoute(async (ctx) => ({ body: { ok: true, app: ctx.appSlug, name: ctx.appName, mode: ctx.mode, livemode: ctx.mode === "live" } }));
