# Architecture

How Hoggish is put together, written 8 December 2026 from the code at `a9758a31` (schema 177). This page is the map;
the rules for each area stay in `AGENTS.md` and `docs/agents/`, and this page links to them rather than repeating them.
Start at [the docs index](README.md).

## The pieces

| Piece | What it is | Where |
|---|---|---|
| Web app | Next.js 16 (App Router, React 19, TypeScript), installable as a PWA | `app/`, `components/`, `hooks/` |
| Business logic | Pure TypeScript, no React, tested directly | `lib/` (about 280 modules) |
| API | Next.js route handlers, one folder per resource | `app/api/*/route.ts` |
| Database | Supabase Postgres, reached through PostgREST and SQL functions; Supabase Auth for sign-in | `database/setup.sql`, `migrations/` |
| Scheduled jobs | Vercel cron hitting `/api/cron/*` | `vercel.json` |
| Telegram bot | A webhook route plus a conversation engine | `app/api/telegram/`, `lib/telegram-*`, `lib/telegram-bot/`, `lib/telegram-flow/` |
| Assistant | Claude through the Anthropic SDK, answering from a snapshot of the workspace | `app/api/assistant/route.ts`, `lib/assistant.ts` |
| Hosting | Vercel (production build `next build --webpack`); Cloudflare optional in front | `vercel.json`, `VERCEL.md`, `docs/cloudflare.md` |
| Crawler rules | A firewall rule refuses the named AI-training and SEO crawlers on the private screens, before the app runs; the landing page and legal pages stay open to them | `vercel.json` `routes`, `tests/crawler-rules.mjs` |

A second build path (Vinext on Cloudflare Workers through `wrangler`, `npm run build` / `npm start`) exists for the
"Sites" runtime; production is the Vercel build.

## Request flow

```
Browser ──► Next.js page (server render, cookie user)          app/(workspace)/*/page.tsx
   │            └─ renders one screen inside Workspace          components/workspace/
   │
   └─ fetch ─► /api/<resource>  (route handler)                 app/api/<resource>/route.ts
                 ├─ session()  : hf_access / hf_refresh cookies  lib/supabase.ts
                 ├─ sameOrigin, rateLimited, zod validation      lib/api-route.ts, lib/rate-limit.ts, lib/*-schemas.ts
                 └─ supa(path) ─► Supabase PostgREST / RPC        with the user's JWT + x-workspace-owner header
                                     └─ RLS + SECURITY DEFINER SQL functions decide access (active_owner())
```

- **Sessions.** Sign-in stores Supabase's access and refresh tokens as httpOnly cookies (`hf_access`, `hf_refresh`).
  `session()` checks the access token locally against Supabase's published signing keys and refreshes it when needed.
  The browser never talks to Supabase directly.
- **Workspaces.** The open household workspace travels as the `hf_workspace` cookie and is sent to PostgREST as
  `x-workspace-owner`; the database honours it only for a member (`docs/agents/households.md`).
- **Mutations** refuse other sites by `Origin` / `Sec-Fetch-Site` (`sameOrigin`). Multi-row money changes (transfers,
  repayments, imports, restores) run as one SQL function so they commit or fail together.
- **Exchange rates** are never fetched during a request: the daily cron downloads them into `exchange_rate_days`, and
  routes read from there (`docs/agents/shared-modules.md`, Exchange rates).

## Front end

- `app/(workspace)/layout.tsx` renders the shell (`Workspace` in `components/workspace/workspace-shell.tsx`) once: the
  drawer, top bar, shared dialogs and footer. Each route renders exactly one screen from
  `components/workspace/screens/`. The boundaries are in `AGENTS.md` (Workspace structure) and enforced by
  `tests/workspace-structure.mjs`.
- Shared state lives in `WorkspaceProvider`, composed from hooks in `components/workspace/state/`; its pure rules live in
  `lib/record-save.ts`, `lib/record-table.ts` and `lib/workspace-totals.ts`.
