# Data model

The shape of the data, written 8 December 2026 at schema 177 (`requiredSchemaVersion` in
`lib/database-capabilities.ts`). The schema itself is the source of truth: `database/setup.sql` builds a fresh
database and `migrations/NNN_*.sql` change an existing one (rules: `docs/agents/database-and-tests.md`). Access and
sharing rules are in `docs/agents/households.md`; money and currency rules in `AGENTS.md` and
[currencies](currencies.md). Start at [the docs index](README.md).

## The central idea: one record table

`finance_records` holds almost everything a person enters, told apart by `kind`
(`kinds` in `lib/finance.ts`, the classifications beside it):

| Group | Kinds | Read as |
|---|---|---|
| Cash accounts | `Cash` (`is_investment` marks a brokerage cash account) | A balance; transactions point at it through `account_id` |
| Unit-priced holdings | `Stock`, `Crypto`, `Precious metals`, `Equity compensation` | `quantity` × price; `cost` is the purchase cost |
| Interest holdings | `Deposit`, `Treasury bill`, `Bond` | `amount` at `rate`, maturing on `date` |
| Valued by hand | `Property`, `Business`, `Vehicle`, `Valuables`, `Retirement account` | Valuations over time; `ownership_percentage`, `co_owners` |
| Lending | `Money lent` | Owed to the person; `lent_date` |
| Liabilities | `Mortgage`, `Loan`, `Debt` | Balance, `rate`, `estimated_monthly_payment` |
| Income | `Salary`, `Rent income`, `Business income`, `Other income` | A transaction (or a schedule when `frequency` is not `Once`) |
| Expenses | `Rent expense`, `Living expense`, `Charity`, `Other expense` | The same, with a category |

So an account, a holding and a transaction are rows of one table, and links between them are foreign keys back into
it. The columns that matter most:

- **Identity and ownership:** `id`, `user_id` (the workspace owner, defaulted by `active_owner()`), `member_id` and
  `shared` (who in a household it belongs to; read through `ownerOf` in `lib/household.ts`), `revision` (optimistic
  concurrency on edit).
- **Money:** `amount`, `currency` (any ISO code in the catalogue), `quantity`, `cost`, `unit_value`, `rate`,
  `amount_basis`.
- **Dates:** `date`, `opened_on`, `closed_on`, `end_date`, `lent_date`, `created_at`. Stored as ISO dates; "today" is
  the Tashkent day (`depositToday()`).
- **Where the money moved:** `account_id` (the cash account), `account_currency`, `account_exchange_rate`,
  `account_rate_date`, `day_rates` (the day's rate table frozen with the transaction, see
  `lib/transaction-rates.ts`).
- **Links:** `custom_category_id` (a transaction category), `holding_account_id`, `property_id`, `business_id`,
  `income_source_id`, `expense_plan_id`, `operation_id` (an account operation in `account_activity`), `movement_id`
  (an `asset_movements` row), `mortgage_payment_id`, `history_event_id`, `occurrence_record_id` /
  `occurrence_due_on` (which scheduled payment it settles), `import_key` (statement import de-duplication).
- **Earlier amounts:** `earlier_amounts` (migration 187): what a recurring income or bill was before its amount changed,
  `{until, amount, currency}`, oldest first; `amount` is the newest. Read through `scheduleIn` (`lib/schedule-amounts.ts`).
- **Lifecycle:** `archived`, `archive_pauses`, `closed_on`, `source_paused`.

Composite foreign keys carry `user_id` (`(id, user_id)`), so a row can never point at another owner's row.

## Other tables, by job

| Job | Tables |
|---|---|
| Account operations | `account_activity` (transfers, fees, adjustments), `account_reconciliations`, `asset_movements` (money between accounts and holdings), `holding_accounts`, `investment_account_links` |
| Investment history | `investment_history` (valuations, contributions, sales), `corporate_events` (splits and the like), `portfolio_snapshots` (nightly net worth), `deleted_tracker_updates` |
| Categories and rules | `transaction_categories` (was `custom_categories`), `category_rules`, `transaction_rules`, `transaction_splits`, `transaction_tags`, `transaction_tag_links` |
| Planning | `budget_categories`, `budget_amounts`, `budget_settings`, `expense_plans`, `expense_plan_versions`, `income_sources`, `payment_occurrences` (paid or skipped scheduled payments), `forecast_assignments`, `subscription_decisions` |
| Goals | `savings_goals`, `goal_events`, `goal_operations` |
| Loans | `mortgage_payments` (principal and interest split); loans and debts are `finance_records` linked to an account (migration 177) |
| Imports | `import_batches`, `import_batch_items` |
| Safety | `deleted_items` (Recently deleted), `record_edit_history`, `backup_manifests`, `backup_recovery_points`, `finance_restore_context` |
| Attachments | `record_attachments` (files in Supabase Storage) |
| Rates and prices (shared by everyone) | `exchange_rate_days` (one USD-based table per day), `market_quotes`, `price_history`, `investment_comparison_baselines` |
| Households | `household_members`, `household_invites` |
| Person's settings | `user_preferences` (language, currencies, display name), `workspace_preferences` (list orders, dashboard layout), `investment_comparison_preferences`, `user_app_activity` |
| Telegram | `telegram_subscriptions`, `telegram_login_tokens`, `telegram_connect_requests`, `telegram_drafts`, `telegram_deliveries`, `telegram_milestones` |
| Connected apps | `mcp_connections` (migration 183: one row per app a person allowed to read), `mcp_tokens` (its tokens, hashes only) |
| Operations | `cron_runs`, `rate_limits` |

## How data is reached

- **Reads** go through PostgREST with the person's token; row level security limits every shared table to
  `active_owner()`. Paged reads use `readAllPages` / `readOwnerRows`.
- **Writes that touch more than one row** are SQL functions marked `SECURITY DEFINER` that check the caller
  themselves: `save_finance_record`, `record_transfer_with_fx`, `record_repayment_with_fx`, `record_asset_movement`, `record_trade_with_holding`,
  `planning_action`, `import_statement`, `restore_finance_backup`, `delete_schedule` and about fifty more. They keep a
  transaction and its links consistent in one commit.
- **Server-only tables** (rates, quotes, cron runs, rate limits, Telegram tokens, connected apps, backups) have RLS on and no policy,
  so only the service role reaches them.
- `finance_capabilities()` reports `schema_version`; the app shows a database notice and asks for the missing migration while the database is behind (`lib/database-capabilities.ts`).

## Invariants worth knowing

- Amounts are stored at full precision in their own currency; formatting never changes a stored value.
- A converted figure uses an explicit positive rate (`convertMoney` / `amountIn`); a missing rate is shown as "—",
  never guessed.
- A scheduled payment is settled by exactly one transaction, and a transaction settles at most one payment.
- Every mortgage payment has one transaction, one history row and one cash leg.
- Deleting moves a row to `deleted_items` so it can be restored; permanent delete is a separate action.

Checks that confirm these against live data were last run on 7 December 2026 and came back clean.
