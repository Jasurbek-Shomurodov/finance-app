/**
 * The one look every chart shares: grid, axes, tooltip, legend, bars, lines and areas. Spread these into the recharts
 * pieces (`<CartesianGrid {...chartGrid}/>`, `<Bar {...chartBar} dataKey="…"/>`) instead of writing styles inline, so a
 * change here changes every chart at once. Colours, tick text and the tooltip box live in `app/styles/assets.css`
 * (`.recharts-*`). This file imports nothing from recharts, so a test can stub the library and still use it.
 */
import { evenTimeTicks } from '@/lib/chart-scale';
import { formatCompactMoney, formatDate, formatDayMonth, formatMoney, formatMonthShort, formatMonthYear, formatYear } from '@/lib/format';
import { isoDay } from '@/lib/calendar-days';

/** Chart heights: `slim` for a line inside a side panel, `compact` inside dialogs and cards, `regular` for a panel's main chart, `tall` for a page's lead chart. */
export const chartHeight = { slim: 150, compact: 220, regular: 260, tall: 300 } as const;

/** Room around the plot; the axes bring their own tick margins. */
export const chartMargin = { top: 12, right: 8, left: 0, bottom: 4 };

/** Faint horizontal guides only. */
export const chartGrid = { stroke: 'var(--border)', strokeOpacity: .6, strokeDasharray: '2 6', vertical: false } as const;

/** Both axes: no axis line or tick marks, just the labels. */
export const chartAxis = { axisLine: false, tickLine: false, tickMargin: 10 } as const;
/** The value axis sizes itself to its longest label. */
export const chartValueAxis = { ...chartAxis, width: 'auto' } as const;

/** A time axis over days (timestamps at midnight UTC): a few whole days spread evenly from the first to the last,
 * each written as a date, so no label repeats (a month name alone repeats on every tick inside that month). Days of
 * one year leave the year to the tooltip and the heading; across years each tick carries its own, and there are fewer.
 * Spread it into the `XAxis` with its `dataKey`. */
export const dayAxis = (times: readonly number[], locale: string) => {
 const first = times[0], last = times.at(-1);
 const oneYear = first !== undefined && last !== undefined && isoDay(first).slice(0, 4) === isoDay(last).slice(0, 4);
 const tickFormatter = oneYear ? (time: unknown) => formatDayMonth(isoDay(Number(time)), locale) : dayLabel(locale);
 return { ...chartAxis, type: 'number', scale: 'time', domain: ['dataMin', 'dataMax'], interval: 'preserveStartEnd', minTickGap: 8, ticks: first === undefined || last === undefined ? undefined : evenTimeTicks(first, last, oneYear ? 4 : 3), tickFormatter } as const;
};
/** A day's timestamp as a date, for a time axis tick or its tooltip. */
export const dayLabel = (locale: string) => (time: unknown) => formatDate(isoDay(Number(time)), locale);

/** The hover box and the column highlight behind it. */
export const chartTooltip = { cursor: { fill: 'var(--accent)', fillOpacity: .45 }, isAnimationActive: false, contentStyle: { borderRadius: 12 } } as const;

/** A recharts legend, where the clickable `SeriesLegend` does not fit (Sankey and pie companions). */
export const chartLegend = { iconType: 'circle', iconSize: 8 } as const;

/** A column. In a stack, only the top series gets the rounded corners: pass `stackTop(isTop)`. */
export const chartBar = { radius: [6, 6, 0, 0] as [number, number, number, number], maxBarSize: 28, isAnimationActive: false };
export const stackTop = (top: boolean) => ({ radius: top ? chartBar.radius : [0, 0, 0, 0] as [number, number, number, number] });
/** What is planned, scheduled or estimated, not yet real: a dashed outline with a light tint. Recorded figures sit inside it. */
export const plannedBar = { ...chartBar, fill: 'var(--primary)', fillOpacity: .12, stroke: 'var(--primary)', strokeDasharray: '4 3' };
/** Columns side by side (income beside expenses): narrower, so a group still reads as one period. */
export const groupedBar = { ...chartBar, maxBarSize: 18 };
/** What a grouped column still expects, stacked on what is recorded: the planned outline at the grouped width. */
export const plannedGroupedBar = { ...plannedBar, maxBarSize: groupedBar.maxBarSize };
/** Columns that pick their period: the picked one stands on a band (a `ReferenceArea` over its slot) and the others
 * step back (spread `unpickedBar` into their `Cell`s). */
