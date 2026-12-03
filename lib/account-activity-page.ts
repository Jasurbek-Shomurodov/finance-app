import type { Money } from './money';
import type { PlanningData } from './planning';
import { newestRecordFirst } from './record-dates';

// One page budget across operations, movements and cash-linked receipts.
export function accountActivityPage(data:PlanningData,requestedPage:number){
 const entries=[
  ...data.activity.map(row=>({kind:'activity' as const,date:row.occurred_on,created_at:row.created_at,id:row.id,row})),
  ...(data.movements??[]).map(row=>({kind:'movements' as const,date:row.occurred_on,created_at:row.created_at,id:row.id,row})),
  ...data.records.filter(row=>row.account_id).map(row=>({kind:'records' as const,date:row.date,created_at:row.created_at,id:row.id,row})),
  ...(data.investmentLinks??[]).map(row=>({kind:'investmentLinks' as const,date:row.investment_history.occurred_on,created_at:row.created_at,id:row.id,row})),
 // A day's rows list the one added last first, whatever kind it is.
 ].sort(newestRecordFirst);
 const pages=Math.max(1,Math.ceil(entries.length/10));
 const page=Math.min(pages,Math.max(1,Number.isFinite(requestedPage)?Math.floor(requestedPage):1));
 const visible=entries.slice((page-1)*10,page*10);
 return {page,pages,total:entries.length,
  activity:visible.filter(item=>item.kind==='activity').map(item=>item.row),
  movements:visible.filter(item=>item.kind==='movements').map(item=>item.row),
  records:visible.filter(item=>item.kind==='records').map(item=>item.row),
  investmentLinks:visible.filter(item=>item.kind==='investmentLinks').map(item=>item.row),
  /** Income, spending and cash moved for investments as one newest-first list, so the two sources interleave by date. */
  cashFlow:visible.filter((item):item is Extract<typeof item,{kind:'records'|'investmentLinks'}>=>item.kind==='records'||item.kind==='investmentLinks'),
 };
}

type CashLink=Pick<NonNullable<PlanningData['investmentLinks']>[number],'amount'|'account_currency'|'record_currency'|'exchange_rate'>;
/** Cash moved for a holding, a business or a loan, as it was entered: in the record's own currency when that differs
 * from the account's (what left the account times the dated rate it was saved with), signed for the account. A row
 * saved without its rate, or in the account's currency, reads in the account's. */
export function enteredCashMove(link:CashLink,accountCurrency:string):Money{
 const amount=Number(link.amount),rate=Number(link.exchange_rate),unit=link.account_currency??accountCurrency;
 if(!link.record_currency||link.record_currency===unit||!Number.isFinite(rate)||rate<=0)return {amount,currency:unit};
 // The stored figure is the entered one divided by the rate; rounding takes off the tail the division left.
 return {amount:Math.round(amount*rate*1e6)/1e6,currency:link.record_currency};
}
