import "server-only";
import { createHash } from "node:crypto";
import { after } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { dispatchWebhooks } from "@/lib/api/webhooks";

/**
 * The integration API (/api/v1): an app sends `Authorization: Bearer mdv_live_...` (or mdv_test_... for the
 * sandbox). Each call is logged, limited to 120 a minute per key, and a write sent again with the same
 * `Idempotency-Key` returns the first answer instead of doing it twice.
 */
export type ApiContext = { appId: string; appSlug: string; appName: string; companyId: string; keyId: string; mode: "live" | "test" };

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

const RATE_LIMIT = 120;
const buckets = new Map<string, { start: number; count: number }>();

export const hashKey = (key: string) => createHash("sha256").update(key).digest("hex");

function rateLimited(keyId: string): { limited: boolean; remaining: number; reset: number } {
  const now = Date.now();
  const b = buckets.get(keyId);
  if (!b || now - b.start >= 60_000) {
    buckets.set(keyId, { start: now, count: 1 });
    if (buckets.size > 5000) for (const [k, v] of buckets) if (now - v.start >= 60_000) buckets.delete(k);
    return { limited: false, remaining: RATE_LIMIT - 1, reset: Math.ceil((now + 60_000) / 1000) };
  }
  b.count++;
  return { limited: b.count > RATE_LIMIT, remaining: Math.max(RATE_LIMIT - b.count, 0), reset: Math.ceil((b.start + 60_000) / 1000) };
}

async function authenticate(request: Request): Promise<ApiContext> {
  const header = request.headers.get("authorization") ?? "";
  const key = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!/^mdv_(live|test)_[A-Za-z0-9]{20,}$/.test(key)) throw new ApiError(401, "invalid_key", "Send your API key as: Authorization: Bearer mdv_live_...");
  const { data } = await createAdminClient()
    .from("api_keys")
    .select("id, mode, revoked_at, company_id, connected_apps!inner(id, slug, name, active, deleted_at)")
    .eq("key_hash", hashKey(key))
    .maybeSingle();
  const row = data as unknown as { id: string; mode: "live" | "test"; revoked_at: string | null; company_id: string; connected_apps: { id: string; slug: string; name: string; active: boolean; deleted_at: string | null } } | null;
  if (!row || row.revoked_at || !row.connected_apps.active || row.connected_apps.deleted_at) throw new ApiError(401, "invalid_key", "This API key is not valid, or it was revoked.");
  return { appId: row.connected_apps.id, appSlug: row.connected_apps.slug, appName: row.connected_apps.name, companyId: row.company_id, keyId: row.id, mode: row.mode };
}

/** Database errors to HTTP: the hint the function raised says what went wrong. */
function fromDb(error: { message: string; code?: string; hint?: string | null }): ApiError {
  const hint = error.hint ?? "";
  if (hint === "permission_denied" || hint === "app_inactive" || error.code === "42501") return new ApiError(403, hint || "forbidden", error.message);
  if (hint.endsWith("_not_found") || error.code === "P0002") return new ApiError(404, hint || "not_found", error.message);
  if (error.code === "23505") return new ApiError(409, "conflict", "This already exists.");
  if (hint || error.code?.startsWith("22") || error.code?.startsWith("23")) return new ApiError(422, hint || "validation", error.message);
  return new ApiError(500, "server_error", "Something went wrong on our side. Try again; the request id is in the log.");
}

/** Calls one of the api_* database functions as the app. */
export async function callApi<T = unknown>(ctx: ApiContext, fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await createAdminClient().rpc(fn, { p_app: ctx.appId, p_mode: ctx.mode, ...args });
  if (error) throw fromDb(error);
  return data as T;
}

type Handler = (ctx: ApiContext, input: { body: Record<string, unknown>; url: URL; params: Record<string, string> }) => Promise<{ status?: number; body: unknown; raw?: Response }>;

function json(status: number, body: unknown, headers: Record<string, string> = {}) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store", ...headers } });
}

/**
 * Wraps an /api/v1 route: authentication, rate limit, idempotency, JSON body, errors as
 * { error: { code, message } }, the request log, and webhooks sent after the answer.
 */
