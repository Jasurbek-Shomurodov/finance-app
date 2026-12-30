"use client";
import { useMemo } from 'react';
import { ChartPie, Goal as GoalIcon, ReceiptText } from 'lucide-react';
import { BudgetProgress } from '@/components/budget/budget-rows';
import type { WorkspaceBudget } from '@/hooks/use-budget';
import { budgetAmountFor, budgetCategories, budgetReadRange, budgetRows, budgetRowsForMode, flexBucketKey, leftToBudget, monthActuals, monthsBetween } from '@/lib/budget';
import { flexPlan } from '@/lib/budget-schedules';
import { marketRates, type MarketData } from '@/lib/market';
import { namesCategory } from '@/lib/overview';
import { signedAmount, transactionsHref } from '@/lib/transaction-list';
import type { TransactionSplit } from '@/lib/transaction-tools';
import { useLanguage } from '@/components/language-provider';
import { useDisplayMoney } from '@/components/display-money';
import { CategoryIcon } from '@/components/presentation-foundation/category-icon';
import { DrawerLink } from '@/components/presentation-foundation/drawer-link';
import { EmptyState } from '@/components/presentation-foundation/empty-state';
import { InlineError } from '@/components/presentation-foundation/inline-error';
import { LoadingPlaceholder } from '@/components/presentation-foundation/loading-placeholder';
import { PanelTitle } from '@/components/presentation-foundation/panel-title';
import { useOwnerResource } from '@/hooks/use-owner-resource';
import { depositMonth, depositToday } from '@/lib/deposit-interest';
import { expenses, income, normalizeEntry, type Entry } from '@/lib/finance';
import { formatDate, formatMoney, formatMonthYear, formatPercent } from '@/lib/format';
import { goalEmoji } from '@/lib/goal-emoji';
import { orderedGoals } from '@/lib/goal-order';
import { goalCurrency, goalCurrentValue } from '@/lib/goal-projection';
import { investmentGoalCompletion } from '@/lib/investment-goals';
import { emptyPlanning, type Goal, type PlanningData } from '@/lib/planning';
import { newestRecordFirst } from '@/lib/record-dates';
import { shownName } from '@/lib/record-names';
import { categoryName, customCategory } from '@/lib/transaction-categories';

/** The most recent income and spending, newest first: the "Transactions · Most recent" card. */
export function recentTransactions(records: Entry[], today: string, limit = 5) {
 return records.filter(record => record.frequency === 'Once' && record.date <= today && (income.includes(record.kind) || expenses.includes(record.kind)))
  .sort(newestRecordFirst).slice(0, limit);
}

/** With `onOpen`, a row opens its transaction's details (by click, Enter or Space). */
export function RecentTransactionsCard({ owner = null, demo = false, revision = 0, data: provided, onOpen }: { owner?: string | null; demo?: boolean; revision?: number; data: PlanningData; onOpen?: (record: Entry) => void }) {
 const { t, locale } = useLanguage();
 const { entered } = useDisplayMoney();
 const today = depositToday();
 const remote = useOwnerResource('/api/planning?scope=review&month=' + today.slice(0, 7), owner, !!owner && !demo, revision, emptyPlanning);
 const records = owner && !demo ? remote.data.records.map(normalizeEntry) : provided.records;
 const categories = owner && !demo ? remote.data.categories : provided.categories;
 const recent = recentTransactions(records, today);
 // A run of one category names it once; the icon tile shows it on every row.
 const names = recent.map(record => categoryName(record, categories, t)), named = namesCategory(names.map(kind => ({ kind })));
 return <section className="panel overview-panel dashboard-transactions">
  <PanelTitle title={t('Transactions')}><DrawerLink href="/transactions">{t('View all')}</DrawerLink></PanelTitle>
  {owner && !demo && remote.awaiting ? <LoadingPlaceholder label={t('Loading records…')} rows={4}/> : owner && !demo && remote.error ? <InlineError message={t(remote.error)} onRetry={remote.retry}/> : recent.length ? <ul className="overview-list overview-due">{recent.map((record, index) => {
   const incoming = income.includes(record.kind);
   const row = <><CategoryIcon kind={customCategory(record, categories) ?? record.kind}/><span>{shownName(record, t)}<small>{named[index] && <>{names[index]} · </>}{formatDate(record.date, locale)}</small></span><strong className={incoming ? 'positive' : undefined}>{incoming ? '+' : ''}{entered(Math.abs(signedAmount(record)), record.currency)}</strong></>;
   // A row that opens its details is a real button inside the list item, so the list stays a list for screen readers.
   return <li key={record.id}>{onOpen ? <button type="button" className="overview-row" aria-label={t('View details for {name}', { name: shownName(record, t) })} onClick={() => onOpen(record)}>{row}</button> : row}</li>;
  })}</ul> : <EmptyState icon={<ReceiptText/>} description={t('No transactions recorded this month or last.')}/>}
 </section>;
}