export const pickedBand = { fill: 'var(--accent)', fillOpacity: .7, stroke: 'none', ifOverflow: 'visible' } as const;
export const unpickedBar = { fillOpacity: .4 } as const;
/** A period's whole slot as the thing pressed: an unseen `ReferenceArea` over it, above the bars and lines, with the
 * press on its `onClick`. The press lands on the slot itself, so it needs no hover first (a tap on a touch screen). */
export const pickSlot = { fill: 'transparent', stroke: 'none', ifOverflow: 'visible', zIndex: 450 } as const;
/** A recorded column drawn inside its planned outline. */
export const recordedBar = { ...chartBar, fillOpacity: .85 };

/** Bars drawn sideways from a zero line (a gain or a loss per row): rounded at both ends, with upright guides. */
export const sideBar = { radius: 4, maxBarSize: 22, isAnimationActive: false };
export const sideGrid = { ...chartGrid, vertical: true, horizontal: false } as const;
/** A gain or a loss as a series colour. */
export const toneColor = (amount: number) => amount < 0 ? 'var(--negative)' : 'var(--positive)';

/** The lead series' colour: the brand accent, on every chart's headline line and the fade under it. */
export const leadColor = 'var(--brand)';
/** Colours for series with no colour of their own (benchmarks, loan slices, scenario paths), in order; they repeat past eight. */
export const seriesColors = [1, 2, 3, 4, 5, 6, 7, 8].map(index => `var(--series-${index})`);
export const seriesColor = (index: number) => seriesColors[index % seriesColors.length];
/** Lines: the lead series is the brand colour and thicker; comparisons are thinner, guides dashed and grey. */
export const chartLine = { strokeWidth: 2, dot: false, isAnimationActive: false, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;
export const leadLine = { ...chartLine, stroke: leadColor, strokeWidth: 2.5 } as const;
/** Net of income and spending, drawn over their columns: ink, so it reads apart from both. */
export const netLine = { ...leadLine, stroke: 'var(--foreground)' } as const;
export const guideLine = { ...chartLine, stroke: 'var(--muted-foreground)', strokeDasharray: '4 4', strokeWidth: 1.5 } as const;
/** The lead line where it is projected rather than recorded: the same colour, dashed like `plannedBar`. Legend swatch `.chart-planned-key`. */
export const plannedLine = { ...leadLine, strokeDasharray: '6 5' } as const;
/** A marked data point: a ring in the line's colour around the card colour. */
export const chartDot = { r: 4, strokeWidth: 2, fill: 'var(--card)' } as const;
/** A filled area under the lead line, fading out: put `<ChartGradient id={id}/>` in the chart and pass the same id. */
export const leadArea = (id: string) => ({ ...leadLine, fill: `url(#${id})` });
/** A reference line (zero, today, a target). */
export const referenceLine = { stroke: 'var(--muted-foreground)', strokeDasharray: '4 4' } as const;
/** The fade under a lead area, top to bottom. Plain SVG, so it sits inside any recharts chart. */
export function ChartGradient({ id, color = leadColor }: { id: string; color?: string }) {
 return <defs><linearGradient id={id} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={color} stopOpacity={.22}/><stop offset="100%" stopColor={color} stopOpacity={0}/></linearGradient></defs>;
}

/** End labels: each line's latest figure on a second value axis at the right, as a pill in the line's colour. Pass the
 * label positions from `spreadLabels` as `ticks` and render them with `EndLabelTick`. */
export const chartEndAxis = { axisLine: false, tickLine: false, tickMargin: 6, orientation: 'right', interval: 0, allowDataOverflow: true } as const;
type EndLabel = { at: number; text: string; color: string };
/** Room the end-label axis needs for its longest label. */
export const endLabelWidth = (labels: readonly EndLabel[]) => labels.length ? Math.ceil(Math.max(...labels.map(label => label.text.length)) * 7.4 + 22) : 0;
export function EndLabelTick({ x, y, payload, labels }: { x?: number; y?: number; payload?: { value: number }; labels: readonly EndLabel[] }) {
 const label = labels.find(item => item.at === payload?.value);
 if (!label || x === undefined || y === undefined) return null;
 const width = endLabelWidth([label]) - 8;
 return <g className="chart-end-label" transform={`translate(${x},${y})`}>
  <rect x={0} y={-11} width={width} height={22} rx={11} style={{ fill: `color-mix(in srgb, ${label.color} 16%, var(--card))`, stroke: `color-mix(in srgb, ${label.color} 40%, transparent)` }}/>
  <text x={width / 2} y={0} dy="0.35em" textAnchor="middle" style={{ fill: label.color }}>{label.text}</text>
 </g>;
}

/** Money in and money out, wherever both are drawn. */
export const chartColors = { income: 'var(--positive)', /** A loss or a fall: a month below zero, a drawdown. */loss: 'var(--negative)', /** Spending as a series: its own colour, apart from income's green in lightness as well as hue. */expense: 'var(--spend)', other: 'var(--muted-foreground)', /** An investment beside cash accounts: a lighter shade of the account colour. */holding: 'color-mix(in srgb, var(--mark-bg) 45%, var(--card))' } as const;

/** A donut of shares. */
export const chartDonut = { innerRadius: '58%', outerRadius: '92%', paddingAngle: 1, stroke: 'var(--card)' } as const;
/** A Sankey of flows: thin nodes with rounded ends, grey links. */
export const chartSankey = { nodePadding: 16, nodeWidth: 10 } as const;
export const sankeyNodeRadius = 3;
/** A node's colour by what it is: income and what was kept green, an account in the mark colour, a holding lighter, a debt in the caution colour. */
export const sankeyFills = { income: chartColors.income, savings: chartColors.income, total: 'var(--mark-bg)', account: 'var(--mark-bg)', holding: chartColors.holding, expense: chartColors.expense, debt: 'var(--caution)', untraced: chartColors.other } as const;
/** A flow's colour says which way the money moves: income green, spending grey, what was kept green and a loss red.
 * Node kinds are the Sankeys' own (`income`, `total`, `expense`, `savings`, `loss`, `business`, accounts…). */
export type SankeyTone = 'income' | 'expense' | 'savings' | 'loss';
export function sankeyFlowTone(source: string | undefined, target: string | undefined): SankeyTone | undefined {
 if (target === 'savings') return 'savings';
 // Household income flowing into a business covers that business's loss.
 if (source === 'loss' || target === 'loss' || (source === 'total' && target === 'business')) return 'loss';
 if (target === 'expense') return 'expense';
 if (source === 'income' || target === 'total') return 'income';
 return undefined;
}

/** Tick and tooltip labels through the shared formatters. */
export const moneyTick = (currency: string, locale: string) => (value: unknown) => formatCompactMoney(Number(value), currency, locale);
/** Value-axis ticks that never read the same: compact while that tells them apart, then three significant digits,
 * then the whole amount (a zoomed-in chart can have ticks $1.40M and $1.45M, which one decimal would both call $1.4M). */
export const distinctMoneyTick = (ticks: readonly number[], currency: string, locale: string) => {
 const formats = [(value: number) => formatCompactMoney(value, currency, locale), (value: number) => formatCompactMoney(value, currency, locale, true), (value: number) => formatMoney(value, currency, locale)];
 const format = formats.find(candidate => new Set(ticks.map(candidate)).size === ticks.length) ?? formats[2];
 return (value: unknown) => format(Number(value));
};
/** A line's end label: compact, but precise enough to tell close lines apart. */
export const endLabelMoney = (currency: string, locale: string) => (value: number) => formatCompactMoney(value, currency, locale, true);
export const monthTick = (locale: string) => (month: unknown) => formatMonthShort(String(month), locale);
export const monthLabel = (locale: string) => (month: unknown) => formatMonthYear(String(month), locale);
/** An interval key (`2026-07`, `2026-Q3` or `2026`) as a tick, or with `long` as a tooltip label; `t` translates "Q{quarter} {year}". */
export const intervalLabel = (interval: 'month' | 'quarter' | 'year', locale: string, t: (key: string, params?: Record<string, string | number>) => string, long = false) => (value: unknown) => {
 const key = String(value);
 if (interval === 'month') return long ? formatMonthYear(key, locale) : formatMonthShort(key, locale);
 return interval === 'year' ? formatYear(Number(key), locale) : t('Q{quarter} {year}', { quarter: key.slice(-1), year: formatYear(Number(key.slice(0, 4)), locale) });
};
