// The personal financial report's Budget and Recurring sections, read as the Budget and Recurring screens read them:
// a category plans its budget or its recurring bills and incomes when they come to more (`budgetRows`, `plannedIn`), and
// the month's schedules are listed with what was paid, is due or is overdue (`monthOccurrences`, `recurringSummary`).
import { budgetCategories, budgetReadRange, budgetRows, budgetRowsForMode, flexBucketCategory, flexBucketRollover, isFlexibleCategory, isUnbudgeted, knownPlan, monthActuals, monthsBetween, type BudgetAmount, type BudgetCategorySetting, type BudgetMode, type BudgetRow } from './budget';
import { flexPlan, type PlanSource } from './budget-schedules';
import { formatMonthYear } from './format';
import { convertAmount, marketRates } from './market';
import { recurringNet, recurringSummary, monthOccurrences, type RecurringItem } from './recurring';
import { removedCategories } from './removed-categories';
import { scheduleIn } from './schedule-amounts';
import { runningSchedule, type Category, type Occurrence } from './planning';
import type { WorkspacePreference } from './workspace-preferences';
import type { Report } from './financial-report-context';
import { reportDebtPayments } from './financial-report-insights';
import { inPeriod, reportNumber as number } from './report-figures';
import { budgetKey } from './finance';

/** The saved budget amounts of a backup, months as YYYY-MM. */
export const backupBudgetAmounts = (rows: Report['tables'][string] = []): BudgetAmount[] =>
 rows.map(row => ({ category_key: String(row.category_key), month: String(row.month).slice(0, 7), amount: Number(row.amount), currency: String(row.currency), applies_forward: !!row.applies_forward }));

/** A sum, or null when one part is unknown. */
const total = (values: readonly (number | null)[]) => values.some(value => value === null) ? null : values.reduce<number>((sum, value) => sum + value!, 0);

/** A Budget row as the report prints it: every figure in the reporting currency, null where it is unknown. */
export type ReportBudgetRow = { key: string; direction: BudgetRow['direction']; flexible: boolean; planned: number | null; scheduled: number | null; actual: number | null; remaining: number | null };

/** The month's Budget rows in the reporting currency, as the Budget screen builds them, and the Flexible bucket in flex mode. */
export function reportBudget(r: Pick<Report, 'tables' | 'month' | 'today' | 'reporting' | 'market' | 'records'> & { ledger: Pick<Report['ledger'], 'records' | 'activity' | 'links' | 'splits'>; byId: ReadonlyMap<unknown, { amount?: unknown }> }) {
 const { tables, month, today, reporting: currency } = r, rates = marketRates(r.market);
 const settings = (tables.budget_categories ?? []) as unknown as BudgetCategorySetting[];
 const mode: BudgetMode = tables.budget_settings?.[0]?.mode === 'flex' ? 'flex' : 'category';
 const removed = removedCategories((tables.workspace_preferences ?? []) as unknown as WorkspacePreference[]);
 const categories = budgetCategories((tables.transaction_categories ?? []) as unknown as Category[], settings, removed), bucket = flexBucketCategory(settings);
 const range = budgetReadRange(month, 'month', [...categories, bucket]), data = { records: r.ledger.records, activity: r.ledger.activity, investmentLinks: r.ledger.links };
 const history = new Map(monthsBetween(range.from, range.to).map(past => [past, monthActuals(data, r.ledger.splits, past, currency, today, rates)]));
 const plan: PlanSource = { amounts: backupBudgetAmounts(tables.budget_amounts), schedules: r.records };
 // What was spent is unknown, never a smaller figure, while a transaction of the month has no rate or a record in the
 // category (or split into it) has no saved amount.
 const unconverted = (history.get(month)?.missing ?? 0) > 0, unsaved = new Set(r.ledger.records.filter(record => record.frequency === 'Once' && inPeriod(record.date, month, today) && number(r.byId.get(record.id)?.amount) === null)
  .flatMap(record => [budgetKey(record), ...r.ledger.splits.filter(split => split.record_id === record.id).map(split => split.category_id)]));
 const rows = budgetRowsForMode(budgetRows(categories, plan.amounts, history, month, currency, rates, plan.schedules), mode).filter(row => !row.excluded && !isUnbudgeted(row)).map((row): ReportBudgetRow => {
  const known = !unconverted && !unsaved.has(row.key);
  return { key: row.key, direction: row.direction, flexible: isFlexibleCategory(row), planned: knownPlan(row), scheduled: row.missing && row.budget === null ? null : row.scheduled ?? 0, actual: known ? row.actual : null, remaining: known ? row.remaining : null };
 });
 if (mode !== 'flex') return { rows, flexible: null };
 const flexible = categories.filter(isFlexibleCategory), planned = flexPlan(plan, categories, month, currency, rates), carried = flexBucketRollover(bucket, categories, { plan, history, currency, rates }, month);
 const actual = flexible.some(category => unsaved.has(category.key)) || unconverted ? null : flexible.reduce((sum, category) => sum + (history.get(month)?.byCategory.get(category.key) ?? 0), 0);
 return { rows, flexible: { planned, actual, remaining: planned === null || carried === null || actual === null ? null : planned + carried - actual } };
}

const categoryName = (r: Report, key: string) => String((r.tables.transaction_categories ?? []).find(row => String(row.id) === key)?.name ?? '') || r.t(key);

