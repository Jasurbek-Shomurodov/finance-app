import { value, type Entry } from './finance';
import { netWorthBy, netWorthPart } from './net-worth';
import { convertAmount, instrumentFor, instrumentKey, quotedUnitPrice, type MarketData, marketRates } from './market';
import type { PortfolioPoint } from './portfolio-history';

export type PortfolioSnapshot = { occurred_on: string; assets: number; debt: number; rates: Record<string,number>; updated_at: string };

// Totals are in USD; original holdings, ownership and quantities remain untouched. `parts` is each record's own value
// inside them (migration 168), so a record deleted later leaves the day exactly; a record worth nothing has no part.
// Null only when a currency has no rate: a total is never saved with an amount left out or under the wrong currency.
export function snapshotTotals(records:Entry[],market:Pick<MarketData,'quotes'|'rates'|'fx'>){
 const rates={...marketRates(market),USD:1};
 const parts:Record<string,number>={},amounts=new Map<Entry,number>();
 for(const record of records){
  if(!netWorthPart(record))continue;
  const instrument=instrumentFor(record);
  // A holding the feed has no price for (a ticker it does not list, or a feed that is down) counts at its saved value,
  // as Overview shows it ("Saved price is shown"): one such holding never stops the whole day's snapshot.
  const price=instrument&&Number(record.quantity)>0?quotedUnitPrice(record,market.quotes[instrumentKey(instrument)]):null;
  const amount=price!==null?price*Number(record.quantity):convertAmount(value(record),record.currency,'USD',rates);
  if(amount===null||!Number.isFinite(amount)||amount<0)return null;
  amounts.set(record,amount);
  if(amount>0)parts[record.id]=amount;
 }
 // The same net worth every screen shows (lib/net-worth.ts): total assets and total debt.
 const worth=netWorthBy(records,record=>amounts.get(record)??null)!;
 return {assets:worth.totalAssets,debt:worth.totalDebt,rates,parts};
}

export function snapshotPoints(snapshots:PortfolioSnapshot[],currency:string):PortfolioPoint[]{
 return snapshots.flatMap(snapshot=>{
  const assets=convertAmount(Number(snapshot.assets),'USD',currency,snapshot.rates);
  const debt=convertAmount(Number(snapshot.debt),'USD',currency,snapshot.rates);
  return assets===null||debt===null?[]:[{date:snapshot.occurred_on,assets,debt,net:assets-debt}];
 });
}

export function mergePortfolioPoints(recorded:PortfolioPoint[],snapshots:PortfolioPoint[],current:PortfolioPoint,source:'recorded'|'observed'='recorded'){
 const byDate=new Map<string,PortfolioPoint>();
 // Aggregate observations cannot be reconciled after records are added or
 // backdated. Keep them separate instead of overriding dated balances.
 for(const point of [...(source==='recorded'?recorded:snapshots),current])if(point.date<=current.date)byDate.set(point.date,point);
 return [...byDate.values()].sort((a,b)=>a.date.localeCompare(b.date));
}
