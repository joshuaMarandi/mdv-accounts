import type { Metadata } from "next";
import Link from "next/link";
import { ENDPOINTS, ERROR_CODES, WEBHOOK_EVENTS } from "@/lib/api/openapi";
import { appUrl } from "@/lib/app-url";

export const metadata: Metadata = { title: "API guide", description: "How the MDV apps use MDV Accounts: keys, customers, packages, subscriptions, sales, payments and webhooks." };

const METHOD_TONE: Record<string, string> = {
  GET: "bg-success-bg text-success",
  POST: "bg-[#fdf0dc] text-[#7a4a06] dark:bg-[#3a2a10] dark:text-[#f3c47a]",
  PUT: "bg-[#e3ecfb] text-[#1d4ea8] dark:bg-[#17284a] dark:text-[#9dbcf5]",
  PATCH: "bg-[#efe6fa] text-[#5b2d9c] dark:bg-[#2b1b45] dark:text-[#c7a6f2]",
};

function Code({ children }: { children: string }) {
  return <pre className="overflow-x-auto rounded-lg border bg-muted/60 p-4 font-mono text-[13px] leading-relaxed">{children}</pre>;
}

function H2({ id, children }: { id: string; children: React.ReactNode }) {
  return (
    <h2 id={id} className="scroll-mt-6 pt-4 text-xl font-semibold text-foreground">
      {children}
    </h2>
  );
}

const verifyTs = `import { createHmac, timingSafeEqual } from "node:crypto";

// In your webhook route: read the raw body first, then check it.
export function verifyMdvWebhook(rawBody: string, header: string | null, secret: string) {
  const parts = Object.fromEntries((header ?? "").split(",").map((p) => p.split("=")));
  const t = Number(parts.t);
  if (!t || Math.abs(Date.now() / 1000 - t) > 300) return false;   // older than 5 minutes
  const expected = createHmac("sha256", secret).update(\`\${t}.\${rawBody}\`).digest("hex");
  const given = Buffer.from(parts.v1 ?? "", "hex");
  return given.length === 32 && timingSafeEqual(given, Buffer.from(expected, "hex"));
}`;

const verifyPhp = `function verify_mdv_webhook(string $rawBody, ?string $header, string $secret): bool {
    parse_str(str_replace(',', '&', $header ?? ''), $p);
    $t = (int) ($p['t'] ?? 0);
    if (!$t || abs(time() - $t) > 300) return false;
    $expected = hash_hmac('sha256', $t . '.' . $rawBody, $secret);
    return hash_equals($expected, $p['v1'] ?? '');
}`;

