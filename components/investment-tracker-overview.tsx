"use client";
import { useState } from 'react';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useLanguage } from '@/components/language-provider';
import { InfoHint } from '@/components/presentation-foundation/info-hint';
import { StatTile, StatTiles } from '@/components/presentation-foundation/stat-tile';
import { signTone } from '@/components/presentation-foundation/tone';
import { SeriesLegend, toggleKey } from '@/components/presentation-foundation/series-legend';
import { Segmented } from '@/components/presentation-foundation/segmented';
import { ChartSkeleton } from '@/components/presentation-foundation/loading-placeholder';
import { times } from '@/components/presentation-foundation/skeleton-kit';
import { chartAxis, chartColors, chartDot, chartGrid, chartHeight, chartLine, chartMargin, chartTooltip, chartValueAxis, distinctMoneyTick, leadLine } from '@/components/presentation-foundation/chart';
import { formatConvertedQuote, formatDate, formatMoney, formatMonthYear, formatNumber, formatPercent, formatSignedMoney, formatSignedPercent } from '@/lib/format';
import { niceAxis } from '@/lib/chart-scale';
import { categoryColor } from '@/lib/category-colors';
import { historyChartDate, historyPerformance, historySeries, historyValueLabel, isLendingKind, linkedPaymentKinds, type HistoryEvent, type TrackerEvent } from '@/lib/investment-history';
import { depositInterest, depositProjection, depositToday } from '@/lib/deposit-interest';
import { isHolding } from '@/lib/asset-movements';
import { fullValue, interestCompounding, interestKinds, isCounted, ownedPercent, type Entry } from '@/lib/finance';
import { isShared, ownershipParts, type OwnershipPart } from '@/lib/co-owners';
import { OwnershipBreakdown } from '@/components/presentation-foundation/ownership-breakdown';
import { InvestmentValueChart } from '@/components/investment-value-chart';
import type { MovementDraft } from '@/components/planning/asset-movement-dialog';
import { PerformanceChart, PerformanceTiles } from '@/components/investment-performance';
import { endingAt, quotedFigures, type HoldingPerformance } from '@/lib/holding-performance';

type Point=ReturnType<typeof historySeries>['points'][number];
type SeriesKey='balance'|'contributions'|'receipts'|'costs'|'net';
/** What the chart plots: the value with the money put in, or the running income, costs and net on an axis of their own. */
type ChartView='value'|'profit';
const day=86400000;
/** Performance figures belong to what is owned and valued: not to money owed, and not to a cash balance. */
const tracksReturn=(kind:string)=>!isLendingKind(kind)&&kind!=='Cash';
/** A unit-priced holding's saved average cost per unit (`cost`), once it has units and a cost: null otherwise. */
const averageBuyPrice=(record:Entry)=>isHolding(record)&&Number(record.quantity)>0&&Number(record.cost)>0?Number(record.cost):null;
/** The tiles a record shows: the lead figure, the two performance figures where they apply, the average buy price of
 * a holding that has one, and its two totals. */
const tileCount=(record:Entry)=>record.kind==='Cash'?1:(tracksReturn(record.kind)?5:3)+(averageBuyPrice(record)===null?0:1);

/** A kind's two running totals: what a loan has repaid and added, a mortgage's principal and interest, an asset's income and costs. */
function historyTotals(kind:string,stats:ReturnType<typeof historySeries>):[string,number|null][]{
 if(kind==='Cash')return [];
 if(kind==='Mortgage')return [['Principal repaid',stats.principal],['Interest paid',stats.interest]];
 return isLendingKind(kind)?[['Repayments recorded',stats.repayments],['Additions recorded',stats.additions]]:[['Income received',stats.receipts],['Expense paid',stats.expenses]];
}

