"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { addPaymentProof } from "@/app/(app)/payments/actions";

/** Adds proof of payment to a recorded payment. */
export function ProofUpload({ paymentId }: { paymentId: string }) {
  const router = useRouter();
  const input = React.useRef<HTMLInputElement>(null);
  const [busy, setBusy] = React.useState(false);
  return (
    <>
      <input
        ref={input}
        type="file"
        className="sr-only"
        aria-label="Proof of payment"
        accept="application/pdf,image/png,image/jpeg,image/webp,image/heic,image/heif"
        onChange={async (e) => {
          const file = e.target.files?.[0];
          if (!file) return;
          const form = new FormData();
          form.set("proof", file);
          setBusy(true);
          const res = await addPaymentProof(paymentId, form);
          setBusy(false);
          e.target.value = "";
          if (!res.ok) return toast.error(res.error);
          toast.success("Proof of payment added.");
          router.refresh();
        }}
      />
      <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => input.current?.click()}>
        <Upload /> {busy ? "Saving..." : "Add proof"}
      </Button>
    </>
  );
}
