/** What a customer's contact can get by email: quotations (and proforma invoices), invoices, payment receipts. */
export const CONTACT_DOCUMENTS = ["quotation", "invoice", "receipt"] as const;
export type ContactDocument = (typeof CONTACT_DOCUMENTS)[number];

export const CONTACT_DOCUMENT_NAMES: Record<ContactDocument, string> = {
  quotation: "Quotation and proforma invoice",
  invoice: "Invoice",
  receipt: "Payment receipt",
};
