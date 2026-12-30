"use client";
import { useMemo, useState, type ReactNode } from 'react';
import { useLanguage } from '@/components/language-provider';
import { FlowBars } from '@/components/cash-flow/flow-bars';
import { TrendPanel, type Expected } from '@/components/cash-flow/trend-panel';
import { CategoryIcon } from '@/components/presentation-foundation/category-icon';
import { useCategoryHue } from '@/components/category-icons-context';
import { hueBar } from '@/lib/category-colors';
import { CashFlowDrillDialog, FlowSankey } from '@/components/cash-flow-sankey';
import type { DrillTarget } from '@/lib/cash-flow-drill';
import { drillLink, linkedTitle } from '@/lib/cash-flow-link';
import { useCashFlowData } from '@/components/cash-flow-data';
import { mainTarget } from '@/lib/cash-flow-main';
import { useLocationSearch } from '@/hooks/use-location-search';
import { InlineError } from '@/components/presentation-foundation/inline-error';
import { CashFlowReportSkeleton } from '@/components/presentation-foundation/loading-placeholder';
import { PanelTitle } from '@/components/presentation-foundation/panel-title';
import { Segmented } from '@/components/presentation-foundation/segmented';
import { StickySide } from '@/components/presentation-foundation/sticky-side';
import { cashFlowReport, recentWindow, sankeyFlows, trendBarsBy } from '@/lib/cash-flow-report';
import { depositToday } from '@/lib/deposit-interest';
import type { Entry } from '@/lib/finance';
import { formatMonthYear } from '@/lib/format';
import { leftOverParts, type LeftOverPart } from '@/lib/left-over';
import { marketRates, type MarketData } from '@/lib/market';
import type { PlanningData } from '@/lib/planning';
import type { TransactionSplit } from '@/lib/transaction-tools';

/** Bars or the money flow diagram in Where the month went; the screen keeps it, so a link (`#flow`) can open the diagram. */
export type FlowView = 'bars' | 'sankey';
/** The months of bars Cash flow keeps beside the month it shows; every period is on Reports. */
const recentMonths = 6;
type Props = { /** Opens a transaction's details, as a row on Transactions does. */onOpenRecord?: (record: Entry) => void; owner: string | null; demo: boolean; revision: number; data: PlanningData; splits: TransactionSplit[]; month: string; currency: string; market: MarketData | null; /** A compact Monthly review of `month` sits above, with its own conversion note. */ monthReviewAbove?: boolean;
 /** What the running month still expects on top of what is recorded, in `currency`: drawn as outlines on its bars. */ expected?: Expected | null;
 view: FlowView; onView: (view: FlowView) => void;
 /** A month of the bars was picked: the page shows that month. */ onMonth?: (month: string) => void;
 /** Under the bars, in their column (Income this month), and under Where the month went (Still to come). */ below?: ReactNode; aside?: ReactNode };

type Drill = { target: DrillTarget; title: string; months?: string[] };
/** The open drill-down. A link from elsewhere (a row of Goals › History or Accounts › Recent activity) opens its Sankey
 * for its month, once per distinct link; its title follows from the workspace once it is read. */
function useDrill(data: PlanningData, t: (key: string) => string, search: string, period: { months: string[]; label: string; locale: string }) {
 const [drill, setDrill] = useState<Drill | null>(null);
 const [appliedSearch, setAppliedSearch] = useState('');
 if (search !== appliedSearch) { setAppliedSearch(search); const link = drillLink(search); if (link) setDrill({ target: link.target, title: '', months: [link.month] }); }
 return {
  drill, setDrill, drillTitle: drill ? drill.title || linkedTitle(drill.target, data, t) : '',
  // A linked drill-down is for its own month; one opened here for the month shown.
  drillMonths: drill?.months ?? period.months, drillPeriod: drill?.months ? formatMonthYear(drill.months[0], period.locale) : period.label,
 };
}

type Grouping = 'category' | 'merchant';
/** What a row of the ranked bars opens: the same drill-downs the Sankey's nodes open. */
const barTarget = (grouping: Grouping, side: 'income' | 'expense' | 'left', key: string): DrillTarget => side === 'left' ? { side: 'savings' }
 : grouping === 'merchant' ? { side: 'merchant', key, income: side === 'income' } : { side, key };

type WhereProps = { report: ReturnType<typeof cashFlowReport>; /** Where the left over went (`leftOverParts`). */parts: LeftOverPart[] | null; flows: ReturnType<typeof sankeyFlows>; periodName: string; view: FlowView; onView: (view: FlowView) => void; currency: string; categories: PlanningData['categories']; onDrill: (target: DrillTarget, title: string) => void };
/** Where the month's money went: ranked bars by category or merchant, or the Sankey. Every row and node opens its own
 * Sankey in a dialog: a category, Savings, the merged "Other" (its categories) and the Income total (every income source). */
