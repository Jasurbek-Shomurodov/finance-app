"use client";
import { AllocationDonut } from '@/components/charts-lazy';
import { PartialTotal } from '@/components/presentation-foundation/partial-total';
import { InfoHint } from '@/components/presentation-foundation/info-hint';
import type { NetWorth } from '@/lib/net-worth';
import { Count } from '@/components/presentation-foundation/count';
import { EmptyState } from '@/components/presentation-foundation/empty-state';
import { signTone } from '@/components/presentation-foundation/tone';

import { useEffect, useMemo, useRef, useState, type CSSProperties, type RefObject } from 'react';
import { AssetCard } from '@/components/presentation-foundation/asset-card';
import { AnimatedMoney } from '@/components/presentation-foundation/animated-money';
import { Ellipsis, LayoutGrid, List, Search, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { AssetAccounts } from '@/components/asset-accounts';
import { AssetAllocationList } from '@/components/asset-allocation-list';
import type { HoldingAccount } from '@/lib/holding-accounts';
import { AssetCardsSkeleton } from '@/components/presentation-foundation/screen-skeletons';
import { Skeleton } from '@/components/ui/skeleton';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { useLanguage } from '@/components/language-provider';
import { categoryColor } from '@/lib/category-colors';
import { formatConvertedQuote, formatDate, formatMoney, formatNumber, formatPercent } from '@/lib/format';
import { coOwnersOf, isShared, ownershipParts } from '@/lib/co-owners';
import { OwnershipBar } from '@/components/presentation-foundation/ownership-breakdown';
import { assetRecordKinds, fullValue, interestKinds, isCounted, ownedPercent, unitPricedKinds, value, totalValue, type Entry, type estimatedCashFlow } from '@/lib/finance';
import { accountGoal } from '@/lib/account-goal';
import { sortAssetsByWorth } from '@/lib/asset-sort';
import { portfolioHoldings } from '@/lib/portfolio-performance';
import { isInvestmentRecord } from '@/lib/comparison-profile';
import { UnassignedHoldings, useAccountTools } from '@/components/planning/accounts/account-tools';
import { convertAmount, marketEntry, marketRates, type MarketData } from '@/lib/market';
import { Segmented } from '@/components/presentation-foundation/segmented';
import { Pagination } from '@/components/presentation-foundation/pagination';
import type { PropertyTotals } from '@/lib/property-totals';
import { holdingGain, monthlyAssetIncome, type PricedHolding } from '@/lib/holding-figures';
import { depositToday } from '@/lib/deposit-interest';
import { pnlOf, type InvestmentPnl, type PnlTotals } from '@/lib/investment-pnl';
import { PortfolioPnl, pnlFact } from '@/components/investment-pnl/pnl-figure';
import { scrollBehavior } from '@/hooks/scroll-behavior';

type Props = {
 excludedCurrencies?:string[];
 accounts: HoldingAccount[]; accountsLoading:boolean; accountsError:string; onRetryAccounts:()=>void; onAddHolding:(kind:'Cash'|'Stock'|'Crypto',accountId:string)=>void;
 records: Entry[]; /** The planning read's records: the income plans of the assets (loading and failing with the accounts). */ plannedRecords: readonly Entry[]; currency: string; market: MarketData | null; /** The workspace's net worth (`lib/net-worth.ts`), the same one Overview shows. */ worth: NetWorth;
 forecast: ReturnType<typeof estimatedCashFlow>; forecastReady: boolean; loading: boolean; demo: boolean;
 onAdd: () => void; onEdit: (entry: Entry) => void; onTrack: (entry: Entry) => void; onDelete: (entry: Entry) => void; /** Retires a holding: its history stays and it leaves the lists. */ onClose?: (entry: Entry) => void;
 /** Opens the Tracker on Money invested for an asset (a purchase or a repair, paid from a cash account). */
 onInvest?: (entry: Entry) => void;
 quoteLabel: (entry: Entry) => string;
 /** Each property's rent and costs since 1 January in `currency`; null while they load. */
 propertyTotals?: Map<string, PropertyTotals> | null;
 /** What each holding earned since tracking began; null while the history loads or when it cannot be read. */
 pnl?: InvestmentPnl | null; pnlError?: boolean;
 /** Opens the Profit & loss tab. */ onShowPnl?: () => void;
 /** The kind a link asked for (the Dashboard's allocation rows): its assets are filtered and scrolled to, once per link. */ openKind?: string;
};

const assetsPerPage = 12;

/** A property's rent received, costs paid and what is left since 1 January; "—" while loading or without a rate. */
function PropertyYear({ totals, money }: { totals?: PropertyTotals; money: (amount: number) => string }) {
 const { t } = useLanguage();
 const shown = (amount: number) => totals && !totals.missing ? money(amount) : '—';
 const net = totals ? totals.income - totals.costs : 0;
 return <><div><dt>{t('Rent received this year')}</dt><dd>{shown(totals?.income ?? 0)}</dd></div>
  <div><dt>{t('Costs this year')}</dt><dd>{shown(totals?.costs ?? 0)}</dd></div>
  <div><dt>{t('Net this year')}</dt><dd className={totals && !totals.missing ? signTone(net) : undefined}>{totals?.missing ? t('Exchange rate unavailable.') : shown(net)}</dd></div></>;
}

/** A summary figure still loading: a bar where the amount will stand, never a dash that reads as "nothing". */
const figureLoading = <Skeleton className="h-7 w-28 max-w-full"/>;

/** What the rentals, businesses and interest-bearing holdings bring in a month; "—" with a note when one has no rate. */
function AssetIncome({ holdings, records = [], market, currency, waiting, error }: { holdings: readonly PricedHolding[]; /** The planning records, with the assets' income plans. */ records?: readonly Entry[]; market: MarketData | null; currency: string; /** The reads it needs: the holdings and the plans. */ waiting: boolean[]; error: string }) {
 const { t } = useLanguage(), loading = waiting.some(Boolean);
 const income = monthlyAssetIncome(holdings, depositToday().slice(0, 7), records, (amount, from) => convertAmount(amount, from, currency, marketRates(market)));
 if (error || !income.count) return null;
 const missing = !loading && income.amount === null;
 return <div><span>{t('Monthly income from assets')}</span><strong>{loading ? figureLoading : income.amount === null ? '—' : <AnimatedMoney value={income.amount} currency={currency}/>}</strong>{missing && <small>{t('Exchange rate unavailable.')}</small>}</div>;
}

type Translate = (key: string, values?: Record<string, string>) => string;
/** A card's one fact: what it earned since tracking began; before its history loads, or without one, the gain on its
 * unit price, then what it brings in, its interest rate or the share owned. */
function cardFact(record: Entry, earned: PnlTotals | null, shown: (amount: number) => string, { currency, locale, t }: { currency: string; locale: string; t: Translate }) {
 if (earned) return pnlFact(earned, currency, locale, t);
 const gain = holdingGain(record);
 if (gain !== null) return { label: t('Gain/loss'), value: shown(gain), tone: signTone(gain) };
 if ((record.estimated_monthly_income ?? 0) > 0) return { label: t('Estimated monthly income'), value: shown(record.estimated_monthly_income!) };
 if (interestKinds.includes(record.kind) && record.rate > 0) return { label: t('Annual interest'), value: formatPercent(record.rate, locale, 8) };
 return record.kind === 'Business' || ownedPercent(record) < 100 ? { label: t('Ownership'), value: formatPercent(ownedPercent(record), locale, 8) } : undefined;
}

/** What an owned asset's figure is made of, under its card: how many units at what value, and the share of the whole
 * that is the person's. The card's own figure is that share, so the note gives the number the card does not: the whole
 * value. Nothing for an asset owned in full and not counted. */
function OwnedNote({ record, shown }: { record: Entry; shown: (amount: number) => string }) {
 const { t, locale } = useLanguage();
 const percent = ownedPercent(record), counted = isCounted(record), shared = isShared(record);
 if (!counted && !shared) return null;
 return <small className="asset-owned-note">
  {counted && t('{quantity} {unit} × {value}', { quantity: formatNumber(record.quantity, locale, 8), unit: record.unit_label ?? '', value: shown(record.amount) })}
  {counted && shared && ' · '}
  {shared && t('You own {percent} of {amount}', { percent: formatPercent(percent, locale, 8), amount: shown(fullValue(record)) })}
  {shared && <OwnershipBar parts={ownershipParts(record, null)} size="sm"/>}
 </small>;
}

/** The co-owners in the card's details, each with their share. */
const coOwnerLine = (record: Entry, locale: string) => coOwnersOf(record).map(owner => `${owner.name} ${formatPercent(owner.percentage, locale, 8)}`).join(' · ');

/** What a holding brings in, in its details once profit and loss has taken the card's fact line. */
function EarningFacts({ record, shown }: { record: Entry; shown: (amount: number) => string }) {
 const { t, locale } = useLanguage();
 return <>{(record.estimated_monthly_income ?? 0) > 0 && <div><dt>{t('Estimated monthly income')}</dt><dd>{shown(record.estimated_monthly_income!)}</dd></div>}
  {interestKinds.includes(record.kind) && record.rate > 0 && <div><dt>{t('Annual interest')}</dt><dd>{formatPercent(record.rate, locale, 8)}</dd></div>}</>;
}

type KindLink = { openKind?: string; ready: boolean; hasCards: (kind: string) => boolean; onFilter: (kind: string) => void; holdings: RefObject<HTMLElement | null>; accounts: RefObject<HTMLElement | null> };
/** A link that names a kind lands on it once the records are in, once per link: filtered and scrolled to when it has
 * cards of its own, else at the accounts that hold it (never an empty filter). */
function useKindLink({ openKind, ready, hasCards, onFilter, holdings, accounts }: KindLink) {
 const [linked, setLinked] = useState<{ kind?: string; at: 'holdings' | 'accounts' | null }>({ at: null });
 if (ready && openKind !== linked.kind) {
  const loose = !!openKind && hasCards(openKind);
  setLinked({ kind: openKind, at: !openKind ? null : loose ? 'holdings' : 'accounts' });
  if (loose) onFilter(openKind!);
 }
 useEffect(() => { if (linked.at) (linked.at === 'holdings' ? holdings : accounts).current?.scrollIntoView({ block: 'start', behavior: scrollBehavior() }); }, [linked, holdings, accounts]);
}

export function AssetDashboard({ excludedCurrencies=[], accounts, accountsLoading, accountsError, onRetryAccounts, onAddHolding, records, plannedRecords, currency, market, worth, loading, demo, onAdd, onEdit, onTrack, onInvest, onDelete, onClose, quoteLabel, openKind, propertyTotals = null, pnl = null, pnlError = false, onShowPnl }: Props) {
 const { t, locale } = useLanguage();
 const [category, setCategory] = useState('all');
 const holdingsRef = useRef<HTMLElement>(null), accountsRef = useRef<HTMLElement>(null);
 const [layout, setLayout] = useState<'grid' | 'list'>('grid');
 const [assetPage, setAssetPage] = useState(1);
 const holdings = useMemo(() => sortAssetsByWorth(portfolioHoldings(records), record => marketEntry(record, currency, market)).map(original => ({ original, converted: marketEntry(original, currency, market) })), [records, currency, market]);
 const total = totalValue(holdings.flatMap(holding => holding.converted ? [holding.converted] : []));
 const categories = assetRecordKinds.map(kind => ({ kind, count: holdings.filter(h => h.original.kind === kind).length, amount: totalValue(holdings.flatMap(holding => holding.converted ? [holding.converted] : []), [kind]) })).filter(group => group.count).sort((a, b) => b.amount - a.amount);
 const groupedIds = new Set(records.filter(record=>accounts.some(account=>account.id===record.holding_account_id&&(record.kind===account.kind||record.kind==='Cash'))).map(record=>record.id));
 // Spending cash accounts are not holdings, so they stay out of the total above, but they are accounts: listed first.
 const cashAccounts = useMemo(() => records.filter(record => record.kind === 'Cash' && !record.holding_account_id && !isInvestmentRecord(record)).map(original => ({ original, converted: marketEntry(original, currency, market) })), [records, currency, market]);
 const accountRecords = [...cashAccounts, ...holdings.filter(({original})=>['Cash','Deposit'].includes(original.kind)&&!groupedIds.has(original.id))];
 const tools = useAccountTools();
 const otherHoldings = holdings.filter(({original})=>!['Cash','Deposit'].includes(original.kind)&&!groupedIds.has(original.id));
 const otherCategories = categories.map(group=>({...group,count:otherHoldings.filter(({original})=>original.kind===group.kind).length})).filter(group=>group.count);
 const filtered = otherHoldings.filter(({ original }) => category === 'all' || original.kind === category);
 // Twelve assets a page; choosing a category starts again at the first page.
 const pageCount = Math.max(1, Math.ceil(filtered.length / assetsPerPage));
 const page = Math.min(assetPage, pageCount);
 const visible = filtered.slice((page - 1) * assetsPerPage, page * assetsPerPage);
 const money = (amount: number, unit = currency) => formatMoney(amount, unit, locale);
 const counted = (key: string, count: number) => t(key, { count: formatNumber(count, locale, 0) });
 const selectCategory = (kind: string) => { setCategory(kind); setAssetPage(1); };
 const scrollTo = (target: HTMLElement | null) => target?.scrollIntoView({ block: 'start', behavior: scrollBehavior() });
 // Tapping a row in the allocation list moves the reader down to the filtered assets it now shows. A kind held only in
 // accounts (Cash, Deposit, holdings grouped under an account) has no card in that filter, so it moves to the accounts.
 const showCategory = (kind: string) => { if (otherCategories.some(group => group.kind === kind)) { selectCategory(kind); scrollTo(holdingsRef.current); } else scrollTo(accountsRef.current); };
 const clearFilters = () => { setCategory('all'); setAssetPage(1); };
 useKindLink({ openKind, ready: !loading, hasCards: kind => otherCategories.some(group => group.kind === kind), onFilter: selectCategory, holdings: holdingsRef, accounts: accountsRef });

 const renderCard = ({ original, converted }: (typeof holdings)[number]) => {
    // Every figure in the display currency; without a rate they read "—" with a note, never under the saved currency.
    const record = converted ?? original;
    const isAccount = ['Cash','Deposit'].includes(original.kind);
    const worth = value(record);
    const shown = (amount: number) => converted ? money(amount) : '—';
    // A quote the conversion or a live price changed is a calculation, read to the cent; the person's own keeps its decimals.
    const quote = !converted ? '—' : original.currency === currency && record.amount === original.amount ? formatMoney(record.amount, currency, locale, true) : formatConvertedQuote(record.amount, currency, locale);
    const hasQuote = unitPricedKinds.includes(record.kind);
    // What it earned since tracking began, from its history; before that loads, or without one, the gain on its unit price.
    const earned = pnlOf(pnl, [original.id]);
    const fact = cardFact(record, earned, shown, { currency, locale, t });
    return <AssetCard key={original.id} record={original} label={t(record.kind)} worth={shown(worth)} fact={fact}
     onOpen={isAccount ? tools ? () => tools.manage(original) : undefined : !demo && onInvest ? () => onInvest(original) : undefined} openLabel={t(isAccount ? 'View details for {name}' : 'Open Tracker for {name}', { name: original.name })}
     share={converted && total > 0 && !cashAccounts.some(cash => cash.original.id === original.id) ? worth / total * 100 : null} goal={isAccount ? accountGoal(original, value(original), { currency, locale, rates: marketRates(market) }) : undefined}
     note={converted ? <OwnedNote record={record} shown={shown}/> : <small>{t('Exchange rate unavailable.')}</small>}
     menu={<DropdownMenu><DropdownMenuTrigger asChild><Button size="icon" variant="ghost" aria-label={t('Actions for {name}', { name: original.name })}><Ellipsis size={18}/></Button></DropdownMenuTrigger><DropdownMenuContent align="end"><DropdownMenuItem onSelect={() => onEdit(original)}>{t('Edit {name}', { name: original.name })}</DropdownMenuItem>{!demo && <DropdownMenuItem onSelect={() => onTrack(original)}>{t('Open Tracker for {name}', { name: original.name })}</DropdownMenuItem>}{onClose && <DropdownMenuItem onSelect={() => onClose(original)}>{t('Close {name}', { name: original.name })}</DropdownMenuItem>}{!original.history_event_id && <DropdownMenuItem variant="destructive" onSelect={() => onDelete(original)}><Trash2 aria-hidden="true"/>{t('Delete {name}', { name: original.name })}</DropdownMenuItem>}</DropdownMenuContent></DropdownMenu>}
     detailsLabel={t(isAccount?'Account details':'Asset details')}
     details={<dl><div><dt>{t(cashAccounts.some(cash => cash.original.id === original.id) ? 'Start date' : 'Date / due date')}</dt><dd>{formatDate(original.date, locale)}</dd></div>{(record.kind === 'Business' || ownedPercent(record) < 100) && <div><dt>{t('Ownership')}</dt><dd>{formatPercent(ownedPercent(record), locale, 8)}</dd></div>}{coOwnersOf(record).length > 0 && <div><dt>{t('Co-owners')}</dt><dd>{coOwnerLine(record, locale)}</dd></div>}{earned && <EarningFacts record={record} shown={shown}/>}{hasQuote && <><div><dt>{t('Quantity')}</dt><dd>{formatNumber(record.quantity, locale)}</dd></div><div><dt>{t('Price per unit')}</dt><dd>{quote}</dd></div><div><dt>{t('Price source')}</dt><dd>{quoteLabel(record)}</dd></div></>}{original.kind === 'Property' && <PropertyYear totals={propertyTotals?.get(original.id)} money={money}/>}{original.currency !== currency && <div><dt>{t('Saved value')}</dt><dd>{money(value(original), original.currency)}</dd></div>}{original.notes && <div><dt>{t('Notes')}</dt><dd>{original.notes}</dd></div>}</dl>}/>;
   };

 return <div className="asset-dashboard" aria-busy={loading}>
  <section className="portfolio-summary" aria-label={t('Total assets')}>
   <div className="portfolio-summary-main">
    <div className="portfolio-summary-total">
     {/* Total assets less outstanding debt is the net worth below, the one Overview shows; the ⓘ names its three parts. */}
     <h2>{t('Total assets')}<InfoHint label={t('What total assets counts')}><dl className="info-hint-figures"><div><dt>{t('Holdings')}</dt><dd>{money(worth.holdings)}</dd></div><div><dt>{t('Cash accounts')}</dt><dd>{money(worth.cash)}</dd></div><div><dt>{t('Money owed to you')}</dt><dd>{money(worth.receivable)}</dd></div></dl></InfoHint></h2>
     <strong className="portfolio-summary-value">{loading ? <Skeleton className="h-10 w-44 max-w-full"/> : <AnimatedMoney value={worth.totalAssets} currency={currency}/>}</strong>
     <PartialTotal currencies={excludedCurrencies}/>
    </div>
    <div className="portfolio-summary-metrics"><div><span>{t('Outstanding debt')}</span><strong>{loading ? figureLoading : <AnimatedMoney value={worth.totalDebt} currency={currency}/>}</strong></div><div><span>{t('Net worth')}</span><strong>{loading ? figureLoading : <AnimatedMoney value={worth.netWorth} currency={currency}/>}</strong></div>
    <AssetIncome holdings={holdings} records={plannedRecords} market={market} currency={currency} waiting={[loading, accountsLoading]} error={accountsError}/>{onShowPnl && <PortfolioPnl pnl={loading ? null : pnl} error={pnlError} currency={currency} onOpen={onShowPnl}/>}</div>
   </div>
   <div className="portfolio-summary-allocation">
    <h3>{t('Asset allocation')}</h3>
    {/* A donut beside the list, so the split reads at a glance; a slice opens its kind like a row does. */}
    <div className="portfolio-allocation-body">{total > 0 && <AllocationDonut slices={categories} total={total} currency={currency} label={t('Holdings')} onSelect={showCategory}/>}
    <AssetAllocationList groups={categories} total={total} currency={currency} loading={loading} selected={category} onSelect={showCategory}/></div>
   </div>
  </section>

  <AssetAccounts ref={accountsRef} pnl={pnl} accounts={accounts} records={records} market={market} loading={accountsLoading || loading} error={accountsError} onRetry={onRetryAccounts} onAdd={onAddHolding} currency={currency} portfolioTotal={total} accountCount={accountRecords.length} onEdit={onEdit} onTrack={onTrack} demo={demo}>{accountRecords.map(renderCard)}</AssetAccounts>
  <UnassignedHoldings records={records}/>

  <section ref={holdingsRef} className="asset-holdings" aria-label={t('Assets & investments')}>
   <div className="asset-holdings-heading"><h2>{t('Other assets')}<Count value={otherHoldings.length} label={counted('{count} assets', otherHoldings.length)}/></h2><div className="asset-layout-switch" role="group" aria-label={t('Asset layout')}><Button variant="ghost" size="icon" aria-label={t('Card view')} aria-pressed={layout === 'grid'} onClick={() => setLayout('grid')}><LayoutGrid size={17}/></Button><Button variant="ghost" size="icon" aria-label={t('Compact view')} aria-pressed={layout === 'list'} onClick={() => setLayout('list')}><List size={18}/></Button></div></div>

   <Segmented className="asset-category-filters" label={t('Filter assets by category')} value={category} onChange={selectCategory} options={[{ value: 'all', label: <>{t('All assets')}<span aria-hidden="true">{formatNumber(otherHoldings.length, locale, 0)}</span><span className="sr-only">{counted('{count} assets', otherHoldings.length)}</span></> }, ...otherCategories.map(group => ({ value: group.kind, label: <><i style={{ '--asset-color': categoryColor(group.kind) } as CSSProperties}/>{t(group.kind)}<span aria-hidden="true">{formatNumber(group.count, locale, 0)}</span><span className="sr-only">{counted('{count} assets', group.count)}</span></> }))]}/>
   {category !== 'all' && <p className="asset-result-count" role="status">{t('{shown} of {total} assets', { shown: formatNumber(filtered.length, locale, 0), total: formatNumber(otherHoldings.length, locale, 0) })}<button onClick={clearFilters}>{t('Clear filters')}</button></p>}
   {loading ? <AssetCardsSkeleton label={t('Loading records…')} layout={layout}/> : !filtered.length ? <EmptyState icon={<Search size={26}/>} title={t(otherHoldings.length ? 'No matching assets' : 'A fresh start')} description={t(otherHoldings.length ? 'Try another category.' : 'Add your first asset to start building your portfolio.')}><Button variant="outline" onClick={otherHoldings.length ? clearFilters : onAdd}>{t(otherHoldings.length ? 'Clear filters' : 'Add your first record')}</Button></EmptyState> : <div className={'asset-card-grid asset-layout-' + layout}>{visible.map(renderCard)}</div>}
   {!loading && <Pagination label={t('Asset pages')} summary={t('Page {page} of {pages} · {count} records', { page: formatNumber(page, locale, 0), pages: formatNumber(pageCount, locale, 0), count: formatNumber(filtered.length, locale, 0) })} page={page} pageCount={pageCount} hasNext={page < pageCount} onPage={next => { setAssetPage(next); holdingsRef.current?.scrollIntoView({ block: 'start' }); }}/>}
  </section>
 </div>;
}
