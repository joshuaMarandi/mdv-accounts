"use client";

import * as React from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { SignaturePad } from "@/components/patterns/signature-pad";
import { saveDirectorSignature } from "./actions";

/** The director's signature: the one signature on every document. Drawn or uploaded, with the director's name. */
export function DirectorSignature({ initialName, initialImage, canEdit }: { initialName: string; initialImage: string | null; canEdit: boolean }) {
  const [name, setName] = React.useState(initialName);
  const [saved, setSaved] = React.useState(initialName);
  const [image, setImage] = React.useState(initialImage);
  const [busy, setBusy] = React.useState(false);

  if (!canEdit) {
    return (
      <div className="flex h-28 w-64 items-center justify-center rounded-lg border border-dashed bg-white p-2">
        {image ? (
          // eslint-disable-next-line @next/next/no-img-element -- the saved signature
          <img src={image} alt="Director's signature" className="max-h-full max-w-full object-contain" />
        ) : (
          <span className="text-xs text-muted-foreground">No signature yet</span>
        )}
      </div>
    );
  }

  async function saveName() {
    setBusy(true);
    const res = await saveDirectorSignature(name, image);
    setBusy(false);
    if (!res.ok) return toast.error(res.error);
    setSaved(name);
    toast.success("Saved.");
  }

  return (
    <div className="space-y-5">
      <Field className="max-w-md">
        <FieldLabel htmlFor="director-name">Director&apos;s name</FieldLabel>
        <div className="flex gap-2">
          <Input id="director-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Full name" className="h-10" />
          <Button type="button" variant="outline" className="h-10" disabled={busy || name.trim() === saved.trim()} onClick={saveName}>
            {busy ? "Saving..." : "Save name"}
          </Button>
        </div>
        <FieldDescription>Printed under the signature. No title or position is shown.</FieldDescription>
      </Field>
      <SignaturePad
        initial={image}
        removeDescription="Documents will show an empty signature line until a new signature is saved."
        onSave={async (img) => {
          const res = await saveDirectorSignature(name, img);
          if (res.ok) setImage(img);
          return res;
        }}
      />
    </div>
  );
}
