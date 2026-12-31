# Shared modules to reach for first

- API routes: `lib/api-route.ts` (`sameOrigin`, `reply`, `readJson`, `parseAction`,
  `postgrestFailure`, the standard 401/403/429 replies) and the validators in
  `lib/api-validation.ts` (`uuid`, `isoDate`, `fiatCurrency`). Paged PostgREST reads
  go through `readAllPages` (`lib/owner-rows.ts`) or `readOwnerRows`
  (`lib/server-records.ts`).
- Exchange rates: only `lib/exchange-rate-service.ts` downloads them, from the daily
  Vercel cron `/api/cron/exchange-rates`.
  Everything else reads the database: `loadOfficialRate` (`lib/official-rate.ts`) for
  a day's pair, `dayTables` / `ratesOf` for transactions, `cachedMarket` for today's.
  Each table is units per US dollar; any other pair goes through the dollar. Never
  fetch a rate from a request, never ask a provider for a pair such as EUR/UZS, and
  never save a rate the client sent: a route works the pair out itself and at most
  checks the client's against it. A day that is not kept yet (today before the
  download, a day the provider skipped) reads the rates in force on it: the latest
  kept day of the week before (`inForceDayTables`, `loadOfficialRate`).
- Net worth, total assets and total debt: `lib/net-worth.ts`, the one use case (the user's rule, 16 December 2026).
  `netWorthOf` (records in one currency), `netWorthIn` (records, display currency, market: what converts, the currencies
  left out) and `netWorthBy` (a worth per record, null when one has none). Total assets is holdings (what Investments
  lists) + cash accounts + money owed to you; net worth is total assets − total debt. Every screen, the bot's snapshots,
  the assistant and the reports read it; never add assets or debts by hand, and label each figure by its part.
- A past day's net worth: the chart's replay (`lib/portfolio-history.ts`) and the saved days (`portfolio_snapshots`), which
  are one figure (the user's rule, 31 December 2026). A value, payment or balance corrected later changes every report
  that reads that day: `correctSavedDays` (`lib/saved-day-corrections.ts`) saves the days again after each capture.
  Never store another copy of a past total that this does not reach. See `docs/portfolio-snapshots.md`.
- Spending a month still expects: `lib/expected-spending.ts` (`budgetsLeft`, `expectedSpending`, `billsStillDue`), the one
  rule (the user's choice, 25 December 2026). Each budget's amount less what was spent and its bills still to pay, never
  below zero; overspending or unbudgeted spending never uses up another budget. Cash flow's Other expected spending,
  the Forecast and the Dashboard's below-zero warning read it. Safe to spend is a different question (`safeToSpend`).
- Closed accounts and holdings: `lib/closed-records.ts` (`splitClosed`, `openOnly`, `recordAmong`, `isEmptyRecord`).
  A list people choose from reads `planning.data.records`, which holds no closed record; a read of its own filters with
  `openOnly`. What still points at an account before a delete: `deletionBlockers` (`lib/account-deletion.ts`) and
  `/api/closing?id=`.
- Abuse limits: `rateLimited` from `lib/rate-limit.ts` (Postgres-backed, migration
  106). Every new sign-in, code-sending or paid-API route needs one.
- The visitor's address or country: `clientIp` (`lib/rate-limit.ts`) and `cloudflareHeader`
  (`lib/cloudflare.ts`), never a forwarding header read in a route. Behind Cloudflare
  (`docs/cloudflare.md`) Vercel's headers name Cloudflare, not the visitor.
- Ordering a list of transactions or account activity: `newestRecordFirst` (`lib/record-dates.ts`), the later day
  first and, within a day, the row added last first (`created_at`), then id. `oldestRecordFirst` is its reverse,
  `newestFirstBy` adapts rows dated as `occurred_on` or nested, and `newestOf` picks "the last one used". Never sort such a
  list by date alone, by name or by kind: same-day rows then land in a random order (the user's rule, 3 December 2026).
- Keyboard: `lib/keyboard-flow.ts` (`handleEnter`, `focusNextField`, `leavesOnEnter`, `isComposingKey`,
  `submitForm`) is the one place that decides what Enter and Escape do in a form; `KeyboardFlow` listens for the whole
  app. Rows that open on Enter or Space use `lib/row-open.ts`. Rules: `docs/agents/interface.md` (Keyboard).
- Day and month arithmetic: `lib/calendar-days.ts` (`shiftDay`, `daysBetween`,
  `shiftMonth`, `monthEnd`); "today" is `depositToday()`, never
  `new Date().toISOString()`.
- Client requests: `requestJson` from `lib/api-client.ts`; owner resources load
  through `useOwnerResource`. A screen's reads that need only the owner start beside the workspace's
  through `lib/section-reads.ts` (`warmRead`), under the same URL and revision the card asks with.
- What a screen shows when it is opened again: `lib/kept-replies.ts`, through `useOwnerResource` (31 December 2026). The
  last reply shows at once (`initialLoading` false) while the read runs again (`loading`), so a skeleton waits for
  `initialLoading`, and a figure that adds several reads for `awaiting` (also true after a save until the new answer). Every save through `requestJson` forgets all of them; a write sent any other way calls
  `forgetReplies()` itself.
- A rate per payment day: `keptDayRate`, which asks for all the days of one read in one request. Never look a day up in a loop.
- Reads in one route that do not need each other's answer start together. Rows dated for the viewer
  (`withViewerDayRates`, `lib/viewer-day-rates.ts`) get the currencies from `preferredCurrencies(auth)`
  started beside the rows' own read. A rate-limit check stays in front of the read it guards.
- Telegram messages: `lib/telegram-kit.ts` (`messageKit`, `keyboardRows`,
  `backButton`); typed amounts through `parseTypedAmount`. Scheduled reports
  (digest, recap, monthly) are pictures: a `ReportCard` (`lib/report-card.ts`)
  sent by `deliverReport` (`lib/telegram-report.ts`), which keeps the text for
  languages the bundled font cannot draw. All three share one layout: the dark
  header with the period, greeting and one large figure (`lib/report-card-header.ts`),
  then the figures, lists and charts; add a block there rather than a new card.
  The digest's yesterday and per-day spending come from `lib/digest-day.ts`. The bot answers private
  chats only, and only the Telegram user linked to the subscription.
- Reading for someone without their session (connected apps): `readAsOwner` in `lib/owner-reader.ts`. `supa()` and
  `session()` follow it, so an existing GET route answers for that owner. A table a tool needs is added to
  `readableTables`; it stays GET only, and every embed is limited to the owner.
