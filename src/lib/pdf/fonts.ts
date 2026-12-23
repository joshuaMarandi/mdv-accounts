import "server-only";
import { readFileSync } from "node:fs";
import path from "node:path";
import type { jsPDF } from "jspdf";

/** DM Sans, the app's font, embedded in every PDF (files in public/fonts, SIL Open Font License). */
export const PDF_FONT = "DMSans";

let cache: { regular: string; bold: string } | null | undefined;

function load() {
  if (cache !== undefined) return cache;
  try {
    const dir = path.join(process.cwd(), "public", "fonts");
    cache = {
      regular: readFileSync(path.join(dir, "DMSans-Regular.ttf")).toString("base64"),
      bold: readFileSync(path.join(dir, "DMSans-Bold.ttf")).toString("base64"),
    };
  } catch {
    cache = null;
  }
  return cache;
}

/** Adds DM Sans to the PDF and returns the family name to use (helvetica if the font files are missing). */
export function embedDmSans(pdf: jsPDF): string {
  const f = load();
  if (!f) return "helvetica";
  pdf.addFileToVFS("DMSans-Regular.ttf", f.regular);
  pdf.addFont("DMSans-Regular.ttf", PDF_FONT, "normal");
  pdf.addFileToVFS("DMSans-Bold.ttf", f.bold);
  pdf.addFont("DMSans-Bold.ttf", PDF_FONT, "bold");
  pdf.setFont(PDF_FONT, "normal");
  return PDF_FONT;
}
