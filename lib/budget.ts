import { monthEnd, shiftMonth } from './calendar-days';
import { budgetKey, type Entry } from './finance';
// budget-schedules reads the amounts saved here and this file reads the plans it makes of them with Recurring: one rule each way.
import { plannedIn, scheduledByCategory, type PlanSource } from './budget-schedules';
import { convertAmount } from './market';
import { wholeUp } from './decimal-amounts';
import { fundingBudget, inFundingPlan } from './goal-funding';
import type { Category, Goal, PlanningData } from './planning';
import { offeredKinds } from './removed-categories';
import { cashFlowItems } from './spending';
import { monthlyReview, type TransactionSplit } from './transaction-tools';
import { ratesOf } from './transaction-rates';
import { rolloverBalance } from './budget-rollover';
// The rollover rules live beside this file; every caller keeps one import.
export { budgetReadRange, flexBucketRollover, rolloverBalance, rolloverCarry, startingBalanceIn, type BudgetRead } from './budget-rollover';

/** Three spending buckets. Fixed: the same every month (rent, loans). Flexible: day-to-day spending.
 * Non-monthly: yearly or irregular costs that are saved for ahead. */
export const budgetTypes = ['fixed', 'flexible', 'non_monthly'] as const;
export type BudgetType = typeof budgetTypes[number];
export type BudgetMode = 'category' | 'flex';
export type BudgetDirection = 'income' | 'expense';

/** Per-category settings. `category_key` is a built-in kind ("Rent expense") or a custom category id. */
export type BudgetCategorySetting = { category_key: string; budget_type: BudgetType; rollover: boolean; rollover_start: string | null; excluded: boolean;
 /** The fund's balance going into its start month, in `rollover_currency`. */
 rollover_balance?: number; rollover_currency?: string | null;
 /** Whether overspending carries into the next month as a negative amount; off resets an overspent fund to zero. */
 rollover_negative?: boolean };
/** A budgeted amount from `month` (YYYY-MM). A forward amount also covers every later month until the next saved amount. */
export type BudgetAmount = { category_key: string; month: string; amount: number; currency: string; applies_forward: boolean };
export type BudgetState = { mode: BudgetMode; applyForward: boolean; categories: BudgetCategorySetting[]; amounts: BudgetAmount[] };
export const emptyBudget: BudgetState = { mode: 'category', applyForward: false, categories: [], amounts: [] };

/** The Flexible bucket's single amount in flex mode. */
export const flexBucketKey = 'flex:flexible';
// Loan and mortgage principal are transfers (`lib/spending.ts`), so repayments never become budget categories.
const fixedKinds = ['Rent expense'];
const defaultGroups: Record<BudgetDirection | BudgetType, string> = { income: 'Income', expense: 'Everyday spending', fixed: 'Bills & recurring', flexible: 'Everyday spending', non_monthly: 'Future spending' };
export const budgetTypeLabels: Record<BudgetType, string> = { fixed: 'Fixed', flexible: 'Flexible', non_monthly: 'Non-monthly' };
export const historyMonths = 6;

export type RolloverFund = { rollover: boolean; rolloverStart: string | null; rolloverBalance: number; rolloverCurrency: string | null; rolloverNegative: boolean };
export type BudgetCategory = RolloverFund & { key: string; name: string; custom: boolean; direction: BudgetDirection; type: BudgetType; group: string; excluded: boolean };

export function monthsBetween(from: string, to: string) {
 const months: string[] = [];
 for (let month = from; month <= to && months.length < 600; month = shiftMonth(month, 1)) months.push(month);
 return months;
}

/** A saved setting's rollover fields. Overspending carries as a negative amount unless the person turned that off. */
function rolloverFund(setting: BudgetCategorySetting | undefined): RolloverFund {
 const rollover = !!setting?.rollover;
 return { rollover, rolloverStart: rollover ? setting?.rollover_start?.slice(0, 7) ?? null : null, rolloverBalance: rollover ? Math.max(0, Number(setting?.rollover_balance ?? 0)) || 0 : 0, rolloverCurrency: rollover ? setting?.rollover_currency ?? null : null, rolloverNegative: setting?.rollover_negative ?? true };
}

/** The Flexible bucket as a budget line of its own: in flex mode its rollover is set on the bucket, not its categories. */
export function flexBucketCategory(settings: readonly BudgetCategorySetting[]): BudgetCategory {
 return { key: flexBucketKey, name: 'Flexible', custom: false, direction: 'expense', type: 'flexible', group: defaultGroups.flexible, excluded: false, ...rolloverFund(settings.find(item => item.category_key === flexBucketKey)) };
}

