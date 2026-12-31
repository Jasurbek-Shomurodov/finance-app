import { z } from 'zod';
import { shiftMonth } from './calendar-days';
import { cashFlowReport } from './cash-flow-report';
import { assets, liabilities, value, type Entry } from './finance';
import { netWorthBy } from './net-worth';
import { formatDate, formatMoney, formatMonthYear, formatNumber, formatSignedMoney, formatSignedPercent } from './format';
import { goalCurrentValue } from './goal-projection';
import { investmentGoalItems } from './investment-goals';
import type { InvestmentPnl, PnlTotals } from './investment-pnl';
import { isLanguage, locales } from './languages';
import { convertAmount, marketEntry, type MarketData } from './market';
import type { RecurringItem } from './recurring';
import { upcomingPayments, type PlanningData } from './planning';
import { monthOccurrences } from './recurring';
import { categoryName as recordCategory } from './transaction-categories';
import type { TransactionSplit } from './transaction-tools';

/** Characters of conversation sent to the model with one question; older turns beyond it are left out. */
export const assistantHistoryLimit = 12000;
/** The longest question a person may send. */
const questionLimit = 4000;
/** Far above what `max_tokens` lets one answer reach: an answer of ours coming back in the history never fails the request. */
const answerLimit = 40000;
type Turn = { role: 'user' | 'assistant'; content: string };
/** The newest turns that fit the limit, still starting with a question. */
export function recentTurns(list: Turn[], limit = assistantHistoryLimit) {
 let start = 0, size = list.reduce((total, turn) => total + turn.content.length, 0);
 while (size > limit && start < list.length - 1) { size -= list[start].content.length; start++; }
 while (start < list.length - 1 && list[start].role !== 'user') start++;
 return list.slice(start);
}
/** A chat turn sent to /api/assistant. History is capped so one request stays small. */
export const assistantRequestSchema = z.object({
 messages: z.array(z.discriminatedUnion('role', [z.object({ role: z.literal('user'), content: z.string().trim().min(1).max(questionLimit) }), z.object({ role: z.literal('assistant'), content: z.string().trim().min(1).max(answerLimit) })])).min(1).max(20).refine(list => list[0]?.role === 'user' && list.at(-1)?.role === 'user').transform(list => recentTurns(list)),
 currency: z.string().regex(/^[A-Z]{3}$/),
 rates: z.record(z.string().regex(/^[A-Z]{3}$/), z.number().finite().positive()).refine(value => Object.keys(value).length <= 200),
 language: z.string().max(20),
});

/** A scheduled item's status as Recurring words it. */
const statusLabels: Record<RecurringItem['status'], string> = { overdue: 'Overdue', due: 'Upcoming', paid: 'Paid', skipped: 'Skipped' };

/** The server's answer while no model key is configured; the screen then shows the assistant as unavailable. */
export const assistantUnavailable = 'The assistant is not set up yet.';

export const assistantSuggestions = ['What recurring expenses do I have?', 'How much did I spend last month, and on what?', 'Am I on track with my budget this month?', 'How are my savings goals going?'] as const;

/** A compact, factual snapshot of the user's money for the assistant: holdings, debts, recent cash flow by category,
 * this month's scheduled items and goals. Amounts and dates are written the way the app shows them ("$1,200", "30 September 2026"),
 * in the person's own language and number style, so the assistant repeats them the way they read them everywhere else;
 * every amount is in `currency`, and one without a rate to it is written as a dash and counted, never shown under its own currency.
 * `data` is what the Budget and Reports read returns (`/api/planning?scope=budget`) and `splits` the split transactions, so
 * these figures are the ones those screens show. A holding is worth what the Net worth card says: its live quote through `market` (`marketEntry`), the stored price only
 * without one. Kinds, frequencies and statuses are words the person reads in the app, so `t` translates them (the
 * server's `translate`); without it they stay English. */