/** Budget: each spending and income category's plan, what recurring brings into it, and what was spent or received. */
export function budgetSection(r: Report) {
 const { t, money, reporting } = r, { rows, flexible } = reportBudget(r);
 r.add('heading', `${t('Budget')} · ${formatMonthYear(r.month, r.locale)}`);
 const spending = rows.filter(row => row.direction === 'expense'), incomes = rows.filter(row => row.direction === 'income');
 // In flex mode a flexible category has no plan of its own: the Flexible bucket above it holds the shared plan.
 const own = (row: ReportBudgetRow) => !(flexible && row.flexible), cell = (row: ReportBudgetRow, value: number | null) => own(row) ? money(value, reporting) : '';
 const spendingRows = spending.map(row => {
  const name = categoryName(r, row.key);
  // Spending in a category with no plan is no overspend to review: nothing was budgeted for it.
  if (own(row) && (row.planned ?? 0) > 0 && row.remaining !== null && row.remaining < 0) r.issues.add(`${name}: ${t('Budget overspend')} ${money(-row.remaining, reporting)}`);
  return [name, cell(row, row.planned), money(row.scheduled, reporting), money(row.actual, reporting), cell(row, row.remaining)];
 });
 if (flexible) {
  if (flexible.remaining !== null && flexible.remaining < 0) r.issues.add(`${t('Flexible')}: ${t('Budget overspend')} ${money(-flexible.remaining, reporting)}`);
  spendingRows.unshift([t('Flexible'), money(flexible.planned, reporting), '', money(flexible.actual, reporting), money(flexible.remaining, reporting)]);
 }
 const counted = spending.filter(own);
 if (spendingRows.length) spendingRows.push([t('Total'), money(total([...counted.map(row => row.planned), ...(flexible ? [flexible.planned] : [])]), reporting), money(total(spending.map(row => row.scheduled)), reporting), money(total(spending.map(row => row.actual)), reporting), money(total([...counted.map(row => row.remaining), ...(flexible ? [flexible.remaining] : [])]), reporting)]);
 r.table(['Budget plan / category', 'Planned full month', 'From recurring', 'Actual spending', 'Remaining / overspend'], spendingRows, [.28, .18, .18, .18, .18], [1, 2, 3, 4]);
 r.table(['Income category', 'Planned full month', 'From recurring', 'Received so far'], incomes.map(row => [categoryName(r, row.key), money(row.planned, reporting), money(row.scheduled, reporting), money(row.actual, reporting)]), [.31, .23, .23, .23], [1, 2, 3]);
 if (!rows.length) r.add('text', t('No budget set for this month.'));
 else r.add('text', `${t('Negative budget remaining = overspend. Unlinked spending has no assigned budget.')} ${t('Planned is the budget, or the month\'s recurring bills and incomes when they come to more, as on Budget. Amounts in the reporting currency.')}`);
}

const statusLabels: Record<RecurringItem['status'], string> = { overdue: 'Overdue', due: 'Upcoming', paid: 'Paid', skipped: 'Skipped' };

/** Recurring: the month's income and bills and their net as on the Recurring screen, each payment, and the schedules. */
export function recurringSection(r: Report) {
 const { t, money, reporting, month } = r, rates = marketRates(r.market);
 const items = monthOccurrences(r.records, (r.tables.payment_occurrences ?? []) as Occurrence[], month, r.today, reportDebtPayments(r));
 r.add('heading', `${t('Recurring')} · ${formatMonthYear(month, r.locale)}`);
 const summary = recurringSummary(items, (amount, currency) => convertAmount(amount, currency, reporting, rates)), net = recurringNet(summary);
 const side = (key: 'income' | 'expense', part: 'all' | 'done') => summary[key].missing ? null : summary[key].done + (part === 'all' ? summary[key].remaining : 0);
 if (items.length) r.table(['', 'Income', 'Bills', 'Income minus bills'], [[t('This month'), money(side('income', 'all'), reporting), money(side('expense', 'all'), reporting), money(net?.planned ?? null, reporting)], [t('So far'), money(side('income', 'done'), reporting), money(side('expense', 'done'), reporting), money(net?.soFar ?? null, reporting)]], [.25, .25, .25, .25], [1, 2, 3]);
 r.table(['Date', 'Item', 'Status', 'Money in', 'Money out'], items.map(item => {
  // A paid payment reads as it was recorded (unknown when it could not be converted); one still to come as it was
  // scheduled, in its own currency, as Recurring and `recurringSummary` read it.
  const amount = item.entered ? money(item.entered.amount, item.entered.currency) : money(item.status === 'paid' && item.recorded !== undefined ? item.recorded : item.amount, item.record.currency);
  return [r.date(item.date), `${item.record.name} · ${item.installment ? t(item.record.kind) : categoryName(r, item.record.custom_category_id ?? item.record.kind)}`, t(statusLabels[item.status]), item.direction === 'income' ? amount : '', item.direction === 'income' ? '' : amount];
 }), [.19, .37, .14, .15, .15], [3, 4]);
 if (!items.length) { r.add('text', t('Nothing scheduled this month.')); return; }
 r.add('text', t('Each payment as entered; totals in the reporting currency, as on Recurring.'));
 // The schedules that run this month, as the Budget rows above count them: an ended or month-archived one is in neither.
 const schedules = r.records.filter(record => runningSchedule(record, month));
 if (schedules.length) r.add('subheading', t('Recurring incomes and bills'));
 r.table(['Item', 'Amount', 'Frequency', 'End date'], schedules.map(record => ({ record, dated: scheduleIn(record, month) })).map(({ record, dated }) => [`${record.name} · ${categoryName(r, record.custom_category_id ?? record.kind)}`, money(dated === record ? number(r.byId.get(record.id)?.amount) : dated.amount, dated.currency), t(record.frequency), record.end_date ? r.date(record.end_date) : '']), [.4, .22, .18, .2], [1]);
}
