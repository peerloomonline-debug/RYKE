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
`npm run dev` then open `/?preview=farewell` to watch the logout animation (stripped from production builds).

## Deployment
Production: https://ryke.vercel.app (Vercel project `ryke`, deploys on every push to `main`). It needs `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` only; never put a secret key in a `VITE_` variable.
