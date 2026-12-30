"use client";
import { Bar, CartesianGrid, Cell, ComposedChart, Line, ReferenceArea, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useLanguage } from '@/components/language-provider';
import { chartAxis, chartColors, chartGrid, chartHeight, chartMargin, chartTooltip, chartValueAxis, groupedBar, intervalLabel, moneyTick, netLine, pickSlot, pickedBand, plannedGroupedBar, referenceLine, unpickedBar } from '@/components/presentation-foundation/chart';
import { DrawerLink } from '@/components/presentation-foundation/drawer-link';
import { PanelTitle } from '@/components/presentation-foundation/panel-title';
import { signTone } from '@/components/presentation-foundation/tone';
import { allPeriodsLink } from '@/lib/add-links';
import { barsSinceFirstRecord, trendTotals, type TrendBar } from '@/lib/cash-flow-report';
import { depositToday } from '@/lib/deposit-interest';
import { formatMoney, formatSignedMoney } from '@/lib/format';

/** What the running month still expects on top of what is recorded, in the display currency. */
export type Expected = { income: number; spending: number };

type TickProps = { x?: number; y?: number; width?: number; visibleTicksCount?: number; payload?: { value?: unknown } };
/** A month's name under its bars, pressed as the bars are: the whole slot under the plot is the button (so a press never
 * selects the text), named in full for a screen reader, and Enter or Space presses it. The month shown reads in ink.
 * Its focus and its key stay its own: the chart's keyboard layer would open the first month's tooltip on them. */
function MonthTick({ x = 0, y = 0, width = 0, visibleTicksCount = 1, payload, month, label, onMonth }: TickProps & { month: string; label: (long: boolean) => (value: unknown) => string; onMonth?: (month: string) => void }) {
 const period = String(payload?.value ?? ''), picked = period === month, slot = width / Math.max(visibleTicksCount, 1);
 const text = <text className="cash-flow-month-name" x={x} y={y} dy="0.71em" textAnchor="middle" data-picked={picked ? '' : undefined}>{label(false)(period)}</text>;
 if (!onMonth) return text;
 const press = () => { if (!picked) onMonth(period); };
 return <g className="cash-flow-month" role="button" tabIndex={0} aria-label={label(true)(period)} aria-pressed={picked} onClick={press} onFocus={event => event.stopPropagation()} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.stopPropagation(); press(); } }}>
  <rect x={x - slot / 2} y={y - 7} width={slot} height={25} rx={8}/>{text}
 </g>;
}

/** Income and spending of the recent months as bars, with each month's net as a line and the average net as a guide.
 * The month the page shows stands on a band with the others stepped back, and a press on any month shows that month
 * (`onMonth`), and so does a press on its name under the bars. The running month's bars carry what is still expected as a planned outline on top of what is recorded.
 * The average counts the months since the first one with anything recorded. Every other period (a quarter, a year, any
 * business) is on Reports, one link away. */
export function TrendPanel({ trend, month, currency, expected, onMonth }: { trend: TrendBar[]; month: string; currency: string; expected?: Expected | null; onMonth?: (month: string) => void }) {
 const { t, locale } = useLanguage();
 const money = (amount: number) => formatMoney(amount, currency, locale);
 // A month still running is labelled "to date", so it is never read as a whole month beside the others.
 const running = depositToday().slice(0, 7);
 const barLabel = (long: boolean) => { const label = intervalLabel('month', locale, t, long); return (value: unknown) => value === running && long ? t('{period} to date', { period: label(value) }) : label(value); };
 const outlined = !!expected && trend.some(bar => bar.period === month && bar.income !== null);
 const data = trend.map(bar => ({ ...bar, net: bar.income === null || bar.expenses === null ? null : bar.income - bar.expenses, ...(outlined && bar.period === month ? { expectedIncome: expected!.income, expectedExpenses: expected!.spending } : {}) }));
 const counted = barsSinceFirstRecord(trend), totals = trendTotals(counted, counted.length);
 const names: Record<string, string> = { income: t('Income'), expenses: t('Expenses'), net: t('Net'), expectedIncome: t('Income still expected'), expectedExpenses: t('Spending still expected') };
 // A bar with nothing still expected leaves its line out of the tooltip; a missing amount stays, as a dash.
 const tip = (value: unknown, key: unknown) => String(key).startsWith('expected') && value == null ? null : [value === null || value === undefined ? '—' : key === 'net' ? formatSignedMoney(Number(value), currency, locale) : money(Number(value)), names[String(key)] ?? String(key)];
 const cells = trend.map(bar => <Cell key={bar.period} {...(bar.period === month ? {} : unpickedBar)}/>);
 return <section className="panel cash-flow-trend">
  <PanelTitle title={t('Income and spending by month')}><DrawerLink href={allPeriodsLink}>{t('See all periods')}</DrawerLink></PanelTitle>
  <div className="cash-flow-key"><span><i style={{ background: chartColors.income }}/>{t('Income')}</span><span><i style={{ background: chartColors.expense }}/>{t('Expenses')}</span><span><i style={{ background: netLine.stroke }}/>{t('Net')}</span>{outlined && <span><i className="chart-planned-key"/>{t('Expected')}</span>}</div>
  <div className="cash-flow-chart" data-pick={onMonth ? '' : undefined}><ResponsiveContainer width="100%" height="100%" minHeight={chartHeight.compact}>
   <ComposedChart data={data} barGap={2} accessibilityLayer margin={chartMargin}>
    <CartesianGrid {...chartGrid}/>
    <XAxis dataKey="period" tickFormatter={barLabel(false)} {...chartAxis} interval={0} tick={<MonthTick month={month} label={barLabel} onMonth={onMonth}/>}/>
    <YAxis tickFormatter={moneyTick(currency, locale)} {...chartValueAxis}/>
    <ReferenceArea x1={month} x2={month} {...pickedBand}/>
    <Tooltip {...chartTooltip} filterNull={false} labelFormatter={barLabel(true)} formatter={tip as never}/>
    <Bar dataKey="income" name="income" stackId="income" {...groupedBar} fill={chartColors.income}>{cells}</Bar>
    {outlined && <Bar dataKey="expectedIncome" name="expectedIncome" stackId="income" {...plannedGroupedBar}/>}
    <Bar dataKey="expenses" name="expenses" stackId="expenses" {...groupedBar} fill={chartColors.expense}>{cells}</Bar>
    {outlined && <Bar dataKey="expectedExpenses" name="expectedExpenses" stackId="expenses" {...plannedGroupedBar}/>}
    {totals && <ReferenceLine y={totals.average} {...referenceLine}/>}
    <Line dataKey="net" name="net" {...netLine}/>
    {onMonth && trend.map(bar => <ReferenceArea key={bar.period} x1={bar.period} x2={bar.period} {...pickSlot} onClick={() => { if (bar.period !== month) onMonth(bar.period); }}/>)}
   </ComposedChart>
  </ResponsiveContainer></div>
  <dl className="cash-flow-totals">
   <div><dt>{t('Average monthly surplus')}</dt><dd className={totals ? signTone(totals.average) : undefined}>{totals ? formatSignedMoney(totals.average, currency, locale) : '—'}</dd></div>
  </dl>
 </section>;
}