/** The key figures: the latest value across the row, then how the asset has done and what it has paid or cost. */
function TrackerTiles({record,events,marketPrice}:{record:Entry;events:TrackerEvent[];marketPrice:number|null}){
 const {t,locale}=useLanguage();
 const stats=historySeries(events),performance=historyPerformance(events);
 const lending=isLendingKind(record.kind);
 const money=(amount:number|null)=>amount===null?'—':formatMoney(amount,record.currency,locale);
 const signed=(amount:number|null)=>amount===null?'—':formatSignedMoney(amount,record.currency,locale);
 const lead=lending||record.kind==='Cash'||interestKinds.includes(record.kind)?historyValueLabel(record.kind):'Latest tracked value (your share)';
 const shared=!lending&&stats.fullBalance!==null&&stats.ownership<100;
 const performs=tracksReturn(record.kind);
 // One value is a starting point: change and return need a second one, so the dash says what it waits for.
 const waiting=performance.change===null&&stats.balance!==null?<p>{t('Add a second value to see this.')}</p>:null;
 return <StatTiles columns="auto">
  <StatTile label={t(lead)} value={money(stats.balance)}>{isCounted(record)&&stats.quantity!==null&&stats.unitValue!==null&&<p>{t('{quantity} {unit} × {value}',{quantity:formatNumber(stats.quantity,locale,8),unit:record.unit_label??'',value:money(stats.unitValue)})}</p>}{shared&&<p>{t('Full value {amount} · you own {percent}',{amount:money(stats.fullBalance),percent:formatPercent(stats.ownership,locale)})}</p>}</StatTile>
  {performs&&<StatTile label={t('Value change')} value={signed(performance.change)} tone={signTone(performance.change)} hint={waiting}>{performance.changePercent!==null&&performance.firstDate&&<p>{t('{percent} since {date}',{percent:formatSignedPercent(performance.changePercent,locale),date:formatDate(performance.firstDate,locale)})}</p>}</StatTile>}
  {performs&&<StatTile label={t('Total return')} value={signed(performance.result)} tone={signTone(performance.result)} hint={<><p>{t('Value change plus income received, minus expenses paid and net contributions, since the first tracked value.')}</p>{waiting}</>}/>}
  <AverageBuyPrice record={record} price={todayPrice(marketPrice,stats.unitValue,record)}/>
  {historyTotals(record.kind,stats).map(([label,amount])=><StatTile key={label} label={t(label)} value={money(amount)}/>)}
 </StatTiles>;
}

/** A quoted stock, coin or metal: what it is worth at today's price, what its units cost and the difference, then its
 * average buy price and its two totals. A tracked value goes stale with the price, so it is not the lead here. */
function MarketTiles({record,events,price}:{record:Entry;events:TrackerEvent[];price:number}){
 const {t,locale}=useLanguage();
 const stats=historySeries(events),figures=quotedFigures(record,price);
 const units=Number(record.quantity)*ownedPercent(record)/100;
 return <StatTiles columns="auto">
  <PerformanceTiles {...figures} currency={record.currency}><p>{t('{quantity} × {price}',{quantity:formatNumber(units,locale,8),price:formatConvertedQuote(price,record.currency,locale)})}</p></PerformanceTiles>
  <AverageBuyPrice record={record} price={price}/>
  {historyTotals(record.kind,stats).map(([label,amount])=><StatTile key={label} label={t(label)} value={amount===null?'—':formatMoney(amount,record.currency,locale)}/>)}
 </StatTiles>;
}

/** What one unit is worth today: the market's live price when the holding is quoted, else the latest tracked unit
 * value, else the holding's saved price per unit (`amount`). A tracked value is only as fresh as its last update, so it
 * never stands in for a live quote. */
const todayPrice=(market:number|null,tracked:number|null,record:Entry)=>market!==null&&market>0?market:tracked??(Number(record.amount)>0?Number(record.amount):null);
/** What one unit cost on average across the buys, beside what one is worth today. Both read as quotes, to the
 * currency's minor unit (or four significant digits below one), never a calculation tail such as 51,069.90682132. */
function AverageBuyPrice({record,price}:{record:Entry;price:number|null}){
 const {t,locale}=useLanguage();
 const average=averageBuyPrice(record);
 if(average===null)return null;
 return <StatTile label={t('Average buy price')} value={formatConvertedQuote(average,record.currency,locale)}>{price!==null&&<p>{t('Price today: {price}',{price:formatConvertedQuote(price,record.currency,locale)})}</p>}</StatTile>;
}

/** Who owns the asset and what each share is worth, when it is shared: the bar, then a row per owner with the value
 * of their share and, once income or costs are tracked, their part of the net. The tracked income and costs are the
 * person's own share, so a co-owner's part is that net scaled by their share against the person's. */
