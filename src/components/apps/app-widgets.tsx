"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Copy, KeyRound, Plus, RotateCw, Send, Settings2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/patterns/confirm-dialog";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { createApp, createKey, resendDelivery, revealSecret, revokeKey, rotateSecret, sendTestEvent, updateApp } from "@/app/(app)/settings/apps/actions";

type Project = { id: string; code: string; name: string };

function CopyBox({ label, value }: { label: string; value: string }) {
  return (
    <Field>
      <FieldLabel>{label}</FieldLabel>
      <div className="flex gap-2">
        <Input readOnly value={value} className="font-mono text-xs" onFocus={(e) => e.currentTarget.select()} />
        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label={`Copy ${label.toLowerCase()}`}
          onClick={() => {
            void navigator.clipboard.writeText(value);
            toast.success("Copied");
          }}
        >
          <Copy />
        </Button>
      </div>
    </Field>
  );
}

/** Shows a secret once, with a copy button. */
function SecretDialog({ title, description, items, onClose }: { title: string; description: string; items: { label: string; value: string }[]; onClose: () => void }) {
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          {items.map((i) => (
            <CopyBox key={i.label} {...i} />
          ))}
        </div>
        <DialogFooter>
          <Button onClick={onClose}>I have copied it</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function ConnectAppDialog({ projects }: { projects: Project[] }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [secret, setSecret] = React.useState<string | null>(null);
  const [v, setV] = React.useState({ name: "", slug: "", project_id: projects.find((p) => p.code === "FMS")?.id ?? projects[0]?.id ?? "", webhook_url: "" });
  return (
    <>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger asChild>
          <Button className="h-10">
            <Plus /> Connect an app
          </Button>
        </DialogTrigger>
        <DialogContent className="sm:max-w-lg">
          <form
            className="space-y-4"
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              const res = await createApp(v);
              setBusy(false);
              if (!res.ok) return toast.error(res.error);
              setOpen(false);
              setSecret(res.data.secret);
              router.refresh();
            }}
          >
            <DialogHeader>
              <DialogTitle>Connect an app</DialogTitle>
              <DialogDescription>FMS, Dereva Kiganjani, Ukaguzi Magari or the next one. Its customers, packages and sales go to the project you choose.</DialogDescription>
            </DialogHeader>
            <div className="grid gap-4 sm:grid-cols-[1fr_9rem]">
              <Field>
                <FieldLabel htmlFor="ap-n">Name</FieldLabel>
                <Input id="ap-n" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} placeholder="Fleet Management System" required />
              </Field>
              <Field>
                <FieldLabel htmlFor="ap-s">Short name</FieldLabel>
                <Input id="ap-s" value={v.slug} onChange={(e) => setV({ ...v, slug: e.target.value.toLowerCase() })} placeholder="fms" required />
              </Field>
            </div>
            <Field>
              <FieldLabel>Project</FieldLabel>
              <Select value={v.project_id} onValueChange={(x) => setV({ ...v, project_id: x })}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {projects.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.code} · {p.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field>
              <FieldLabel htmlFor="ap-w">Webhook address</FieldLabel>
              <Input id="ap-w" value={v.webhook_url} onChange={(e) => setV({ ...v, webhook_url: e.target.value })} placeholder="https://fms.mdvfleet.co.tz/api/accounts/webhook" />
              <FieldDescription>Where MDV Accounts tells the app about payments and suspensions. You can add it later.</FieldDescription>
            </Field>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy}>
                Connect
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      {secret ? (
        <SecretDialog
          title="App connected"
          description="Put this webhook secret in the app's settings (MDV_ACCOUNTS_WEBHOOK_SECRET). Then make an API key for it below."
          items={[{ label: "Webhook secret", value: secret }]}
          onClose={() => setSecret(null)}
        />
      ) : null}
    </>
  );
}

export function NewKeyButton({ appId, mode }: { appId: string; mode: "live" | "test" }) {
  const router = useRouter();
  const [key, setKey] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  return (
    <>
      <Button
        variant={mode === "live" ? "default" : "outline"}
        size="sm"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          const r = await createKey(appId, mode);
          setBusy(false);
          if (!r.ok) return toast.error(r.error);
          setKey(r.data.key);
          router.refresh();
        }}
      >
        <KeyRound /> New {mode} key
      </Button>
      {key ? (
        <SecretDialog
          title={`New ${mode} key`}
          description={`Shown only now; MDV Accounts keeps only a fingerprint of it. Put it in the app as MDV_ACCOUNTS_KEY.${mode === "test" ? " Test keys write to the sandbox: nothing is emailed and real figures are untouched." : ""}`}
          items={[{ label: "API key", value: key }]}
          onClose={() => setKey(null)}
        />
      ) : null}
    </>
  );
}

