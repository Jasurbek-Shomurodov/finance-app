"use client";
import { useMemo, type CSSProperties } from 'react';
import { Sparkles, TrendingDown, TrendingUp } from 'lucide-react';
import { useLanguage } from '@/components/language-provider';
import { DrawerLink } from '@/components/presentation-foundation/drawer-link';
import { InfoHint } from '@/components/presentation-foundation/info-hint';
import { RollingText } from '@/components/presentation-foundation/rolling-text';
import { StatTile, StatTiles } from '@/components/presentation-foundation/stat-tile';
import { Button } from '@/components/ui/button';
import { signTone } from '@/components/presentation-foundation/tone';
import type { useMonthBudget } from '@/components/dashboard-cards';
import { savedComparison, spentComparison, type SpendingPaceState } from '@/components/spending-pace-card';
import type { ExpectedPayout } from '@/lib/investment-insights';
import { monthEnd } from '@/lib/calendar-days';
import { cashForecast, type CashForecast } from '@/lib/cash-forecast';
import { incomeStillExpected } from '@/lib/cash-flow-outlook';
import type { ExpectedBudget } from '@/lib/expected-spending';
import { planSplit, safeAmount, safeToSpend, type PlanSplit, type SafeToSpend } from '@/lib/dashboard-glance';
import { depositToday } from '@/lib/deposit-interest';
import type { EarningSource } from '@/lib/earning-sources';
import { formatMoney, formatSignedMoney, formatSignedPercent } from '@/lib/format';
import { convertAmount, marketRates, type MarketData } from '@/lib/market';
import type { MonthComparison } from '@/lib/month-comparison';
import { monthlyIncomeCards } from '@/lib/monthly-income-cards';
import { planFundingLink, unassignedSurplus } from '@/lib/goal-funding';
import { dueCounts } from '@/lib/overview';
import { transactionsHref } from '@/lib/transaction-list';
import { upcomingPayments, type DueItem, type PlanningData } from '@/lib/planning';

type Budget = ReturnType<typeof useMonthBudget>;
type Input = {
 /** Null until the planning read is in. */
 data: PlanningData | null;
 /** The budget lines the cash forecast spends, as the Forecast view does; undefined while they load. */
 forecastBudget?: ExpectedBudget;
 /** Payouts expected from holdings, which the projection counts as the Forecast view does. */
 payouts?: readonly ExpectedPayout[];
 forecastLoading?: boolean;
 /** The saved Budget or this month's spending could not be read: the projection would count it wrongly. */
 forecastError?: boolean;
 /** The estimated monthly surplus; it counts only once `surplusReady`, as that figure does. */
 surplus?: number;
 surplusReady?: boolean;
 /** This month's budget and spending, read once by the screen: Safe to spend is worked out from them. */
 budget?: Budget;
 spending?: SpendingPaceState;
 /** The income sources whose estimates say what the month still expects, as Cash flow counts them. */
 sources?: EarningSource[];
 currency: string;
 market: MarketData | null;
};
type Figures = { forecast: CashForecast | null; /** The monthly surplus no goal has been given yet (`unassignedSurplus`). */ unassigned?: number | null;
 /** What may still be spent this month (`safeToSpend`); null until its reads are in, or when one failed. */ safe?: SafeToSpend | null;
 /** Payments to make whose date has passed, earliest first: What to improve names the first. */ overdue?: DueItem[] };
export type HeadlineFigures = Figures;
type Props = {
 netWorth: number;
 /** Show net worth as a tile too: only when the Net worth over time card, which leads with it, is hidden. */
 netWorthTile?: boolean;
 budget: Budget;
 /** This month's income and spending against last month's, shared with the Spending pace card; undefined while the records load. */
 spending?: SpendingPaceState;
 /** What may be spent, what is overdue and the cash ahead (`useHeadlineFigures`). */
 figures: Figures;
 currency: string;
};

type SafeRead = { data: PlanningData; owed: DueItem[]; budget: Budget; spending: SpendingPaceState; sources?: EarningSource[]; today: string; currency: string; rates: ReturnType<typeof marketRates> };
/** Safe to spend from the reads the dashboard already holds. Null while one is loading or failed: no figure rather
 * than one that leaves something out. Without saved budget amounts the bills alone are no budget, so the month's
 * expected income stands in (`safeToSpend`). */
