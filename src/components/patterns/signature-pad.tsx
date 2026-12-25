"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Eraser, ImageUp, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ConfirmDialog } from "@/components/patterns/confirm-dialog";
import { imageFileToPngDataUrl } from "@/lib/image";
import type { ActionResult } from "@/lib/actions";

/** A signature: draw it on the canvas or upload a picture; saved as a PNG through `onSave`. */
export function SignaturePad({ initial, onSave, removeDescription }: { initial: string | null; onSave: (image: string | null) => Promise<ActionResult>; removeDescription: string }) {
  const router = useRouter();
  const [current, setCurrent] = React.useState(initial);
  const [busy, setBusy] = React.useState(false);
  const [ink, setInk] = React.useState(false);
  const canvas = React.useRef<HTMLCanvasElement>(null);
  const drawing = React.useRef(false);
  const file = React.useRef<HTMLInputElement>(null);

  const ctx = () => {
    const c = canvas.current;
    if (!c) return null;
    const g = c.getContext("2d");
    if (!g) return null;
    g.lineWidth = 2.4;
    g.lineCap = "round";
    g.lineJoin = "round";
    g.strokeStyle = "#0b1f3a";
    return g;
  };
  const point = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * e.currentTarget.width, y: ((e.clientY - r.top) / r.height) * e.currentTarget.height };
  };
  const clear = () => {
    const c = canvas.current;
    c?.getContext("2d")?.clearRect(0, 0, c.width, c.height);
    setInk(false);
  };

  async function save(image: string | null, done: string) {
    setBusy(true);
    const res = await onSave(image);
    setBusy(false);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    setCurrent(image);
    clear();
    toast.success(done);
    router.refresh();
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[16rem_1fr]">
      <div>
        <p className="mb-2 text-sm font-medium">Saved signature</p>
        <div className="flex h-28 items-center justify-center rounded-lg border border-dashed bg-white p-2">
          {current ? (
            // eslint-disable-next-line @next/next/no-img-element -- the user's saved signature
            <img src={current} alt="Saved signature" className="max-h-full max-w-full object-contain" />
          ) : (
            <span className="text-xs text-muted-foreground">No signature yet</span>
          )}
        </div>
        {current ? (
          <ConfirmDialog
            title="Remove the signature?"
            description={removeDescription}
            confirmLabel="Remove signature"
            destructive
            trigger={
              <Button variant="ghost" size="sm" className="mt-2 text-danger" disabled={busy}>
                <Trash2 /> Remove
              </Button>
            }
            onConfirm={() => save(null, "Signature removed.")}
          />
        ) : null}
      </div>
      <Tabs defaultValue="draw">
        <TabsList>
          <TabsTrigger value="draw">Draw</TabsTrigger>
          <TabsTrigger value="upload">Upload</TabsTrigger>
        </TabsList>
        <TabsContent value="draw" className="space-y-2">
          <canvas
            ref={canvas}
            width={600}
            height={200}
            aria-label="Draw the signature"
            className="h-40 w-full max-w-xl touch-none rounded-lg border bg-white"
            onPointerDown={(e) => {
              const g = ctx();
              if (!g) return;
              e.currentTarget.setPointerCapture(e.pointerId);
              drawing.current = true;
              const p = point(e);
              g.beginPath();
              g.moveTo(p.x, p.y);
            }}
            onPointerMove={(e) => {
              if (!drawing.current) return;
              const g = ctx();
              if (!g) return;
              const p = point(e);
              g.lineTo(p.x, p.y);
              g.stroke();
              if (!ink) setInk(true);
            }}
            onPointerUp={() => {
              drawing.current = false;
            }}
            onPointerLeave={() => {
              drawing.current = false;
            }}
          />
          <div className="flex gap-2">
            <Button type="button" variant="outline" className="h-10" onClick={clear} disabled={!ink || busy}>
              <Eraser /> Clear
            </Button>
            <Button type="button" className="h-10" disabled={!ink || busy} onClick={() => canvas.current && save(canvas.current.toDataURL("image/png"), "Signature saved.")}>
              {busy ? "Saving..." : "Save signature"}
            </Button>
          </div>
        </TabsContent>
        <TabsContent value="upload" className="space-y-2">
          <p className="text-sm text-muted-foreground">A photo or scan of the signature on white paper (PNG or JPG).</p>
          <input
            ref={file}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="sr-only"
            aria-label="Signature image"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (!f) return;
              try {
                const png = await imageFileToPngDataUrl(f, 600, 200);
                await save(png, "Signature saved.");
              } catch {
                toast.error("That image could not be read.");
              }
            }}
          />
          <Button type="button" variant="outline" className="h-10" disabled={busy} onClick={() => file.current?.click()}>
            <ImageUp /> {busy ? "Saving..." : "Upload signature"}
          </Button>
        </TabsContent>
      </Tabs>
    </div>
  );
}