export function RevokeKeyButton({ keyId, prefix }: { keyId: string; prefix: string }) {
  const router = useRouter();
  return (
    <ConfirmDialog
      title={`Revoke ${prefix}?`}
      description="The app stops working with it at once."
      confirmLabel="Revoke key"
      destructive
      trigger={
        <Button variant="ghost" size="sm" className="text-danger">
          Revoke
        </Button>
      }
      onConfirm={async () => {
        const r = await revokeKey(keyId);
        if (!r.ok) {
          toast.error(r.error);
          return;
        }
        toast.success("Key revoked.");
        router.refresh();
      }}
    />
  );
}

export function AppSettingsDialog({ app }: { app: { id: string; name: string; webhook_url: string | null; trusted_payments: boolean; active: boolean } }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [secret, setSecret] = React.useState<string | null>(null);
  const init = () => ({ name: app.name, webhook_url: app.webhook_url ?? "", trusted_payments: app.trusted_payments, active: app.active });
  const [v, setV] = React.useState(init);
  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(o) => {
          setOpen(o);
          if (o) setV(init());
        }}
      >
        <DialogTrigger asChild>
          <Button variant="outline" size="sm">
            <Settings2 /> Settings
          </Button>
        </DialogTrigger>
        <DialogContent className="sm:max-w-lg">
          <form
            className="space-y-4"
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              const r = await updateApp(app.id, v);
              setBusy(false);
              if (!r.ok) return toast.error(r.error);
              toast.success("Saved");
              setOpen(false);
              router.refresh();
            }}
          >
            <DialogHeader>
              <DialogTitle>{app.name}</DialogTitle>
              <DialogDescription>Webhook address and what the app is trusted with.</DialogDescription>
            </DialogHeader>
            <Field>
              <FieldLabel htmlFor="as-n">Name</FieldLabel>
              <Input id="as-n" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} required />
            </Field>
            <Field>
              <FieldLabel htmlFor="as-w">Webhook address</FieldLabel>
              <Input id="as-w" value={v.webhook_url} onChange={(e) => setV({ ...v, webhook_url: e.target.value })} />
            </Field>
            <label className="flex items-center justify-between gap-4 rounded-lg border p-3 text-sm">
              <span>
                <span className="font-medium">Trust its payments</span>
                <span className="block text-muted-foreground">Payments it reports (for example M-Pesa it checked itself) are confirmed at once, with a receipt. Off: the accountant confirms each.</span>
              </span>
              <Switch checked={v.trusted_payments} onCheckedChange={(c) => setV({ ...v, trusted_payments: c })} />
            </label>
            <label className="flex items-center justify-between rounded-lg border p-3 text-sm">
              <span className="font-medium">Connected (off: every key of it stops working)</span>
              <Switch checked={v.active} onCheckedChange={(c) => setV({ ...v, active: c })} />
            </label>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={async () => {
                  const r = await revealSecret(app.id);
                  if (!r.ok) return toast.error(r.error);
                  setSecret(r.data.secret);
                }}
              >
                Show webhook secret
              </Button>
              <ConfirmDialog
                title="Make a new webhook secret?"
                description="The app must be given the new one, or it will refuse the webhooks."
                confirmLabel="Make new secret"
                trigger={
                  <Button type="button" variant="outline" size="sm">
                    <RotateCw /> New webhook secret
                  </Button>
                }
                onConfirm={async () => {
                  const r = await rotateSecret(app.id);
                  if (!r.ok) {
                    toast.error(r.error);
                    return;
                  }
                  toast.success("New webhook secret made.");
                  setSecret(r.data.secret);
                }}
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy}>
                Save
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      {secret ? <SecretDialog title="Webhook secret" description="The app checks each webhook with it (MDV_ACCOUNTS_WEBHOOK_SECRET)." items={[{ label: "Webhook secret", value: secret }]} onClose={() => setSecret(null)} /> : null}
    </>
  );
}

export function TestEventButton({ appId, disabled }: { appId: string; disabled?: boolean }) {
  const router = useRouter();
  return (
    <Button
      variant="outline"
      size="sm"
      disabled={disabled}
      title={disabled ? "Add the webhook address first" : undefined}
      onClick={async () => {
        const r = await sendTestEvent(appId);
        if (!r.ok) return toast.error(r.error);
        toast.success("Test event sent. Its result shows below in a moment.");
        setTimeout(() => router.refresh(), 2500);
      }}
    >
      <Send /> Send a test event
    </Button>
  );
}

export function ResendButton({ id }: { id: string }) {
  const router = useRouter();
  return (
    <Button
      variant="ghost"
      size="sm"
      onClick={async () => {
        const r = await resendDelivery(id);
        if (!r.ok) return toast.error(r.error);
        toast.success("Sending again");
        setTimeout(() => router.refresh(), 2500);
      }}
    >
      Send again
    </Button>
  );
}
