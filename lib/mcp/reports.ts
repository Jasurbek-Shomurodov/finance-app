// The answers of the connected-app tools (lib/mcp/tools.ts). Each is worked out by the function its screen uses.
// They are data for a program: amounts are numbers beside a currency code and dates are ISO; the server's instructions
// tell the app how to write them for a person.
import { backupBudgetAmounts, reportBudget } from '../financial-report-plan';
import { budgetCategories, budgetReadRange, flexBucketCategory, monthsBetween, type BudgetCategorySetting } from '../budget';
import { monthEnd, shiftMonth } from '../calendar-days';
import { cashFlowReport, otherShareKey, topShares, type Share } from '../cash-flow-report';
import { openOnly } from '../closed-records';
import { assets, expenses, income, liabilities, value, valuedKinds, unitPricedKinds, type Entry } from '../finance';
import type { ReportRow } from '../report-figures';
import { goalCurrency, goalCurrentValue } from '../goal-projection';
import { investmentGoalItems } from '../investment-goals';
import { marketEntry } from '../market';
import { netWorthIn, netWorthPart } from '../net-worth';
import { upcomingPayments, type Category } from '../planning';
import { carriedOverdue, monthOccurrences, recurringNet, recurringSummary, type RecurringItem } from '../recurring';
import { removedCategories } from '../removed-categories';
import { categoryName } from '../transaction-categories';
import { earliestTransactionDay, emptyTransactionFilter, summarizeTransactions, transactionsIn } from '../transaction-list';
import type { WorkspacePreference } from '../workspace-preferences';
import { depositToday } from '../deposit-interest';
import { converter, namer, ownRows, readSplits, readWorkspace, ToolInputError, whole, type Workspace } from './data';

const thisMonth = () => depositToday().slice(0, 7);
const same = (key: string) => key;
/** Net worth in `currency`; figures are null when a record has no rate, as a total is never quietly smaller. */
function wealth(records: readonly Entry[], currency: string, market: Workspace['market']) {
 const { worth, complete, excludedCurrencies } = netWorthIn(records, currency, market), known = (amount: number) => complete ? whole(amount) : null;
 return { net_worth: known(worth.netWorth), total_assets: known(worth.totalAssets), holdings: known(worth.holdings), cash_accounts: known(worth.cash), money_owed_to_you: known(worth.receivable), total_debt: known(worth.totalDebt), ...(complete ? {} : { currencies_without_a_rate: excludedCurrencies }) };
}

/** Income and spending; unknown, never too low, when a transaction in them has no rate. */
const flowTotals = ({ income: received, expenses: spent, missing }: { income: number; expenses: number; missing: number }) => ({ income: missing ? null : whole(received), spending: missing ? null : whole(spent), savings: missing ? null : whole(received - spent), transactions_without_a_rate: missing });

export async function overview({ currency }: { currency?: string }) {
 const month = thisMonth(), [space, splits] = await Promise.all([readWorkspace(month, month, currency, { prices: true }), readSplits()]);
 // Closed accounts and holdings are not current money.
 const records = openOnly(space.records), unitTotal = (unit: string) => { const { worth, complete } = netWorthIn(records, unit, space.market); return complete ? worth.netWorth : null; };
 const flow = cashFlowReport(space.data, splits, [month], space.currency, space.today, space.rates);
 return {
  today: space.today, currency: space.currency, ...wealth(records, space.currency, space.market),
  this_month_so_far: { month, ...flowTotals(flow) },
  goals: space.data.goals.filter(goal => !goal.archived).map(goal => {
   const unit = goalCurrency(goal, { records: space.records, holdingAccounts: space.data.holdingAccounts }, space.currency), common = { name: goal.name, kind: goal.kind ?? 'savings', target_date: goal.target_date };
   if (goal.kind === 'investment') return { ...common, holdings: investmentGoalItems(goal, { records, holdingAccounts: space.data.holdingAccounts }).map(({ target, progress }) => ({ symbol: target.asset_symbol, units_now: progress?.current ?? null, units_target: Number(target.target) })) };
   return { ...common, currency: unit, saved: whole(goalCurrentValue(goal, goal.kind === 'net_worth' ? unitTotal(unit) : null)), target: whole(Number(goal.target)), monthly_saving: whole(goal.funding_monthly ?? goal.monthly_contribution ?? null) };
  }),
 };
}