function TrackerOwners({record,events}:{record:Entry;events:TrackerEvent[]}){
 const {t,locale}=useLanguage();
 if(!isShared(record))return null;
 const stats=historySeries(events);
 const full=stats.fullBalance??fullValue(record);
 const parts=ownershipParts(record,full);
 const mine=ownedPercent(record);
 const net=stats.receipts===null?null:stats.receipts-stats.expenses;
 const money=(amount:number)=>formatMoney(amount,record.currency,locale);
 const netOf=(part:OwnershipPart)=>net===null||mine<=0?'—':formatSignedMoney(part.role==='you'?net:net*part.percentage/mine,record.currency,locale);
 return <section className="tracker-owners" aria-labelledby={`owners-${record.id}`}>
  <h3 id={`owners-${record.id}`}>{t('Owners')}<InfoHint><p>{t('Each share of the latest full value. Net income is income received minus expenses paid, split in proportion to the shares.')}</p></InfoHint></h3>
  <OwnershipBreakdown parts={parts} money={money} extra={net!==null&&(stats.receipts!==0||stats.expenses!==0)?{label:t('Net income'),value:netOf}:undefined}/>
 </section>;
}

/** A deposit's interest estimate; how it is worked out sits behind its ⓘ. */
function DepositEstimate({record,events}:{record:Entry;events:TrackerEvent[]}){
 const {t,locale}=useLanguage();
 const money=(amount:number)=>formatMoney(amount,record.currency,locale);
 // A deposit has no linked payments, so every amount of its history is known.
 const ledger=events.filter((event):event is HistoryEvent=>event.amount!==null);
 const compounding=interestCompounding(record);
 const projection=depositProjection(ledger,record.rate,undefined,compounding,record.date);
 return <div className="ownership-summary">
  <p>{t('Estimated interest for {month}: {amount}',{month:formatMonthYear(depositToday().slice(0,7),locale),amount:money(depositInterest(ledger,record.rate,undefined,compounding,record.date))})}<InfoHint><p>{t(({monthly:'Monthly compounding',daily:'Daily compounding',none:'No compounding'})[compounding??'monthly'])}. {t('Top-ups and withdrawals affect interest from their recorded date. Estimates use the current annual rate. A confirmed balance or interest credit replaces the projection.')}</p><p>{t('Estimates start at the first dated balance. Record confirmed capitalized interest to update the available balance. Projections are not spendable cash.')}</p></InfoHint></p>
  <p>{t('Estimated balance including interest')}: {money(projection.total)}</p>
 </div>;
}

/** Whether the history has income or costs to show: a Profit view is offered only then. */
const earns=(kind:string,points:readonly Point[])=>tracksReturn(kind)&&points.some(point=>!!point.receipts||!!point.costs);

/** The lines a view draws. Value: the value always, money put in where the history has any. Profit: the income
 * received; once there are costs, the net (income received minus expenses paid) leads, with income and costs beside it. */
function chartSeries(kind:string,points:readonly Point[],view:ChartView){
 const moved=(key:'contributions'|'receipts'|'costs')=>tracksReturn(kind)&&points.some(point=>!!point[key]);
 const income={key:'receipts' as SeriesKey,label:'Income received',type:'stepAfter' as const,look:{...chartLine,stroke:chartColors.income}};
 // With no costs the net is the income itself: one line, not two drawn on top of each other.
 if(view==='profit')return moved('costs')?[
  {key:'net' as SeriesKey,label:'Net income',type:'stepAfter' as const,look:leadLine},
  ...(moved('receipts')?[income]:[]),
  {key:'costs' as SeriesKey,label:'Expense paid',type:'stepAfter' as const,look:{...chartLine,stroke:chartColors.loss,strokeDasharray:'5 4'}},
 ]:[{...income,look:{...income.look,strokeWidth:leadLine.strokeWidth}}];
 return [
  {key:'balance' as SeriesKey,label:historyValueLabel(kind),type:'linear' as const,look:{...leadLine,stroke:'var(--primary)',dot:chartDot}},
  ...(moved('contributions')?[{key:'contributions' as SeriesKey,label:'Net contributions',type:'stepAfter' as const,look:{...chartLine,stroke:categoryColor('Property'),strokeDasharray:'5 4'}}]:[]),
 ];
}

/** The dated values as a line, with what was put in beside it; where the asset earns or costs, a switch above the
 * chart turns it to the running income, costs and net, scaled to those amounts so they never sit flat under the value.
 * A lone value is a dot on a bounded axis. */
