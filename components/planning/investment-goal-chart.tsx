"use client";
import { CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useLanguage } from '@/components/language-provider';
import { chartAxis, chartGrid, chartTooltip, chartValueAxis, guideLine, leadLine, plannedLine, referenceLine } from '@/components/presentation-foundation/chart';
import { dayTime, isoDay } from '@/lib/calendar-days';
import { evenTimeTicks, targetAxis } from '@/lib/chart-scale';
import { formatDate, formatMonthYear, formatNumber } from '@/lib/format';

type Props = { /** What was held on past days, ending today (`investmentGoalHistory`). */history: readonly { date: string; held: number }[]; points: readonly { date: string; projected: number }[]; target: number; symbol: string; today: string };

/** One coin's or share's path: what was held up to today (solid), where the monthly plan takes it (dashed), and the
 * target as a level that closes the axis. Both step, because units arrive on a day and stay. */
export function InvestmentGoalChart({ history, points, target, symbol, today }: Props) {
 const { t, locale } = useLanguage();
 const data = [
  ...history.filter(point => point.date < today).map(point => ({ time: dayTime(point.date), held: point.held, target })),
  ...points.map((point, index) => ({ time: dayTime(point.date), projected: point.projected, target, ...(index === 0 && history.length ? { held: point.projected } : {}) })),
 ];
 const axis = targetAxis([...history.map(point => point.held), ...points.map(point => point.projected)], target);
 const names: Record<string, string> = { held: t('Quantity'), projected: t('Projected quantity'), target: t('Target quantity') };
 return <div className="investment-goal-path">
  <div className="goal-projection-key">{history.length > 0 && <span><i/>{names.held}</span>}<span><i className="chart-planned-key"/>{names.projected}</span><span><i className="is-target"/>{names.target}</span></div>
  <div className="goal-chart-canvas"><ResponsiveContainer width="100%" height="100%"><ComposedChart data={data} accessibilityLayer margin={{ top: 12, right: 24, left: 8, bottom: 4 }}>
   <CartesianGrid {...chartGrid}/>
   <XAxis dataKey="time" type="number" scale="time" domain={['dataMin', 'dataMax']} ticks={evenTimeTicks(data[0].time, data.at(-1)!.time, 6)} interval="preserveStartEnd" minTickGap={24} tickFormatter={time => formatMonthYear(isoDay(Number(time)), locale)} {...chartAxis}/>
   <YAxis tickFormatter={amount => formatNumber(Number(amount), locale)} domain={axis.domain} ticks={axis.ticks} {...chartValueAxis}/>
   <Tooltip {...chartTooltip} labelFormatter={time => formatDate(isoDay(Number(time)), locale)} formatter={(amount, key) => [`${formatNumber(Number(amount), locale)} ${symbol}`, names[String(key)] ?? String(key)]}/>
   {history.length > 0 && <ReferenceLine x={dayTime(today)} {...referenceLine}/>}
   <Line dataKey="target" {...guideLine} stroke="var(--positive)"/>
   <Line dataKey="projected" type="stepAfter" {...plannedLine}/>
   <Line dataKey="held" type="stepAfter" {...leadLine}/>
  </ComposedChart></ResponsiveContainer></div>
 </div>;
}
