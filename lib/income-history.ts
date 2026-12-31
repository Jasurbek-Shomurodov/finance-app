import { scheduleIn } from './schedule-amounts';
import { shiftMonth } from './calendar-days';
import { monthly, income, ownAmount, interestKinds, interestCompounding, duplicatesAssetEstimate, assetPlans, type Entry } from './finance';
import { capitalizedInterest, copiesCapitalizedInterest, type HistoryEvent } from './investment-history';
import { convertAmount } from './market';
import { depositInterest } from './deposit-interest';
import { ratesOf } from './transaction-rates';

export const incomeGroups = ['salary','dividends','rent','business','interest','other'] as const;
export type IncomeGroup = typeof incomeGroups[number];
export type IncomePoint = {month:string;estimate:number|null}&Record<IncomeGroup,number>;
const blank = ():Record<IncomeGroup,number> => ({salary:0,dividends:0,rent:0,business:0,interest:0,other:0});
function group(entry:Entry,investment=false):IncomeGroup {
 if(entry.kind==='Salary')return 'salary';
 if(investment&&entry.kind==='Stock')return 'dividends';
 if(entry.kind==='Rent income'||entry.kind==='Property')return 'rent';
 if(entry.kind==='Business'||entry.kind==='Business income'||entry.business_id)return 'business';
 if(interestKinds.includes(entry.kind)||entry.kind==='Money lent')return 'interest';
 return 'other';
}
// Receipts are personal cash amounts (a "Whole business" figure counts at the owner's share, `ownAmount`). Do not apply ownership a second time or
// turn schedules, transfers, opening balances and returned principal into income.
export function receivedIncome(records:Entry[],events:HistoryEvent[],incomeRecords:Entry[],today:string) {
 const byId=new Map(records.map(record=>[record.id,record]));
 const eventIds=new Set<string>(),seen=new Set<string>();
 const receipts:Array<{id:string;date:string;amount:number;currency:string;group:IncomeGroup;name:string;record?:Entry}>=[];
 for(const event of events){
  if(event.event_type!=='income'||eventIds.has(event.id)||event.occurred_on>today)continue;
  const record=byId.get(event.record_id);if(!record)continue;
  eventIds.add(event.id);
  receipts.push({id:event.id,date:event.occurred_on,amount:Number(event.amount),currency:record.currency,group:group(record,true),name:record.name});
 }
 const capitalized=capitalizedInterest(events);
 for(const entry of incomeRecords){
  if(seen.has(entry.id)||!income.includes(entry.kind)||entry.frequency!=='Once'||entry.date>today)continue;
  seen.add(entry.id);
  if(entry.history_event_id&&eventIds.has(entry.history_event_id))continue;
  if(copiesCapitalizedInterest(entry,capitalized))continue;
  receipts.push({id:entry.id,date:entry.date,amount:ownAmount(entry),currency:entry.currency,group:group(entry),name:entry.name,record:entry});
 }
 return receipts.sort((a,b)=>a.date.localeCompare(b.date)||a.id.localeCompare(b.id));
}
export function incomeHistory(records:Entry[],events:HistoryEvent[],incomeRecords:Entry[],currency:string,rates:number|Record<string,number>|undefined,today:string,months=6){
 const end=today.slice(0,7), start=shiftMonth(end,1-months);
 const points:IncomePoint[]=[];
 for(let index=0;index<months;index++)points.push({month:shiftMonth(start,index),...blank(),estimate:null});
 const byMonth=new Map(points.map(point=>[point.month,point]));
 let missing=0;
 const recordedMonths=new Set<string>();
 const add=(date:string,amount:number,unit:string,kind:IncomeGroup,record?:Entry)=>{
  const point=byMonth.get(date.slice(0,7));if(!point||date>today)return;
  recordedMonths.add(point.month);
  const converted=convertAmount(Number(amount),unit,currency,ratesOf(record,rates));
  if(converted===null||!Number.isFinite(converted)){missing++;return;}point[kind]+=converted;
 };
 for(const receipt of receivedIncome(records,events,incomeRecords,today))add(receipt.date,receipt.amount,receipt.currency,receipt.group,receipt.record);
 const estimateForMonth=(month:string)=>{
  let estimateMissing=0;
  const expected=blank();
  const estimates=records.filter(record=>['Business','Property',...interestKinds].includes(record.kind)).map(record=>({record,amount:interestKinds.includes(record.kind)?depositInterest(events.filter(event=>event.record_id===record.id),Number(record.rate),month,interestCompounding(record),record.date):Number(record.estimated_monthly_income??0)}));
  const businessIds=new Set(estimates.filter(({record,amount})=>record.kind==='Business'&&amount>0).map(({record})=>record.id));
  const propertyIds=new Set(estimates.filter(({record,amount})=>record.kind==='Property'&&amount>0).map(({record})=>record.id));
  const addEstimate=(entry:Entry,amount:number,unit=entry.currency)=>{
   if(!amount)return;const converted=convertAmount(amount,unit,currency,rates);
   if(converted===null||!Number.isFinite(converted)){estimateMissing++;return;}expected[group(entry)]+=converted;
  };
  // An asset with a plan in force counts the plan, each in its own currency (assetMonthlyIncome's rule).
  for(const {record,amount} of estimates){
   const plans=amount>0?assetPlans(incomeRecords,record,month):[];
   if(plans.length)for(const plan of plans)addEstimate(record,monthly(plan,month),plan.currency);else addEstimate(record,amount);
  }
  for(const entry of incomeRecords)if(income.includes(entry.kind)&&!duplicatesAssetEstimate(entry,businessIds,propertyIds))addEstimate(entry,monthly(entry,month),scheduleIn(entry,month).currency);
  const estimatedTotal=Object.values(expected).reduce((sum,amount)=>sum+amount,0);
  return {expected,estimatedTotal,estimateMissing};
 };
 // Keep a continuous timeline from the first receipt, filling unused history slots with forecasts.
 const firstRecorded=points.findIndex(point=>recordedMonths.has(point.month));
 points.splice(0,firstRecorded<0?points.length-1:firstRecorded);
 while(points.length<months){
  points.push({month:shiftMonth(points.at(-1)!.month,1),...blank(),estimate:null});
 }
 const {expected,estimatedTotal,estimateMissing}=estimateForMonth(end);
 let forecastMissing=0;
 for(const point of points)if(point.month>=end){
  const estimate=point.month===end?{estimatedTotal,estimateMissing}:estimateForMonth(point.month);
  point.estimate=estimate.estimateMissing?null:estimate.estimatedTotal;
  if(point.month>end)forecastMissing+=estimate.estimateMissing;
 }
 const received=blank();for(const point of points)for(const key of incomeGroups)received[key]+=point[key];
 return {points,received,expected,estimatedTotal,totalReceived:Object.values(received).reduce((sum,amount)=>sum+amount,0),missing,estimateMissing,forecastMissing};
}
