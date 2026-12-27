"use client";

import * as React from "react";
import { toast } from "sonner";
import { ImageUp, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/patterns/confirm-dialog";
import { imageFileToPngDataUrl } from "@/lib/image";
import { saveCompanySeal } from "./actions";

/**
 * The company seal (muhuri): an image, best a PNG with a transparent background. Printed next to the
 * director's signature on invoices and receipts. Separate from the status stamp.
 */
export function CompanySeal({ initialImage, canEdit }: { initialImage: string | null; canEdit: boolean }) {
  const input = React.useRef<HTMLInputElement>(null);
  const [image, setImage] = React.useState(initialImage);
  const [busy, setBusy] = React.useState(false);

  async function onFile(file: File | undefined) {
    if (!file) return;
    if (!file.type.startsWith("image/")) return void toast.error("Choose an image file.");
    if (file.size > 8 * 1024 * 1024) return void toast.error("The image must be under 8 MB.");
    setBusy(true);
    try {
      // Kept as a PNG (transparency stays), at most 600 px.
      const png = await imageFileToPngDataUrl(file, 600, 600);
      const res = await saveCompanySeal(png);
      if (!res.ok) return void toast.error(res.error);
      setImage(png);
      toast.success("Done");
    } catch {
      toast.error("That image could not be read.");
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-5">
      <div className="flex size-36 items-center justify-center rounded-lg border border-dashed bg-white p-2">
        {image ? (
          // eslint-disable-next-line @next/next/no-img-element -- the saved seal
          <img src={image} alt="Company seal" className="max-h-full max-w-full object-contain" />
        ) : (
          <span className="px-2 text-center text-xs text-muted-foreground">No seal yet</span>
        )}
      </div>
      {canEdit ? (
        <div className="space-y-2">
          <input ref={input} type="file" accept="image/*" className="no-print hidden" onChange={(e) => void onFile(e.target.files?.[0])} />
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" className="h-10" disabled={busy} onClick={() => input.current?.click()}>
              <ImageUp /> {busy ? "Saving..." : image ? "Replace seal" : "Upload seal"}
            </Button>
            {image ? (
              <ConfirmDialog
                trigger={
                  <Button type="button" variant="outline" className="h-10" disabled={busy}>
                    <Trash2 /> Remove
                  </Button>
                }
                title="Remove the company seal?"
                description="Invoices and receipts will show the signature without the seal."
                confirmLabel="Remove seal"
                destructive
                onConfirm={async () => {
                  const res = await saveCompanySeal(null);
                  if (!res.ok) return void toast.error(res.error);
                  setImage(null);
                  toast.success("Done");
                }}
              />
            ) : null}
          </div>
          <p className="text-xs text-muted-foreground">A PNG with a transparent background looks best.</p>
        </div>
      ) : null}
    </div>
  );
}