/** Open goals in the person's own order (the order on the Goals page): the "Goals · Your top priorities" card. */
export function topGoals(goals: Goal[], order: readonly string[] = [], limit = 2) {
 return orderedGoals(goals.filter(goal => !goal.archived && !goal.completed_on), order).slice(0, limit);
}

/** Where a goal's row goes: a savings goal opens its own history on Goals (`?view=history&goal=…`), which Goals reads; a
 * net-worth or investment goal keeps no history of its own, so it opens Goals. */
export const goalHref = (goal: Pick<Goal, 'id' | 'kind'>) => goal.kind === 'savings' ? `/goals?view=history&goal=${encodeURIComponent(goal.id)}` : '/goals';

/** `netWorth` gives the current net worth in a currency, or null when it cannot be converted. */
export function GoalsCard({ goals, order, data, currency, netWorth }: { goals: Goal[]; order: readonly string[]; data: Pick<PlanningData, 'records' | 'holdingAccounts'>; currency: string; netWorth: (currency: string) => number | null }) {
 const { t, locale } = useLanguage();
 const { show } = useDisplayMoney();
 const top = topGoals(goals, order);
 return <section className="panel overview-panel dashboard-goals">
  <PanelTitle title={t('Goals')}><DrawerLink href="/goals">{t('View all')}</DrawerLink></PanelTitle>
  {top.length ? <ul className="dashboard-goal-list">{top.map(goal => {
   const unit = goalCurrency(goal, data, currency), investment = goal.kind === 'investment';
   const value = investment ? null : goalCurrentValue(goal, netWorth(unit));
   const percent = investment ? investmentGoalCompletion(goal, data) : value === null || !(goal.target > 0) ? null : Math.max(0, Math.min(100, value / goal.target * 100));
   const amount = investment ? (percent === null ? '—' : formatPercent(percent, locale, 0)) : value === null ? '—' : show(value, unit);
   const target = investment ? null : t('{amount} target', { amount: show(goal.target, unit) });
   const date = goal.target_date ? formatDate(goal.target_date, locale) : null;
   return <li key={goal.id}><DrawerLink href={goalHref(goal)} className="dashboard-goal-row"><span className="dashboard-goal-cover" aria-hidden="true">{goalEmoji(goal)}</span><div><p><span>{goal.name}</span><strong>{amount}</strong></p><div className="progress-track"><div style={{ width: `${percent ?? 0}%` }}/></div><small>{[target, date].filter(Boolean).join(' · ') || t('No target date')}</small></div></DrawerLink></li>;
  })}</ul> : <EmptyState icon={<GoalIcon/>} description={t('Set a goal to watch your savings grow.')}><DrawerLink href="/goals">{t('Add goal')}</DrawerLink></EmptyState>}
 </section>;
}

