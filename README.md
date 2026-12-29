# RYKE Trade Intelligence
*Every trade. Every decision. Measured.* — Property of PeerLoom Ryke. Copyright © 2026. All rights reserved.

Trading journal, performance analytics and discipline platform. React 19 + TypeScript + Vite, Supabase (Auth + Postgres with Row Level Security), `decimal.js`, jsPDF.

## Structure
- `src/lib/finance/` — the single calculation engine (money, trade planning, metrics, risk, discipline, chart series). Covered by `tests/finance.test.ts`.
- `src/pages/`, `src/components/` — UI; business logic stays in `lib/`.
- `src/reports/pdf.ts` — vector PDF reports (complete, monthly, weekly, custom, account, single trade).
- `supabase/migrations/` — schema, integrity triggers, RLS. `supabase/tests/security_and_integrity.sql` — 19 database checks.
- `src/config/brand.ts` — central brand config.

## Setup
1. `npm install`
2. Copy `.env.example` to `.env` and set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` (public values only; **never** put a service-role key in a `VITE_` variable).
3. Apply the three migrations in `supabase/migrations/` to your Supabase project (SQL editor or `supabase db push`). Already applied to the `trading journal` project.
4. `npm run dev`

Manual Supabase dashboard steps: Auth → URL Configuration: set Site URL and add redirect URLs (local and production). Auth → Providers → Email: keep "Confirm email" on; enable MFA (TOTP) in Auth settings; consider raising the minimum password length and enabling leaked-password protection (Pro plan). SMTP: configure a custom sender for production email volume.

## Scripts
`npm run dev | build | typecheck | lint | test | licences`

## Deploy (e.g. Vercel/Netlify)
Build `npm run build`, publish `dist/`, set the two `VITE_` variables, add an SPA rewrite of all paths to `/index.html`, and add the deployed URL to Supabase redirect URLs. Add security headers (CSP, `X-Frame-Options`, `Referrer-Policy`) at the host.

## Backup and recovery
Use Supabase scheduled backups (Pro) or `pg_dump` against the connection string from the dashboard; keep exports off-platform. Users can export their own data (Settings → Export all data). Restore by applying migrations to a fresh project and restoring the dump.

## Security model
RLS on every table with per-command policies; composite foreign keys `(id, user_id)` stop cross-user references; trade status and totals are computed by database triggers, never trusted from the client; audit log is write-protected; MFA enforced by a restrictive policy once enrolled; account deletion via a guarded RPC. Sessions sign out after configurable inactivity. Rate limiting is Supabase Auth's built-in limits; add edge/WAF limits for production.

## Known limits
- No live price feed: unrealised P&L is entered manually.
- Money risk and exposure are calculated only when instrument specs match the account currency; nothing is guessed.
- Accounts in different currencies are never summed; choose a currency filter.
- Drawdown and risk rules are calculated from records here and do not replace broker or prop-firm figures.
- Email verification and password-reset links depend on your Supabase email settings.

## Licences / IP
See `LICENSES.md`, `THIRD_PARTY_NOTICES.md`, `ATTRIBUTIONS.md`, `BRAND_ASSETS.md`. Brand clearance still required.

## Authentication emails
Branded templates live in `supabase/templates/`. They are not applied automatically: paste each into Supabase Dashboard -> Authentication -> Emails (or run `supabase config push` with the CLI). Set Authentication -> URL Configuration -> Site URL to `https://ryke.vercel.app` and add `https://ryke.vercel.app/**` and `http://localhost:5173/**` to the redirect URLs. Links use the `token_hash` pattern, which the app verifies on load.

## Orders
A trade can be a market position or a pending limit/stop order (buy limit, sell limit, buy stop, sell stop). Pending orders stay out of all statistics until marked as filled on the trade page; they can also be cancelled. Migration `0004_pending_orders.sql`.

## Dev preview
`npm run dev` then open `/?preview=farewell` to watch the sign-out screen (stripped from production builds).

## Deployment
Production: https://ryke.vercel.app (Vercel project `ryke`, deploys on every push to `main`). It needs `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` only; never put a secret key in a `VITE_` variable.

## Live broker feed (MetaTrader 5, read-only)

Accounts → **Connect broker**. Each user enters their MT5 login, **investor (read-only) password** and server. The `broker` edge function
(`supabase/functions/broker`) passes them once to [MetaApi](https://metaapi.cloud), which reads the account; RYKE then imports open positions,
pending limit/stop orders and closed deals (about a year on the first sync, then incrementally every minute while the app is open).

- The password is never stored by RYKE (no column exists for it). A password that allows trading is detected and refused.
- `broker_connections` is readable by its owner and writable only by the function (service role). Imported trades and closures are written with the user's own JWT, so RLS and audit triggers apply.
- Imported rows carry `external_source='mt5'` and `external_id`, so syncing is idempotent. Your own stop, target and notes are never overwritten.
- Setup: create a MetaApi token, then set it as the function secret `METAAPI_TOKEN` (Supabase → Edge Functions → Secrets). Until it is set the screen reports that sync is not switched on.
- MetaApi is a third party and has its own plan limits. Mapping logic is unit-tested (`tests/mt5.test.ts`); the live connection has not been exercised end to end.

## Importing MT5 history (no password, no API key)

On the Accounts page choose **Import MT5 history**. Export the report from MetaTrader 5 (**View → Toolbox → History**, right-click, **Report → HTML**) and pick the file. It is read in the browser, the net result is shown for you to compare with your statement, and only the positions you confirm are saved. Re-importing the same file never creates duplicates. The parser (`src/lib/mt5report.ts`) is covered by unit tests built from a synthetic sample of the report layout; it has not been run against a real Exness export, so check the preview totals on first use.

## Security notes

- Browser security headers (CSP, HSTS, frame, referrer and permissions policies) are set in `vercel.json`. The CSP allows scripts only from the app itself and network calls only to the app and its Supabase project.
- Every table has row-level security; broker connection rows are written only by the edge function; no secrets are used in `VITE_` variables.
- Turn on **Authentication → Providers/Policies → Leaked password protection** in the Supabase dashboard (it cannot be set from code).
- The About, Privacy, Terms and Risk pages are plain-language drafts and have not been reviewed by a lawyer.

## Plans and billing

- Plans, prices and locks live in `src/config/plans.ts`: Starter $10, Pro $30, Elite $50 a month (final prices, 20% launch discount already included); yearly is 12 months with a further 5% off.
- `public.subscriptions` is readable by its owner only and writable only by the server (service role / future payment webhook). `public.billing_config.enforced` and `BILLING_ENFORCED` in `plans.ts` are both **off**: nothing is locked until a payment provider is connected. Turn both on together; the database also enforces the per-plan account limit.
- There is no checkout yet, so no payment can be taken and no card data is handled.

### Paystack setup

1. Supabase Dashboard, Edge Functions, Secrets: add `PAYSTACK_SECRET_KEY` (your Paystack **secret** key; never put it in the repo, in chat or in a `VITE_` variable). Optional: `PAYSTACK_CURRENCY` (default `USD`; USD must be enabled on your Paystack account).
2. The webhook is optional. Paystack allows one webhook URL per account, so if another project already uses it, leave it alone: RYKE confirms payments itself when the buyer returns or next opens the app.
3. Make a test payment with a **test** secret key first. Only after a test payment activates a plan, set `BILLING_ENFORCED = true` and `update public.billing_config set enforced = true`.

The `payments` function takes prices from its own server table (`supabase/functions/payments/pricing.ts`, kept in step with `src/config/plans.ts` by a test), checks the webhook signature, confirms amount and currency, and applies each payment once. Payments do not auto-renew.
