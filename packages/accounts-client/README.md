# @mdv/accounts-client

The MDV Accounts API from an MDV app's server (FMS, Dereva Kiganjani, Ukaguzi Magari). One TypeScript file, no dependencies. Copy `src/index.ts` into the app (FMS has it as `src/lib/accounts/client.ts`) or add this folder as a workspace package.

```ts
import { AccountsClient, verifyWebhook } from "@mdv/accounts-client";

const accounts = new AccountsClient({ baseUrl: process.env.MDV_ACCOUNTS_URL!, apiKey: process.env.MDV_ACCOUNTS_KEY! });

await accounts.upsertCustomer("company-17", { name: "Kilimo Transport", email: "billing@kilimo.co.tz" });
await accounts.upsertPackage("fleet-basic", { name: "Fleet Basic", price_month: 100000, units_included: 5, unit_name: "vehicle", extra_unit_price_month: 10000 });
await accounts.createSubscription({ customer: "company-17", package: "fleet-basic", quantity: 7, external_id: "sub-17" });
await accounts.updateSubscription("sub-17", { quantity: 10 }); // prorated

// Webhook route: the raw body, then check it.
const event = verifyWebhook(await request.text(), request.headers.get("mdv-signature"), process.env.MDV_ACCOUNTS_WEBHOOK_SECRET!);
if (!event) return new Response("bad signature", { status: 400 });
```

Writes send an `Idempotency-Key` and are retried on network errors, 409, 429 and 5xx. The full guide is at `/developers` on the MDV Accounts site.
