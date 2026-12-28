// What the morning Telegram digest says about investments: this month's profit and loss, and the price alerts that were
// reached. Pure but for the three reads at the end, which use the server-only key for one owner.
import {datedRate,type DatedRate} from './benchmark-data';
import {formatDate,formatMoney} from './format';
import type {Entry} from './finance';
import type {Language} from './i18n';
import {historyCurrencies,keptHistoryRates} from './history-fx';
import {benchmarkInvestment} from './investment-benchmarks';
import {newlyReached,type PriceAlert} from './investment-insights';
import type {HistoryEvent} from './investment-history';
import {investmentPnl} from './investment-pnl';
import {instrumentFor,instrumentKey,marketEntry,type MarketData,type Quote} from './market';
import {ownerRows} from './owner-rows';
import {pnlPeriodStart} from './pnl-periods';
import type {ServiceDatabase} from './service-role';
import {escapeHtml} from './telegram';
import {messageKit} from './telegram-kit';

type InterestMovement={kind:'interest';target_id:string;occurred_on:string;target_value:number};
type Holdings={records:Entry[];events:HistoryEvent[];movements?:InterestMovement[];market:MarketData;currency:string;today:string;/** Each past day's rate (`ownerDayRates`); today's stands in for a day without one. */rate?:DatedRate};
/** The kept prices and rates as the market feed's shape, so holdings are valued as the app values them. */
export const keptMarket=(quotes:Record<string,Quote>,rates:Record<string,number>):MarketData=>({rates,quotes,errors:{},fx:null,stocksConfigured:false});

/** What the investments earned from the 1st of `today`'s month to `today`, in `currency`, as "This month" on Profit & loss:
 * each holding opens at its worth on the 1st, at that day's rate, so an earlier rate change is not this month's. Past
 * closes are not read: a quoted holding opens at its last recorded worth. Null without holdings, or when one has no rate. */
export function monthInvestmentPnl({records,events,movements,market,currency,today,rate}:Holdings):number|null{
 const pnl=investmentPnl({records,events,movements,cashflows:records,market,currency,today,rate,start:pnlPeriodStart('month',today)});
 return pnl.missing||!pnl.holdings.length?null:pnl.totals.total;
}

/** A reached alert with the holding it is for and its price now, in the holding's own currency. */
export type ReachedAlert={alert:PriceAlert;name:string;currency:string;price:number};
export function reachedAlerts(alerts:readonly PriceAlert[],records:readonly Entry[],market:MarketData):ReachedAlert[]{
 const byId=new Map(records.map(record=>[record.id,record]));
 const priceOf=(id:string)=>{const record=byId.get(id);return record?marketEntry(record,record.currency,market)?.amount??null:null;};
 return newlyReached(alerts,priceOf).map(alert=>{const record=byId.get(alert.record_id)!;return {alert,name:record.name,currency:record.currency,price:priceOf(record.id)!};});
}

/** The message that announces reached alerts, one line each; a unit price keeps its decimals. */
export function priceAlertMessage(reached:readonly ReachedAlert[],language:Language,today:string):string{
 const {t,locale}=messageKit(language);
 const quote=(amount:number,currency:string)=>formatMoney(amount,currency,locale,true);
 const lines=reached.map(item=>`• ${escapeHtml(item.name)}: ${t(item.alert.direction==='above'?'rose to {price}':'fell to {price}',{price:quote(item.alert.price,item.currency)})} · ${t('now {price}',{price:quote(item.price,item.currency)})}`);
 return `🔔 <b>${t('Price alerts')}</b> · ${formatDate(today,locale)}\n\n${lines.join('\n')}`;
}
/** The saved alerts with today's announced ones marked, so each is announced once. */
export const markReached=(alerts:readonly PriceAlert[],reached:readonly ReachedAlert[],today:string):PriceAlert[]=>{
 const ids=new Set(reached.map(item=>item.alert.id));
 return alerts.map(alert=>ids.has(alert.id)?{...alert,reached_on:today}:alert);
};

const historyColumns='id,record_id,event_type,occurred_on,amount,balance,ownership_percentage,principal,interest,notes,created_at';
export const ownerHistory=(db:ServiceDatabase,owner:string)=>ownerRows<HistoryEvent>(db,'investment_history',owner,historyColumns);
/** Interest added to a balance, so the digest counts it once, as the app does. */
export const ownerInterest=(db:ServiceDatabase,owner:string)=>ownerRows<InterestMovement>(db,'asset_movements',owner,'kind,target_id,occurred_on,target_value&kind=eq.interest');
/** The kept rates of this month's days, when a holding with a history is in another currency than the digest's. */
export async function ownerDayRates(db:ServiceDatabase,records:readonly Entry[],events:readonly HistoryEvent[],currency:string,today:string):Promise<DatedRate|undefined>{
 const recorded=new Set(events.map(event=>event.record_id)),foreign=records.filter(record=>recorded.has(record.id)&&benchmarkInvestment(record)&&record.currency!==currency);
 if(!foreign.length)return undefined;
 const fx=await keptHistoryRates(pnlPeriodStart('month',today)??today,today,historyCurrencies([currency],foreign.map(record=>record.currency)),db);
 return fx.length?datedRate(fx):undefined;
}
/** The kept price of each instrument the records hold (migration 156); an instrument nobody kept is simply absent. */
export async function ownerQuotes(db:ServiceDatabase,records:readonly Entry[]):Promise<Record<string,Quote>>{
 const keys=[...new Set(records.flatMap(record=>{const instrument=instrumentFor(record);return instrument?[instrumentKey(instrument)]:[];}))];
 if(!keys.length)return {};
 const rows=await db.read<Array<{key:string;data:Quote}>>(`/rest/v1/market_quotes?select=key,data&key=in.(${encodeURIComponent(keys.map(key=>`"${key}"`).join(','))})`);
 return Object.fromEntries(rows.map(row=>[row.key,row.data]));
}
const alertsPath=(owner:string)=>`/rest/v1/workspace_preferences?key=eq.price_alerts&user_id=eq.${owner}`;
export async function ownerPriceAlerts(db:ServiceDatabase,owner:string):Promise<PriceAlert[]>{
 const rows=await db.read<Array<{data:{items?:PriceAlert[]}}>>(alertsPath(owner)+'&select=data');
 return rows[0]?.data.items??[];
}
export async function savePriceAlerts(db:ServiceDatabase,owner:string,items:PriceAlert[]){
 const response=await db.write(alertsPath(owner),{method:'PATCH',headers:{Prefer:'return=minimal'},body:JSON.stringify({data:{items}})});
 if(!response.ok)throw Error('Price alerts were not marked as announced.');
}
