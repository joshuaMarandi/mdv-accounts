/** The integration API described for people (/developers) and tools (/api/v1/openapi.json). */

export type Endpoint = { method: "GET" | "POST" | "PUT" | "PATCH"; path: string; summary: string; body?: Record<string, string>; example?: unknown; returns: string };

export const ENDPOINTS: Endpoint[] = [
  { method: "GET", path: "/ping", summary: "Check the key. Answers with the app and whether it is live or test.", returns: "{ ok, app, mode, livemode }" },
  {
    method: "PUT",
    path: "/customers/{external_id}",
    summary: "Create or update the customer your app knows by this id. Send it again whenever the details change.",
    body: { name: "required", kind: "company | person", email: "", phone: "", tin: "", vrn: "", address: "", city: "", currency: "TZS | USD", terms_days: "days to pay, default 30", language: "en | sw" },
    example: { name: "Kilimo Transport Ltd", email: "billing@kilimo.co.tz", phone: "0712000111", tin: "123-456-789", language: "sw" },
    returns: "customer",
  },
  { method: "GET", path: "/customers/{id or external_id}/balance", summary: "What the customer owes, what is overdue, and their credit (TZS).", returns: "{ outstanding, overdue, credit, open_invoices, last_payment }" },
  {
    method: "PUT",
    path: "/packages/{external_id}",
    summary: "Create or update a package of your app. Prices are before VAT.",
    body: { name: "required", price_month: "price for one month", price_quarter: "optional; 3 x the month when empty", price_year: "optional; 12 x the month when empty", units_included: "vehicles, users ... included", unit_name: "vehicle", extra_unit_price_month: "per extra unit per month", vat_rate: "default 18", trial_days: "default 0", active: "true | false" },
    example: { name: "Fleet Basic", price_month: 100000, units_included: 5, unit_name: "vehicle", extra_unit_price_month: 10000, trial_days: 14 },
    returns: "package",
  },
  {
    method: "POST",
    path: "/subscriptions",
    summary: "Start a subscription. MDV Accounts then invoices every period by itself, sends reminders, and tells your app by webhook when it is paid, past due or suspended.",
    body: { customer: "id or external_id", package: "id or external_id", quantity: "units, default 1", cycle: "monthly | quarterly | yearly", start_date: "YYYY-MM-DD, default today", trial: "false to skip the package's trial", trial_days: "a trial of this many days instead of the package's", billing_emails: "[] (default: the customer's email)", billing_phones: "[]", external_id: "your id; sending it again returns the same subscription" },
    example: { customer: "company-17", package: "fleet-basic", quantity: 7, external_id: "sub-17" },
    returns: "subscription",
  },
  { method: "GET", path: "/subscriptions/{id or external_id}", summary: "The subscription with its invoices.", returns: "subscription + invoices[]" },
  {
    method: "PATCH",
    path: "/subscriptions/{id or external_id}",
    summary: "Change the package, quantity or cycle. A change in the middle of a period is prorated: more expensive gives an invoice for the days left, cheaper a credit note. Or cancel (at the period end by default) and resume.",
    body: { package: "id or external_id", quantity: "", cycle: "monthly | quarterly | yearly", prorate: "false to change from the next period only", action: "cancel | resume", at_period_end: "with cancel; false cancels now" },
    example: { quantity: 10 },
    returns: "subscription + change",
  },
  {
    method: "POST",
    path: "/sales",
    summary: "A one-off sale: the customer (created if new), the lines, and whether the invoice stays a draft, is sent, or is already paid.",
    body: { customer: "{ external_id, name, ... } or an id / external_id", lines: "[{ description, quantity, unit, unit_price }]; VAT follows the company setting (0 when VAT is off), so a line's vat_rate and discount_pct are ignored", invoice: "draft | send (default) | paid", payment: "{ method, reference, external_id } when paid", external_id: "your order id; sent again returns the same invoice" },
    example: { customer: { external_id: "company-30", name: "Moro Fleet" }, external_id: "order-9", lines: [{ description: "GPS tracker", quantity: 2, unit: "Pcs", unit_price: 150000 }], invoice: "paid", payment: { method: "mpesa", reference: "RX99" } },
    returns: "invoice",
  },
  { method: "POST", path: "/invoices", summary: "An invoice for a customer of your app. send: true numbers it and makes the customer link.", body: { customer: "id or external_id", lines: "[...]", due_date: "", reference: "", subject: "", notes: "", currency: "", send: "true | false", external_id: "" }, returns: "invoice" },
  { method: "POST", path: "/quotations", summary: "A quotation (proforma).", body: { customer: "id or external_id", lines: "[...]", valid_until: "", send: "true | false", external_id: "" }, returns: "quotation" },
  { method: "GET", path: "/documents/{id}", summary: "An invoice or quotation with its lines, paid amount and balance.", returns: "document" },
  { method: "GET", path: "/documents/{id}/pdf", summary: "The PDF.", returns: "application/pdf" },
  {
    method: "POST",
    path: "/payments",
    summary: "A payment your app took (for example M-Pesa). It waits for the accountant to confirm it, unless your app is trusted for payments.",
    body: { customer: "id or external_id", amount: "required", currency: "", method: "bank | mpesa | tigopesa | airtel | halopesa | cash | cheque | card | other", reference: "transaction id", invoice_id: "optional; else the oldest invoices", payment_date: "", external_id: "your id; sent again returns the same payment" },
    example: { customer: "company-17", amount: 141600, method: "mpesa", reference: "QK7781", external_id: "pay-1" },
    returns: "payment",
  },
  { method: "GET", path: "/summary?from=YYYY-MM-DD&to=YYYY-MM-DD", summary: "Invoiced, received, outstanding and overdue for your app's project, active subscriptions and monthly recurring revenue.", returns: "summary" },
];

