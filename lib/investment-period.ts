import { benchmarkExpenseFunding, benchmarkInvestment, investmentActivity, openingFunding, type BenchmarkMovement, type FundingScope } from './investment-benchmarks';
import { income, liabilities, ownAmount, type Entry } from './finance';
import { convertAmount, marketRates } from './market';
import { convertHistorical } from './investment-comparison';
import type { FxPoint, PricePoint } from './benchmark-data';
import { startingHoldings } from './starting-holdings';
import type { InvestmentPortfolioInput } from './investment-portfolio';
import { capitalizedInterest, copiesCapitalizedInterest } from './investment-history';

/** `detail` is a row's own category when it is listed under a wider heading; `investment` the holding or business a
 * transaction was paid for or received from. A row opens what it came from: `transactionId` a transaction,
 * `holdingId` a holding's history (a purchase, a recorded value, a running cost or income entered there). */
export type PeriodRow={name:string;date:string;category:string;amount:number|null;detail?:string;investment?:string;household?:boolean;transactionId?:string;holdingId?:string};
type RowContext=Omit<PeriodRow,'amount'>;
// The three figures follow the chart's funding rules: money invested is what funds benchmarks
// when expenses are excluded (purchases, principal repayments and values recorded without a purchase), and expenses paid is what "Including expenses" adds to it.
/** `categories` are the workspace's own categories, so a transaction in one shows its name; `holdings` are every record of
 * the workspace, naming a business or property that is not a holding in the history (a Household business, say). */
type Named=readonly {id:string;name:string}[];
/** With `businesses` true, a transaction for no business or property is the Household's (`household`), as its details say. */
/** `opening`: the period starts on the chart's chosen start date, so what was held at the end of that day counts as
 * invested then, as the chart's starting value does; `prices` carry quoted holdings to that day. */
