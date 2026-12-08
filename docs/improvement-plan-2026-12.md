# Improvement plan, December 2026

Written 8 December 2026 after reading the code at `a9758a31` (schema 177), the docs, the 7 December logic review and
the live Supabase advisors. Nothing here is built yet; the owner picks what goes ahead. Ordered by risk first, then
reach. Each item says why, what "done" looks like, and its rough size (S: an hour or two, M: a day, L: several days).

## P0: safety and correctness

### 1. Turn on leaked-password protection (S, owner action)

The Supabase security advisor warns that leaked-password protection is off, so a password known from a breach is
accepted at sign-up. It is a dashboard switch (Authentication › Policies), not code. Done: the advisor no longer lists
it.

### 2. Audit the 61 database functions any signed-in person can call (M)

Every multi-row write is a `SECURITY DEFINER` function exposed at `/rest/v1/rpc/…` to the `authenticated` role (the
advisor lists 61). That is the design, and the 7 December review found no cross-owner reference, but nothing checks
mechanically that each function guards its caller. Some are helpers that need not be callable at all
(`can_read_owner`, `can_write_owner`, `shared_row_writable`, `attachment_folder_readable`), and
`capture_portfolio_snapshot` takes the totals from its caller, so anyone can write any figure into their own net worth
history by calling it directly (harmless to others, but the server should compute what it stores). Done: a migration
revokes `EXECUTE` from `authenticated` on helpers and on functions only the cron calls, and a SQL test lists every
remaining definer function and fails when one lacks an `active_owner()` / `can_write_owner()` guard.

### 3. Settle the three open decisions from the 7 December review (S–M each)

- **"Today" is the Tashkent day for everyone.** With thirty languages this is wrong for most of the world: in New York
  after 2 pm local time the app already dates entries tomorrow. Recommended: a time zone in `user_preferences`, taken
  from the browser on first sign-in and editable in Settings, used by `depositToday()`, the crons and the bot. (L)
- **Editing only a mortgage payment's note re-prices it** at the day's current rate (`PATCH /api/mortgage-payments`).
  Recommended: keep the saved rate unless the amount, day or account changes, the same rule `savedAccountRate` got
  for transactions in `8e1af709`. (S)
- **One holding without a quote stops a whole owner's nightly snapshot.** Recommended: keep refusing (a wrong total is
  worse than a gap), but record the reason in `cron_runs` and show "Net worth history paused: no price for X" on the
  Dashboard so it is not silent. (S)

## P1: finish what just landed, and pay down debt

### 4. Carry the orange brand outside the stylesheet (M)

`a9758a31` moved the app to the orange palette, but three surfaces draw their own colours and still show the old look:
the PDF report (`lib/report-pdf-kit.ts`, teal `#0f766e` mark), the Telegram report cards (`lib/report-card-kit.ts`,
a green and khaki set) and the installed app (`app/manifest.ts`, lime `#c4f36b` theme and dark green background, plus
the icons). Done: each reads named roles that match `docs/design-language.md`, and a test fails when a hex outside
that set appears in them.

### 5. A design review of every screen after the palette change (M)

Run `/dr full` with the THEME and TOK areas in both themes at phone and desktop widths: no amount drawn in orange,
warnings in yellow, charts using `leadColor` / `seriesColor`, focus rings visible. Record findings in the design
catalog and fix them in the same pass.

### 6. Database housekeeping (S)

The performance advisor lists seven foreign keys without a covering index (five on `finance_records`, two on
`transaction_tag_links`) and twenty indexes never used. Done: one migration adds the seven indexes; the unused ones are
reviewed against the queries before any is dropped (several will start being used as data grows).

### 7. Shrink the lint suppressions (L, ongoing)

`eslint-suppressions.json` still excuses 69 files from the size limits, among them the busiest code:
`app/api/records/route.ts`, `app/api/planning/route.ts`, `components/workspace/records-table.tsx`, the Budget and
Cash flow screens. Done for each file: split into parts (logic into `lib/`), `npm run lint:prune`, the file leaves the
list. Take two or three per week, starting with the API routes, where a bug costs the most.

### 8. Retire stale docs (S)

`docs/roadmap-implementation.md` and `docs/review-agents.md` describe an older app (migration 072, Codex profiles).
Mark them as history or fold what is still true into the new index (`docs/README.md`). Done with this plan: the README,
architecture, data model and index pages.

## P2: what people would use next

### 9. Bank SMS into the Telegram bot (L)

The October launch research found no affordable bank sync for Central Asia and recommended parsing bank SMS that
people forward to the bot. The bot already has typed entry, drafts and categorisation rules, so a forwarded SMS can
become a draft expense for one tap of confirmation. Biggest everyday win for entry speed.

### 10. Crypto wallets, read-only (M–L, waiting on a go-ahead)

Researched on 3 October: paste a public address; balances limited to coins already priced; Bitcoin through
mempool.space, EVM chains and Solana through one Alchemy key, TRON through TronGrid. Needs the owner's yes and two
free keys.

### 11. Gaps the product map lists as not built (S–M each)

Close a loan or debt from Loans & debts (the database already accepts it), a transfer between accounts in different
currencies from that screen, and dated co-owner history (a change of shares today rewrites the past).

### 12. Launch readiness left with the owner (owner actions)

Paid Vercel and Supabase plans, an uptime monitor, `TELEGRAM_ALERT_CHAT_ID` and the SMS hook secret in Vercel, and the
Supabase production checklist (from the launch hardening and launch research notes).

## Suggested order

1 and 2 first (a switch and a migration that close the only advisor warnings), then 3's mortgage fix and snapshot
notice, then 4 and 5 while the palette is fresh. Time zones (3) and SMS entry (9) are the two larger pieces worth
planning as their own projects.
