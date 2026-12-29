"use client";
import { useLanguage } from '@/components/language-provider';
import { formatDate, formatMoney, formatSignedMoney } from '@/lib/format';
import { movePrefix } from '@/lib/hypothetical-net-worth';
import { signTone } from '@/components/presentation-foundation/tone';
import { categoryColor } from '@/lib/category-colors';
import { benchmarkUnitPrice } from '@/lib/investment-comparison';
import { CashLines } from '@/components/net-worth-cash-lines';
import type { CashLine } from '@/lib/cash-lines';
import type { BenchmarkData } from '@/lib/benchmark-data';
import type { FundingDetail } from '@/lib/investment-benchmarks';
import type { receivedIncome } from '@/lib/income-history';
import { Fragment, type ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import { DrawerLink } from '@/components/presentation-foundation/drawer-link';
import { activityLink, moveLink, type MoveLink } from '@/lib/net-worth-move-links';

type Receipt=ReturnType<typeof receivedIncome>[number];
type Point={date:string;contributed?:number;/** What purchases took from investment income up to the day. */fromIncome?:number;[key:string]:string|number|null|undefined};
type Props={fundingDetails?:FundingDetail[];marketHistory?:BenchmarkData|null;openingNetWorth?:{date:string;amount:number};active?:boolean;payload?:readonly {payload?:Point}[];receipts:Receipt[];currency:string;series:{key:string;label:string;color:string;quotes?:{key:string;symbol:string}[]}[];/** In the pinned details (not the hover card) each line opens the page that explains it. */linked?:boolean;/** The records that moved cash on each drawn day (`cashLinesByDay`), listed under the day's Cash figure. */cash?:ReadonlyMap<string,CashLine[]>};
/** A details line; with a link the whole line opens its page, marked by a chevron at its end and named in its label. */
function DetailRow({link,children,label}:{link:MoveLink|null;children:ReactNode;label:string}){
 const {t}=useLanguage();
 if(!link)return <div className="portfolio-tooltip-row">{children}</div>;
 const page=t(link.label,{name:link.page?t(link.page):''});
 return <DrawerLink href={link.href} className="portfolio-tooltip-row detail-row-link" aria-label={`${label} · ${page}`}>{children}<ChevronRight className="detail-row-chevron" aria-hidden/></DrawerLink>;
}
/** What moved net worth that day, by kind of record, with the records behind Cash under it. */
function Moves({moves,date,currency,cashLines,linked}:{moves:{kind:string;amount:number}[];date:string;currency:string;cashLines:readonly CashLine[]|null;linked:boolean}){
 const {t,locale}=useLanguage();
 return <section className="net-worth-moves"><h4>{t('What changed your net worth')}</h4>{moves.map(move=><Fragment key={move.kind}><DetailRow label={t(move.kind)} link={linked?moveLink(move.kind,date):null}><i style={{background:categoryColor(move.kind)}}/><div><strong>{t(move.kind)}</strong></div><b className={signTone(move.amount)}>{formatSignedMoney(move.amount,currency,locale)}</b></DetailRow>{move.kind==='Cash'&&cashLines&&<CashLines change={move.amount} lines={cashLines} currency={currency} linked={linked}/>}</Fragment>)}</section>;
}
/** The records listed under the day's Cash figure; null on a day that shows none. */
const cashListed=(cash:Props['cash'],moves:readonly {kind:string}[],date:string)=>cash&&moves.some(move=>move.kind==='Cash')?cash.get(date)??[]:null;
/** The day's activity without the spending already listed under Cash, so no record is listed twice. */
function withoutListed<T extends {id:string}>(activity:T[],cashLines:readonly CashLine[]|null){
 const listed=new Set(cashLines?.flatMap(line=>line.transactionIds.map(id=>'expense:'+id)));
 return activity.filter(item=>!listed.has(item.id));
}
export function BenchmarkTooltip({active,payload,receipts,currency,series,openingNetWorth,marketHistory,fundingDetails,linked=false,cash}:Props){
 const {t,locale}=useLanguage();
 const point=payload?.[0]?.payload;
 if(!active||!point)return null;
 // Money invested in all: what funded the benchmarks, and the purchases investment income paid for, which never do.
 const fromIncome=typeof point.fromIncome==='number'?point.fromIncome:0;
 // Quotes are USD closes for the hovered day; a missing or stale quote shows a dash.
 const unitPrice=(key:string)=>marketHistory?.prices[key]?benchmarkUnitPrice(marketHistory.prices[key],point.date,'USD',marketHistory.fx):null;
 // What moved net worth since the chart's previous day, largest first: each kind of record, debts together.
 const moves=Object.entries(point).flatMap(([key,amount])=>key.startsWith(movePrefix)&&typeof amount==='number'?[{kind:key.slice(movePrefix.length),amount}]:[]).sort((a,b)=>Math.abs(b.amount)-Math.abs(a.amount));
 const activity=(fundingDetails??receipts).filter(receipt=>receipt.date===point.date&&(!openingNetWorth||receipt.date>openingNetWorth.date));
 const cashLines=cashListed(cash,moves,point.date);
 const funding=withoutListed<(typeof activity)[number]>(activity,cashLines);
 return <div className="portfolio-tooltip benchmark-tooltip" onMouseMove={event=>event.stopPropagation()} onTouchMove={event=>event.stopPropagation()} onWheel={event=>event.stopPropagation()}>
  <header><span>{formatDate(point.date,locale)}</span>{series.map(item=><div className="portfolio-tooltip-row" key={item.key}><i style={{background:item.color}}/><div><strong>{item.label}</strong>{item.quotes?.map(quote=>{const price=unitPrice(quote.key);return <span key={quote.key}>{t('{symbol} price (USD)',{symbol:quote.symbol})}: {price===null?'—':formatMoney(price,'USD',locale,true)}</span>;})}</div><b>{typeof point[item.key]==='number'?formatMoney(point[item.key] as number,currency,locale):'—'}</b></div>)}</header>
  <div className="portfolio-tooltip-body" tabIndex={0} role="region" aria-label={t(fundingDetails?'Investment activity on this date':'Income invested on this date')} onKeyDown={event=>{if(event.key!=='Escape')event.stopPropagation();}}>
   <p className="portfolio-tooltip-note">{t('Total funding invested by this date')} <strong>{typeof point.contributed==='number'?formatMoney(point.contributed+fromIncome,currency,locale):'—'}</strong></p>
   {fromIncome>=.5&&<p className="portfolio-tooltip-note">{t('Paid from investment income')} <strong>{formatMoney(fromIncome,currency,locale)}</strong></p>}
   {openingNetWorth&&point.date>=openingNetWorth.date&&<p className="portfolio-tooltip-note">{t('Opening net worth invested')} · {formatDate(openingNetWorth.date,locale)} <strong>{formatMoney(openingNetWorth.amount,currency,locale)}</strong></p>}
   {moves.length>0&&<Moves moves={moves} date={point.date} currency={currency} cashLines={cashLines} linked={linked}/>}
   {(funding.length>0||!activity.length)&&<section><h4>{t(fundingDetails?'Investment activity on this date':'Income invested on this date')}</h4>{funding.length?funding.map(receipt=><DetailRow key={receipt.id} label={receipt.id==='opening'?t(receipt.name):receipt.name} link={linked?activityLink(receipt):null}><i style={{background:categoryColor('kind' in receipt&&receipt.kind?receipt.kind:'Other income')}}/><div><strong>{receipt.id==='opening'?t(receipt.name):receipt.name}</strong><span>{'source' in receipt&&receipt.source==='expense'?t('Expense funding')+' · '+t(receipt.kind??'Other expense'):'source' in receipt&&receipt.source==='opening'?t('Recorded value · purchase not recorded'):t('principal' in receipt?'Principal repaid':fundingDetails?'Fresh investment funding':'Income received and invested')}</span></div><b>{formatMoney('principal' in receipt&&typeof receipt.principal==='number'?receipt.principal:receipt.amount,receipt.currency,locale)}</b>{'reused' in receipt&&receipt.reused>0&&<small>{t('Transferred from an existing investment')}: {formatMoney(receipt.reused,receipt.currency,locale)}</small>}{'fromIncome' in receipt&&typeof receipt.fromIncome==='number'&&receipt.fromIncome>0&&<small>{t('Paid from investment income')}: {formatMoney(receipt.fromIncome,receipt.currency,locale)}</small>}</DetailRow>):<p className="portfolio-tooltip-note">{t(fundingDetails?'No new investment funding on this date.':'No new income invested on this date.')}</p>}</section>}
  </div>
 </div>;
}