/** Every category that can carry a budget: the built-in kinds this workspace kept, and custom categories. */
export function budgetCategories(categories: readonly Category[], settings: readonly BudgetCategorySetting[], removed: readonly string[] = []): BudgetCategory[] {
 const byKey = new Map(settings.map(setting => [setting.category_key, setting]));
 const build = (key: string, name: string, custom: boolean, direction: BudgetDirection): BudgetCategory => {
  const setting = byKey.get(key);
  const type: BudgetType = direction === 'income' ? 'fixed' : setting?.budget_type ?? (fixedKinds.includes(key) ? 'fixed' : 'flexible');
  return { key, name, custom, direction, type, group: direction === 'income' ? defaultGroups.income : defaultGroups[type], ...rolloverFund(direction === 'expense' ? setting : undefined), excluded: !!setting?.excluded };
 };
 return [
  ...offeredKinds('income', removed).map(kind => build(kind, kind, false, 'income')),
  ...categories.filter(category => category.direction === 'income').map(category => build(category.id, category.name, true, 'income')),
  ...offeredKinds('expense', removed).map(kind => build(kind, kind, false, 'expense')),
  ...categories.filter(category => category.direction === 'expense').map(category => build(category.id, category.name, true, 'expense')),
 ];
}

/** The amount saved for exactly this month, or else the latest forward amount before it. */
export function budgetAmountFor(amounts: readonly BudgetAmount[], key: string, month: string): BudgetAmount | null {
 let best: BudgetAmount | null = null;
 for (const amount of amounts) {
  if (amount.category_key !== key || amount.month > month) continue;
  if (amount.month === month) return amount;
  if (amount.applies_forward && (!best || amount.month > best.month)) best = amount;
 }
 return best;
}

/** Whether this month's budget carries on unchanged into every later month: it is a forward amount and no later month has its own. */
export function appliesToFutureMonths(amounts: readonly BudgetAmount[], key: string, month: string) {
 return !!budgetAmountFor(amounts, key, month)?.applies_forward && !amounts.some(item => item.category_key === key && item.month > month);
}

/** Saving for "this month only" keeps later months as they were; "all future months" replaces them.
 * Mirrors `public.set_budget_amount` so the sample workspace behaves like a saved account. */
export function setBudgetAmount(amounts: readonly BudgetAmount[], key: string, month: string, amount: number, currency: string, forward: boolean): BudgetAmount[] {
 const existing = amounts.find(item => item.category_key === key && item.month === month);
 const kept = amounts.filter(item => item.category_key !== key || (item.month !== month && !(forward && item.month > month)));
 // A one-month change must not cut off a forward amount saved for this same month: it moves on to the next month.
 const next = shiftMonth(month, 1);
 if (!forward && existing?.applies_forward && !kept.some(item => item.category_key === key && item.month === next)) kept.push({ ...existing, month: next });
 return [...kept, { category_key: key, month, amount, currency, applies_forward: forward }].sort((a, b) => a.category_key.localeCompare(b.category_key) || a.month.localeCompare(b.month));
}

type Rates = number | Record<string, number> | undefined;
type Actuals = Map<string, number>;
export type MonthActuals = { month: string; byCategory: Actuals; missing: number; /** The categories of the spending counted in `missing`. */ unknown?: ReadonlySet<string> };

/** Received and spent per category for one month, in `currency`. Spending reuses the Monthly review, so the figures agree. */
export function monthActuals(data: Pick<PlanningData, 'records' | 'activity' | 'investmentLinks'>, splits: TransactionSplit[], month: string, currency: string, today: string, rates: Rates): MonthActuals {
 const review = monthlyReview(data.records, splits, [], month, currency, today, data.activity ?? [], rates, data.investmentLinks ?? []);
 const byCategory: Actuals = new Map(review.categories.map(item => [item.id, item.amount]));
 const end = monthEnd(month);
 for (const item of cashFlowItems(data.records as Entry[], month + '-01', today < end ? today : end)) {
  if (!item.income || !item.record || item.currency === null) continue;
  const value = convertAmount(item.amount, item.currency, currency, ratesOf(item.dated, rates));
  // The review already counted an income amount it could not convert.
  if (value === null) continue;
  const key = budgetKey(item.record);
  byCategory.set(key, (byCategory.get(key) ?? 0) + value);
 }
 return { month, byCategory, missing: review.missing, unknown: review.unknown };
}

