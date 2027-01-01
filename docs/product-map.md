# Product map and redesign plan

Written 21 November 2026 from a full read of the app (screens, dialogs, database, net worth chart); status last checked
against the code on 23 November 2026. It says what the app does, where each feature belongs, what was duplicated, and
the order the redesign is built in. Update it when a phase lands.

## What the app answers

Each screen exists to answer one question. A feature belongs on the screen whose question it answers, and nowhere else;
other screens link to it.

| Screen | The question | Leads with |
|---|---|---|
| Dashboard | Am I fine, and what needs me today? | Net worth over time, safe to spend, what is due |
| Transactions | What exactly happened? | The ledger, search and bulk edit |
| Cash flow | Where does my money come from and go this month, and what is ahead? | This month, then the forecast |
| Reports | How did a period, a business or a category do? | Any period, any business, export |
| Budget | How much may I still spend, per category? | Left to budget |
| Recurring | What repeats, and what is due? | The schedule list and calendar |
| Goals | Am I on track for what I am saving for? | Goal progress |
| Investments | Where is my money, what do I own and how is it doing? | Accounts (cash, deposits, investment accounts), then holdings, businesses and their shares |
| Loans & debts | What do I owe and when am I free of it? | Debt-free date |

The Accounts screen was removed on 14 December 2026 (the owner's choice): its accounts, Transfer money, Add account,
each account's details (balance chart, goal allocation, this month, recent activity, Reconcile statement, Adjust
balance), the owners and businesses dialogs and Recent activity moved to Investments (`AccountToolsProvider` in
`components/planning/accounts/account-tools.tsx`; Recent activity is an Investments tab). `/accounts` redirects to
`/assets` (`next.config.ts`). Left out on purpose: the accounts' own search, business and owner filters, the mix bar and
dragging accounts into an order (a saved order still orders the account pickers).

**An account's goal** (30 December 2026, migration 184) is the balance the person wants it to reach: `goal_amount` on a
cash account, deposit or investment account, set in the account's Add and Edit dialogs and shown as the bar on its card
(`lib/account-goal.ts`). It only measures. Putting money aside for something, with dates, contributions and funding, stays
on Goals.

## Feature groups

1. **Money in and out:** expenses, income, transfers, splits, receipts, categories, tags, rules, imports.
2. **Planning:** budget, recurring bills and incomes, subscriptions, reminders, goals, forecast, what-if.
3. **Wealth:** cash accounts, deposits, stocks, crypto, metals, property, vehicles, businesses, loans, mortgages,
   money lent, benchmarks, net worth history.
4. **Business:** business profile, ownership share, business income and expenses, profit and loss, tax prep.
5. **Insight:** monthly review, watchlists, reports, assistant, Telegram digests.
6. **Workspace:** households and owners, currencies, languages, backup, Recently deleted, settings.

## One home per feature

What was shown in several places on 21 November, where it lives now, and whether that is built (`tests/one-home.mjs`
pins the built rows).

