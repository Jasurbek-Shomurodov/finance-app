"use client";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts';
import { useLanguage } from '@/components/language-provider';
import { chartDonut, chartTooltip } from '@/components/presentation-foundation/chart';
import { fitFigure } from '@/components/presentation-foundation/fit-figure';
import { categoryColor } from '@/lib/category-colors';
import { formatCompactMoney, formatMoney, formatPercent } from '@/lib/format';

/** `color` and `label` override the kind's own, for a grouped row such as Other. */
type Slice = { kind: string; amount: number; color?: string; label?: string };

/** Asset allocation at a glance: a donut of each kind's share with the total in its middle, named by `label` (Total
 * assets unless the slices are only part of them, as Investments' holdings are). A slice opens its kind. */
export function AllocationDonut({ slices, total, currency, label, onSelect }: { slices: readonly Slice[]; total: number; currency: string; label?: string; onSelect?: (kind: string) => void }) {
 const { t, locale } = useLanguage();
 const shown = slices.filter(slice => slice.amount > 0);
 const totalLabel = formatCompactMoney(total, currency, locale, true);
 return <div className="allocation-donut" role="img" aria-label={`${t('Asset allocation')}: ${shown.map(slice => `${slice.label ?? t(slice.kind)} ${formatPercent(total > 0 ? slice.amount / total * 100 : 0, locale)}`).join(', ')}`}>
  <ResponsiveContainer width="100%" height="100%"><PieChart>
   <Pie data={shown} dataKey="amount" nameKey="kind" {...chartDonut} onClick={entry => { const kind = (entry.payload as Slice | undefined)?.kind; if (kind) onSelect?.(kind); }}>
    {shown.map(slice => <Cell key={slice.kind} fill={slice.color ?? categoryColor(slice.kind)} className="donut-slice"/>)}
   </Pie>
   <Tooltip {...chartTooltip} allowEscapeViewBox={{ x: true, y: true }} formatter={(value, kind) => [`${formatMoney(Number(value), currency, locale)} · ${formatPercent(total > 0 ? Number(value) / total * 100 : 0, locale)}`, shown.find(slice => slice.kind === kind)?.label ?? t(String(kind))]}/>
  </PieChart></ResponsiveContainer>
  {/* The total is sized to the hole (assets.css): a long compact form, such as Arabic's, cannot wrap. */}
  <div className="allocation-donut-total" aria-hidden="true"><strong className="fit-figure" style={fitFigure(totalLabel)}>{totalLabel}</strong><span>{label ?? t('Total assets')}</span></div>
 </div>;
}