function monthSafe({ data, owed, budget, spending, sources = [], today, currency, rates }: SafeRead) {
 if (budget.loading || budget.error || spending.loading || (!budget.budgeted && spending.error)) return null;
 const month = today.slice(0, 7), convert = (amount: number, from: string) => convertAmount(amount, from, currency, rates);
 const known = !spending.error && !spending.month.missing;
 return safeToSpend({
  month, due: owed, convert,
  budget: { plan: budget.budgeted ? budget.plan : 0, spent: budget.spent, covered: budget.covered, unknown: !!budget.missing },
  income: { received: known ? spending.month.received : null, spent: known ? spending.month.spent : null, expected: incomeStillExpected(monthlyIncomeCards(data.records, month, sources, today, rates), convert) },
 });
}

/** What may still be spent, what is overdue and the projected cash, worked out once: the screen places the
 * headline in two spots and shows one, by the room it has. The projection waits for the saved Budget, since it spends
 * what is left of it. */
export function useHeadlineFigures({ data, forecastBudget, payouts, forecastLoading = false, forecastError = false, surplus, surplusReady = false, budget, spending, sources, currency, market }: Input): Figures {
 const rates = marketRates(market), today = depositToday();
 const forecast = useMemo(() => !data || forecastLoading || forecastError ? null : cashForecast({ records: data.records, occurrences: data.occurrences, debtPayments: data.debtPayments, budget: forecastBudget, payouts, today, days: 90, currency, rates }), [data, forecastBudget, payouts, forecastLoading, forecastError, today, currency, rates]);
 const unassigned = useMemo(() => data ? unassignedSurplus(data.goals, surplusReady && surplus !== undefined ? surplus : null, currency, today, rates) : null, [data, surplus, surplusReady, currency, today, rates]);
 // Every open due date through the end of the month, overdue ones included: what Safe to spend may still owe.
 const owed = data ? upcomingPayments(data.records, data.occurrences, today, monthEnd(today.slice(0, 7)), data.debtPayments) : null;
 const safe = data && owed && budget && spending ? monthSafe({ data, owed, budget, spending, sources, today, currency, rates }) : null;
 const overdue = owed ? dueCounts(owed).payments.filter(item => item.overdue) : [];
 return { forecast, unassigned, safe, overdue };
}

type MonthFigure = { side: 'spent' | 'saved'; label: string; href: string; hint?: string; /** Null while it is unknown. */ value: number | null; comparison: MonthComparison | null };

/** The change against last month by the same day: its percentage, or the amount when there is no percentage to give.
 * Green is good news only; the rest keeps the ink colour, since red is for overspent and owed amounts. */
function MonthChange({ comparison, better, currency }: { comparison: MonthComparison; better: 'up' | 'down'; currency: string }) {
 const { locale } = useLanguage();
 const { change, percent } = comparison;
 const still = Math.round(change) === 0, up = change > 0, Trend = up ? TrendingUp : TrendingDown;
 return <span className={!still && up === (better === 'up') ? 'overview-delta positive' : 'overview-delta'}>{!still && <Trend size={14} aria-hidden="true"/>}{percent === null ? formatSignedMoney(change, currency, locale) : formatSignedPercent(percent, locale)}</span>;
}

/** One figure as two bars: this month over last month by this day, on the scale the whole graph shares. The row opens
 * the page behind it. An amount below zero is drawn in red by its size, and its sign is written. */
function MonthRow({ figure, peak, currency }: { figure: MonthFigure; peak: number; currency: string }) {
 const { t, locale } = useLanguage();
 const { side, label, href, hint, value, comparison } = figure;
 const bar = (amount: number, before = false) => <span className="month-compare-bar" data-before={before || undefined} data-short={amount < 0 || undefined}>
  <i aria-hidden="true" style={{ '--share': peak > 0 ? Math.abs(amount) / peak : 0 } as CSSProperties}/>
  {before && <span className="sr-only">{t('Last month by this day')}</span>}
  {before ? <span>{formatMoney(amount, currency, locale)}</span> : <strong><RollingText text={formatMoney(amount, currency, locale)}/></strong>}
 </span>;
 return <div className="month-compare-row" data-side={side}>
  <div className="month-compare-name"><h3><DrawerLink href={href} className="stat-tile-cover">{label}</DrawerLink>{hint && <InfoHint>{hint}</InfoHint>}</h3>{comparison && <MonthChange comparison={comparison} better={side === 'saved' ? 'up' : 'down'} currency={currency}/>}</div>
  <div className="month-compare-bars">{value === null ? <strong>—</strong> : bar(value)}{comparison && bar(comparison.byThisDay, true)}</div>
 </div>;
}