type PeriodInput=InvestmentPortfolioInput&{opening?:boolean;prices?:ReadonlyMap<string,readonly PricePoint[]>;movements?:BenchmarkMovement[];fx?:FxPoint[];categories?:Named;holdings?:Named;businesses?:boolean};
/** What a transaction's row shows and opens: its category by its own name, the holding it belongs to, and itself. */
function transactionRow(row:Entry,input:PeriodInput,records:ReadonlyMap<string,Entry>):RowContext{
 const own=input.categories?.find(category=>category.id===row.custom_category_id)?.name;
 const linked=row.business_id??row.property_id??row.income_source_id;
 const investment=linked?records.get(linked)?.name??input.holdings?.find(item=>item.id===linked)?.name:undefined;
 return {name:row.name,date:row.date,category:own??row.kind,transactionId:row.id,...investment?{investment}:input.businesses&&{household:true}};
}
type PeriodDetails=Record<'income'|'invested'|'expenses',PeriodRow[]>;
// With `scope` 'expenses' the benchmarks invest that spending too, so money invested includes it.
export function investmentPeriodTotals(input:PeriodInput,start:string,details?:PeriodDetails,scope:FundingScope='investments'){
 const rows=details??{income:[],invested:[],expenses:[]};
 const totals=periodTotals(input,start,rows);
 if(scope!=='expenses')return totals;
 // The expenses stay together under their own heading, apart from the purchases, each naming its category.
 // The chart's starting value already stands for its first day, so that day's spending funds nothing there.
 const counted=(row:PeriodRow)=>!input.opening||row.date>start;
 const spending=rows.expenses.filter(counted);
 details?.invested.push(...spending.map(row=>({...row,category:'Expenses paid',detail:row.category})));
 return {...totals,invested:totals.invested+spending.reduce((sum,row)=>sum+(row.amount??0),0)};
}
/** With the chart's dated rates, converts like the chart: to USD and on to the display currency, both at the day's rate. */
function shownAmount(input:PeriodInput,amount:number,currency:string,date:string){
 const rates=marketRates(input.market)??{},usd=input.fx?.length?convertHistorical(amount,currency,'USD',date,input.fx):null;
 return usd===null?convertAmount(amount,currency,input.currency,rates):convertHistorical(usd,'USD',input.currency,date,input.fx!)??convertAmount(usd,'USD',input.currency,rates);
}
function periodTotals(input:PeriodInput,start:string,details?:PeriodDetails){
 const totals={income:0,invested:0,expenses:0};
 const missing=new Set<string>();
 const records=new Map(input.records.map(record=>[record.id,record]));
 let context:RowContext={name:'',date:'',category:''};
 // `category` replaces the context's when the row belongs under another heading.
 const add=(key:keyof typeof totals,amount:number,currency:string,category=context.category)=>{
  const converted=shownAmount(input,amount,currency,context.date);
  if(amount!==0)details?.[key].push({...context,category,amount:converted});
  if(converted===null||!Number.isFinite(converted))missing.add(currency);else totals[key]+=converted;
 };
 const inPeriod=(date:string)=>date>=start&&date<=input.today;
 const activity=investmentActivity(input.records,input.events,input.movements,input.today);
 // From a chosen start date, the holdings of that day are the starting value; only a principal repayment adds to it.
 const seeded=(date:string)=>!!input.opening&&date===start;
 if(input.opening)for(const item of startingHoldings(input.records,activity.events,start,input.prices)){
  context={name:item.name,date:start,category:'Starting investment value',holdingId:item.recordId};
  add('invested',item.amount,item.currency);
 }
 for(const item of activity.items){
  if(item.payout||!inPeriod(item.date)||(seeded(item.date)&&item.principal===undefined))continue;
  const kind=records.get(item.recordId)?.kind??'';
  context={name:item.name,date:item.date,category:kind==='Property'?'Rental improvements':kind==='Valuables'?'Valuables purchase':kind==='Vehicle'?'Vehicle purchase':kind==='Retirement account'?'Retirement contribution':kind==='Business'?'Business investment':kind,holdingId:item.recordId};
  // Money moved from another investment is the same capital, not a new investment.
  add('invested',Math.max(0,item.amount-item.reused),item.currency);
 }
 // A holding valued without a recorded purchase counts its first value as invested that day, as in the chart.
 for(const item of openingFunding(input.records,input.events,input.today).values()){
  if(!inPeriod(item.date)||seeded(item.date))continue;
  context={name:item.name,date:item.date,category:'Recorded value · purchase not recorded',holdingId:item.recordId};
  add('invested',item.amount,item.currency);
 }
 const eventIds=new Set(activity.events.map(event=>event.id));
 const copied=new Set((input.cashflows??[]).map(row=>row.history_event_id).filter(Boolean));
 for(const event of activity.events){
  const record=records.get(event.record_id);
  if(!record||!inPeriod(event.occurred_on))continue;
  context={name:record.name,date:event.occurred_on,category:record.kind,holdingId:record.id};
  if(benchmarkInvestment(record)&&event.event_type==='income')add('income',Number(event.amount),record.currency);
  // Older Tracker expenses and payments have no transaction copy; count them from the Tracker.
  // They carry no spending category, so they group under Other expense, not the holding's kind.
  else if(benchmarkInvestment(record)&&event.event_type==='expense'&&!copied.has(event.id))add('expenses',Number(event.amount),record.currency,'Other expense');
  else if(liabilities.includes(record.kind)&&event.event_type==='mortgage_payment'&&!(input.cashflows??[]).some(row=>row.mortgage_payment_id===event.id))add('expenses',Number(event.interest??Number(event.amount)-Number(event.principal)),record.currency,'Mortgage interest');
 }
 for(const row of benchmarkExpenseFunding(input.cashflows,input.today)){
  if(!inPeriod(row.date))continue;
  const source=(input.cashflows??[]).find(item=>'expense:'+item.id===row.id);
  context=source?{...transactionRow(source,input,records),name:row.name,date:row.date,...source.mortgage_payment_id&&{category:'Mortgage interest'}}:{name:row.name,date:row.date,category:row.kind};
  add('expenses',row.amount,row.currency);
 }
 // Actual cashflow rows include salary and other income. Linked Tracker
 // rows are counted once through their source event, not a second time here.
 const capitalized=capitalizedInterest(activity.events);
 for(const row of input.cashflows??[]){
  if(row.frequency!=='Once'||!row.date||!inPeriod(row.date))continue;
  context=transactionRow(row,input,records);
  if(row.mortgage_payment_id&&!eventIds.has(row.mortgage_payment_id)){
   // The payment itself could not be read: its saved copy still carries the principal.
   context.category='Mortgage';
   add('invested',Number(row.payment_principal??Number(row.amount)-Number(row.payment_interest??0)),row.currency);
  }else if(income.includes(row.kind)&&!(row.history_event_id&&eventIds.has(row.history_event_id))&&!copiesCapitalizedInterest(row,capitalized))add('income',ownAmount(row),row.currency);
 }
 return {...totals,missing:[...missing]};
}
/** Rows with the same name (for the same investment) in a details list, kept together. */
export type PeriodRowGroup={name:string;rows:PeriodRow[];amount:number|null;from:string;to:string};
/** Groups the rows of one category by name and investment, in the order each first appears, so a payment repeated
 * over many days reads as one line with its total and count. A group's total is missing (null) when any row's is. */
export function groupPeriodRows(rows:readonly PeriodRow[]):PeriodRowGroup[]{
 const groups=new Map<string,PeriodRowGroup>();
 for(const row of rows){
  const key=JSON.stringify([row.name,row.investment??'',!!row.household]);
  const group=groups.get(key);
  if(!group){groups.set(key,{name:row.name,rows:[row],amount:row.amount,from:row.date,to:row.date});continue;}
  group.rows.push(row);
  group.amount=group.amount===null||row.amount===null?null:group.amount+row.amount;
  if(row.date<group.from)group.from=row.date;
  if(row.date>group.to)group.to=row.date;
 }
 return [...groups.values()];
}
