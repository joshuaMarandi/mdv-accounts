import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

/** An attached file (proof of payment). The row is read with the user's own client, so row security decides. */
export async function GET(req: Request, { params }: RouteContext<"/api/attachments/[id]">) {
  const { id } = await params;
  const supabase = await createClient();
  const { data } = await supabase.from("attachments").select("path, file_name, mime_type").eq("id", id).is("deleted_at", null).maybeSingle();
  const a = data as { path: string; file_name: string; mime_type: string | null } | null;
  if (!a) return new Response("Not found", { status: 404 });
  const { data: file, error } = await createAdminClient().storage.from("files").download(a.path);
  if (error || !file) return new Response("The file could not be read.", { status: 404 });
  const disposition = new URL(req.url).searchParams.has("download") ? "attachment" : "inline";
  return new Response(file, {
    headers: {
      "Content-Type": a.mime_type ?? "application/octet-stream",
      "Content-Disposition": `${disposition}; filename="${a.file_name.replace(/"/g, "")}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
