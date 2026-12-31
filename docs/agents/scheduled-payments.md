# Scheduled payments link by id

A payment belongs to a recurring income or bill only through ids, never through a
name, amount or date that happens to match (migration 119).

- A payment of a schedule carries the schedule's id (`occurrence_record_id`) and the
  due date it pays (`occurrence_due_on`). Entry points name the schedule: Record
  payment, later payments, the bot's "Which scheduled payment is this?" question and
  the record forms' "Scheduled payment" field (`ScheduledPaymentField`). Both offer
  `paymentSchedules` from `lib/planning.ts` and apply a choice with `chooseSchedule`.
  A business or rent income that names none takes the id of the one active schedule
  of its business or property; with none or several it stays unlinked.
- A payment may be in another currency than its schedule (migration 120). It keeps
  its own amount and currency; the planning read counts it in the schedule's
  currency at the official rate of the payment's day (`inScheduleCurrency`,
  `lib/schedule-currency.ts`). Recurring counts a payment only in its schedule's
  currency; one it cannot convert shows "Exchange rate unavailable." and is
  missing from the month's totals, never the raw figure in the wrong currency.
- The database alone picks and checks the due date (`name_scheduled_payment`): the
  open payment of the payment's own month, else last month's, else it adds to this
  month's recorded one. The first payment settles the due date
  (`payment_occurrences.transaction_id`); a schedule id never changes afterwards.
- The due date of a saved payment may move to another date of its own schedule (migration 186, the user's ask of
  30 December 2026: a January salary paid on 30 December). Edit shows Scheduled payment date (`SavedDueDateField`) with
  the dates `savedDueDates` offers, and saves `movedDue`, which keeps `occurrence_due_on`, `earning_due_on` and
  `income_due_on` equal. The database refuses a date off the schedule or a skipped one, and moves the settled
  occurrence: the date left opens again, or is settled by the earliest other payment naming it.
  `tests/move-scheduled-payment-sql.mjs` covers this.
  A payment of a custom spending category takes that category's one active bill
  (migration 137), when it is saved and when an edit or a bulk recategorisation
  moves it into the category; a category's bill may not move into a category that
  already has one (`guard_category_bill_move`, migration 138).
- Record payment is offered before the due date too (a salary paid early, the user's
  rule of 24 October 2026). The payment is dated the day it was paid (`paid_on`,
  never after today, never before the schedule starts) and settles the due date of
  the row it was opened from; the database takes a due date ahead only with
  `paid_on` (migration 155). `tests/early-scheduled-payment-sql.mjs` covers this.
- Add income does the same for an income source or a salary plan: its scheduled date
  starts on the open one `openScheduleDue` picks (the user's rule of 30 December 2026: this
  month's date while it is not recorded, due already or not; otherwise the closest open
  one; a weekly, fortnightly or every-N-days schedule takes this month's only once due), and the person may choose another from `scheduleDueChoices` (open dates from two
  months back through the day received, plus the next open one) or a recorded date
  near it, marked Paid, for a further part of it (`recordedDueChoices`). Only scheduled dates are offered, never a free date.
- Every screen totals a due date the same way: its first payment plus the other
  payments naming it, through `laterPayments` in `lib/planning.ts` (Recurring and
  the planning read). Cash flow joins a payment to its schedule's card by the same
  id. Do not add another matching rule; extend this one.
- The older income fields are inputs to this one link, never a second one (migration
  140): a receipt of a fixed income source (`earning_source_id`, `earning_due_on`)
  and a salary recorded against a salary plan (`income_source_id`, `income_due_on`)
  get `occurrence_record_id` and `occurrence_due_on` from `name_scheduled_payment`
  as they are saved, and only the occurrence rows say what is settled
  (`settledOccurrences`). A saved payment that named no schedule may name one when
  it is edited (the forms offer the field then); a named schedule never
  changes afterwards, and its due date moves only as migration 186 says. In the sample workspace `demoScheduleLink` does the same
  on save. `tests/income-payments-one-link-sql.mjs` covers this.