type Translate = ReturnType<typeof useLanguage>['t'];
/** The whole of the plan's bar, as written at its end: everything used once that is over the plan, else the plan itself
 * (with no budget, the income expected). Without a plan there is no bar, and the figure itself stands there. */
function planTotal(safe: SafeToSpend | null | undefined, t: Translate, money: (amount: number) => string) {
 const amount = safeAmount(safe), split = planSplit(safe);
 if (!split) return amount === null ? '—' : money(Math.abs(amount));
 return t(split.over ? '{amount} total' : safe!.basis === 'budget' ? '{amount} planned' : 'of {amount} expected', { amount: money(split.over ? split.total : safe!.limit!) });
}

/** The two parts of the plan's bar by name, each with a swatch of its colour, then what is still due, which the bar counts. */
function PlanKey({ safe, split, currency }: { safe: SafeToSpend; split: PlanSplit; currency: string }) {
 const { t, locale } = useLanguage();
 const money = (amount: number) => formatMoney(amount, currency, locale), due = safe.due ?? 0;
 const first = !split.over ? t('{amount} spent', { amount: money(safe.spent ?? 0) }) : t(safe.basis === 'budget' ? '{amount} planned' : 'of {amount} expected', { amount: money(safe.limit!) });
 return <p className="month-compare-plan">
  <span><i aria-hidden="true"/>{first}</span>
  <span className={split.over ? 'negative' : 'positive'}><i aria-hidden="true"/>{t(split.over ? '{amount} over' : '{amount} left', { amount: money(split.rest) })}</span>
  {Math.round(due) > 0 && <span>{t('{amount} still due this month', { amount: money(due) })}</span>}
 </p>;
}

/** Safe to spend, the graph's last row: what can still be spent this month without breaking the plan (`safeToSpend`), or
 * how far over it is, said by the words as well as the colour. Its bar is on the graph's scale and split where the plan
 * is (`planSplit`): its whole is written at its end, as on the bars above, and its two parts under it. The row opens
 * Budget; the ⓘ says in one sentence what the figure counts. An amount no rate converts leaves it unknown (—). */
function SafeRow({ safe, peak, currency }: { safe?: SafeToSpend | null; peak: number; currency: string }) {
 const { t, locale } = useLanguage();
 const amount = safeAmount(safe), over = amount !== null && amount < 0, split = planSplit(safe);
 const total = planTotal(safe, t, value => formatMoney(value, currency, locale));
 const hint = safe?.basis === 'income'
  ? t('With no budget set: the income expected this month, minus what you have spent and everything still due this month.')
  : t('This month’s budget, minus what you have spent and the payments still due this month that no budget category covers.');
 return <div className="month-compare-row" data-side="safe">
  <div className="month-compare-name"><h3><DrawerLink href="/budget" className="stat-tile-cover">{t(!over ? 'Safe to spend' : split ? 'Over plan' : 'Over by')}</DrawerLink><InfoHint>{hint}</InfoHint></h3></div>
  <div className="month-compare-bars">
   <span className="month-compare-bar">
    {split && <i aria-hidden="true" data-split={over ? 'over' : 'left'} style={{ '--share': split.total / peak } as CSSProperties}>{split.rest > 0 && <b style={{ width: `${split.rest / split.total * 100}%` }}/>}</i>}
    <strong className={split || amount === null ? undefined : signTone(amount)}>{/* Words stay whole: rolled one character at a time, Hindi and Bengali vowel signs would come off their letters. */}
     {split ? total : <RollingText text={total}/>}</strong>
   </span>
   {safe && amount === null && <p className="month-compare-plan">{t('Exchange rate unavailable.')}</p>}
   {split && <PlanKey safe={safe!} split={split} currency={currency}/>}
  </div>
 </div>;
}

/** The month's spending as the graph reads it: the pace's figure, and the Budget card's until the pace is known. */
function monthSpent(budget: Budget, spending?: SpendingPaceState) {
 return spending?.pace ? { loading: spending.loading, value: spending.pace.spent, failed: !!spending.error, missing: !!spending.pace.missing } : { loading: budget.loading, value: budget.spent, failed: !!budget.error, missing: !!budget.missing };
}

/** One scale for every bar, the plan's included, so what was spent can be held against what was planned; and the longest
 * amount as written: the bars leave it that much room, so an amount in the millions never leaves the card. The plan's
 * total (`label`) carries a word, whose letters are narrower; past five more it goes under the bar instead. */