function WherePanel({ report, parts, flows, periodName, view, onView, currency, categories, onDrill }: WhereProps) {
 const { t } = useLanguage();
 const [grouping, setGrouping] = useState<Grouping>('category');
 const category = (key: string) => categories.find(item => item.id === key);
 const categoryHue = useCategoryHue();
 const byCategory = grouping === 'category', shares = report[byCategory ? 'categories' : 'merchants'];
 const label = (key: string) => byCategory ? category(key)?.name ?? t(key) : key;
 const drillOf = (index: number): DrillTarget | null => mainTarget(flows.nodes[index]);
 return <section className="panel cash-flow-where">
  <PanelTitle title={t('Where {period} went', { period: periodName })}>
   <div className="cash-flow-switches">
    {view === 'bars' && <Segmented label={t('Group by')} options={[{ value: 'category', label: t('Category') }, { value: 'merchant', label: t('Merchant') }] as const} value={grouping} onChange={setGrouping}/>}
    <Segmented label={t('Chart type')} options={[{ value: 'bars', label: t('Bars') }, { value: 'sankey', label: t('Sankey') }] as const} value={view} onChange={onView}/>
   </div>
  </PanelTitle>
  {view === 'bars' ? <FlowBars income={shares.income} expense={shares.expense} left={report.missing ? null : report.savings} parts={parts} label={label} currency={currency}
   icon={byCategory ? key => <CategoryIcon kind={category(key)?.name ?? key} size="sm"/> : undefined}
   color={byCategory ? key => hueBar(categoryHue(category(key)?.name ?? key)) : undefined}
   onOpen={(side, key) => onDrill(barTarget(grouping, side, key), side === 'left' ? t('Savings') : label(key))}/>
  : flows.links.length ? <FlowSankey flows={flows} currency={currency} canOpen={index => !!drillOf(index)} onOpen={index => { const target = drillOf(index); if (target) onDrill(target, flows.nodes[index].name); }}/> : <p className="budget-left-empty">{t('Nothing recorded in this period.')}</p>}
 </section>;
}

/** Cash flow's month in two columns: the recent months as bars over `below`, beside where this month's money went (ranked
 * bars or the money flow diagram) over `aside`. A bar picks its month. A quarter, a year or one business is a report:
 * Reports has every period. */
export function CashFlowReport({ onOpenRecord, owner, demo, revision, data: provided, splits, month, currency, market, monthReviewAbove = false, expected, view, onView, onMonth, below, aside }: Props) {
 const { t, locale } = useLanguage();
 const today = depositToday();
 const search = useLocationSearch();
 const { live, data, remote, goalEvents, throughToday } = useCashFlowData({ owner, demo, revision, provided, month, today, linked: drillLink(search)?.month });
 const rates = marketRates(market);
 const report = useMemo(() => cashFlowReport(data, splits, [month], currency, today, rates), [data, splits, month, currency, today, rates]);
 // Bars only for months that were read: a month too far back to read through today closes its own six.
 const trend = useMemo(() => trendBarsBy(cashFlowReport(data, splits, recentWindow(month, throughToday ? today.slice(0, 7) : month, recentMonths), currency, today, rates).series, 'month'), [data, splits, month, currency, today, rates, throughToday]);
 const unknown = report.missing > 0 || trend.some(bar => bar.missing > 0);
 const category = (key: string) => data.categories.find(item => item.id === key);
 const categoryName = (key: string) => category(key)?.name ?? t(key);
 const flows = sankeyFlows(report, categoryName);
 // Where the left over went, from the same flows as the Savings drill-down; only with the month's totals all converted.
 const parts = useMemo(() => report.missing ? null : leftOverParts(report.savings, { data, splits, months: [month], currency, today, rates, t }), [report, data, splits, month, currency, today, rates, t]);
 const periodName = formatMonthYear(month, locale);
 const { drill, setDrill, drillTitle, drillMonths, drillPeriod } = useDrill(data, t, search, { months: [month], label: periodName, locale });
 if (live && remote.initialLoading) return <CashFlowReportSkeleton label={t('Loading records…')}/>;
 // Either column may be the shorter one: it stays on screen while the longer scrolls (no blank strip beside it).
 const columns = (lead: ReactNode, side: ReactNode) => <div className="cash-flow-report-grid" data-view={view}>
  <StickySide className="cash-flow-column">{lead}<div className="cash-flow-below">{below}</div></StickySide>
  <StickySide className="cash-flow-column">{side}<div className="cash-flow-aside">{aside}</div></StickySide>
 </div>;
 if (live && remote.error) return <section className="cash-flow-report" aria-label={t('Cash flow')}><section className="panel"><InlineError message={t(remote.error)} onRetry={remote.retry}/></section>{columns(null, null)}</section>;
 return <section className="cash-flow-report" aria-label={t('Cash flow')}>
  {/* The compact Monthly review above already says so for the month. */}
  {unknown && !monthReviewAbove && <p className="partial-total" role="status">{t('Some transactions could not be converted. Current or previous month totals are incomplete.')}</p>}
  {columns(<TrendPanel trend={trend} month={month} currency={currency} expected={expected} onMonth={onMonth}/>,
   <WherePanel report={report} parts={parts} flows={flows} periodName={periodName} view={view} onView={onView} currency={currency} categories={data.categories} onDrill={(target, title) => setDrill({ target, title })}/>)}
  {drill && <CashFlowDrillDialog target={drill.target} title={drillTitle} period={drillPeriod} savings={report.savings} context={{ data, splits, months: drillMonths, currency, today, rates, t, label: categoryName, locale, throughToday, goalEvents }} onClose={() => setDrill(null)} onOpenRecord={onOpenRecord}/>}
 </section>;
}
