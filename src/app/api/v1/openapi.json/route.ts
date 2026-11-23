import { openApiSpec } from "@/lib/api/openapi";

/** GET /api/v1/openapi.json: the API for tools (no key needed). */
export function GET(request: Request) {
  const origin = process.env.NEXT_PUBLIC_APP_URL?.replace(/\/+$/, "") || new URL(request.url).origin;
  return Response.json(openApiSpec(origin), { headers: { "Cache-Control": "public, max-age=300" } });
}
