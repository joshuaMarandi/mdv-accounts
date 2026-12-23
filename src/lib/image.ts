/** Browser helpers for images the user uploads (logo, signature). */

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("unreadable"));
    img.src = src;
  });
}

/** Any image file as a PNG, scaled down to fit maxW x maxH (transparency kept). */
export async function imageFileToPng(file: File, maxW: number, maxH: number): Promise<Blob> {
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImage(url);
    const w0 = img.naturalWidth || maxW;
    const h0 = img.naturalHeight || maxH;
    const scale = Math.min(1, maxW / w0, maxH / h0);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(w0 * scale));
    canvas.height = Math.max(1, Math.round(h0 * scale));
    canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("unreadable"))), "image/png"));
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Any image file as a PNG data URL (for signatures saved on the profile). */
export async function imageFileToPngDataUrl(file: File, maxW: number, maxH: number): Promise<string> {
  const blob = await imageFileToPng(file, maxW, maxH);
  return await new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new Error("unreadable"));
    r.readAsDataURL(blob);
  });
}