/** What the investments earned since tracking began, in total and holding by holding, as Investments › Profit & loss shows it. */
export function investmentPnlLines(pnl: InvestmentPnl, currency: string, locale: string, t: (key: string) => string = key => key) {
 const signed = (amount: number) => formatSignedMoney(amount, currency, locale), money = (amount: number) => formatMoney(amount, currency, locale);
 const result = (totals: PnlTotals) => `${signed(totals.total)}${totals.returnPercent === null ? '' : ` (${formatSignedPercent(totals.returnPercent, locale)})`}`;
 const { totals } = pnl;
 return [
  `Total: ${result(totals)} on ${money(totals.invested)} invested; value today ${money(totals.value)}; unrealized ${signed(totals.unrealized)}, realized ${signed(totals.realized)}, income ${signed(totals.income)}, costs ${signed(-totals.costs)}, currency effect ${signed(totals.currencyEffect)}`,
  ...pnl.holdings.map(holding => `${holding.name} (${t(holding.kind)}): ${result(holding)}, value ${money(holding.value)}`),
  ...(pnl.missing ? [`${formatNumber(pnl.missing, locale, 0)} holdings or payments without an exchange rate are left out`] : []),
 ];
}

export function assistantContext(data: Pick<PlanningData, 'records' | 'categories' | 'goals' | 'occurrences' | 'activity' | 'investmentLinks' | 'holdingAccounts' | 'debtPayments'>, today: string, currency: string, rates: Record<string, number>, options: { language?: string; market?: MarketData | null; splits?: TransactionSplit[]; t?: (key: string) => string; /** What the investments earned; left out when the history could not be read. */ pnl?: InvestmentPnl | null } = {}) {
 const month = today.slice(0, 7), { language = 'en', market = null, splits = [], t = (key: string) => key, pnl = null } = options;
 const locale = isLanguage(language) ? locales[language] : locales.en, money = (amount: number, unit = currency) => formatMoney(amount, unit, locale), day = (date: string) => formatDate(date, locale);
 let unconverted = 0;
 const shown = (converted: number | null) => { if (converted === null) unconverted++; return converted === null ? '— (Exchange rate unavailable)' : money(converted); };
 const inCurrency = (amount: number, unit: string) => shown(convertAmount(amount, unit, currency, rates));
 // A holding at its live quote in `unit`, as Overview values it; the stored price through the request's rates without one.
 const holdingValue = (record: Entry, unit: string) => { const live = marketEntry(record, unit, market); return live ? value(live) : convertAmount(value(record), record.currency, unit, rates); };
 const categoryName = (key: string) => data.categories.find(category => category.id === key)?.name ?? t(key);
 const records = data.records as Entry[];
 const holdings = records.filter(record => assets.includes(record.kind) && value(record) > 0).map(record => `${record.name} (${t(record.kind)}): ${shown(holdingValue(record, currency))}`);
 const debts = records.filter(record => liabilities.includes(record.kind) && record.amount > 0).map(record => `${record.name} (${t(record.kind)}): ${inCurrency(record.amount, record.currency)}${record.date ? `, due ${day(record.date)}` : ''}`);
 const months = [shiftMonth(month, -2), shiftMonth(month, -1), month];
 const flows = months.map(item => {
  const report = cashFlowReport(data, splits, [item], currency, today, rates);
  const top = report.categories.expense.slice(0, 8).map(entry => `${categoryName(entry.key)} ${money(entry.amount)}`).join(', ');
  return `${formatMonthYear(item, locale)}${item === month ? ' (so far)' : ''}: income ${money(report.income)}, spending ${money(report.expenses)}${top ? ` (${top})` : ''}${report.missing ? `; ${formatNumber(report.missing, locale, 0)} amounts in currencies without a rate are left out` : ''}`;
 });
 const recurring = monthOccurrences(records, data.occurrences, month, today).map(item => `${day(item.date)} ${item.record.name} (${recordCategory(item.record, data.categories, t)}, ${t(item.record.frequency)}): ${inCurrency(item.amount, item.record.currency)}, ${t(statusLabels[item.status])}`);
 const reminders = upcomingPayments(records, data.occurrences, today, undefined, data.debtPayments).filter(item => item.type !== 'scheduled').map(item => `${day(item.date)} ${item.record.name} (${t(item.record.kind)}): ${inCurrency(item.amount, item.record.currency)}${item.overdue ? `, ${t('Overdue')}` : ''}`);
 // Net worth in a goal's currency, for a net-worth goal; null when a holding or debt has no rate into it.
 const netWorthIn = (unit: string) => netWorthBy(records, record => holdingValue(record, unit))?.netWorth ?? null;
 // The net worth Overview and Investments show (lib/net-worth.ts), with its parts, so the assistant quotes the same figures.
 const worth = netWorthBy(records, record => holdingValue(record, currency));
 const wealth = worth ? [`Total assets ${money(worth.totalAssets)}: holdings ${money(worth.holdings)}, cash accounts ${money(worth.cash)}, money owed to you ${money(worth.receivable)}`, `Outstanding debt ${money(worth.totalDebt)}`, `Net worth ${money(worth.netWorth)} (total assets minus outstanding debt)`] : ['— (Exchange rate unavailable)'];
 // A goal reads by its kind, as the Goals card does: an investment goal counts units of its symbol, a net-worth goal its current net worth, a savings goal its money.
 const goals = data.goals.filter(goal => !goal.archived).map(goal => {
  const unit = goal.currency ?? currency, monthly = goal.funding_monthly ?? goal.monthly_contribution, when = goal.target_date ? ` by ${day(goal.target_date)}` : '';
  if (goal.kind === 'investment') { const units = (amount: number, symbol: string) => `${formatNumber(amount, locale)} ${symbol}`; return `${goal.name}: ${investmentGoalItems(goal, { records, holdingAccounts: data.holdingAccounts }).map(({ target, progress }) => `${progress ? units(progress.current, target.asset_symbol) : '—'} of ${units(Number(target.target), target.asset_symbol)}`).join(', ') || '—'}${when}`; }
  const current = goalCurrentValue(goal, netWorthIn(unit));
  return `${goal.name}: ${current === null ? '— (Exchange rate unavailable)' : inCurrency(current, unit)} of ${inCurrency(Number(goal.target), unit)}${when}${monthly ? `, saving ${inCurrency(Number(monthly), unit)} a month` : ''}`;
 });
 const section = (title: string, lines: string[]) => `## ${title}\n${lines.length ? lines.map(line => `- ${line}`).join('\n') : '- none'}`;
 const header = `Today is ${day(today)}. Display currency: ${currency}.${unconverted ? ` ${formatNumber(unconverted, locale, 0)} amounts in currencies without a rate are written as — and left out of any total.` : ''}`;
 return [header, section(`Net worth (${currency})`, wealth), section('Holdings', holdings), ...(pnl?.holdings.length ? [section(`Investment profit and loss since tracking began (${currency})`, investmentPnlLines(pnl, currency, locale, t))] : []), section('Debts', debts), section(`Cash flow by month (${currency})`, flows), section(`Scheduled income and bills in ${formatMonthYear(month, locale)}`, recurring), section('Debt and deposit reminders', reminders), section('Savings goals', goals)].join('\n\n');
}

/** The assistant's standing instructions. Kept free of per-user data so it caches. The screens it names are the
 * drawer's own words (components/workspace/navigation.ts); tests/assistant.mjs checks each one still exists. */
export const assistantInstructions = `You are the assistant inside a personal finance app. You answer questions about the user's own money using only the snapshot provided in the conversation, which the app builds from their records.
Answer in the language the user writes in. Be brief and concrete: lead with the answer, then the figures that support it. Use short lists for several items. Write amounts and dates exactly as the snapshot writes them: it uses the user's own number style and month names, with whole amounts. When you compute a new amount, write it the same way, with the same grouping, decimal mark and currency placement. Write every date as day, month name and year, never as numbers joined by dashes, dots or slashes.
If the snapshot does not contain what is needed, say so plainly and suggest where in the app to look or what to record (Transactions, Cash flow, Reports, Budget, Recurring, Goals, Investments, Loans & debts).
You explain the user's own figures; you do not give personalised investment, tax or legal advice. When asked for that, explain the general considerations and suggest a qualified professional.`;
