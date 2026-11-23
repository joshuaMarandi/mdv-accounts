/** The version of the code the server is running (checked after a deploy). */
export const dynamic = "force-dynamic";

export function GET() {
  return Response.json({ app: "mdv-accounts", version: process.env.NEXT_PUBLIC_APP_VERSION ?? "dev" }, { headers: { "Cache-Control": "no-store, max-age=0" } });
}
