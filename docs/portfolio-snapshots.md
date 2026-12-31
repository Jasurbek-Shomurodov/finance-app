# Net worth history and daily snapshots

What is true on 23 November 2026. Two things carry "history" in the app, and they are separate.

## The net worth chart (Dashboard)

The chart is rebuilt on every read from the records themselves; it never draws a stored total.

- **One read.** `/api/portfolio-history` (`lib/portfolio-history-read.ts`) returns the current records, their balance
  events, one-time transactions, income schedules, account operations, movements between holdings, the kept closes of
  quoted holdings and the kept exchange rates. Reads that do not depend on one another run together, a long table's
  pages are read together, and every table is asked only for the columns the charts use. A busy cash account sends one
  balance snapshot a day (`lastCashValuations`); its first balance and every dated movement are kept. Everything is read
  with the signed-in person's token, so row security decides what comes back. Deleted records are not read, so they
  leave every past day. Closed records are read: their past is still part of the line.
- **Closed records count up to their closing day.** A record with `closed_on` keeps its value on every day before it
  and counts nothing from that day, whatever its later snapshots say (`closings` in `lib/portfolio-history.ts`); the
  closing day is drawn, so the line steps on it. A closed cash account is rebuilt from its ledger like any other, so
  its balance leaves on the day of the closing transfer.
- **Each past day at its own rate.** Past days convert at the official rates kept in `exchange_rate_days`
  (`keptHistoryRates` in `lib/history-fx.ts`): only the currencies the history is kept or shown in, the latest 400 days
  one by one and older ones one a week. No rate service is asked at request time. Today converts at the live rates
  today's own figure uses (`historyFx`, `dayRates` in `lib/history-rates.ts`). With nothing kept, every day falls back
  to today's rates. The benchmark comparison reads the same series (`mergeFx`), so the headline's "Investment returns"
  and "Your own money" stand on one basis.
- **Cash accounts are rebuilt from their dated records.** The database writes a balance snapshot on the day an account
  changes, so a transaction deleted or edited later used to leave a dent between its date and the day it was
  corrected. Where an account's ledger is complete (its opening balance plus every change still on record comes to its
  balance today), its past is today's balance walked back through those dated changes and the stale snapshots are not
  used (`cashLedgers` in `lib/cash-ledger.ts`). An account that does not add up (a balance typed over, a payment at an
  unknown rate, a row the read did not return), or one with no change on record, keeps its snapshots.
- **Late entries count on their own day.** For every record that is not rebuilt, a transaction, a payment from an
  account or a mortgage payment typed after its date moves the balance on the day it happened, not the day it was typed
  (`balanceMoves` in `lib/net-worth-moves.ts`).
- **A day says where its cash went.** Under a day's Cash figure the details list the records that moved it, each as it was
  entered, with its category and comment (`cashLines` in `lib/cash-lines.ts`, read from the same dated changes the
  ledger walks back through). A transfer between two cash accounts is no line, only what it cost on the way is. What no
  record explains (the exchange rate, a balance typed over, an account first counted that day) is one line of its own,
  so the lines always come to the Cash figure. Spending listed there is not listed again as investment activity.
- **Quoted holdings follow their price.** A stock or coin is carried between its snapshots by its kept closes
  (`lib/holding-prices.ts`, `priceScale` in `lib/portfolio-history.ts`). Metals and equity compensation still use their
  stored values.
- **Incomplete days.** A day drawn before every record has a balance is marked `partial`. A record whose history begins
  inside the period (a holding added today without an opening date) is taken to have been owned before: the day it is
  first counted carries its value as `joined`, and the period's change leaves that out (`periodChange`), so adding a
  holding neither reads as a gain nor hides the change of everything else. The headline says so behind its ⓘ and shows
  no returns split for such a period. A record that names its opening day counts from that day at its first recorded
  balance, and an explicit zero opening counts from the start.
- **Today** is the live figure from current records and prices, on the day the read names (`chartDay`).

Not done: metals and equity compensation by price; a server-side cached
daily series (the browser still replays the events after each save, though the quadratic loops are gone).

## Daily snapshots (`portfolio_snapshots`, migration 017)

One row per owner per day: assets and debts valued in USD with the rates observed then. The signed-in workspace captures
it after market refreshes and record changes (`usePortfolioSnapshots`, `/api/portfolio-snapshots`), and the daily cron
`/api/cron/portfolio-snapshots` captures it while the app is closed. The server values the holdings itself; quotes,
totals and dates sent by a browser are ignored, a missing price or rate prevents an incomplete snapshot from replacing a
good one, and a browser can only have today's row written. Reads enforce owner row security.

**A corrected past value corrects the saved days (the user's rule, 31 December 2026).** The days are not a second
opinion about the past: once a value, payment or balance of an earlier day changes, every report that reads that day
changes with it. After each capture (so after every save in the web app, and nightly for changes made elsewhere)
`correctSavedDays` (`lib/saved-day-corrections.ts`) replays the chart's own history over the saved days and saves again
the ones that differ, with every record's `parts`, so a later delete takes out exactly what a day holds. Each day keeps
the exchange rates it was saved with. Left as saved: today (the live capture's), a day before the first recorded
balance, a day whose own rates lack a held currency, and a day later than a quoted holding's last kept close. When a
close read fails or is slow the whole run waits for the next capture; a holding the feed has no history for
(`hasNoPriceHistory`) keeps its recorded value, as on the chart. A row is replaced only if it is still the one that
was read, so two runs at once never put an old total back. The nightly run saves every owner's day first and corrects
earlier days in the time left. The page receives the corrected days with the capture's answer, so open reports follow.

The net worth chart replays its history itself and does not draw them. They feed the surfaces that need a figure for a past day without replaying records: goal
forecasts, the financial review, and the Telegram digest and monthly report.

**A deleted record leaves the snapshots too (migration 168).** Deleting an account or holding means it never existed,
on these surfaces as on the chart, so nothing shows a cliff on the deletion day:

- Each day now keeps its `parts`: every record's own value inside the day's totals, in US dollars
  (`snapshotTotals`). The browser never receives them.
- When an account or holding is deleted, `remove_from_portfolio_snapshots` takes it out of every day of its owner. A
  day with parts gives back exactly the record's part. A day from before parts were kept gives back the balance the
  record had recorded by then, at its owned share and at that day's own rates; for a quoted holding that is its last
  saved value, so the price drift since then stays in those older days.
- What was taken from each day is kept with the deleted record (`deleted_items.snapshot_changes`), and Restore adds
  exactly that back, so every day reads as it did. The days captured while the record sat in Recently deleted carry
  the value it left with.
- A closed record is worth nothing, so the days after its closing day hold no part of it, and the days before keep it.

The investment comparison drawn on the same card follows [its own rules](investment-comparison.md).
