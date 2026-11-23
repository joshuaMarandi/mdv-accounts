import Link from "next/link";
import { BookOpen } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/shell/page-title";
import { StatusChip } from "@/components/patterns/status-chip";
import { AppSettingsDialog, ConnectAppDialog, NewKeyButton, ResendButton, RevokeKeyButton, TestEventButton } from "@/components/apps/app-widgets";
import { requirePermission } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { statusMeta } from "@/lib/sales";
import { formatDate } from "@/lib/utils";

type App = { id: string; name: string; slug: string; project_id: string; webhook_url: string | null; trusted_payments: boolean; active: boolean; created_at: string; project: { code: string; name: string } | null };
type Key = { id: string; app_id: string; mode: string; prefix: string; created_at: string; last_used_at: string | null; revoked_at: string | null };
type Delivery = { id: string; app_id: string; mode: string; event: string; status: string; attempts: number; response_status: number | null; last_error: string | null; created_at: string; delivered_at: string | null };
type Req = { id: number; app_id: string; mode: string; method: string; path: string; status: number; error_code: string | null; duration_ms: number | null; created_at: string };

/** The MDV apps that use the API: their keys (live and sandbox), webhooks, and the request log. */
export default async function ConnectedAppsPage() {
  const session = await requirePermission("settings.apps", "view");
  const supabase = await createClient();
  const [{ data: apps }, { data: keys }, { data: deliveries }, { data: requests }] = await Promise.all([
    supabase.from("connected_apps").select("id, name, slug, project_id, webhook_url, trusted_payments, active, created_at, project:projects(code, name)").is("deleted_at", null).order("created_at"),
    supabase.from("api_keys").select("id, app_id, mode, prefix, created_at, last_used_at, revoked_at").order("created_at", { ascending: false }),
    supabase.from("webhook_deliveries").select("id, app_id, mode, event, status, attempts, response_status, last_error, created_at, delivered_at").order("created_at", { ascending: false }).limit(200),
    supabase.from("api_requests").select("id, app_id, mode, method, path, status, error_code, duration_ms, created_at").order("created_at", { ascending: false }).limit(300),
  ]);
  const canCreate = session.can("settings.apps", "create");
  const canEdit = session.can("settings.apps", "edit");
  const list = (apps ?? []) as unknown as App[];
  return (
    <>
      <PageHeader
        title="Connected apps"
        description="FMS and the other MDV apps send their customers, packages, sales and payments here with an API key, and hear back by webhook."
        actions={
          <>
            <Button asChild variant="outline" className="h-10">
              <Link href="/developers">
                <BookOpen /> API guide
              </Link>
            </Button>
            {canCreate ? <ConnectAppDialog projects={session.projects} /> : null}
          </>
        }
      />
      {!list.length ? <div className="rounded-xl border border-dashed bg-card p-10 text-center text-muted-foreground">No apps connected yet. Connect FMS first: its companies become customers and their packages are invoiced here.</div> : null}
      <div className="space-y-6">
        {list.map((a) => {
          const appKeys = ((keys ?? []) as Key[]).filter((k) => k.app_id === a.id);
          const appDel = ((deliveries ?? []) as Delivery[]).filter((d) => d.app_id === a.id).slice(0, 15);
          const appReq = ((requests ?? []) as Req[]).filter((r) => r.app_id === a.id).slice(0, 15);
          return (
            <section key={a.id} className="space-y-4 rounded-xl border bg-card p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="flex items-center gap-2 text-lg font-semibold">
                    {a.name}
                    <span className="font-mono text-sm text-muted-foreground">{a.slug}</span>
                    <StatusChip status={a.active ? "active" : "draft"} tone={a.active ? "success" : "neutral"} label={a.active ? "Connected" : "Off"} />
                  </h2>
                  <p className="text-sm text-muted-foreground">
                    Project {a.project?.code} · {a.trusted_payments ? "its payments are confirmed at once" : "its payments wait for confirmation"} · webhooks to {a.webhook_url ?? "no address yet"}
                  </p>
                </div>
                {canEdit ? (
                  <div className="flex flex-wrap gap-2">
                    <TestEventButton appId={a.id} disabled={!a.webhook_url} />
                    <AppSettingsDialog app={a} />
                  </div>
                ) : null}
              </div>

              <div>
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold">API keys</h3>
                  {canCreate ? (
                    <div className="flex gap-2">
                      <NewKeyButton appId={a.id} mode="test" />
                      <NewKeyButton appId={a.id} mode="live" />
                    </div>
                  ) : null}
                </div>
                <ul className="divide-y rounded-lg border text-sm">
                  {appKeys.map((k) => (
                    <li key={k.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
                      <span className="flex items-center gap-2">
                        <span className="font-mono">{k.prefix}</span>
                        <StatusChip status={k.mode} tone={k.mode === "live" ? "info" : "neutral"} label={k.mode === "live" ? "Live" : "Test (sandbox)"} />
                        {k.revoked_at ? <StatusChip status="revoked" tone="neutral" label={`Revoked ${formatDate(k.revoked_at)}`} /> : null}
                      </span>
                      <span className="flex items-center gap-3 text-muted-foreground">
                        Made {formatDate(k.created_at)} · {k.last_used_at ? `last used ${formatDate(k.last_used_at, true)}` : "never used"}
                        {canEdit && !k.revoked_at ? <RevokeKeyButton keyId={k.id} prefix={k.prefix} /> : null}
                      </span>
                    </li>
                  ))}
                  {!appKeys.length ? <li className="p-3 text-muted-foreground">No keys yet. Make a test key first, try it, then a live key.</li> : null}
                </ul>
              </div>

              <div className="grid gap-4 xl:grid-cols-2">
                <div>
                  <h3 className="mb-2 text-sm font-semibold">Webhooks sent</h3>
                  <ul className="divide-y rounded-lg border text-sm">
                    {appDel.map((d) => {
                      const m = statusMeta(d.status);
                      return (
                        <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 p-2.5">
                          <span>
                            <span className="font-mono">{d.event}</span>
                            {d.mode === "test" ? <span className="ml-1 text-xs text-muted-foreground">(test)</span> : null}
                            <span className="block text-xs text-muted-foreground">
                              {formatDate(d.created_at, true)} · {d.attempts} {d.attempts === 1 ? "try" : "tries"}
                              {d.response_status ? ` · HTTP ${d.response_status}` : ""}
                              {d.status !== "sent" && d.last_error ? ` · ${d.last_error.slice(0, 80)}` : ""}
                            </span>
                          </span>
                          <span className="flex items-center gap-2">
                            <StatusChip status={d.status} tone={m.tone} label={d.status === "pending" && d.attempts ? "Retrying" : m.label} />
                            {canEdit && d.status !== "sent" && d.status !== "sending" ? <ResendButton id={d.id} /> : null}
                          </span>
                        </li>
                      );
                    })}
                    {!appDel.length ? <li className="p-3 text-muted-foreground">None yet.</li> : null}
                  </ul>
                </div>
                <div>
                  <h3 className="mb-2 text-sm font-semibold">Recent requests</h3>
                  <ul className="divide-y rounded-lg border text-sm">
                    {appReq.map((r) => (
                      <li key={r.id} className="flex items-center justify-between gap-2 p-2.5">
                        <span className="min-w-0">
                          <span className="font-mono text-xs">
                            {r.method} {r.path.replace(/^\/api\/v1/, "")}
                          </span>
                          <span className="block text-xs text-muted-foreground">
                            {formatDate(r.created_at, true)} · {r.mode} · {r.duration_ms ?? 0} ms{r.error_code ? ` · ${r.error_code}` : ""}
                          </span>
                        </span>
                        <span className={`font-mono text-sm ${r.status >= 400 ? "text-danger" : "text-success"}`}>{r.status}</span>
                      </li>
                    ))}
                    {!appReq.length ? <li className="p-3 text-muted-foreground">None yet.</li> : null}
                  </ul>
                </div>
              </div>
            </section>
          );
        })}
      </div>
    </>
  );
}