function graphScale(figures: MonthFigure[], safe: SafeToSpend | null | undefined, written: (amount: number) => string, label: string) {
 const amounts = figures.flatMap(({ value, comparison }) => [value ?? 0, comparison?.byThisDay ?? 0]);
 const total = planSplit(safe)?.total ?? 0, figure = written(total || (safeAmount(safe) ?? 0)).length;
 return { peak: Math.max(...amounts.map(Math.abs), total), letters: Math.max(...amounts.map(amount => written(amount).length), figure, Math.min(Math.ceil(label.length * .8), figure + 5)) };
}

/** What was spent and saved this month beside last month by the same day, as one graph. Spent is the Monthly review's
 * figure (`monthlyReview.spent`, every category), the same one the Spending pace card draws; the Budget card's `spent`
 * (excluded categories dropped) only stands in until the pace is known. Saved is income received minus spending
 * (`monthlyReview.saved`). What is safe to spend, or how far over the plan the month is, closes the card. A read that
 * failed, or an amount no rate converts, leaves a figure unknown (—), never partial, with the note beside what it is about. */
function MonthCompare({ budget, spending, safe, currency }: { budget: Budget; spending?: SpendingPaceState; safe?: SafeToSpend | null; currency: string }) {
 const { t, locale } = useLanguage();
 const spent = monthSpent(budget, spending);
 const read = !!spending && !spending.loading && !spending.error;
 const spentKnown = !spent.loading && !spent.failed && !spent.missing, savedKnown = read && !spending.month.missing;
 const figures: MonthFigure[] = [
  { side: 'spent', label: t('Spent this month'), href: transactionsHref({ direction: 'expense', period: 'this_month' }), value: spentKnown ? spent.value : null, comparison: spentKnown && spending ? spentComparison(spending) : null },
  { side: 'saved', label: t('Saved this month'), href: '/income-expenses', hint: t('Income received this month, minus what you have spent. The change compares it with last month up to the same day.'), value: savedKnown ? spending.month.saved : null, comparison: savedKnown ? savedComparison(spending) : null },
 ];
 const money = (amount: number) => formatMoney(amount, currency, locale);
 const { peak, letters } = graphScale(figures, safe, money, planTotal(safe, t, money));
 const missing = (!spent.loading && !spent.failed && spent.missing) || (read && spending.month.missing > 0);
 return <article className="stat-tile month-compare" style={{ '--letters': letters } as CSSProperties}>
  {figures.map(figure => <MonthRow key={figure.side} figure={figure} peak={peak} currency={currency}/>)}
  {missing && <p>{t('Exchange rate unavailable.')}</p>}
  {figures.some(figure => figure.comparison) && <p className="month-compare-key" aria-hidden="true"><i/>{t('Last month by this day')}</p>}
  <SafeRow safe={safe} peak={peak} currency={currency}/>
 </article>;
}

/** A nudge under the figures while part of the monthly surplus has no goal: the amount, and the way to Plan funding on
 * Goals. It shows nothing when everything is assigned or the surplus is unknown. */
function SurplusNudge({ unassigned, currency }: { unassigned?: number | null; currency: string }) {
 const { t, locale } = useLanguage();
 if (unassigned == null || Math.round(unassigned) < 1) return null;
 return <article className="stat-tile surplus-nudge">
  <span className="surplus-nudge-mark" aria-hidden="true"><Sparkles size={18}/></span>
  <div><h3>{t('Unassigned monthly surplus')}</h3><strong>{formatMoney(unassigned, currency, locale)}</strong></div>
  <Button asChild variant="outline" size="sm"><DrawerLink href={planFundingLink}>{t('Plan funding')}</DrawerLink></Button>
 </article>;
}

/** The dashboard's key figures, beside the Net worth over time card, in one card: what was spent and
 * saved this month against last month as a graph, then what is safe to spend, each a link to the page behind it. The budget figures are
 * the Budget card's own (useMonthBudget), worked out once. */
export function DashboardHeadline({ netWorth, netWorthTile = false, budget, spending, figures, currency }: Props) {
 const { t, locale } = useLanguage();
 return <StatTiles columns={2} label={t('Overview')}>
  {netWorthTile && <StatTile label={t('Net worth')} value={formatMoney(netWorth, currency, locale)} href="/assets"/>}
  <MonthCompare budget={budget} spending={spending} safe={figures.safe} currency={currency}/>
  <SurplusNudge unassigned={figures.unassigned} currency={currency}/>
 </StatTiles>;
}
