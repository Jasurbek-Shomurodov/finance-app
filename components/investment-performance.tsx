"use client";
import { useState, type ReactNode } from 'react';
import { useLanguage } from '@/components/language-provider';
import { StatTile } from '@/components/presentation-foundation/stat-tile';
import { signTone } from '@/components/presentation-foundation/tone';
import { SeriesLegend, toggleKey } from '@/components/presentation-foundation/series-legend';
import { ChartSkeleton } from '@/components/presentation-foundation/loading-placeholder';
import { Skeleton } from '@/components/ui/skeleton';
import { chartHeight } from '@/components/presentation-foundation/chart';
import { InvestmentValueChart } from '@/components/investment-value-chart';
import { categoryColor } from '@/lib/category-colors';
import { formatMoney, formatSignedMoney, formatSignedPercent } from '@/lib/format';
import type { HoldingPerformance, PerformancePoint } from '@/lib/holding-performance';

/** Market value, what it cost and the gain or loss, as three tiles: the lead figure first. `children` sit under the
 * market value (its units and price). A figure that is not known reads —. */
export function PerformanceTiles({ value, invested, gain, percent, currency, children }: { value: number | null; invested: number | null; gain: number | null; percent: number | null; currency: string; children?: ReactNode }) {
 const { t, locale } = useLanguage();
 const money = (amount: number | null) => amount === null ? '—' : formatMoney(amount, currency, locale);
 return <>
  <StatTile label={t('Market value')} value={money(value)}>{children}</StatTile>
  <StatTile label={t('Invested')} value={money(invested)} hint={<p>{t('What the units you hold cost: their number times the average buy price. A sale takes away the cost of what it sold.')}</p>}/>
  <StatTile label={t('Gain/loss')} value={gain === null ? '—' : formatSignedMoney(gain, currency, locale)} tone={signTone(gain)}>{percent !== null && <p>{formatSignedPercent(percent, locale)}</p>}</StatTile>
 </>;
}

type Key = keyof Omit<PerformancePoint, 'date'>;
const lines: readonly { key: Key; label: string; color: string; dash?: string; primary?: boolean }[] = [
 { key: 'value', label: 'Market value', color: 'var(--primary)', primary: true },
 { key: 'invested', label: 'Invested', color: categoryColor('Property'), dash: '5 4' },
];

/** Invested against market value over time: the gap between the two lines is the gain or loss on each day. While the
 * history loads it is the chart's placeholder with its legend; without a history it is nothing. */
export function PerformanceChart({ performance, currency, height = chartHeight.compact }: { performance: HoldingPerformance | null | undefined; currency: string; height?: number }) {
 const { t } = useLanguage();
 const [hidden, setHidden] = useState<string[]>([]);
 if (performance === undefined) return <div className="tracker-chart" aria-hidden="true"><ChartSkeleton height={height}/><div className="comparison-legend">{lines.map(line => <Skeleton key={line.key} className="h-8 w-32 rounded-full"/>)}</div></div>;
 if (!performance?.points.length) return null;
 const shown = lines.filter(line => !hidden.includes(line.key));
 return <div className="tracker-chart" role="group" aria-label={t('Invested and market value over time')}>
  <InvestmentValueChart label="Invested and market value over time" height={height} currency={currency} points={performance.points} series={shown.map(line => ({ ...line, label: t(line.label) }))}/>
  <SeriesLegend items={lines.map(line => ({ key: line.key, label: t(line.label), swatch: <i style={{ background: line.color }}/> }))} hidden={hidden} onToggle={key => setHidden(previous => toggleKey(previous, key))}/>
 </div>;
}