function TrackerChart({record,points}:{record:Entry;points:Point[]}){
 const {t,locale}=useLanguage();
 const [hidden,setHidden]=useState<string[]>([]);
 const [picked,setView]=useState<ChartView>('value');
 const profitable=earns(record.kind,points),view=profitable?picked:'value';
 const series=chartSeries(record.kind,points,view),drawn=series.filter(item=>!hidden.includes(item.key));
 // The Profit axis always shows zero, so a gain reads above it and a loss below.
 const axis=niceAxis([...(view==='profit'?[0]:[]),...points.flatMap(point=>drawn.map(item=>point[item.key])).filter((value):value is number=>typeof value==='number'&&Number.isFinite(value))]);
 const first=points[0].timestamp,last=points.at(-1)!.timestamp;
 const dateLabel=(date:unknown)=>formatDate(historyChartDate(Number(date)),locale);
 return <div className="tracker-chart" role="group" aria-label={t('Investment history chart')}>
  {profitable&&<Segmented label={t('Chart view')} options={[{value:'value' as ChartView,label:t('Value')},{value:'profit' as ChartView,label:t('Profit')}]} value={view} onChange={setView}/>}
  {view==='value'?<InvestmentValueChart label="Investment history chart" height={chartHeight.compact} currency={record.currency} points={points.map(point=>({date:point.date,balance:point.balance,contributions:point.contributions}))} series={drawn.map(item=>({key:item.key,label:t(item.label),color:item.look.stroke,dash:'strokeDasharray' in item.look?item.look.strokeDasharray:undefined,primary:item.key==='balance'}))}/>:<ResponsiveContainer width="100%" height={chartHeight.compact}><LineChart data={points} margin={chartMargin} accessibilityLayer>
   <CartesianGrid {...chartGrid}/>
   <XAxis dataKey="timestamp" type="number" scale="time" domain={[first,last===first?first+day:last]} ticks={last===first?[first]:undefined} tickFormatter={dateLabel} minTickGap={80} {...chartAxis}/>
   <YAxis domain={axis.domain} ticks={axis.ticks} tickFormatter={distinctMoneyTick(axis.ticks,record.currency,locale)} {...chartValueAxis}/>
   <Tooltip {...chartTooltip} labelFormatter={dateLabel} formatter={value=>value===null||value===undefined?'—':formatMoney(Number(value),record.currency,locale)}/>
   {drawn.map(item=><Line key={item.key} type={item.type} dataKey={item.key} name={t(item.label)} {...item.look} connectNulls={false}/>)}
  </LineChart></ResponsiveContainer>}
  <SeriesLegend items={series.map(item=>({key:item.key,label:t(item.label),swatch:<i style={{background:item.look.stroke}}/>}))} hidden={hidden} onToggle={key=>setHidden(previous=>toggleKey(previous,key))}/>
 </div>;
}

/** What the record lets the person do from its tracker, as one row that wraps. */
function TrackerActions({record,busy,onMovement,onPayment,onAddEntry}:{record:Entry;busy:boolean;onMovement:(movement:MovementDraft)=>void;onPayment:()=>void;onAddEntry?:(direction:'income'|'expense')=>void}){
 const {t}=useLanguage();
 // Money moves in and out of a bank deposit alone: a bill or bond is bought once (`record_asset_movement` refuses them).
 const movable=record.kind==='Deposit';
 // Units at a quoted price: stocks, crypto, metals and vested equity are bought and sold by quantity.
 const trades=movable||isHolding(record);
 // A business's or a property's income and expenses are ordinary transactions that name it: the normal forms open.
 const entries=!!onAddEntry&&linkedPaymentKinds.includes(record.kind);
 if(!trades&&!entries&&record.kind!=='Cash'&&record.kind!=='Mortgage')return null;
 return <div className="entry-actions">
  {entries&&<Button type="button" variant="outline" disabled={busy} onClick={()=>onAddEntry('income')}>{t('Add income')}</Button>}
  {entries&&<Button type="button" variant="outline" disabled={busy} onClick={()=>onAddEntry('expense')}>{t('Add expense')}</Button>}
  {record.kind==='Cash'&&<Button type="button" variant="outline" disabled={busy} onClick={()=>onMovement({kind:'transfer',source_id:record.id})}>{t('Transfer money')}</Button>}
  {trades&&<Button variant="outline" onClick={()=>onMovement({kind:movable?'transfer':'buy',target_id:record.id})}>{t(movable?'Top-up':'Buy')}</Button>}
  {trades&&<Button variant="outline" onClick={()=>onMovement({kind:movable?'transfer':'sell',source_id:record.id})}>{t(movable?'Withdraw':'Sell / convert')}</Button>}
  {movable&&<Button variant="outline" onClick={()=>onMovement({kind:'interest',source_id:record.id})}>{t('Record capitalized interest')}</Button>}
  {record.kind==='Mortgage'&&<Button type="button" variant="outline" disabled={busy} onClick={onPayment}>{t('Record payment')}</Button>}
 </div>;
}