/** How much of the plan is used: one share and its bar. What was spent and what may still be spent are the headline's
 * figures (Spent this month, Safe to spend), so the card does not repeat them. A plan no rate converts, or spending with
 * an amount no rate converts, is unknown: it reads — with the note, rather than leaving that amount out. */
function BudgetCardTotal({ plan, spent, missing, currency }: { plan: number | null; spent: number; missing: number; currency: string }) {
 const { t, locale } = useLanguage();
 const of = (amount: number | null) => <span>{t('of {amount}', { amount: amount === null ? '—' : formatMoney(amount, currency, locale) })}</span>;
 if (plan === null || missing) return <div className="dashboard-budget-total"><p><strong>—</strong>{of(plan)}</p><small>{t('Exchange rate unavailable.')}</small></div>;
 return <>
  <div className="dashboard-budget-total"><p><strong>{t('{percent} used', { percent: formatPercent(spent / plan * 100, locale, 0) })}</strong>{of(plan)}</p></div>
  <BudgetProgress row={{ progress: spent / plan, direction: 'expense', remaining: plan - spent }}/>
 </>;
}

/** This month's budget for spending, as Budget counts it: what was spent, the plan, the categories closest to their
 * limit (each opens its spending this month in Transactions), those over it and those whose plan holds their bills. The dashboard works it out once for its Budget card and its headline row. `budget` is the workspace's one
 * Budget (`useWorkspace().budget`), so an edit on Budget shows here at once. Everything but the removed kinds comes from
 * this read, which carries the schedules and categories too, so no figure waits on, or goes wrong with, the planning read.
 * `error` is a read that failed, `missing` the month's amounts no rate converts: either way the totals are unknown. */
export function useMonthBudget({ owner = null, demo = false, revision = 0, budget, data: provided, currency, market, splits }: { owner?: string | null; demo?: boolean; revision?: number; budget: Pick<WorkspaceBudget, 'state' | 'loading' | 'error' | 'retry'>; data: PlanningData; currency: string; market: MarketData | null; splits: TransactionSplit[] }) {
 const today = depositToday(), month = depositMonth();
 const removed = provided.removedKinds ?? [];
 const live = !!owner && !demo;
 // Rollover funds need every month since they started. The saved settings say when, so the read waits for them and starts once, at its final range.
 const range = budgetReadRange(month, 'month', budget.state.categories.map(item => ({ rollover: item.rollover, rolloverStart: item.rollover ? item.rollover_start?.slice(0, 7) ?? null : null })));
 const remote = useOwnerResource(`/api/planning?scope=budget&month=${month}&from=${range.from}`, owner, live && !budget.loading, revision, emptyPlanning);
 const data = useMemo(() => live ? { ...remote.data, records: remote.data.records.map(normalizeEntry) } : provided, [live, remote.data, provided]);
 const rates = marketRates(market);
 // Up to 24 months of actuals: worked out again only when the records, the range or the display currency change.
 const history = useMemo(() => new Map(monthsBetween(range.from, month).map(item => [item, monthActuals(data, splits, item, currency, today, rates)])), [data, splits, range.from, month, currency, today, rates]);
 const categories = budgetCategories(data.categories, budget.state.categories, removed);
 const rows = budgetRows(categories, budget.state.amounts, history, month, currency, rates, data.records).filter(row => row.direction === 'expense' && !row.excluded);
 // The Flexible plan as Budget and the forecasts count it.
 const flexible = budget.state.mode === 'flex' ? { budget: flexPlan({ amounts: budget.state.amounts, schedules: data.records }, categories, month, currency, rates), rollover: 0 } : null;
 const plan = leftToBudget(rows, budget.state.mode, flexible, 0).expenses, spent = rows.reduce((sum, row) => sum + row.actual, 0);
 // In flex mode flexible categories share one bucket, so only fixed categories keep a budget of their own here, as on the Budget page.
 const own = budgetRowsForMode(rows, budget.state.mode);
 const watched = own.filter(row => row.budget).sort((a, b) => b.progress - a.progress).slice(0, 3);
 // Categories that spent more than the plan they have (what to improve). Spending with no plan exceeded nothing.
 const over = own.filter(row => row.remaining !== null && row.remaining < -0.005 && (row.budget ?? 0) + row.rolloverIn > 0).map(row => ({ key: row.key, name: row.name, custom: row.custom, amount: -row.remaining! }));
 // The categories whose plan already holds their bills (`plannedIn`): one with a plan, and in flex mode every flexible
 // one, which the bucket plans. Safe to spend takes a payment due off only when its category is not among them.
 const covered = new Set(rows.filter(row => (row.budget ?? 0) > 0 || (budget.state.mode === 'flex' && row.type === 'flexible')).map(row => row.key));
 // A budget is set once an amount was saved for spending this month; bills alone plan themselves and are no budget.
 const budgeted = [...rows.map(row => row.key), flexBucketKey].some(key => (budgetAmountFor(budget.state.amounts, key, month)?.amount ?? 0) > 0);
 const loading = !!((live && remote.awaiting) || budget.loading);
 const error = budget.error || (live ? remote.error : '');
 return { month, rows, plan, spent, watched, over, covered, budgeted, loading, error, missing: history.get(month)?.missing ?? 0, retry: () => { budget.retry(); remote.retry(); } };
}
type MonthBudget = ReturnType<typeof useMonthBudget>;