/** The budget in display currency; null when its currency cannot be converted. */
export function budgetedIn(amounts: readonly BudgetAmount[], key: string, month: string, currency: string, rates: Rates) {
 const saved = budgetAmountFor(amounts, key, month);
 if (!saved) return 0;
 return convertAmount(Number(saved.amount), saved.currency, currency, rates);
}

/** A spending category that belongs to the Flexible bucket (excluded ones never do). Rows are categories too. */
export const isFlexibleCategory = (category: Pick<BudgetCategory, 'direction' | 'type' | 'excluded'>) => category.direction === 'expense' && category.type === 'flexible' && !category.excluded;

/** Sums amounts that may be unknown: null as soon as one of them is. */
const sumKnown = (values: readonly (number | null)[]) => values.reduce<number | null>((sum, value) => sum === null || value === null ? null : sum + value, 0);

/** Flex mode plans one amount for the Flexible bucket: its saved amount, or until one is saved, the sum of its categories'
 * own budgets, so switching style keeps the plan. Never any rollover: in flex mode the bucket's own rollover
 * (`flexBucketRollover`) carries the leftover, once. Budget, the Overview card and the forecasts all read this.
 * Null when one of them cannot be converted. */
export function flexBucketPlan(amounts: readonly BudgetAmount[], categories: readonly BudgetCategory[], month: string, currency: string, rates: Rates): number | null {
 if (budgetAmountFor(amounts, flexBucketKey, month)) return budgetedIn(amounts, flexBucketKey, month, currency, rates);
 return sumKnown(categories.filter(isFlexibleCategory).map(category => budgetedIn(amounts, category.key, month, currency, rates)));
}

export type BudgetHistoryMonth = { month: string; amount: number; planned: number | null };
export type BudgetHistory = { months: BudgetHistoryMonth[]; lastMonth: number; average: number };
/** The History popover: six bars ending with `month` (what came in or went out so far), each with its plan,
 * plus last month and the average of the six complete months before `month`. Several keys are summed (the Flexible bucket). */
export function budgetHistory(keys: string | readonly string[], month: string, history: ReadonlyMap<string, MonthActuals>, planOf: (month: string) => number | null = () => null): BudgetHistory {
 const list = typeof keys === 'string' ? [keys] : keys;
 const actual = (past: string) => list.reduce((sum, key) => sum + (history.get(past)?.byCategory.get(key) ?? 0), 0);
 const complete = monthsBetween(shiftMonth(month, -historyMonths), shiftMonth(month, -1)).map(actual);
 const months = monthsBetween(shiftMonth(month, 1 - historyMonths), month).map(item => ({ month: item, amount: actual(item), planned: planOf(item) }));
 return { months, lastMonth: complete.at(-1) ?? 0, average: complete.reduce((sum, value) => sum + value, 0) / complete.length };
}
/** Suggested budgets are whole amounts, rounded up so the suggestion covers the average; a floating-point tail on a
 * large average (3,925,912.0000000014) is not a part to round up. */
export const suggestedBudget = (average: number) => Math.max(0, wholeUp(average));
/** What Recalculate saves: each counted category's six-month average, and in flex mode the bucket's. Nothing unless all six
 * months before `month` were read: a month that was not read is unknown, never 0 (MONEY-013). An average of 0 leaves a
 * plan as it is, for the bucket as for a category. */
export function recalculationTargets(rows: readonly BudgetRow[], month: string, history: ReadonlyMap<string, MonthActuals>, flex: boolean) {
 if (!monthsBetween(shiftMonth(month, -historyMonths), shiftMonth(month, -1)).every(past => history.has(past))) return [];
 const average = (keys: string | readonly string[]) => suggestedBudget(budgetHistory(keys, month, history).average);
 const targets = rows.filter(row => !row.excluded).map(row => ({ key: row.key, amount: average(row.key) }));
 if (flex) targets.push({ key: flexBucketKey, amount: average(rows.filter(isFlexibleCategory).map(row => row.key)) });
 return targets.filter(item => item.amount > 0);
}

/** `missing`: the budget or the money rolled over is in a currency no rate converts, so the plan and remaining are unknown
 * (shown as —, with the Exchange rate unavailable note), never counted as zero. */
export type BudgetRow = BudgetCategory & { budget: number | null; actual: number; rolloverIn: number; remaining: number | null; progress: number; missing: boolean;
 /** What its recurring incomes and bills bring in or cost this month; the plan is never less (`scheduledByCategory`). */
 scheduled?: number;
 /** The money rolled over is in a currency no rate converts: `rolloverIn` is then 0 only for sums and shows as —. */
 rolloverMissing?: boolean };
