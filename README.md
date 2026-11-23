# MDV Accounts

MDV's accounting and billing app: quotations, invoices, delivery notes, payments, expenses and project funds for every MDV business, with an API the other MDV apps (FMS, Dereva Kiganjani, Ukaguzi Magari) use to record their sales. Built from the MDV Accounts build prompt, in phases.

| Phase | What | Status |
| --- | --- | --- |
| 1 | Set-up, design, app shell, sign in, roles and permissions, projects, audit log, 3D landing page | Done |
| 2 | Customers, products, quotations, invoices, delivery notes, credit notes, PDF, email and SMS, public view page | Done |
| 3 | Payments, allocation, advances, credits, receipts, balances, aging, statements | Done |
| 4 | Expenses, accounts, fund requests, budgets, reconciliation, project funds, dashboard and reports | Done |
| 5 | Packages and subscriptions that invoice themselves, integration API, API keys and sandbox, webhooks, client package; FMS connected | Done |
| 6 | Period close, approvals, rate limits, backups, monitoring | Next |

## Stack

Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4, shadcn/ui, self-hosted Supabase (Postgres with row-level security, Auth), three.js for the landing page. Same patterns and colours as FMS.

## Run it on your PC

```
npm install
copy .env.example .env.local   (then fill it in)
npm run dev
```

Database tests (an embedded Postgres, no Docker needed): `npm run test:db`.
Checks before handing over: `npm run typecheck`, `npm run lint`, `npm run build`.

## First time on the server

1. A Supabase stack of its own for MDV Accounts (not the FMS one). Put its container name in `.env.local` as `DB_CONTAINER`.
2. `bash scripts/migrate.sh --fresh --seed-base` (only `--fresh` the first time, on the new, empty database).
3. `node scripts/create-owner.mjs you@example.com "Your Name" "a-strong-password"` makes the first director.
4. `bash scripts/deploy.sh` as the site user (builds and starts PM2 process `mdv-accounts` on `PORT`).

After that: `bash scripts/migrate.sh --seed-base` (new migrations, and the permissions of new pages), then `bash scripts/deploy.sh`.

Background jobs (subscription billing and reminders, emails and SMS, retries, monthly expenses, webhooks): a cron every 10 minutes,
`curl -fsS -H "Authorization: Bearer $CRON_SECRET" https://<site>/api/cron`.

## Connecting an MDV app (FMS first)

1. Settings > Connected apps > Connect an app: name, short name (`fms`), project, webhook address (`https://<fms>/api/accounts/webhook`). Copy the webhook secret.
2. Make a test key, put it and the secret in the app's `.env.local` (`MDV_ACCOUNTS_URL`, `MDV_ACCOUNTS_KEY`, `MDV_ACCOUNTS_WEBHOOK_SECRET`), try it: test keys write to a sandbox and send nothing.
3. Then a live key. The API guide is at `/developers`, the machine-readable one at `/api/v1/openapi.json`, and a TypeScript client in `packages/accounts-client`.

Billing settings (company settings JSON, optional): `invoice_lead_days` (7), `reminder_days` ([-3, 0, 3, 7, 14]), `grace_days` (14), `billing_paused` (false).

## Rules kept in the code

- Every data table: `id`, `company_id`, `created_at`, `created_by`, `updated_at`, `updated_by`, `deleted_at`; soft delete only (hard deletes are refused); every change goes to the audit log.
- Permissions per menu page and action, with a scope: all records, the user's projects, or their own. The Director role may do everything.
- Money is `numeric(14,2)`, worked out in the database.
