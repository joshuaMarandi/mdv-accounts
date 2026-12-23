"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ImageUp, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/patterns/confirm-dialog";
import { imageFileToPng } from "@/lib/image";
import type { ActionResult } from "@/lib/actions";

/** A logo: preview, upload or replace (any image, stored as a PNG), remove. Used for the company and for projects. */
export function LogoField({
  logoUrl,
  canEdit,
  upload,
  remove,
  alt = "Logo",
  removeDescription,
  hint,
}: {
  logoUrl: string | null;
  canEdit: boolean;
  upload: (form: FormData) => Promise<ActionResult<string>>;
  remove: () => Promise<ActionResult>;
  alt?: string;
  removeDescription: string;
  hint: string;
}) {
  const router = useRouter();
  const input = React.useRef<HTMLInputElement>(null);
  const [url, setUrl] = React.useState(logoUrl);
  const [busy, setBusy] = React.useState(false);

  async function onFile(file: File | undefined) {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast.error("Choose an image file.");
      return;
    }
    setBusy(true);
    try {
      const png = await imageFileToPng(file, 800, 400);
      const form = new FormData();
      form.set("logo", new File([png], "logo.png", { type: "image/png" }));
      const res = await upload(form);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setUrl(res.data);
      toast.success("Logo saved.");
      router.refresh();
    } catch {
      toast.error("That image could not be read.");
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-4">
      <div className="flex h-20 w-44 items-center justify-center rounded-lg border border-dashed bg-white p-2">
        {url ? (
          // eslint-disable-next-line @next/next/no-img-element -- the uploaded logo
          <img src={url} alt={alt} className="max-h-full max-w-full object-contain" />
        ) : (
          <span className="text-xs text-muted-foreground">No logo</span>
        )}
      </div>
      {canEdit ? (
        <div className="flex flex-wrap gap-2">
          <input ref={input} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" className="sr-only" onChange={(e) => onFile(e.target.files?.[0])} aria-label="Logo image" />
          <Button type="button" variant="outline" className="h-10" disabled={busy} onClick={() => input.current?.click()}>
            <ImageUp /> {busy ? "Saving..." : url ? "Replace logo" : "Upload logo"}
          </Button>
          {url ? (
            <ConfirmDialog
              title="Remove the logo?"
              description={removeDescription}
              confirmLabel="Remove logo"
              destructive
              trigger={
                <Button type="button" variant="ghost" className="h-10 text-danger" disabled={busy}>
                  <Trash2 /> Remove
                </Button>
              }
              onConfirm={async () => {
                const res = await remove();
                if (!res.ok) {
                  toast.error(res.error);
                  return;
                }
                setUrl(null);
                toast.success("Logo removed.");
                router.refresh();
              }}
            />
          ) : null}
        </div>
      ) : null}
      <p className="w-full text-xs text-muted-foreground">{hint}</p>
    </div>
  );
}