/** `missing` counts rows whose plan is unknown; the group's planned and remaining figures are then unknown too. */
export type BudgetGroup = { name: string; direction: BudgetDirection; type: BudgetType | null; rows: BudgetRow[]; budget: number; actual: number; remaining: number; missing: number };

/** Each category's budget, actual and remaining for one month. Remaining includes money rolled over from earlier months.
 * A category plans at least what its recurring incomes and bills (`schedules`) bring that month (`plannedIn`), as the
 * forecasts count it: a bill is part of its budget, never added to it. */
export function budgetRows(categories: readonly BudgetCategory[], amounts: readonly BudgetAmount[], history: ReadonlyMap<string, MonthActuals>, month: string, currency: string, rates: Rates, schedules: readonly Entry[] = []): BudgetRow[] {
 const actuals = history.get(month)?.byCategory ?? new Map<string, number>();
 const plan: PlanSource = { amounts, schedules }, scheduledIn = scheduledByCategory(schedules, month, currency, rates), read = { plan, history, currency, rates };
 return categories.map(category => {
  const scheduled = scheduledIn.has(category.key) ? scheduledIn.get(category.key)! : 0;
  const budget = plannedIn(plan, category.key, month, currency, rates);
  const carried = rolloverBalance(category, read, month);
  const actual = actuals.get(category.key) ?? 0;
  const available = budget === null || carried === null ? null : budget + carried;
  return { ...category, budget, scheduled: scheduled ?? 0, actual, rolloverIn: carried ?? 0, rolloverMissing: carried === null, remaining: available === null ? null : available - actual, progress: available && available > 0 ? actual / available : actual > 0 ? 1 : 0, missing: available === null };
 });
}

/** `missing` counts plans that could not be converted; the planned figures are then unknown. */
export type BudgetOverall = { income: number; expenses: number; plannedIncome: number; plannedExpenses: number; missing: number };
/** One month's income and spending across its categories, actual and planned. Excluded categories are left out. */
export function budgetOverall(rows: readonly BudgetRow[]): BudgetOverall {
 const overall = { income: 0, expenses: 0, plannedIncome: 0, plannedExpenses: 0, missing: 0 };
 for (const row of rows) {
  if (row.excluded) continue;
  if (row.missing && row.budget === null) overall.missing += 1;
  if (row.direction === 'income') { overall.income += row.actual; overall.plannedIncome += row.budget ?? 0; }
  else { overall.expenses += row.actual; overall.plannedExpenses += row.budget ?? 0; }
 }
 return overall;
}

/** A row is "unbudgeted" when nothing is planned and nothing happened; those hide behind "Show N unbudgeted". */
export const isUnbudgeted = (row: BudgetRow) => !row.budget && !row.actual && !row.rolloverIn && !row.missing;

export function groupRows(rows: readonly BudgetRow[], byType: boolean): BudgetGroup[] {
 const groups = new Map<string, BudgetGroup>();
 for (const row of rows) {
  if (row.excluded) continue;
  const name = row.direction === 'income' ? defaultGroups.income : byType ? budgetTypeLabels[row.type] : row.group;
  const id = row.direction + ':' + name;
  const group = groups.get(id) ?? { name, direction: row.direction, type: byType && row.direction === 'expense' ? row.type : null, rows: [], budget: 0, actual: 0, remaining: 0, missing: 0 };
  if (row.missing) group.missing += 1;
  group.rows.push(row); group.budget += (row.budget ?? 0) + row.rolloverIn; group.actual += row.actual; group.remaining += row.remaining ?? 0;
  groups.set(id, group);
 }
 const typeOrder = (group: BudgetGroup) => group.direction === 'income' ? 0 : 1 + budgetTypes.indexOf(group.type ?? 'flexible');
 return [...groups.values()].sort((a, b) => typeOrder(a) - typeOrder(b));
}

/** Budget's sections as the page lists them: each side's categories in one list, with no group headings. In flex mode
 * the Flexible bucket keeps its own card, because it holds the plan its categories share. */
export function sectionGroups(rows: readonly BudgetRow[], flex: boolean): BudgetGroup[] {
 const groups = groupRows(rows, flex);
 const merge = (list: BudgetGroup[], direction: BudgetDirection): BudgetGroup[] => list.length ? [{ name: direction === 'income' ? defaultGroups.income : 'Expenses', direction, type: null, rows: list.flatMap(group => group.rows),
  budget: list.reduce((total, group) => total + group.budget, 0), actual: list.reduce((total, group) => total + group.actual, 0), remaining: list.reduce((total, group) => total + group.remaining, 0), missing: list.reduce((total, group) => total + group.missing, 0) }] : [];
 const bucket = flex ? groups.filter(group => group.type === 'flexible') : [];
 return [...merge(groups.filter(group => group.direction === 'income'), 'income'), ...merge(groups.filter(group => group.direction === 'expense' && !bucket.includes(group)), 'expense'), ...bucket];
}