| Feature | One home | Elsewhere | Status |
|---|---|---|---|
| "What is left" | **Safe to spend** on the Dashboard (`safeToSpend` in `lib/dashboard-glance.ts`): the budget less what was spent and the payments still due that no budget category covers; with no budget, expected income less spending and everything due | Budget keeps Left to budget; Cash flow keeps Still to come, whose Other expected spending is the Forecast's Budget rows for the month (`budgetsLeft` in `lib/expected-spending.ts`); Recurring shows **Income minus bills** (the schedules' own net for the month, then so far, `recurringNet` in `lib/recurring.ts`), never labelled as money left | Done |
| Budget card | Budget | One compact card on the Dashboard (share used and three categories) | Done |
| Upcoming payments | Recurring | Dashboard "Upcoming payments" card; each row opens that payment (`payLink`) | Done |
| Money flow diagram | Cash flow (this month) and Reports (any period) | Budget and Recurring link to `/income-expenses#flow` | Done |
| Where net income went | Cash flow (Left over, with its parts listed under it by kind of place: Cash, Deposits, Investments, Money lent, Debt payments, No account, Not traced; `leftOverParts` in `lib/left-over.ts`; Cash shows its signed change, and in the running month its balance beside it, here and in the dialog, `cashBalances` in `lib/cash-flow-balance.ts`) | Reports opens the same dialog from Net income (or a business's Net profit) for its period; narrowed to a business, a person or the whole business it counts only those lines and stops at the accounts they landed in. The Reports flow chart draws it in place of Net income, beside the spending on the right: each account the money stayed in, holding bought and debt principal paid; an account drawn down is a source on the left beside the income; each opens its own Sankey | Done |
| Spending pace | One chart with last month and budget lines (`SpendingPaceChart`) | Dashboard and Budget share it | Done |
| Ranked bars | One piece (`rankedBar` in `components/cash-flow/flow-bars.tsx`) | Cash flow, Reports and the Dashboard's Where it is going | Done |
| Recent transactions | Transactions | Dashboard card; Cash flow dropped its table | Done |
| Spending watchlists | Budget (`/budget#watchlists`) | Cash flow › Spending links there | Done |
| Mortgage payments list | Cash flow › Spending | Overview dropped it | Done |
| Period switch and long-range trend | Reports | Cash flow keeps six recent months with the net line and average (over the months since the first record), and "See all periods". A press on a month's bars shows that month on the page (`TrendPanel` in `components/cash-flow/trend-panel.tsx`); the six stay put while the month shown is among them (`recentWindow`). Overview is two columns: the bars over Income this month, beside Where the month went over Still to come | Done |
| Rules | Transactions (`/transactions#rules`) | Settings links there | Done |
| Review suggestions | Recurring | Removed from Transactions | Done |
| Transactions of one loan or debt | Transactions' loan filter (`components/transactions/loan-filter.tsx`, the owner's ask of 18 December 2026): one choice per Loans & debts card (a mortgage, or everything lent to or owed to one person, `loanCards`), any mix, each with how many of the listed transactions are its own. A transaction belongs to the loan its mortgage payment, Tracker event or account operation was made for (`loan_id`, attached by the planning `budget` read, `withLoanLinks` in `lib/loan-transactions.ts`), or else to the one card whose name is exactly its name. Links open it with `?loan=<kind>|<name>` (`transactionsHref`). Only loans with transactions in the period are offered | The category filter (Debt & Mortgage) still narrows by category | Done |
| Payout calendar, price alerts, Bitcoin panel | Investments › Payouts & alerts | Left Profit & loss | Done |
| Profit & loss period (this month, 3, 6 and 12 months, this year, all history, from a picked day) | Investments › Profit & loss, over the headline | One switch recounts every figure and chart on the tab (`lib/pnl-periods.ts`); realized gains by year and rental yield keep the whole history | Done |
| Connected apps (read-only MCP address, list, disconnect) | Settings › Connected apps (`/settings#apps`) | `/connect/app` allows a new one | Done |
| Investment benchmarks | Settings › Investment benchmarks (`/settings#benchmarks`) | The net worth chart's details link there | Done (edited in Settings, not on the chart) |
| Transfer | `AssetMovementDialog`; one amount with a currency dropdown, as in Add expense: between two currencies it is typed in either one and saved exactly (migration 185) | The unused `AccountOperation` transfer branch is removed | Done |
| Add an asset | One Add asset flow (`components/add-asset/`, opened with `startAsset`; rules in `lib/add-asset.ts`) | Investments › Add asset, an investment account's Add holding and ⌘K; editing a saved record keeps the record form | Done |
| Close or delete an account or holding | One Close dialog and one delete confirmation (`components/closing/`, opened with `requestClose` / `requestDelete`) | Investments menus and account details; the Closed fold on Investments | Done |
| An investment account's performance and holdings | Tapping an investment account's card on Investments › Accounts (or its details › Holdings) opens `components/planning/accounts/account-holdings-dialog.tsx`, a wide dialog: Market value, Invested and Gain/loss (with %) of the whole account in the display currency, its Profit & loss, then Invested against Market value over time (`PerformanceChart` in `components/investment-performance.tsx`, figures from `holdingPerformance` in `lib/holding-performance.ts` over the Profit & loss history), then each holding's quantity, price, value, weight and profit & loss; buy, sell (swap for a coin), events, Tracker, moving it to another account, Close and Delete sit behind each row's ⋯ (also on Holdings without an account). A tap on a stock, coin, metal or grant opens its Tracker and it has no Edit: it changes only through Buy, Sell or Swap (`lib/holding-open.ts`); cash in the account still opens its Edit form | Investments › Accounts lists each account's holdings on its card; Holdings without an account keep their account picker under the accounts | Done |
| Buy, sell and swap inside an investment account | The Trade dialog (`components/planning/accounts/trade-dialog.tsx`, rules in `lib/account-trade.ts`), opened by Trade on a crypto or stock account's card and its details, and by Buy more, Sell and (a coin) Swap in a holding's ⋯ on the card and in the holdings dialog. Buy pays with the account's own cash first (then any cash account) for any coin or share from the full list, the account's holdings listed first; Swap gives one coin for another, valued at the given coin's live price, and shows the gain or loss on what was given. A coin the account does not hold yet travels with its trade as an empty holding, and one request saves both or neither (`record_trade_with_holding`, migration 189). Each trade is one asset movement (`record_asset_movement`): a swap is a holding-to-holding sell, so the coin given leaves at its average cost (realized gain) and the coin received costs the trade's value. Each side has its own price field (Price of 1 USDT in USD, Price of 1 BTC in USD), filled from the market and typed over at will: the price given sets the trade's value, the price received sets the units received, and typing the units instead makes the price what they come to. Available carries Use all; a summary under the fields reads the trade's value, the gain or loss on what was given and both balances after. | Transfer money and a holding without an account keep `AssetMovementDialog` (Buy, Sell / convert) | Done (15 December 2026) |
| Statement reconciliation | Investments › Accounts › a cash account's details › Reconcile statement (`components/planning/statement-reconciliation.tsx`, figures in `lib/statement-reconciliation.ts`, migrations 066 and 172) | None; `reconciliation_status()` is ready for a data-health view | Done: cleared/pending/reconciled entries, next period and opening balance carried from the last reconciled statement, the app balance explained, a changed reconciled entry reopens its statement |
| A recorded payment's transaction | Its transaction details (`setViewing`), with Edit there | A schedule's details on Recurring open each paid payment's transaction (`onOpenPayment`); the dialog's totals and chart are in the display currency, each payment as entered | Done |
| A transaction's comment | Its transaction details' Comment row (`components/transactions/transaction-comment.tsx`, `set_transaction_note`, migration 176): the text, or Add a comment, written in place | The record form's Notes field; a mortgage payment's comment changes in its own Edit | Done |
| Record a payment (loan, mortgage, scheduled bill or income) | One Record payment dialog (`components/payments/`, opened with `openPayment`) | Loans, Recurring, Cash flow, Dashboard, the records table and the expense form's Debt / mortgage tab. A new loan or mortgage payment may be typed in the paying account's or a preferred currency (UZS for a USD mortgage) and is converted into the loan's at the day's official rate (`withEntered` in `lib/payment-plan.ts`; the split stays in the loan's currency and shares out the converted whole); a month already paid opens an empty extra payment | Done (see `docs/agents/scheduled-payments.md`) |
| Add or edit a loan, debt, mortgage or money lent | Adding is a full-screen flow like Add asset (`components/record-dialog/loan-flow.tsx`, steps in `lib/loan-flow.ts`): two steps, Kind (I owe / Owed to me tiles) then Details: one page with the name, the amount, a Repayment block whose term and monthly payment work each other out (`lib/loan-terms.ts`, with the final payment day and a payoff summary), and where the money moved: an existing loan, or the account it was received into or lent from (a mortgage is not asked). Editing a saved one stays in the record dialog's loan form (`components/record-dialog/loan-form.tsx`): titled by its name and kind, how far it is paid off first, the amount beside its currency, the account its money moved through, its terms, and its change history above Save; which way the money is owed is not asked again | Loans & debts' Add loan or debt and every loan's Edit | Done |
| A month's budget and recurring payments in the PDF report | Budget and Recurring: the report's Budget section is `budgetRows` (a category plans its budget, or its recurring bills and incomes when they come to more) and its Recurring section is `monthOccurrences` with `recurringSummary` (`lib/financial-report-plan.ts`) | Settings › Data tools › the personal financial report, in the reporting currency; each payment as entered | Done |
| A loan's own payments and a quick payment | Loans & debts › Overview: search, Sort by and Filters share one line over the list (`RecordFilters`, `components/record-filters.tsx`); Filters opens a small panel with the type as chips and the start date from and to, and whatever narrows the list shows under the line as chips with their own ×; the list is grouped by kind first (Mortgages, Loans, Debts, Owed to you; `lendingKinds` in `lib/lending-groups.ts`), Month one press away; every debt's row carries Pay (Record payment), always in view; a press on a row opens its details to read, like a transaction's (`LoanDetailsDialog`, `components/loans/loan-details.tsx`; the owner's choice of 15 December 2026, never the edit form straight away): what is left, its type, rate, monthly payment, due and start dates and how far it is paid off, Record payment and the Tracker, its latest five history entries as the Tracker lists them (`loanHistory` in `lib/debt-plan.ts`, a mortgage payment opening its transaction), and Delete and Edit at the foot. The list opens as cards, as Investments shows its holdings (the owner's choice of 18 December 2026; the table one press away on the Card view / Compact view switch): two sections, What you owe and Owed to you (the owner's ask of 18 December 2026), each with how many cards and its total in the display currency, and every record of one kind under one name (spaces and case ignored) gathered on one card with what they come to in the display currency, how many there are, the nearest due date and the first start date (`loanCards` in `lib/loan-cards.ts`, `components/loans/loan-cards.tsx`); a card of one keeps Pay and its ⋯ menu and opens its details, a card of several opens its records newest first, each with the day it began, its due date, rate and what is left as entered (`LoanGroupDialog`, `components/loans/loan-group-details.tsx`), a line opening that record's details; paid-off cards fold under the rest. Money lent has Receive (the owner's ask of 18 December 2026) where a debt has Pay: on its row, its card and its details it opens the loan's Tracker on Repayment received (`collectFrom` on the workspace), and on a card of several it opens the list, where each loan still owed has its own. Each record's description shows under its dates in that list and in its details. Rename beside the name of a card of several renames every record of that kind under that name at once (the owner's ask of 18 December 2026; `rename_loan_person`, migration 178; each loan stays its own record, no people table), so a typo joins the right person. Money lent can be repaid in parts on a plan (the owner's ask of 18 December 2026; migration 179): Repaid in parts and How often (every day, week or month) in its form (`RepaymentPlanField`), the next repayment on its card, and the amount, next day and payments left in the person's list and in its details (`lentPlanFacts` in `lib/lent-plan.ts`); each part that comes back is still recorded with Receive | The whole history and deleting an entry stay in the Tracker | Done |
| Debt payoff chart | Loans & debts › Debt payoff planner and the Overview's Payoff plan card (`payoffSeries` in `lib/debt-plan.ts`): each month's balance after its interest and payments, the chart running a quarter past the plan's end (`payoffChartTail`, at least six months), never to a minimums-only date years later; that date is the debt-free tile's second line | — | Done |
| Which account a loan's money moved through | The record form of money lent, a loan or a debt (`LoanAccountField`, `lib/loan-account.ts`, migration 177): a new one names the cash account (or none), a saved one shows its linked account or links one, moving the opening amount on its own day | Its Tracker history shows the same movement | Done |

