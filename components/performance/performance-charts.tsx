"use client";
import { useId } from 'react';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useLanguage } from '@/components/language-provider';
import { ChartGradient, chartAxis, chartBar, chartColors, chartGrid, chartHeight, chartMargin, chartTooltip, chartValueAxis, dayAxis, dayLabel, leadArea, moneyTick, monthLabel, monthTick, referenceLine } from '@/components/presentation-foundation/chart';
import { PanelTitle } from '@/components/presentation-foundation/panel-title';
import { formatDate, formatDayMonth, formatPercent, formatSignedMoney, formatYear } from '@/lib/format';
import type { ReturnDay } from '@/lib/investment-returns';
import type { PeriodResult, ResultBucket } from '@/lib/pnl-periods';
import { dayTime } from '@/lib/calendar-days';

const titles: Record<ResultBucket, string> = { day: 'Daily profit and loss', week: 'Weekly profit and loss', month: 'Monthly profit and loss', year: 'Yearly profit and loss' };
const monthHint = 'What your investments earned each month: the change in value without the money you added or withdrew, plus income, minus costs. A value update counts in the month it was recorded.';
const periodHint = 'What your investments earned in each part of the period: the change in value without the money you added or withdrew, plus income, minus costs. A value update counts on the day it was recorded.';

/** The period's result bar by bar (days, weeks, months or years, by its length), green above zero and red below, and
 * the fall from the last peak beside it. */
export function PerformanceCharts({ results, bucket, days, currency }: { results: readonly PeriodResult[]; bucket: ResultBucket; days: ReturnDay[]; currency: string }) {
 const { t, locale } = useLanguage(), id = useId();
 const title = t(titles[bucket]);
 // A bar's name on the axis, and in full in its tooltip: a week is named by its first day. Days of one year leave the year to the tooltip.
 const oneYear = results[0]?.key.slice(0, 4) === results.at(-1)?.key.slice(0, 4);
 const tick = (key: unknown) => bucket === 'month' ? monthTick(locale)(key) : bucket === 'year' ? formatYear(Number(key), locale) : oneYear ? formatDayMonth(String(key), locale) : formatDate(String(key), locale);
 const label = (key: unknown) => bucket === 'month' ? monthLabel(locale)(key) : bucket === 'year' ? tick(key) : bucket === 'week' ? t('From {date}', { date: formatDate(String(key), locale) }) : formatDate(String(key), locale);
 const falls = days.map(day => ({ time: dayTime(day.date), drawdown: day.drawdown * 100 }));
 const percent = (value: unknown) => formatPercent(Number(value), locale, 1);
 return <div className="performance-columns">
  <section className="panel">
   <PanelTitle title={title} hint={t(bucket === 'month' ? monthHint : periodHint)}/>
   <div className="performance-chart" role="img" aria-label={title}>
    <ResponsiveContainer width="100%" height={chartHeight.compact}><BarChart data={[...results]} margin={chartMargin}>
     <CartesianGrid {...chartGrid}/>
     <XAxis dataKey="key" tickFormatter={tick} interval={bucket === 'day' || bucket === 'week' ? 'preserveStartEnd' : undefined} minTickGap={bucket === 'day' || bucket === 'week' ? 24 : undefined} {...chartAxis}/>
     <YAxis tickFormatter={moneyTick(currency, locale)} {...chartValueAxis}/>
     <ReferenceLine y={0} {...referenceLine}/>
     <Tooltip {...chartTooltip} labelFormatter={label} formatter={value => [formatSignedMoney(Number(value), currency, locale), t('Profit & loss')]}/>
     <Bar dataKey="pnl" {...chartBar}>{results.map(item => <Cell key={item.key} fill={item.pnl < 0 ? chartColors.loss : chartColors.income}/>)}</Bar>
    </BarChart></ResponsiveContainer>
   </div>
  </section>
  <section className="panel">
   <PanelTitle title={t('Drawdown')} hint={t('How far your investments stand below their highest point so far, without the effect of money added or withdrawn. Zero means a new high.')}/>
   <div className="performance-chart" role="img" aria-label={t('Drawdown')}>
    <ResponsiveContainer width="100%" height={chartHeight.compact}><AreaChart data={falls} margin={chartMargin}>
     <ChartGradient id={id} color={chartColors.loss}/>
     <CartesianGrid {...chartGrid}/>
     <XAxis dataKey="time" {...dayAxis(falls.map(fall => fall.time), locale)}/>
     <YAxis tickFormatter={percent} domain={['dataMin', 0]} {...chartValueAxis}/>
     <Tooltip {...chartTooltip} labelFormatter={dayLabel(locale)} formatter={value => [percent(value), t('Drawdown')]}/>
     <Area type="stepAfter" dataKey="drawdown" baseValue={0} {...leadArea(id)} stroke={chartColors.loss}/>
    </AreaChart></ResponsiveContainer>
   </div>
  </section>
 </div>;
}