/** A goal's planned monthly saving: the Contributions section. It is what Goals › Available for goals funds, so the
 * two pages never disagree: only goals included in monthly funding count. */
export const goalContribution = (goal: Goal, today: string) => inFundingPlan(goal, today) ? Math.max(0, fundingBudget(goal)) : 0;

/** In flex mode flexible categories carry no budget of their own: only the bucket is planned, and they show what was spent.
 * Their saved amounts are kept for Category mode, but never shown as a plan the totals ignore. */
export function budgetRowsForMode(rows: readonly BudgetRow[], mode: BudgetMode): BudgetRow[] {
 if (mode === 'category') return [...rows];
 return rows.map(row => row.direction === 'expense' && row.type === 'flexible' ? { ...row, budget: null, rolloverIn: 0, rolloverMissing: false, remaining: null, progress: 0, missing: false } : row);
}

/** A row's own plan: null when its budget has no usable rate (an unknown rollover alone keeps a known plan). */
export const knownPlan = (row: Pick<BudgetRow, 'missing' | 'budget'>) => row.missing && row.budget === null ? null : row.budget ?? 0;

/** Planned figures are null when an amount they add (a budget, the bucket, a goal contribution) has no usable rate:
 * unknown, shown as —, never counted as zero. `missing` counts those amounts for the Exchange rate unavailable note.
 * `rollover` is the money every counted fund carries into the month (in flex mode the bucket's, `flexibleRollover`, with
 * the fixed funds'): the Summary's Planned spending leaves it out, and the Expenses tab and the table's Total expenses add
 * it, so the three read from this one figure. Null while one fund's carry is unknown. */
export type LeftToBudget = { income: number | null; expenses: number | null; contributions: number | null; left: number | null; flexible: number | null; flexibleRollover: number | null; rollover: number | null; missing: number };
/** The Flexible bucket in flex mode: its plan (`flexPlan`) and the money it carries in (`flexBucketRollover`). */
export type FlexibleBucket = { budget: number | null; rollover: number | null };
/** Budgeted income minus budgeted spending and goal contributions. Green when positive, grey at zero, red when negative.
 * In flex mode the Flexible bucket replaces the sum of its categories. `contributions` is null when one cannot be converted. */
export function leftToBudget(rows: readonly BudgetRow[], mode: BudgetMode, bucket: FlexibleBucket | null, contributions: number | null, missingContributions = 0): LeftToBudget {
 const active = rows.filter(row => !row.excluded);
 const plan = knownPlan;
 const plannedIncome = sumKnown(active.filter(row => row.direction === 'income').map(plan));
 const counted = active.filter(row => row.direction === 'expense' && (mode === 'category' || row.type !== 'flexible'));
 const others = sumKnown(counted.map(plan));
 const flexible = mode === 'flex' ? bucket?.budget ?? null : null;
 const flexibleRollover = mode === 'flex' ? bucket?.rollover ?? null : 0;
 const planned = mode === 'flex' ? sumKnown([others, flexible]) : others;
 const rollover = sumKnown([...counted.map(row => row.rolloverMissing ? null : row.rolloverIn), flexibleRollover]);
 const missing = active.filter(row => plan(row) === null).length + counted.filter(row => plan(row) !== null && row.rolloverMissing).length
  + (mode === 'flex' ? (flexible === null ? 1 : 0) + (flexibleRollover === null ? 1 : 0) : 0) + (contributions === null ? Math.max(1, missingContributions) : missingContributions);
 return { income: plannedIncome, expenses: planned, contributions, left: sumKnown([plannedIncome, planned === null ? null : -planned, contributions === null ? null : -contributions]), flexible, flexibleRollover, rollover, missing };
}

export type BudgetTone = 'positive' | 'negative' | 'neutral';
/** Remaining money is green and overspending red; a zeroed-out amount stays grey.
 * Income still to come is grey too, and income above plan is green: red marks only overspending. */
export function remainingTone(remaining: number | null, direction: BudgetDirection = 'expense'): BudgetTone {
 if (remaining === null || Math.abs(remaining) < 0.005) return 'neutral';
 if (direction === 'income') return remaining < 0 ? 'positive' : 'neutral';
 return remaining > 0 ? 'positive' : 'negative';
}