/** The Overview while the history loads: the kind's tiles and the chart with its legend, in their loaded places (a
 * stock, coin or metal draws two lines, market value and invested). */
function OverviewSkeleton({record,label,owners,views}:{record:Entry;label:string;/** Rows of the Owners table, 0 when the asset is not shared. */owners:number;/** Whether the chart shows its Value / Profit switch. */views:boolean}){
 return <div role="status" aria-busy="true" className="tracker-overview"><span className="sr-only">{label}</span>
  <div className="stat-tiles" data-columns="auto" aria-hidden="true">{times(tileCount(record)).map(tile=><article className="stat-tile" key={tile}><Skeleton className="h-[18px] w-24"/><Skeleton className={tile?'h-[18px] w-20 max-w-full':'h-[30px] w-40 max-w-full'}/></article>)}</div>
  {owners>0&&<div className="tracker-owners" aria-hidden="true"><Skeleton className="h-[18px] w-20"/><div className="ownership-breakdown"><Skeleton className="h-2 w-full rounded-full"/>{times(owners+1).map(row=><Skeleton key={row} className="h-[18px] w-full"/>)}</div></div>}
  <div className="tracker-chart" aria-hidden="true">{views&&<div className="segmented">{times(2).map(option=><span className="page-tab-skeleton" key={option}><Skeleton className="h-4 w-12"/></span>)}</div>}<ChartSkeleton height={chartHeight.compact}/><div className="comparison-legend">{times(isHolding(record)?2:1).map(item=><Skeleton key={item} className={isHolding(record)?'h-8 w-32 rounded-full':'h-8 w-36 rounded-full'}/>)}</div></div>
 </div>;
}

type Props={record:Entry;events:TrackerEvent[];/** One unit's live market price in the record's currency, when it is quoted. */marketPrice?:number|null;/** Invested against market value over time (a quoted holding): undefined while it loads, null without it. */performance?:HoldingPerformance|null;loading:boolean;busy:boolean;onMovement:(movement:MovementDraft)=>void;onPayment:()=>void;/** Opens the normal income or expense form with this business or property chosen. */onAddEntry?:(direction:'income'|'expense')=>void};

/** The tracker's Overview tab: the figures, the chart, then the record's own actions. */
export function TrackerOverview({record,events,marketPrice=null,performance,loading,busy,onMovement,onPayment,onAddEntry}:Props){
 const {t}=useLanguage();
 const stats=historySeries(events);
 // A stock, coin or metal with a live price reads at that price: invested against market value, today and over time.
 const quoted=isHolding(record)&&marketPrice!==null&&marketPrice>0;
 return <>
  {loading?<OverviewSkeleton record={record} label={t('Loading history…')} owners={isShared(record)?ownershipParts(record,null).length:0} views={linkedPaymentKinds.includes(record.kind)}/>:<div className="tracker-overview">
   {quoted?<MarketTiles record={record} events={events} price={marketPrice}/>:<TrackerTiles record={record} events={events} marketPrice={marketPrice}/>}
   <TrackerOwners record={record} events={events}/>
   {interestKinds.includes(record.kind)&&<DepositEstimate record={record} events={events}/>}
   {stats.missing&&<p className="muted">{t('Exchange rate unavailable.')}</p>}
   {quoted&&performance!==null?<PerformanceChart performance={performance&&endingAt(performance,quotedFigures(record,marketPrice))} currency={record.currency}/>:stats.points.length>0&&<TrackerChart record={record} points={stats.points}/>}
  </div>}
  <TrackerActions record={record} busy={busy} onMovement={onMovement} onPayment={onPayment} onAddEntry={onAddEntry}/>
 </>;
}