- Larger screens are folders of parts: `components/budget/`, `components/cash-flow/`, `components/transactions/`,
  `components/loans/`, `components/planning/`, `components/investment-pnl/`, `components/add-asset/`,
  `components/closing/`.
- Shared presentation pieces (fields, tiles, charts, skeletons, sortable lists) are in
  `components/presentation-foundation/`. See [the design language](design-language.md) for tokens and
  `docs/agents/interface.md` for the interface rules.
- Styles are plain CSS on Tailwind 4 tokens, split by area in `app/styles/` (`foundation.css` holds the tokens).
- Charts use Recharts behind the chart kit; drag and drop uses dnd-kit; the command menu uses cmdk; dialogs use Radix.
- The sample workspace ("Explore sample workspace", `lib/demo-finance.ts`, `use-sample-workspace.ts`) runs the whole UI
  on local data with no account. It is the place to test UI.

## Screens and routes

Routes and drawer order come from `components/workspace/navigation.ts`; what each screen answers is in
[the product map](product-map.md).

| Route | Screen |
|---|---|
| `/` | Dashboard (`overview-screen.tsx`) |
| `/transactions` | Transactions |
| `/income-expenses` | Cash flow |
| `/reports` | Reports |
| `/budget` | Budget |
| `/upcoming` | Recurring |
| `/goals` | Goals |
| `/assets` | Investments |
| `/loans-debts` | Loans & debts |
| `/assistant` | Assistant |
| `/recently-deleted` | Recently deleted |
| `/settings` | Settings |

Signed-out pages: the landing page and `/sign-in`, `/privacy`, `/terms`, `/connect/telegram` (link a Telegram account), `/connect/app` (allow a connected app), `/auth/*` (email confirm, OAuth callback, account access, Telegram sign-in).

## Scheduled jobs

| Path | When (UTC) | What it does |
|---|---|---|
| `/api/cron/exchange-rates` | 06:00 daily | Downloads the day's rates (one USD-based table) into `exchange_rate_days` (`lib/exchange-rate-service.ts`) |
| `/api/cron/portfolio-snapshots` | 18:00 daily | Captures each owner's net worth snapshot (`lib/portfolio-snapshots.ts`) |
| `/api/cron/telegram-digest` | 04:00 daily | Morning digest picture in Telegram |
| `/api/cron/telegram-recap` | 15:00 Sunday | Weekly recap |
| `/api/cron/telegram-monthly` | 05:00 on the 1st | Monthly report |

Each run is logged in `cron_runs` and guarded by `CRON_SECRET` (`lib/cron-auth.ts`, `lib/cron-runs.ts`).

## Connected apps (MCP)

`/mcp` lets Claude, ChatGPT or another MCP client read one person's finances. It is read only: the tools in
`lib/mcp/tools.ts` answer from `lib/mcp/reports.ts`, which calls the functions the screens use, and every read runs
inside `readAsOwner` (`lib/owner-reader.ts`), which allows only GET on listed tables and adds the owner to the row and
to every embedded row. A tool cannot save, call a SQL function or read another person's rows. Only the person's own
workspace is read, never a household they joined.

Sign-in is OAuth 2.1 with PKCE, served here: `/.well-known/oauth-*` (rewrites in `next.config.ts`),
`/api/mcp/register`, `authorize`, `token` and `revoke`. `/connect/app` shows which app asks, where its answers go and
for which account; `mcp_connections` (migration 183) and `mcp_tokens` keep hashes of the codes and tokens; a new password ends them all. A code may go only to
Claude, ChatGPT or the person's own computer (`allowedRedirect` in `lib/mcp/oauth.ts`; add another client's address
there). Settings › Connected apps lists the connections and ends them.