export function apiRoute<P extends Record<string, string> = Record<string, string>>(handler: Handler) {
  return async (request: Request, context: { params: Promise<P> }): Promise<Response> => {
    const started = Date.now();
    const url = new URL(request.url);
    const method = request.method.toUpperCase();
    let ctx: ApiContext | null = null;
    let status = 500;
    let code: string | null = null;
    const idemKey = method !== "GET" ? request.headers.get("idempotency-key")?.trim() || null : null;
    const admin = createAdminClient();
    let limitHeaders: Record<string, string> = {};
    try {
      ctx = await authenticate(request);
      const rl = rateLimited(ctx.keyId);
      limitHeaders = { "RateLimit-Limit": String(RATE_LIMIT), "RateLimit-Remaining": String(rl.remaining), "RateLimit-Reset": String(rl.reset) };
      if (rl.limited) throw new ApiError(429, "rate_limited", `At most ${RATE_LIMIT} requests a minute per key. Wait and try again.`);

      const text = method === "GET" ? "" : await request.text();
      let body: Record<string, unknown> = {};
      if (text) {
        try {
          const parsed = JSON.parse(text);
          if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error();
          body = parsed;
        } catch {
          throw new ApiError(400, "invalid_json", "The body must be a JSON object.");
        }
      }
      const params = (await context.params) as Record<string, string>;

      // Idempotency: the same key and the same request give the first answer back.
      const reqHash = hashKey(`${method} ${url.pathname} ${text}`);
      if (idemKey) {
        if (idemKey.length > 200) throw new ApiError(400, "invalid_idempotency_key", "Idempotency-Key is at most 200 characters.");
        const { error: insErr } = await admin.from("idempotency_keys").insert({ app_id: ctx.appId, mode: ctx.mode, key: idemKey, request_hash: reqHash });
        if (insErr) {
          const { data: prev } = await admin.from("idempotency_keys").select("request_hash, status, response").eq("app_id", ctx.appId).eq("mode", ctx.mode).eq("key", idemKey).maybeSingle();
          const p = prev as { request_hash: string; status: number | null; response: unknown } | null;
          if (p && p.request_hash !== reqHash) throw new ApiError(422, "idempotency_mismatch", "This Idempotency-Key was used for a different request.");
          if (p && p.status == null) throw new ApiError(409, "in_progress", "The first request with this Idempotency-Key is still running. Try again shortly.");
          if (p) {
            status = p.status!;
            return json(status, p.response, { ...limitHeaders, "Idempotent-Replayed": "true" });
          }
        }
      }

      let out: { status?: number; body: unknown; raw?: Response };
      try {
        out = await handler(ctx, { body, url, params });
      } catch (e) {
        if (idemKey) await admin.from("idempotency_keys").delete().eq("app_id", ctx.appId).eq("mode", ctx.mode).eq("key", idemKey);
        throw e;
      }
      status = out.raw?.status ?? out.status ?? 200;
      if (out.raw) return out.raw;
      if (idemKey) await admin.from("idempotency_keys").update({ status, response: out.body }).eq("app_id", ctx.appId).eq("mode", ctx.mode).eq("key", idemKey);
      if (method !== "GET") after(() => dispatchWebhooks(25).catch(() => undefined));
      return json(status, out.body, limitHeaders);
    } catch (e) {
      const err = e instanceof ApiError ? e : new ApiError(500, "server_error", "Something went wrong on our side.");
      if (!(e instanceof ApiError)) console.error("[api]", e);
      status = err.status;
      code = err.code;
      return json(err.status, { error: { code: err.code, message: err.message } }, err.status === 429 ? { ...limitHeaders, "Retry-After": "60" } : limitHeaders);
    } finally {
      const c = ctx;
      const done = { status, code, duration: Date.now() - started };
      // Calls without a valid key are not logged (anyone could fill the log).
      if (c) after(async () => {
        await admin.from("api_requests").insert({
          company_id: c.companyId,
          app_id: c.appId,
          key_id: c.keyId,
          mode: c.mode,
          method,
          path: url.pathname,
          status: done.status,
          error_code: done.code,
          idempotency_key: idemKey,
          duration_ms: done.duration,
        });
        await admin.from("api_keys").update({ last_used_at: new Date().toISOString() }).eq("id", c.keyId);
      });
    }
  };
}

/** Required text field, or a 422. */
export function need(body: Record<string, unknown>, field: string): string {
  const v = body[field];
  if (v === undefined || v === null || String(v).trim() === "") throw new ApiError(422, "validation", `${field} is required`);
  return String(v);
}