/** The API guide for the MDV apps' developers. Public; the keys are made in Settings > Connected apps. */
export default async function DevelopersPage() {
  const base = `${await appUrl()}/api/v1`;
  return (
    <main className="min-h-svh bg-background text-foreground">
      <div className="mx-auto grid max-w-6xl gap-10 px-4 py-10 lg:grid-cols-[14rem_1fr]">
        <nav className="top-6 h-max space-y-1 text-sm lg:sticky" aria-label="On this page">
          <Link href="/" className="mb-4 block text-lg font-semibold text-primary">
            MDV Accounts
          </Link>
          {[
            ["start", "Start"],
            ["keys", "Keys and the sandbox"],
            ["safe", "Retries and limits"],
            ["endpoints", "Endpoints"],
            ["billing", "Automatic billing"],
            ["webhooks", "Webhooks"],
            ["errors", "Errors"],
          ].map(([id, label]) => (
            <a key={id} href={`#${id}`} className="block rounded-md px-2 py-1 text-muted-foreground hover:bg-muted hover:text-foreground">
              {label}
            </a>
          ))}
          <a href="/api/v1/openapi.json" className="mt-3 block rounded-md px-2 py-1 font-mono text-xs text-primary hover:underline">
            openapi.json
          </a>
        </nav>
        <article className="min-w-0 space-y-5 text-[15px] leading-7">
          <header className="space-y-2">
            <h1 className="text-3xl font-semibold tracking-tight">MDV Accounts API</h1>
            <p className="max-w-3xl text-muted-foreground">
              How FMS, Dereva Kiganjani, Ukaguzi Magari and the next MDV app keep their money in MDV Accounts: customers, packages and subscriptions that invoice themselves, one-off sales, and payments. The app sends; MDV Accounts invoices, reminds, receipts, and answers by webhook.
            </p>
          </header>

          <H2 id="start">Start</H2>
          <ol className="list-decimal space-y-1 pl-5">
            <li>In MDV Accounts, Settings, Connected apps: connect the app, choose its project, give its webhook address. Copy the webhook secret.</li>
            <li>Make a test key. Everything it does goes to a sandbox: no email or SMS is sent and the real figures are untouched.</li>
            <li>Try the calls below; then make a live key and put it in the app&apos;s server settings. Never in the browser or the phone app.</li>
          </ol>
          <Code>{`curl ${base}/ping \\
  -H "Authorization: Bearer mdv_test_..."`}</Code>
          <p>
            Base address <code className="font-mono text-sm">{base}</code>. JSON in and out. Amounts are strings with two decimals (<code className="font-mono text-sm">&quot;141600.00&quot;</code>), dates are <code className="font-mono text-sm">YYYY-MM-DD</code>, money is TZS unless a currency says USD.
          </p>

          <H2 id="keys">Keys and the sandbox</H2>
          <p>
            <code className="font-mono text-sm">mdv_live_...</code> keys work on the real books; <code className="font-mono text-sm">mdv_test_...</code> keys on the sandbox copy. Webhooks from the sandbox have <code className="font-mono text-sm">&quot;livemode&quot;: false</code>. A key is shown once; MDV Accounts keeps only its fingerprint. Revoke a key that may have leaked and make a new one: the app works again as soon as it has the new key.
          </p>
          <p>Your app identifies its records with its own ids (external ids). Use the company id, package code or order number you already have; sending the same one again updates or returns the same record instead of making a second.</p>

          <H2 id="safe">Retries and limits</H2>
          <p>
            Send an <code className="font-mono text-sm">Idempotency-Key</code> header (any unique text, at most 200 characters) with each POST, PUT and PATCH. If the network fails, send the same request with the same key again: you get the first answer back, with <code className="font-mono text-sm">Idempotent-Replayed: true</code>, and nothing happens twice.
          </p>
          <p>
            At most 120 requests a minute per key; the <code className="font-mono text-sm">RateLimit-Remaining</code> header says how many are left, and a 429 answer says to wait (<code className="font-mono text-sm">Retry-After</code>). Every request is in the log of the app in Settings, Connected apps.
          </p>

          <H2 id="endpoints">Endpoints</H2>
          <div className="space-y-4">
            {ENDPOINTS.map((e) => (
              <section key={`${e.method} ${e.path}`} className="rounded-xl border bg-card p-4">
                <h3 className="flex flex-wrap items-center gap-2 font-mono text-sm">
                  <span className={`rounded px-2 py-0.5 text-xs font-semibold ${METHOD_TONE[e.method]}`}>{e.method}</span>
                  <span className="break-all">{e.path}</span>
                </h3>
                <p className="mt-2 text-sm">{e.summary}</p>
                {e.body ? (
                  <dl className="mt-3 grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[12rem_1fr]">
                    {Object.entries(e.body).map(([k, d]) => (
                      <div key={k} className="contents">
                        <dt className="font-mono text-xs leading-6">{k}</dt>
                        <dd className="text-muted-foreground">{d || " "}</dd>
                      </div>
                    ))}
                  </dl>
                ) : null}
                {e.example ? (
                  <div className="mt-3">
                    <Code>{`curl -X ${e.method} ${base}${e.path.replace("{external_id}", "company-17").replace("{id or external_id}", "sub-17")} \\
  -H "Authorization: Bearer mdv_test_..." \\
  -H "Content-Type: application/json" \\
  -H "Idempotency-Key: ${e.method.toLowerCase()}-${Math.abs(e.path.length * 7919) % 10000}" \\
  -d '${JSON.stringify(e.example)}'`}</Code>
                  </div>
                ) : null}
                <p className="mt-2 text-xs text-muted-foreground">Answers: {e.returns}</p>
              </section>
            ))}
          </div>

          <H2 id="billing">Automatic billing</H2>
          <ul className="list-disc space-y-1 pl-5">
            <li>A subscription is invoiced a week before each period starts (monthly, quarterly or yearly), with VAT, and the invoice is emailed with its PDF and link. Credit the customer has (advance, overpayment, credit note) is used on it at once.</li>
            <li>Unpaid: reminders 3 days before the due date, on it, and 3, 7 and 14 days after. The subscription is past due when an invoice is overdue, and suspended 14 days after; paid, it is active again at once.</li>
            <li>Change in the middle of a period: the days left are charged (upgrade) or credited (downgrade). Cancel stops at the end of the period unless you cancel now.</li>
            <li>Trials: a reminder 3 days before the end, then the first invoice.</li>
          </ul>

          <H2 id="webhooks">Webhooks</H2>
          <p>
            MDV Accounts POSTs each event to the app&apos;s webhook address. Answer with any 2xx quickly (do the work after). Otherwise it is tried again after 1, 5, 15 and 30 minutes, then every hour for 24 hours. The same event may come twice: use <code className="font-mono text-sm">id</code> to do it once.
          </p>
          <Code>{`POST https://your-app/api/accounts/webhook
MDV-Event: subscription.suspended
MDV-Delivery: 7c4e...
MDV-Signature: t=1795400000,v1=5f2a...

{ "id": "...", "type": "subscription.suspended", "created_at": "...", "livemode": true,
  "data": { "object": "subscription", "id": "...", "external_id": "sub-17", "status": "suspended", ... } }`}</Code>
          <div className="overflow-x-auto rounded-xl border bg-card">
            <table className="w-full text-sm">
              <tbody className="divide-y">
                {WEBHOOK_EVENTS.map((w) => (
                  <tr key={w.event}>
                    <td className="w-64 p-2.5 font-mono text-xs">{w.event}</td>
                    <td className="p-2.5 text-muted-foreground">{w.when}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p>Check every webhook with the app&apos;s webhook secret before you trust it:</p>
          <Code>{verifyTs}</Code>
          <Code>{verifyPhp}</Code>

          <H2 id="errors">Errors</H2>
          <p>
            Errors come as <code className="font-mono text-sm">{`{ "error": { "code": "customer_not_found", "message": "..." } }`}</code>.
          </p>
          <div className="overflow-x-auto rounded-xl border bg-card">
            <table className="w-full text-sm">
              <tbody className="divide-y">
                {ERROR_CODES.map((e) => (
                  <tr key={e.status}>
                    <td className="w-16 p-2.5 font-mono">{e.status}</td>
                    <td className="p-2.5 font-mono text-xs">{e.code}</td>
                    <td className="p-2.5 text-muted-foreground">{e.meaning}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="pt-6 text-sm text-muted-foreground">
            A TypeScript client with webhook checking is in <code className="font-mono">packages/accounts-client</code> of the MDV Accounts code.
          </p>
        </article>
      </div>
    </main>
  );
}