Nothing is stored when an app registers: its client id is its own name and addresses, signed (`registerClient`,
`readClient` in `lib/mcp/oauth.ts`; the keys come from `mcpSetup` in `lib/mcp/http.ts`). The key is `MCP_CLIENT_SECRET`
once it is set (`VERCEL.md`, Connected apps): new ids are `payload.v2.signature`, an HMAC of `mcp-client:v2:` and the
payload. Until then, and for every id made earlier, the key is `SUPABASE_SERVICE_ROLE_KEY`: `payload.signature`, an
HMAC of `mcp-client:v1:` and the payload. The form says which key checks an id and neither key is accepted for the
other's form, so apps connected before the secret keep working without signing in again. A secret under 32 characters
counts as unset and is reported once. Nothing else is derived from either key: codes and tokens are random, and only
their SHA-256 hashes are kept. To retire the old key for ids later, stop reading ids without a version in `readClient`;
every app registered before the secret then has to be connected again.

Cost is bounded: one message per request (batches are refused), 40 requests a minute and 1,000 a day for each person
(`limits.mcp`), at most 24 months and 200 rows an answer, no stream kept open, and holding prices looked up only by the
two tools that value holdings (`readWorkspace`, `prices`). A well-formed token that matches no
connection names no person, so those alone are counted by address (`limits.mcpAuth`, 30 a minute) and answered 429 once
over it; the lookup still happens, so a token that opens a connection always passes, whatever else its address sent
(Claude and ChatGPT call for everyone from shared addresses). A misshapen token is refused without a database read and
an expired one is told to renew (401); neither is counted.

## Telegram bot

`/api/telegram/webhook` receives updates (checked with the webhook secret). `lib/telegram-bot/` handles a message
(contact sharing and onboarding, drafts, replies, saving), and `lib/telegram-flow/` is the step-by-step entry
engine (menu, prompts, typed amounts, summary, commit). Messages are built with `lib/telegram-kit.ts`; scheduled reports
are rendered pictures (`lib/report-card*.ts`, `lib/telegram-report.ts`). Accounts can start in the bot and sign in on
the web with the same phone ([Telegram accounts](telegram-accounts.md)). The bot always writes to the person's own
workspace.

## Assistant

`/api/assistant` builds a snapshot of the workspace (`lib/assistant.ts`), formats every figure through `lib/format.ts`,
and asks Claude through `@anthropic-ai/sdk`. Without a model key the screen shows the assistant as unavailable.

## Quality gates

| Gate | Where |
|---|---|
| Unit and SQL tests (about 430 files; SQL runs in PGlite) | `tests/`, `npm test` |
| Coverage floor (95% lines, list of untested files only shrinks) | `scripts/coverage-floor.json` |
| Browser tests: P0 flows, screenshots, accessibility, alignment | `e2e/`, `npm run test:e2e` ([details](agents/database-and-tests.md)) |
| Lint with size limits (24 KB file, 150-line function) | `eslint.config.mjs`, `eslint-suppressions.json` |
| Hooks: lint on commit; type check and migration check on push | `.githooks/` |
| CI: verify, unit, e2e, pictures | `.github/workflows/checks.yml` |
| Reviews: `/cr` code, `/qa` functional, `/dr` design, each with a regression catalog | `.claude/skills/` |

## Environment

Required: `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `APP_ORIGIN`. Server only: `SUPABASE_SERVICE_ROLE_KEY` (cron,
account deletion), `CRON_SECRET`, `BACKUP_SIGNING_KEY`, `TELEGRAM_BOT_TOKEN` / `TELEGRAM_WEBHOOK_SECRET` /
`TELEGRAM_LOGIN_SECRET`, `SEND_SMS_HOOK_SECRET`, `ANTHROPIC_API_KEY`, `TWELVE_DATA_API_KEY` (stocks), `SENTRY_DSN`,
`TELEGRAM_ALERT_CHAT_ID`, `CLOUDFLARE_ORIGIN_SECRET` (optional). The full list with defaults is in `.env.example`; never commit values.
