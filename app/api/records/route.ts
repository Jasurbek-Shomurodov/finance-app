import { blockersFrom, linkedAccountMessage, linkedRecordMessage } from '@/lib/account-deletion';
import { uuid,fiatCurrency } from '@/lib/api-validation';
import { recordIssueMessage, recordSchema } from '@/lib/record-schema';
import { requiresCashAccount, cashFlowAmountMissing } from '@/lib/cash-account-required';
import { resolveEarningSource,type EarningSource } from '@/lib/earning-sources';
import { resolveIncomeSource } from '@/lib/income-sources';
import { loadOfficialRate } from '@/lib/official-rate';
import { lendExchange, linkedLoanEditPending } from '@/lib/lend-exchange';
import { depositForecasts } from '@/lib/deposit-forecasts';
import { z } from 'zod';
import { assetRecordKinds, interestKinds, type Entry } from '@/lib/finance';
import { crossSite,postgrestError,postgrestFailure,readJson,signInAgain } from '@/lib/api-route';
import { pagePath,readAllPages } from '@/lib/owner-rows';
import { session,supa,sameOrigin } from '@/lib/supabase';
import { queueMilestoneCheck } from '@/lib/notify-action';
import type { ActionEvent } from '@/lib/action-messages';
import { preferredCurrencies, withViewerDayRates } from '@/lib/viewer-day-rates';
async function handle(req:Request,method:string){if(method!=='GET'&&!sameOrigin(req))return crossSite();try{const s=await session();if(!s)return signInAgain();let path='/rest/v1/finance_records';let init:RequestInit={};let event:ActionEvent|null=null;if(method==='GET'){
 const params=new URL(req.url).searchParams;
 const query=z.object({page:z.coerce.number().int().min(1).max(1000000),section:z.enum(['all','assets','cashflow','debts']),currency:fiatCurrency.nullable(),summary:z.enum(['0','1'])}).safeParse({page:params.get('page')||'1',section:params.get('section')||'all',currency:params.get('currency'),summary:params.get('summary')||'0'});
 if(!query.success)return Response.json({error:'Invalid pagination parameters.'},{status:400});
 path='/rest/v1/rpc/finance_records_page';init={method:'POST',body:JSON.stringify({p_page:query.data.page,p_section:query.data.section,p_currency:query.data.currency,p_summary:query.data.summary==='1'})};
 }else if(method==='DELETE'){const deletion=z.object({id:uuid,linked:z.boolean().optional()}).safeParse(await readJson(req));if(!deletion.success)return new Response(null,{status:400});const {id,linked}=deletion.data;event={type:'record_deleted',id};
 // A transaction written by a transfer, a mortgage payment or an asset tracker goes to Recently deleted together with
 // everything that action moved, and Restore puts it all back (migration 126); a plain one goes there on its own.
 path=linked===true?'/rest/v1/rpc/delete_linked_transaction':'/rest/v1/rpc/move_item_to_deleted';init={method:'POST',body:JSON.stringify(linked===true?{p_id:id}:{p_id:id,p_source:'finance_records'})};}else{const parsed=recordSchema.safeParse(await readJson(req));if(!parsed.success)return Response.json({error:recordIssueMessage(parsed.error)},{status:400});if(cashFlowAmountMissing(parsed.data))return Response.json({error:'Enter an amount greater than zero.'},{status:400});if(requiresCashAccount(parsed.data)&&!parsed.data.account_id)return Response.json({error:'Choose a cash account.'},{status:400});const payload={...parsed.data,account_exchange_rate:null as number|null,account_rate_date:null as string|null,account_currency:null as string|null};
if(parsed.data.earning_source_id){
 const response=await supa('/rest/v1/income_sources?select=*&id=eq.'+parsed.data.earning_source_id,{},s.token);
 if(!response.ok)return Response.json({error:'Could not load income sources.'},{status:503});
 const sources=await response.json() as EarningSource[];
 let original:Entry|undefined;
 if(sources[0]?.archived){const prior=await supa('/rest/v1/finance_records?select=*&id=eq.'+parsed.data.id,{},s.token);if(!prior.ok)return Response.json({error:'Could not load income sources.'},{status:503});original=(await prior.json() as Entry[])[0];}
 try{Object.assign(payload,resolveEarningSource(parsed.data as Entry,sources,original));}catch(error){return Response.json({error:(error as Error).message},{status:400});}
}
if(parsed.data.income_source_id&&!parsed.data.earning_source_id){
 const response=await supa('/rest/v1/finance_records?select=*&id=eq.'+parsed.data.income_source_id,{},s.token);
 if(!response.ok)return Response.json({error:'Could not load income sources.'},{status:503});
 const records=await response.json() as Entry[];
 try{Object.assign(payload,resolveIncomeSource(parsed.data as Entry,records));}
 catch(error){return Response.json({error:(error as Error).message},{status:400});}
}
if(parsed.data.account_id){
 const response=await supa('/rest/v1/finance_records?select=id,kind,currency,account_id,account_exchange_rate,account_rate_date,account_currency,date&id=in.('+parsed.data.account_id+','+parsed.data.id+')',{},s.token);
 if(!response.ok)return Response.json({error:'Could not load accounts or exchange history.'},{status:503});
 const records=await response.json() as Array<{id:string;kind:string;currency:string;account_id:string|null;account_exchange_rate:number|null;account_rate_date:string|null;account_currency:string|null;date:string}>;
 const account=records.find(record=>record.id===parsed.data.account_id&&record.kind==='Cash');
 if(!account)return Response.json({error:'Choose one of your cash accounts.'},{status:400});
 if(account.currency!==parsed.data.currency){
  const prior=records.find(record=>record.id===parsed.data.id&&record.account_id===account.id&&record.currency===parsed.data.currency&&record.date===parsed.data.date&&record.account_currency===account.currency&&record.account_exchange_rate);
  let rate:number,rateDate:string;
  if(prior){rate=Number(prior.account_exchange_rate);rateDate=prior.account_rate_date!;}
  else{try{const quote=await loadOfficialRate(account.currency,parsed.data.currency,parsed.data.date);rate=quote.rate;rateDate=quote.effective_date;}catch{return Response.json({error:'Historical exchange rates are unavailable.'},{status:422});}}
  if(parsed.data.account_exchange_rate!==rate)return Response.json({error:'The exchange rate changed. Refresh the rate and review the amounts.'},{status:409});
  Object.assign(payload,{account_exchange_rate:rate,account_rate_date:rateDate,account_currency:account.currency});
 }
}
// A loan tied to a cash account carries the dated rate its opening amount moves at (migrations 170 and 177).
const lent=parsed.data.lent_from?await lendExchange(parsed.data,s.token):{fx:null};
if('error' in lent)return Response.json({error:lent.error},{status:lent.status});
// An edit of a loan that is already linked is saved as a record: the link function would take it for a retry and drop it.
const pendingEdit='linked' in lent&&lent.linked?await linkedLoanEditPending(parsed.data,s.token):false;
if(pendingEdit===null)return Response.json({error:'Could not load accounts or exchange history.'},{status:503});
delete payload.lent_exchange_rate;
const {revision,lent_from:chosenAccount,occurrence_due_on:due,...sent}=payload;
const lent_from=pendingEdit?null:chosenAccount;
// A saved payment keeps the schedule it was first saved with (migration 119 refuses a change), so an update leaves an
// empty link out and the stored one stays as it is; one that named no schedule may name one now (migration 140). Its due
// date may move within the schedule (migration 186); the database picks a new payment's.
const record=revision==null?sent:Object.fromEntries(Object.entries({...sent,...(sent.occurrence_record_id&&due?{occurrence_due_on:due}:{})}).filter(([key,value])=>key!=='occurrence_record_id'||value!=null)) as typeof sent;
// Money lent paid from a cash account, or a loan or debt received into one, is saved together with the cash it moved.
init={method:'POST',body:JSON.stringify({p_expected_revision:revision??null,...(lent_from?{p_account:lent_from,...lent.fx}:{}),p_record:{...record,business_id:payload.business_id || null,date:parsed.data.date || null,lent_date:parsed.data.kind==='Money lent'?parsed.data.lent_date:null,borrower_group:parsed.data.kind==='Money lent'&&parsed.data.borrower_group?parsed.data.borrower_group:null}})};path=lent_from?'/rest/v1/rpc/save_loan_with_account':'/rest/v1/rpc/save_finance_record';event={type:'record',created:revision==null,kind:parsed.data.kind,name:parsed.data.name,amount:parsed.data.amount,currency:parsed.data.currency,date:parsed.data.date||null,frequency:parsed.data.frequency,category_id:parsed.data.custom_category_id??null};}
// Every holding, so live prices and exchange rates can determine order before pagination; read beside the summary.
const assetsRead=method==='GET' && new URL(req.url).searchParams.get('section')==='assets';
const holdings=assetsRead?readAllPages<Entry>(range=>supa(pagePath('/rest/v1/finance_records?'+new URLSearchParams({select:'*',kind:`in.(${assetRecordKinds.join(',')})`,order:'id.asc'}),range),{},s.token)).catch(()=>null):null;
// Any other page read dates its rows in the viewer's currencies, and a summary carries the deposits' forecasts: neither
// needs the page, so both start beside it. Marked handled now, so a page that fails first leaves no unhandled rejection.
const pagedRead=method==='GET'&&!assetsRead;
const currencies=pagedRead?preferredCurrencies(s):undefined;
const summaryDeposits=pagedRead&&new URL(req.url).searchParams.get('summary')==='1'?depositForecasts(s.token):null;summaryDeposits?.catch(()=>null);
// The day's rates are kept first, so the database saves the transaction with them (migration 150).
const r=await supa(path,init,s.token);
// Undoing a linked operation names its own refusals (a later trade, a cash reversal), which the record form's list below does not know.
if(!r.ok&&path.endsWith('/delete_linked_transaction'))return postgrestFailure(r,'Could not delete this transaction. Please try again.',{codes:{PGRST202:['The app database needs an update before records can be saved.',503]}});
if(!r.ok){const failure=await postgrestError(r);if(failure.code==='PGRST202')return Response.json({error:'The app database needs an update before records can be saved.'},{status:503});if(failure.code==='23505'&&failure.message?.includes('finance_records_one_bill_per_category'))return Response.json({error:'This category already has a recurring bill.'},{status:409});const paymentErrors=['Check the record fields.','Choose one of your properties.','Keep the schedule compatible with settled payments. Stop it and create a new plan to change its cadence.','This record changed since you opened it. Reload it before saving.','Choose a category matching the transaction type.','Edit this schedule in Income sources.','Choose an active income source.','Source payments must be one-time income.','Choose a scheduled payment date.','Choose a scheduled payment.','Record this payment in the currency of its schedule.','A scheduled payment keeps its schedule.','This scheduled payment is already recorded.','Variable income and bonuses have no scheduled due date.','Choose a matching income source.','Choose a scheduled salary date.','This salary payment is already recorded.','This income source has linked records.','Clear the split before changing the transaction amount or type.','Check the dated exchange rate.','This record has saved tracker updates or transactions and cannot be deleted.','Check the start and due dates.','The start date cannot change after creation.','The start date cannot be after a recorded payment.','Check the opening balance date.','The opening balance date cannot change after creation.','Movement income and fees cannot be edited or deleted.','Choose one of your matching stock or crypto accounts.','Account operation fees cannot be edited or deleted.','Choose one of your cash accounts.','The account and transaction currencies must match.','Only actual income and expenses can update an account.','Tracked cash movements cannot be edited or deleted.','Records with linked payments keep their category and currency.','Payment records cannot be edited or deleted.','A mortgage with payments must keep its category and currency.','Not enough money in the selected cash account.','This loan is already linked to an account.','This loan has no opening amount to link.','Choose a cash account in the record currency.','Check the tracker fields.','This account is closed. Reopen it before changing its balance.','This investment account is closed. Reopen it first.'];if(failure.message===linkedRecordMessage)return Response.json({error:linkedRecordMessage,blockers:blockersFrom(failure.details)},{status:409});if(failure.message && paymentErrors.includes(failure.message))return Response.json({error:failure.message},{status:409});if(failure.details?.includes('payment_occurrences'))return Response.json({error:'This scheduled payment is already recorded. Keep its transaction.'},{status:409});if(failure.details?.includes('investment_history'))return Response.json({error:'This record has investment history and cannot be deleted.'},{status:409});if(failure.details?.includes('mortgage_payments'))return Response.json({error:'This mortgage has recorded payments and cannot be deleted.'},{status:409});if(failure.details?.includes('savings_goals'))return Response.json({error:'This account has savings goals. Delete or move those goals first.'},{status:409});if(method==='DELETE'&&failure.code==='23503'&&/account_id|source_id|target_id/.test(failure.message??''))return Response.json({error:linkedAccountMessage},{status:409});}if(!r.ok && r.status===400)return Response.json({error:'Insufficient balance or invalid amount.'},{status:409});if(!r.ok && r.status===409)return Response.json({error:'This business has linked records. Unlink them before deleting or changing its category.'},{status:409});if(!r.ok)return Response.json({error:'Could not access your records. Confirm the database setup and try again.'},{status:503});if(method==='DELETE')return Response.json({ok:true});
const data=await r.json() as {summary?:Entry[];records?:Entry[];total?:number;page?:number};
if(event)queueMilestoneCheck(s,event);
const records=await holdings;
if(assetsRead){
 if(!records)return Response.json({error:'Could not access your records. Confirm the database setup and try again.'},{status:503});
 data.records=records;data.total=records.length;
 data.page=Math.min(data.page ?? 1,Math.max(1,Math.ceil(records.length/10)));
}
// The page's day rates and the summary's deposit forecasts are independent reads, so they run side by side.
const pageRecords=data.records,datedPage=pagedRead && pageRecords?withViewerDayRates({records:pageRecords},s,currencies):null;
const [dated,deposits]=await Promise.all([datedPage,method==='GET' && data.summary?summaryDeposits??depositForecasts(s.token,records??undefined):null]);
if(dated)data.records=dated.records as Entry[];
// A saved transaction comes back with its day's rates too, so totals do not move until the next read.
if(method==='POST' && 'kind' in data && 'currency' in data){const saved=data as unknown as Entry;const [dated]=(await withViewerDayRates({records:[saved]},s)).records;return Response.json(dated);}
if(deposits && data.summary)data.summary=[...data.summary.filter((entry:{kind:string})=>!interestKinds.includes(entry.kind)),...deposits];
return Response.json(data);}catch{return Response.json({error:'Connection unavailable. Your changes have not been saved.'},{status:503});}}
export const GET=(r:Request)=>handle(r,'GET');export const POST=(r:Request)=>handle(r,'POST');export const DELETE=(r:Request)=>handle(r,'DELETE');
