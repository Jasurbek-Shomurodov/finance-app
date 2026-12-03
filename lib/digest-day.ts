// What the morning digest says about the days themselves: yesterday's spending and income with its largest
// transactions, and what was spent on each day of the month so far. Pure: it walks the same cash flow as the rest of
// the digest (`cashFlowItems`), so a split, a mortgage payment or a Tracker expense counts here as it does in the totals.
import {daysBetween,shiftDay} from './calendar-days';
import type {Entry} from './finance';
import {convertAmount} from './market';
import {cashFlowItems,type CashFlowExtras,type CashFlowItem} from './spending';
import {ratesOf} from './transaction-rates';
/** One of yesterday's transactions as it was entered: its own amount and currency. `key` is the kind or the added
 * category's id, which picks its icon and colour; `label` is that category's name. */
export type DayItem={name:string;key:string;label:string;amount:number;currency:string;income:boolean};
/** Yesterday's totals in the display currency (`missing` when an amount had no rate, so they are not complete) and its
 * largest transactions; then the spending of each day from the 1st to today. */
export type DigestDays={yesterday:{spent:number;income:number;count:number;missing:boolean;items:DayItem[]};daily:number[]};
/** Transactions listed under Yesterday. */
export const dayItemsShown=3;
type Period={from:string;today:string;currency:string;rates:Record<string,number>};
type Item=CashFlowItem<Entry>;
/** The kind or added category a transaction falls in; a split transaction is named by its largest part. */
const categoryOf=(item:Item)=>item.income?item.record?.custom_category_id??item.record?.kind??'Other income':[...item.parts].sort((a,b)=>b.amount-a.amount)[0]?.category??'Other expense';
/** The item's amount in `currency` at its own day's rates; null when no rate converts it. */
function converted(item:Item,currency:string,table:Record<string,number>){
 const amount=item.currency===null?null:convertAmount(item.amount,item.currency,currency,ratesOf(item.dated,table));
 return amount!==null&&Number.isFinite(amount)?amount:null;
}
/** `label` names a category in the owner's language from its kind or id. */
export function digestDays(input:{records:readonly Entry[]}&CashFlowExtras,{from,today,currency,rates}:Period,label:(category:string,incoming:boolean)=>string):DigestDays{
 const {records,...extras}=input,yesterday=shiftDay(today,-1),table={USD:1,...rates};
 const daily:number[]=Array.from({length:daysBetween(from,today)+1},()=>0);
 const day={spent:0,income:0,count:0,missing:false},seen:Array<{item:DayItem;size:number}>=[];
 // On the 1st, yesterday is the last day of the month before.
 for(const item of cashFlowItems(records,yesterday<from?yesterday:from,today,extras)){
  const amount=converted(item,currency,table);
  if(!item.income&&amount!==null&&item.date>=from)daily[daysBetween(from,item.date)]+=amount;
  if(item.date!==yesterday||!(item.amount>0))continue;
  day.count++;
  if(amount===null)day.missing=true;else if(item.income)day.income+=amount;else day.spent+=amount;
  if(item.currency===null)continue;
  const key=categoryOf(item),named=label(key,item.income);
  seen.push({item:{name:item.record?.name?.trim()||named,key,label:named,amount:item.amount,currency:item.currency,income:item.income},size:amount??-1});
 }
 return {yesterday:{...day,items:seen.sort((a,b)=>b.size-a.size).slice(0,dayItemsShown).map(entry=>entry.item)},daily};
}
