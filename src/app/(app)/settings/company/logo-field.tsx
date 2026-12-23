"use client";

import { LogoField as BaseLogoField } from "@/components/patterns/logo-field";
import { removeLogo, uploadLogo } from "./actions";

/** The company logo: used on every document and email unless the document's project has its own. */
export function LogoField({ companyId, logoUrl, canEdit }: { companyId: string; logoUrl: string | null; canEdit: boolean }) {
  return (
    <BaseLogoField
      logoUrl={logoUrl}
      canEdit={canEdit}
      alt="Company logo"
      upload={(form) => uploadLogo(companyId, form)}
      remove={() => removeLogo(companyId)}
      removeDescription="Documents and emails will show the company name alone, unless their project has its own logo."
      hint="PNG, JPG, WebP or SVG. Printed on quotations, proforma invoices, invoices and receipts, and shown in emails. A project with its own logo uses that one on its documents."
    />
  );
}