export const WEBHOOK_EVENTS: { event: string; when: string }[] = [
  { event: "invoice.created", when: "An invoice was made (subscription period, change, or by the API)." },
  { event: "invoice.sent", when: "It has a number and the customer can see it." },
  { event: "invoice.partly_paid", when: "Part of it is paid." },
  { event: "invoice.paid", when: "It is fully paid." },
  { event: "invoice.overdue", when: "The due date passed and it is not paid (once per invoice)." },
  { event: "invoice.void", when: "It was voided." },
  { event: "payment.confirmed", when: "A payment was confirmed (receipt number in the data)." },
  { event: "payment.rejected", when: "A reported payment was rejected (reason in the data)." },
  { event: "subscription.activated", when: "The trial ended and the subscription is active." },
  { event: "subscription.past_due", when: "An invoice of it is overdue." },
  { event: "subscription.suspended", when: "Unpaid after the grace days: turn the service off." },
  { event: "subscription.reactivated", when: "Paid again: turn the service back on." },
  { event: "subscription.cancelled", when: "Cancelled (now, or at the end of the period)." },
];

export const ERROR_CODES: { status: number; code: string; meaning: string }[] = [
  { status: 400, code: "invalid_json", meaning: "The body is not a JSON object." },
  { status: 401, code: "invalid_key", meaning: "No key, a wrong key, or a revoked key." },
  { status: 403, code: "permission_denied", meaning: "The app may not do this." },
  { status: 404, code: "customer_not_found, package_not_found ...", meaning: "Nothing with that id." },
  { status: 409, code: "in_progress", meaning: "The first request with this Idempotency-Key is still running." },
  { status: 422, code: "validation, idempotency_mismatch ...", meaning: "Something in the request is wrong; the message says what." },
  { status: 429, code: "rate_limited", meaning: "More than 120 requests a minute with this key." },
  { status: 500, code: "server_error", meaning: "Our fault. Try again with the same Idempotency-Key." },
];

const pathParams = (path: string) => [...path.matchAll(/\{([^}]+)\}/g)].map((m) => m[1]);

export function openApiSpec(server: string) {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const e of ENDPOINTS) {
    const [p, query] = e.path.split("?");
    const key = p.replace(/\{id or external_id\}/g, "{ref}");
    const params = [
      ...pathParams(key).map((name) => ({ name, in: "path", required: true, schema: { type: "string" } })),
      ...(query ? query.split("&").map((q) => ({ name: q.split("=")[0], in: "query", required: false, schema: { type: "string", format: "date" } })) : []),
      ...(e.method !== "GET" ? [{ name: "Idempotency-Key", in: "header", required: false, schema: { type: "string", maxLength: 200 } }] : []),
    ];
    paths[key] ??= {};
    paths[key][e.method.toLowerCase()] = {
      summary: e.summary,
      parameters: params,
      ...(e.body
        ? {
            requestBody: {
              required: true,
              content: { "application/json": { schema: { type: "object", properties: Object.fromEntries(Object.entries(e.body).map(([k, d]) => [k, { description: d }])) }, ...(e.example ? { example: e.example } : {}) } },
            },
          }
        : {}),
      responses: {
        "200": { description: e.returns },
        ...Object.fromEntries(ERROR_CODES.map((x) => [String(x.status), { description: `${x.code}: ${x.meaning}`, content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } }])),
      },
    };
  }
  return {
    openapi: "3.1.0",
    info: { title: "MDV Accounts API", version: "1.0.0", description: "Customers, packages, subscriptions, invoices and payments for the MDV apps. Amounts are strings with two decimals; dates are YYYY-MM-DD." },
    servers: [{ url: `${server}/api/v1` }],
    security: [{ bearer: [] }],
    components: {
      securitySchemes: { bearer: { type: "http", scheme: "bearer", description: "mdv_live_... or mdv_test_... (the sandbox)" } },
      schemas: { Error: { type: "object", properties: { error: { type: "object", properties: { code: { type: "string" }, message: { type: "string" } } } } } },
    },
    paths,
  };
}