function BudgetCardView({ figures, currency }: { figures: MonthBudget; currency: string }) {
 const { t, locale } = useLanguage();
 const { month, plan, spent, watched, loading, error, missing, retry } = figures;
 const money = (amount: number) => formatMoney(amount, currency, locale);
 return <section className="panel overview-panel dashboard-budget" aria-label={t('Budget')}>
  <PanelTitle title={<>{t('Budget')} <span className="panel-figure">{formatMonthYear(month, locale)}</span></>}><DrawerLink href="/budget">{t('View all')}</DrawerLink></PanelTitle>
  {loading ? <LoadingPlaceholder label={t('Loading records…')} rows={3}/> : error ? <InlineError message={t(error)} onRetry={retry}/> : plan === null || plan > 0 ? <>
   <BudgetCardTotal plan={plan} spent={spent} missing={missing} currency={currency}/>
   <ul className="overview-list dashboard-budget-list">{watched.map(row => <li key={row.key}><DrawerLink href={transactionsHref({ direction: 'expense', category: row.key, period: 'this_month' })} className="overview-row"><CategoryIcon kind={row.custom ? row.name : row.key} size="sm"/><span>{row.custom ? row.name : t(row.name)}<BudgetProgress row={row}/></span><strong data-tone={row.remaining !== null && row.remaining < 0 ? 'negative' : undefined}>{row.remaining === null ? '—' : t(row.remaining < 0 ? '{amount} over' : '{amount} left', { amount: money(Math.abs(row.remaining)) })}</strong></DrawerLink></li>)}</ul>
  </> : <EmptyState icon={<ChartPie/>} description={t('Plan this month’s spending to track it here.')}><DrawerLink href="/budget">{t('Set up a budget')}</DrawerLink></EmptyState>}
 </section>;
}

type OwnBudget = Parameters<typeof useMonthBudget>[0];
function OwnBudgetCard({ currency, ...rest }: OwnBudget) {
 return <BudgetCardView figures={useMonthBudget({ ...rest, currency })} currency={currency}/>;
}

/** The Budget card. `figures`, when the caller worked them out already (`useMonthBudget`), are shown as they are; otherwise it reads its own. */
export function BudgetCard(props: { figures: MonthBudget; currency: string } | (OwnBudget & { figures?: undefined })) {
 return props.figures ? <BudgetCardView figures={props.figures} currency={props.currency}/> : <OwnBudgetCard {...props}/>;
}