- A schedule keeps its start date once saved: the forms show it locked. An "Every
  month" schedule picks its day with `MonthDayField` (the start month's days; a
  shorter month falls on its last day). Changing the day moves the start date within
  its month, and `move_schedule_day` (migration 141) moves every recorded or skipped
  occurrence, and the payments naming it, to that day of its own month; the sample
  workspace does the same through `onScheduleDays`. The amount and the currency may
  change after payments (they count at the day's rate, migration 120), and so may the
  category, within bills or within incomes (migration 175; its payments keep their own);
  a bill never becomes an income, and the cadence may not change.
  `tests/schedule-day-sql.mjs` covers this.
- A changed amount counts from a month on; the months before keep theirs (the user's rule of 31 December 2026, migration
  187). `amount` is the newest and `earlier_amounts` what came before; anything that shows or adds a schedule for a month or
  a due date reads it through `scheduleIn(schedule, month)` (`lib/schedule-amounts.ts`), never `record.amount`. Editing
  opens the amount of the month on screen (`editRecord(record, month)`), and once it differs the form shows New amount from
  (`AmountFromField`), starting at that month; the schedule's first month changes every month. The save sends `amount_from`;
  the trigger `keep_earlier_amounts` keeps the list on every path, from this month when no month is named. Incomes, income
  sources and bills share it. `tests/schedule-amounts.mjs` and `tests/schedule-amounts-sql.mjs` cover this.
- A fixed income source follows the same rule (migration 171): its dialog locks a saved source's start date and
  offers Day of the month for a monthly one; `save_income_source` lets a source with payments move to another day
  of its start month and change its end date, and `move_schedule_day` moves its receipts' `earning_due_on` too.
  `keepsRecordedPayments` (`lib/earning-sources.ts`) is the same check for the sample workspace.
  `tests/income-source-day-sql.mjs` covers this.
- An entered amount is never changed by another one (the user's rule, 24 December 2026; migration 182 undid the copying
  of 181). An asset's estimated monthly income and the plan made from it may differ. The monthly estimate, the income
  cards, Income over time and Goals count the plans in force that month and fall back on the asset's estimate only when
  it has none (`assetPlans` / `assetMonthlyIncome` in `lib/finance.ts`); the asset's own card shows what was entered.
  Saving an asset leaves the start of a plan that replaced an earlier one alone (181).
- A loan's month is settled by a payment dated in it, whichever way it was recorded: Recurring's Record payment
  (`account_activity`, action `repayment`) or Loans › Record payment (an `investment_history` withdrawal), joined by
  `withTrackerRepayments` (`lib/planning.ts`), deduped by id, for the planning read, the bot and the PDF. Rent and
  costs name their property on every path (`income_source_id` on rent, `property_id` on an expense; migration 161):
  the Property card (`paymentProperty`) and its Tracker (`assetPaymentsQuery`, following the schedule's id) count the
  same payments.

# One Record payment dialog

Every payment of an obligation is recorded in one dialog, `PaymentDialog` (`components/payments/`), whatever screen it
is opened from (the user's redesign, 23 November 2026). Do not add another payment form; extend this one.

- **One opener.** A screen calls `openPayment(request)` from `useWorkspace()` (state in
  `components/workspace/state/use-open-dialogs.ts`, rendered once by `WorkspacePayment`). A request is a loan, debt,
  mortgage or money lent itself (`{ record }`), a Recurring row (`{ item }`) or a due date named by a link
  (`{ recordId, date }`, the `#pay=<id>:<date>` address `payLink` writes, answered once by `usePayLink` on any page).
  No screen imports the dialog; the expense form's Debt / mortgage tab embeds the same `PaymentForm` with `inline`.
- **The rules live in `lib/payment-plan.ts`** (`planPayment`, `paymentDraft`, `paymentProblems`, `paymentSave`,
  `nextPayment`), away from the markup. One layout for every kind: who is paid and what is still due in its own
  currency, Amount, Payment date, Paid from (or Received into), then a mortgage's principal and interest or a
  schedule's due date, and Optional details folded (a loan's interest, a mortgage payment's category, notes).
- **Each kind saves the way it always did**; the payloads are pinned key for key in `tests/payment-dialog.mjs`.
  A scheduled income or bill is `planning.save('occurrence', …)`. A loan, a debt or money lent opened from Recurring,
  a reminder or a link is `planning.save('repayment', …)` (principal as `amount`, interest as `fee`); opened from the
  loan itself (`tracked`: Loans, the records table, the expense form) a repayment without interest is a withdrawal in
  its Tracker history (`recordRepayment`), where it shows in History, counts in Paid off and can be deleted, and one
  with interest is the repayment action, the only one that records interest. A mortgage is `recordMortgagePayment`
  (`/api/mortgage-payments`, the same `planning_action` the old Recurring form reached), and changing a recorded one
  is `editMortgagePayment`. `withTrackerRepayments` counts both kinds of repayment once.
- **Kept behaviour:** a zero scheduled payment is a real one; a part payment leaves the rest for a later payment
  (`extra`) which starts at what is still to come; a scheduled payment opens dated today (the day it is recorded, also for a past due date; the user's rule of 25 November 2026) and Scheduled payment names the due date it settles; an open
  row offers every open due date of its schedule; a scheduled payment may be typed in the schedule's, the account's or
  a preferred currency, and any but the account's sends the day's rate; a loan month carried from an earlier month is
  dated on its own due date; the account starts as the one that last paid the obligation (`suggestedPaymentAccount`).
- **Validation is by field.** Problems show under their field after a save was tried and the first takes the focus;
  Save is off only while the day's rate loads or the payment saves, and the footer says why. A save whose outcome is
  unknown locks the form so Retry sends the same id.
- **After a save** the planning data shows it before the reload (`planning.save`'s occurrence update,
  `noteDebtPayment` for a loan or mortgage), and the dialog offers Record another only when the same obligation has
  another open due date. "Record all due today" on Recurring stays a separate bulk action.