## Oddly placed, and where it moves

- **Business setup** starts from the Business tile of Add asset, which closes the flow and opens the setup. Done. Settings ›
  Businesses still lists and edits them.
- **Business tax prep** stays in Reports and is always listed, with an invitation when no business exists. Done.
- **Age of Money** sits with the Budget it measures. Done.
- **A record's Tracker** (`components/investment-tracker-overview.tsx`) draws its Value view with the dashboard's chart (`InvestmentValueChart`: the shaded lead line and its latest figure at the right end); the Profit view keeps its own lines. A unit-priced holding with units and a cost shows its Average buy price tile (the saved cost per unit) with today's price under it: the live market quote for a quoted coin, ticker or metal (`liveUnitPrice` in lib/market.ts), else the latest tracked unit value, else the saved price per unit; both read as quotes to the cent (`formatConvertedQuote`). Done.
- **A quoted holding's Tracker** (a stock, coin or metal with a live price) leads with Market value (units × today's price), Invested (units × average buy price) and Gain/loss with its percent (`quotedFigures`), and its chart draws Invested against Market value since the first purchase (`holdingPerformance` in `lib/holding-performance.ts`, read by `TrackedHolding`): market value is the units held each day (today's quantity walked back through its trades) times that day's kept close, scaled to the live price, so a value typed in the Tracker at a stale price does not move it; invested is the cost of what is held (a sale takes off the cost of what it sold). Without past prices it keeps the Value chart. Done (16 December 2026).
- **Business income and expenses** are added from the business's or property's own Tracker (Add income, Add expense open the normal forms with it preselected). Done.

## Decisions taken (21 November 2026, on the owner's "decide and build")

1. **Add on every screen.** Done. The top bar's Add offers Expense, Income and Transfer everywhere; Transfer opens
   Investments with the dialog ready (`/assets#transfer`, also in ⌘K). Add income always opens on a one-time "Other
   income" and saves with an amount, an account and a name (required on income and expenses since 29 December 2026).
2. **Fast entry.** Done. Expense and income forms have Save and add another (⌘/Ctrl+Enter), which keeps the category or
   income source, date, account and currency. Problems are said under their field and the first one is focused; a
   Save that is switched off says why in words. A past name fills its category and, into an empty amount, its last
   amount. The transfer dialog opens in its amount and says why Save is blocked.
3. **Cash flow and Reports stay separate.** Done. Cash flow is this month and what is ahead, with six recent months;
   Reports is any period and any business.
4. **Net worth without investments.** Done. With two days of history the net worth line is drawn alone and the
   invitation to add an investment sits under it.
5. **Dashboard at a glance.** Done. Safe to spend replaces Budget left, as the last row of the month's card, its bar split at the plan (`planSplit`); the graph sets Spent this month and
   Saved this month (income minus spending) over last month by the same day, each with its change in percent
   (`MonthCompare`, `lib/month-comparison.ts`); the lowest balance is the Forecast's; what is due is the Upcoming payments card's alone; Where it is going ranks the month's categories
   with their share and change against last month by this day, each row opening Transactions for that category; What to
   improve gives at most three lines (overdue payment, the day cash goes below zero, categories over budget, the biggest
   mover). No figure is both a tile and a card, and every row opens its own item: an allocation row opens Investments
   filtered to that kind (`/assets?kind=…`), a goal its history, a payment its Record payment form.

## System design

### One net worth (16 December 2026)

Net worth, total assets and total debt come from one use case, `lib/net-worth.ts`: total assets is holdings (what
Investments lists, investment cash included) + spending cash accounts + money owed to you, and net worth is total
assets − mortgages, loans and debts. Overview's chart and headline, Investments' summary (Total assets with its parts
behind ⓘ, then Outstanding debt and Net worth, so the three add up), Loans & debts' tiles, Goals, Reports, the nightly
snapshots and Telegram milestones, and the assistant's snapshot all read it. Investments' allocation donut names its
centre Holdings, since money lent and spending cash are not part of the allocation.

### Net worth history (the chart everyone looks at)

Found on 21 November, in order of harm, and where each stands (details in `docs/portfolio-snapshots.md`):

1. **Done.** Stock and crypto history used the stored value and only today used live prices, so the line was flat and
   jumped on its last day. Each quoted holding is carried between its snapshots by its price (`lib/holding-prices.ts`,
   `priceScale` in `lib/portfolio-history.ts`). Not done: metals and equity compensation still use stored values.
2. **Done.** The line disappeared whenever benchmark data was loading or unavailable. It draws alone.
3. **Done.** Past days converted at today's exchange rate. Each day now converts at its own day's kept rate
   (`exchange_rate_days`, `lib/history-fx.ts`, `lib/history-rates.ts`), never from a rate service at request time, and
   the headline's Investment returns / Your own money split reads the same rates.
4. **Done.** Deleting or editing an old transaction left a dent from its date until today. A cash account whose records
   explain its balance is rebuilt from them (`lib/cash-ledger.ts`); one that does not add up keeps its snapshots. No
   valuation rows are rewritten.
5. **Done.** A holding added today without an opening date hid the whole period's change. It now counts from its first
   recorded value and the change of everything else is shown (`periodChange`, `joined`).
6. **Partly done.** The history read runs its pages together, asks only for the columns the charts use and sends one
   cash valuation per account per day; the quadratic loops in the comparison are gone. Not done: one reduced daily
   series from the server, cached by revision. The browser still replays the events after every save.

### Closing and deleting accounts

Built 23 November 2026 (migration 168 is a file; the owner applies it). Two actions, with one meaning each:

- **Close** retires something that has history. `closed_on` on `finance_records` and `holding_accounts`
  (`close_finance_record`, `close_holding_account`, and their reopen pair). A closed record keeps every day before its
  closing day and counts nothing from it; the database holds it at zero until it is reopened (`guard_closed_record`),
  so current totals, allocation, forecasts, snapshots and digests leave it out by themselves. Closing needs an empty
  record: a cash account or deposit sends what is left to another account in its currency through the ordinary
  transfer, dated the closing day; anything else is sold, moved or revalued to zero first. A goal saved in the account,
  a running income schedule of the asset, or activity dated after the closing day keeps it open, each with its own
  message. An investment account closes with its holdings: they move to another account (or to none), or close with it.
- **Delete** is for mistakes and means "this never existed" on every surface. An account or holding goes to Recently
  deleted with its whole balance history (the automatic snapshots of its balance and its own Tracker updates), and
  Restore returns all of it, closed state included. It is refused only while something else still points at the
  record, and the refusal names what (`record_delete_blockers`: transactions, recurring income, transfers, payments,
  goals, corporate events, reconciled statements). An investment account with nothing in it is deleted for good
  (`delete_holding_account`).
- **Where closed things are.** The planning read's records pass through `splitClosed` (`lib/closed-records.ts`) in
  `usePlanning`: closed records and investment accounts leave `records` and `holdingAccounts`, so no picker, list or
  "what is left" figure offers them, and wait in `closed` / `closedAccounts` for the Closed fold at the foot of
  Investments (`ClosedFold`, with Reopen) and for naming the account of a past transaction
  (`recordAmong`). The Telegram bot and the assistant leave them out of their account lists the same way.
- **The dialogs predict the database.** Delete on an account or holding asks `/api/closing?id=` what still points at
  it before it offers Delete (`DeleteHeldDialog`); with a blocker it names it and offers Close instead. Both dialogs
  say what Close and Delete each do, in one sentence.
- **One rule for a deleted record.** The net worth chart reads no deleted record. The daily snapshots follow: the
  delete takes the record's value out of every day (`remove_from_portfolio_snapshots`), keeps what it took in
  `deleted_items.snapshot_changes`, and Restore puts exactly that back. See `docs/portfolio-snapshots.md`.

Not built: Close in Loans & debts (the database accepts a loan; no screen offers it), a transfer in another currency
from the Close dialog (transfer first, then close), and writing a holding off to zero from the dialog.

### Ownership and valuations

Built 23 November 2026 (migrations 166 and 167 are files; the owner applies them).

- **Owned share.** Every asset valued by hand (`valuedKinds`: property, business, valuables, vehicle, retirement
  account) carries `ownership_percentage`, above 0 up to 100. `ownedShare` / `ownedPercent` (`lib/finance.ts`) is the
  one rule; `value()` is the whole value at that share, so totals, net worth, today's parts, snapshots, the assistant
  and the Telegram digests follow. History keeps the share each value was recorded at
  (`balance × ownership_percentage / 100` per event), so changing the share is a dated update and never rewrites the
  days before it.
- **Co-owners** (migration 173, 26 November 2026). A valued asset can name who owns the rest: `co_owners` is a list of
  `{id, name, percentage}` in the person's order (drag to reorder), at most 12, and the person's share plus theirs is at
  most 100; what is left reads "Not assigned". They are labels, not users: `ownership_percentage` stays the person's
  share and the only figure totals, history and reports read. `lib/co-owners.ts` holds the rules; the record form and Add
  asset edit the list (`CoOwnerFields`), the asset card shows a stacked bar and a Co-owners line, and the Tracker's
  Overview has an Owners table (each share of the latest full value, and each part of the tracked net income, which is
  the person's share scaled by the shares). Not built: dated co-owner history (a change of their shares rewrites the
  split for all dates), co-owners in reports, the assistant or the bot, and linking a co-owner to a household member.
- **Counted assets.** A valued asset with a unit name (`unit_label`, "sheep") is counted: `quantity` is how many and
  `amount` is the value of ONE unit, so the whole asset is `amount × quantity` (`isCounted`, `fullValue`). Without a
  unit name the quantity column means nothing and the record reads as before. A value update of a counted asset is
  its two numbers and any past date; `investment_history` keeps `quantity` and `unit_value` beside the balance.
- **Whole business or my share.** A one-time income or expense of a part-owned business says how its amount was
  entered (`amount_basis`). 'mine' (the default, and every row from before) counts in full; 'whole' counts at
  `business_share`, the ownership on the day the transaction was linked, kept afterwards. `ownAmount` applies it in the
  one spending walk (`cashFlowItems`, `spendingAmount`), so Cash flow, Budget actuals, the Dashboard, reports and
  digests agree; a single transaction still reads as it was entered. Reports has a Your share / Whole business switch
  (`linesOn`); the whole-business view also scales 'mine' amounts up by their kept share.
- **Entering business money.** A business's or a property's Tracker opens the normal income and expense forms with it
  chosen (`assetEntryStart`); the Tracker's own income and expense entries remain only for vehicles, valuables and
  retirement accounts, which no transaction can name.
- **Decision: cash accounts of a part-owned business count in full.** A cash account assigned to a business is money
  in an account the person holds, so it stays at 100% in net worth, whatever the business's share; nobody's net worth
  shrank when ownership reached every valued kind. A per-business "count its cash at my share" switch is NOT built:
  the net worth history replays cash accounts day by day and would have to apply the same share on the same days, or
  the headline and the chart would disagree. It belongs with build-order step 7 (net worth history). Until then a
  jointly held account is best entered at the person's own part of its balance.
- A business saved at 0% before migration 166 keeps reading as nothing owned, and must be given a share when it is
  next edited (the stricter check is `NOT VALID`).
- `record_investment_event` keeps its seven arguments, because older migrations patch it by that signature; the count,
  value per unit and share arrive through a ten-argument form that passes them as transaction-local settings.

### Database cleanup, by value

1. Business profile columns move off `finance_records` into `business_profiles`.
2. The three income-payment link pairs become the one canonical pair.
3. `expense_plans`, `expense_plan_versions`, `expense_plan_id`, `import_key` are retired once old backups are migrated.
4. The hard-coded `Asia/Tashkent` day in the history trigger is replaced by the date the client passes.
5. Money columns in history tables gain their own currency.

## Build order

Status on 23 November 2026.

1. **Net worth line always draws.** Done.
2. **Entry.** Done: global Add, Save and add another on both forms, inline field errors, the transfer dialog's amount
   focus and reason, the one Record payment dialog, and Add asset as a guided flow (23 November 2026): Kind, What, How
   much, Paid from, one Save. A stock, coin or metal paid from a cash account is saved empty and filled by a Buy
   (`/api/asset-movements`); a property, vehicle, valuable or retirement account is saved at its value and Money
   invested debits the account (`/api/investment-history`). When the second request fails the flow says what was saved
   and retries the purchase alone, under the same id. Not done: paying for a Treasury bill or a bond from an account
   (their Tracker contribution needs a balance the flow cannot check without a database), and vested shares, which are
   not bought.
3. **Dashboard.** Done: Safe to spend, Where it is going, What to improve, one spending pace chart, every row opens its
   item, the shimmer matches the board card for card.
4. **Shimmers.** Done: Cash flow's tabs (Forecast, Spending watchlists, Income estimate, the Overview income table),
   Investments (summary, account and asset card grids, Profit & loss, Payouts & alerts, Target allocation), Loans (side
   cards only when shown, the payoff planner), Recently deleted, Recurring (Reminders, Calendar), Budget Year, Reports
   Tax, Assistant; page-heading tabs and actions are reserved on phones.
5. **De-duplicate.** Done: every row of the table above.
6. **Ownership and valuations.** Done: migrations 166 and 167 (applied to the live database on 23 November 2026), ownership and counted
   units on every valued asset, income and expenses from the asset, share-aware reports. Not done: counting a part-owned
   business's cash accounts at the owner's share (they count in full).
7. **Net worth history.** Done: historical prices, day rates, deletion dents, late entries, newly recorded holdings,
   the faster read. Not done: metals and equity compensation by price, a cached daily series from the server.
8. **Close account.** Done: migration 168 (a file; not applied), `closed_on` on accounts, holdings and investment
   accounts, the Closed fold on Accounts and Investments, a delete that works for anything with only its own history,
   empty investment accounts deletable, and the daily snapshots following a delete and a restore. Not done: Close on
   Loans & debts, a cross-currency transfer or a write-off inside the Close dialog.
9. **Motion.** Done: one press scale (`--press`, `--press-wide`) and row tint (`--row-hover`, `--row-press`) with press
   and focus states on every tappable row, pointer glow on tappable cards, a 180 ms content change on page tabs,
   scripted scrolls that respect reduced motion, and one reduced-motion block in `app/styles/motion.css` that stills
   every press and transition (an animation's own reduced-motion rule stays beside its keyframes).
10. **Database cleanup.** Not started.

Design rules adopted from the outside review (they match `UI-AGENT.md` where it already speaks): one primary figure
per screen; group by spacing before adding boxes and never nest cards; tabular numerals for money; gain and loss never
by colour alone; motion 100 to 300 ms on transform and opacity only; a card is one tap target of at least 44 px;
errors sit under their field.