/** A figure entered by hand, left out when there is none. */
const entered = (amount: number | null | undefined) => Number(amount) ? Number(amount) : undefined;
export async function accounts({ currency }: { currency?: string }) {
 const month = thisMonth(), space = await readWorkspace(month, month, currency, { prices: true }), records = openOnly(space.records);
 const groups = new Map((space.data.holdingAccounts ?? []).map(account => [account.id, account.name]));
 const worth = (record: Entry) => { const live = marketEntry(record, space.currency, space.market); return live ? whole(value(live)) : null; };
 const row = (record: Entry) => ({ name: record.name, kind: record.kind, value: worth(record), entered_currency: record.currency });
 return {
  today: space.today, currency: space.currency, ...wealth(records, space.currency, space.market),
  assets: records.filter(record => assets.includes(record.kind)).map(record => ({
   ...row(record), counted_as: netWorthPart(record), balance: unitPricedKinds.includes(record.kind) ? undefined : Number(record.amount),
   units: unitPricedKinds.includes(record.kind) ? Number(record.quantity) : undefined, average_cost_per_unit: unitPricedKinds.includes(record.kind) ? entered(record.cost) : undefined,
   ownership_percentage: valuedKinds.includes(record.kind) && Number(record.ownership_percentage) !== 100 ? Number(record.ownership_percentage) : undefined,
   annual_rate_percent: entered(record.rate), investment_account: record.holding_account_id ? groups.get(record.holding_account_id) : undefined,
  })),
  debts: records.filter(record => liabilities.includes(record.kind)).map(record => ({ ...row(record), balance: Number(record.amount), annual_rate_percent: entered(record.rate), monthly_payment: entered(record.estimated_monthly_payment), due_date: record.date || undefined })),
 };
}

export type TransactionQuery = { from?: string; to?: string; search?: string; category?: string; direction?: 'income' | 'expense'; currency?: string; limit?: number; offset?: number };
/** The keys of the categories an app named, in any letter case. Income and spending may each have one of that name. */
function categoryKeys(data: Workspace['data'], name: string, direction: TransactionQuery['direction'], records: readonly Entry[]) {
 const wanted = name.trim().toLowerCase(), builtIn = [...direction === 'expense' ? [] : income, ...direction === 'income' ? [] : expenses];
 const keys = new Set([...data.categories.filter(category => category.name.toLowerCase() === wanted && (!direction || category.direction === direction)).map(category => category.id), ...[...builtIn, ...records.map(record => record.kind)].filter(kind => kind.toLowerCase() === wanted)]);
 if (!keys.size) throw new ToolInputError(`No ${direction ?? ''} category is called "${name}" here. The categories are: ${[...builtIn, ...data.categories.filter(category => !direction || category.direction === direction).map(category => category.name)].join(', ')}.`.replace('  ', ' '));
 return keys;
}
export async function transactions({ from, to, search = '', category, direction, currency, limit = 50, offset = 0 }: TransactionQuery) {
 const today = depositToday(), last = to && to < today ? to : today, first = from ?? shiftMonth(last.slice(0, 7), -2) + '-01';
 if (first > last) throw new ToolInputError('The first day is after the last one, or in the future.');
 if (first < earliestTransactionDay(last)) throw new ToolInputError(`One request covers at most 24 months. Start on ${earliestTransactionDay(last)} or later, or ask for an earlier last day.`);
 const [space, splits] = await Promise.all([readWorkspace(last.slice(0, 7), first.slice(0, 7), currency), readSplits()]);
 const keys = category ? categoryKeys(space.data, category, direction, space.records) : null;
 const label = (record: Entry) => categoryName(record, space.data.categories, same), name = namer(space.data);
 const found = transactionsIn(space.records, { from: first, to: last }, today, { ...emptyTransactionFilter, query: search, direction: direction ?? 'all' }, label).filter(record => !keys || keys.has(record.custom_category_id ?? record.kind));
 const total = summarizeTransactions(found, converter(space)), accountNames = new Map(space.records.map(record => [record.id, record.name]));
 const parts = (id: string) => { const own = splits.filter(split => split.record_id === id); return own.length ? own.map(split => ({ category: name(split.category_id), amount: Number(split.amount) })) : undefined; };
 return {
  from: first, to: last, currency: space.currency, matching: total.count, income: total.missing ? null : whole(total.received), spending: total.missing ? null : whole(total.spent), transactions_without_a_rate: total.missing,
  returned: Math.max(0, Math.min(limit, found.length - offset)), next_offset: offset + limit < found.length ? offset + limit : null,
  // Each as it was entered, in its own currency.
  transactions: found.slice(offset, offset + limit).map(record => ({ date: record.date, name: record.name || label(record), direction: income.includes(record.kind) ? 'income' : 'expense', amount: Number(record.amount), currency: record.currency, category: label(record), split_into: parts(record.id), account: record.account_id ? accountNames.get(record.account_id) : undefined, notes: record.notes || undefined })),
 };
}

export async function cashFlow({ from, to, currency }: { from?: string; to?: string; currency?: string }) {
 const month = to && to < thisMonth() ? to : thisMonth(), first = from ?? shiftMonth(month, -5);
 if (first > month) throw new ToolInputError('The first month is after the last one, or in the future.');
 if (first < shiftMonth(month, -23)) throw new ToolInputError('One request covers at most 24 months.');
 const [space, splits] = await Promise.all([readWorkspace(month, first, currency), readSplits()]);
 const report = cashFlowReport(space.data, splits, monthsBetween(first, month), space.currency, space.today, space.rates), name = namer(space.data);
 const shares = (items: readonly Share[], label: (key: string) => string) => topShares(items, 20).map(item => ({ name: item.key === otherShareKey ? 'Everything else' : label(item.key), amount: whole(item.amount) }));
 return {
  from: first, to: month, last_month_is_partial: space.today < monthEnd(month), currency: space.currency, ...flowTotals(report),
  savings_rate_percent: report.missing || report.savingsRate === null ? null : Math.round(report.savingsRate * 10) / 10,
  // The categories and payees below leave those transactions out.
  ...(report.missing ? { categories_and_payees_are_partial: true } : {}),
  months: report.series.map(item => ({ month: item.month, ...flowTotals(item) })),
  income_by_category: shares(report.categories.income, name), spending_by_category: shares(report.categories.expense, name), spending_by_payee: shares(report.merchants.expense, same),
 };
}

