"use client";
import { useEffect,useRef,useState,type ReactNode } from 'react';
import { groupPeriodRows,investmentPeriodTotals,type PeriodRow,type PeriodRowGroup } from '@/lib/investment-period';
import type { FundingScope } from '@/lib/investment-benchmarks';
import { useLanguage } from '@/components/language-provider';
import { formatDate,formatMoney,formatNumber } from '@/lib/format';
import { Popover,PopoverTrigger,PopoverContent } from '@/components/ui/popover';
import { AnimatedMoney } from '@/components/presentation-foundation/animated-money';
import { ChevronDown,ChevronRight } from 'lucide-react';
/** What a line of the details can open: a transaction's details, or a holding's history. */
export type PeriodOpener={transaction?:(id:string)=>void;holding?:(id:string)=>void};
/** One line of the details: a button that opens the transaction or the holding it came from, when it can. */
/** Inside a group the name is the group's, so a row leads with its date. */
function DetailsRow({row,money,opener,nested}:{row:PeriodRow;money:(value:number|null)=>string;opener?:PeriodOpener;nested?:boolean}){
 const {t,locale}=useLanguage();
 const date=formatDate(row.date,locale);
 const facts=nested?[row.detail&&t(row.detail)]:[date,row.detail&&t(row.detail),row.investment!==row.name&&row.investment,row.household&&t('Household')];
 const line=facts.filter(Boolean).join(' · ');
 const body=<><div><strong>{nested?date:row.name}</strong>{line&&<span>{line}</span>}</div><b>{money(row.amount)}</b></>;
 const {transactionId,holdingId}=row;
 const open=transactionId&&opener?.transaction?()=>opener.transaction?.(transactionId):holdingId&&opener?.holding?()=>opener.holding?.(holdingId):null;
 if(!open)return <div className="portfolio-tooltip-row">{body}</div>;
 return <button type="button" className="portfolio-tooltip-row detail-row-link" aria-label={t(transactionId?'View details for {name}':'Open {name}',{name:row.name})} onClick={open}>{body}<ChevronRight className="detail-row-chevron" aria-hidden/></button>;
}
/** Entries with one name: one line with their total and count, which opens to show each dated entry. */
export function DetailsGroup({group,money,opener}:{group:PeriodRowGroup;money:(value:number|null)=>string;opener?:PeriodOpener}){
 const {t,locale}=useLanguage();
 const [open,setOpen]=useState(false);
 const [row]=group.rows;
 if(group.rows.length===1)return <DetailsRow row={row} money={money} opener={opener}/>;
 const dates=group.from===group.to?formatDate(group.from,locale):`${formatDate(group.from,locale)} – ${formatDate(group.to,locale)}`;
 const line=[t('{count} entries',{count:formatNumber(group.rows.length,locale,0)}),dates,row.investment!==row.name&&row.investment,row.household&&t('Household')].filter(Boolean).join(' · ');
 return <div className="period-group" data-open={open||undefined}><button type="button" className="portfolio-tooltip-row detail-row-link" aria-expanded={open} onClick={()=>setOpen(value=>!value)}><div><strong>{group.name}</strong><span>{line}</span></div><b>{money(group.amount)}</b><ChevronDown className="detail-row-chevron period-group-chevron" aria-hidden/></button>{open&&<div className="period-group-rows">{group.rows.map((item,index)=><DetailsRow key={index} row={item} money={money} opener={opener} nested/>)}</div>}</div>;
}
function AmountDetails({label,amount,rows,currency,open,onOpenChange,opener}:{label:string;amount:number|null;rows:PeriodRow[];currency:string;open:boolean;onOpenChange:(open:boolean)=>void;opener?:PeriodOpener}){
 const {t,locale}=useLanguage();
 // Opening a row closes the details, so the dialog it opens is not covered.
 const closing=(open?:(id:string)=>void)=>open&&((id:string)=>{onOpenChange(false);open(id);});
 const rowOpener=opener&&{transaction:closing(opener.transaction),holding:closing(opener.holding)};
 const timer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined);
 // Hover opens the details without moving focus. Return focus to the amount only when
 // it moved into the details; otherwise closing would draw a keyboard focus ring on it.
 const focusedInside=useRef(false);
 useEffect(()=>()=>clearTimeout(timer.current),[]);
 const enter=()=>{clearTimeout(timer.current);onOpenChange(true);};
 const leave=()=>{timer.current=setTimeout(()=>onOpenChange(false),200);};
 const money=(value:number|null)=>value===null?'—':formatMoney(value,currency,locale);
 const groups=new Map<string,PeriodRow[]>();for(const row of rows)groups.set(row.category,[...(groups.get(row.category)??[]),row]);
 return <div><span>{t(label)}</span><Popover open={open} onOpenChange={onOpenChange}><PopoverTrigger asChild><button type="button" className="period-amount" onMouseEnter={enter} onMouseLeave={leave} aria-label={t(label)}><strong>{amount===null?'—':<AnimatedMoney value={amount} currency={currency}/>}</strong></button></PopoverTrigger><PopoverContent align="start" className="period-details portfolio-tooltip" onOpenAutoFocus={event=>{event.preventDefault();focusedInside.current=false;}} onFocus={()=>{focusedInside.current=true;}} onCloseAutoFocus={event=>{if(!focusedInside.current)event.preventDefault();}} onMouseEnter={enter} onMouseLeave={leave}><header><small>{t(label)}</small><strong>{money(amount)}</strong></header><div className="portfolio-tooltip-body" tabIndex={0}>{rows.length?[...groups].map(([category,items])=><section key={category}><h4>{t(category)} · {money(items.some(row=>row.amount===null)?null:items.reduce((sum,row)=>sum+(row.amount??0),0))}</h4>{groupPeriodRows(items).map(group=><DetailsGroup key={group.name+(group.rows[0].investment??"")+!!group.rows[0].household} group={group} money={money} opener={rowOpener}/>)}</section>):<p>{t('No recorded activity in this interval.')}</p>}</div></PopoverContent></Popover></div>;
}
export function InvestmentPeriodSummary({input,start,scope,opener,children}:{input:Parameters<typeof investmentPeriodTotals>[0];start:string;scope?:FundingScope;opener?:PeriodOpener;children?:ReactNode}){
 const {t}=useLanguage();
 const [active,setActive]=useState<string|null>(null);
 const details:Record<'invested'|'expenses'|'income',PeriodRow[]>={invested:[],expenses:[],income:[]};
 const totals=investmentPeriodTotals(input,start,details,scope);
 return <div><div className="portfolio-headline">{children}{([['invested','Money invested'],['expenses','Expenses paid'],['income','Overall income received']] as const).map(([key,label])=><AmountDetails key={key} open={active===key} onOpenChange={open=>setActive(current=>open?key:current===key?null:current)} label={label} amount={totals.missing.length?null:totals[key]} rows={details[key]} currency={input.currency} opener={opener}/>)}</div>{!!totals.missing.length&&<p className="muted">{t('Some investment balances or exchange rates are missing.')}</p>}</div>;
}