export async function budget({ month = thisMonth(), currency }: { month?: string; currency?: string }) {
 if (month > shiftMonth(thisMonth(), 12)) throw new ToolInputError('Ask for a month within the next year.');
 const names = ['budget_settings', 'budget_categories', 'budget_amounts', 'workspace_preferences', 'transaction_categories'] as const;
 const order: Record<string, string> = { budget_settings: 'user_id.asc', budget_categories: 'category_key.asc', budget_amounts: 'category_key.asc,month.asc', workspace_preferences: 'key.asc' };
 const rows = await Promise.all(names.map(table => ownRows<ReportRow>(table, { order: order[table] ?? 'id.asc' })));
 const tables: Record<string, ReportRow[]> = Object.fromEntries(names.map((table, index) => [table, rows[index]]));
 // As the Budget read hands them on: a rollover starts in a month, not on a day.
 tables.budget_categories = tables.budget_categories.map(row => ({ ...row, rollover_start: row.rollover_start ? String(row.rollover_start).slice(0, 7) : null }));
 const settings = tables.budget_categories as unknown as BudgetCategorySetting[], added = tables.transaction_categories as unknown as Category[];
 const range = budgetReadRange(month, 'month', [...budgetCategories(added, settings, removedCategories(tables.workspace_preferences as unknown as WorkspacePreference[])), flexBucketCategory(settings)]);
 const [space, splits] = await Promise.all([readWorkspace(month, range.from, currency), readSplits()]);
 const { rows: lines, flexible } = reportBudget({ tables, month, today: space.today, reporting: space.currency, market: space.market, records: space.records, byId: new Map(space.records.map(record => [record.id, record])), ledger: { records: space.records, activity: space.data.activity, links: space.data.investmentLinks ?? [], splits } });
 const name = namer({ categories: added }), line = (row: typeof lines[number]) => ({ category: name(row.key), planned: whole(row.planned), from_recurring: whole(row.scheduled), actual: whole(row.actual), remaining: whole(row.remaining), ...(flexible && row.flexible ? { shares_the_flexible_budget: true } : {}) });
 return {
  month, today: space.today, currency: space.currency, saved_budgets: backupBudgetAmounts(tables.budget_amounts).length > 0,
  spending: lines.filter(row => row.direction === 'expense').map(line), income: lines.filter(row => row.direction === 'income').map(line),
  ...(flexible ? { flexible_budget: { planned: whole(flexible.planned), actual: whole(flexible.actual), remaining: whole(flexible.remaining) } } : {}),
 };
}

export async function recurring({ month = thisMonth(), currency }: { month?: string; currency?: string }) {
 if (month > shiftMonth(thisMonth(), 12)) throw new ToolInputError('Ask for a month within the next year.');
 const space = await readWorkspace(month, month, currency), records = openOnly(space.records), { occurrences, debtPayments, categories } = space.data;
 const items = monthOccurrences(records, occurrences, month, space.today, debtPayments), summary = recurringSummary(items, converter(space)), net = recurringNet(summary);
 const side = (key: 'income' | 'expense') => summary[key].missing ? { settled: null, still_to_come: null } : { settled: whole(summary[key].done), still_to_come: whole(summary[key].remaining) };
 // A paid one as it was recorded; one still to come as it is scheduled, in its own currency.
 const item = (row: RecurringItem) => ({ date: row.date, name: row.record.name, category: row.installment ? row.record.kind : categoryName(row.record, categories, same), direction: row.direction, status: row.status === 'due' ? 'upcoming' : row.status, amount: row.entered?.amount ?? (row.status === 'paid' && row.recorded !== undefined ? row.recorded : row.amount), currency: row.entered?.currency ?? row.record.currency, frequency: row.installment ? 'Monthly' : row.record.frequency, paid_on: row.paidOn });
 const current = month === space.today.slice(0, 7);
 return {
  month, today: space.today, currency: space.currency, income: side('income'), bills: side('expense'), income_minus_bills: whole(net?.planned), items: items.map(item),
  ...(current ? { overdue_from_earlier_months: carriedOverdue(records, occurrences, month, space.today, debtPayments).map(item), debt_and_deposit_dates: upcomingPayments(records, occurrences, space.today, undefined, debtPayments).filter(row => row.type === 'repayment' || row.type === 'maturity').map(row => ({ date: row.date, name: row.record.name, kind: row.record.kind, type: row.type, amount: row.amount, currency: row.record.currency, overdue: row.overdue })) } : {}),
 };
}
