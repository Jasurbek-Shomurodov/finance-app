import { loadOfficialRate } from '@/lib/official-rate';
import { z } from 'zod';
import { isoDate, nonnegativeAmount, uuid } from '@/lib/api-validation';
import { crossSite, postgrestFailure, readJson, signInAgain } from '@/lib/api-route';
import { session, sameOrigin, supa } from '@/lib/supabase';
import { queueMilestoneCheck } from '@/lib/notify-action';
import { instrumentFor } from '@/lib/market';
import type { Entry } from '@/lib/finance';
import { plainRecordPayload, recordSchema } from '@/lib/record-schema';
const amount = nonnegativeAmount;
/** Which sides of a trade have a market price: the database values those at the trade's own price (migration 180), and a
 * holding priced by hand at its saved one. A holding the trade brings with it is not on file yet and is read as sent. */
async function quotedSides(sourceId:string,targetId:string,token:string,holding?:Pick<Entry,'id'|'kind'|'name'|'metal'>){
 const response=await supa(`/rest/v1/finance_records?select=id,kind,name,metal&id=in.(${sourceId},${targetId})`,{},token);
 if(!response.ok)return null;
 const records=[...await response.json() as Pick<Entry,'id'|'kind'|'name'|'metal'>[],...(holding?[holding]:[])];
 const quoted=(id:string)=>{const record=records.find(row=>row.id===id);return !!record&&instrumentFor(record)!==null;};
 return {source_quoted:quoted(sourceId),target_quoted:quoted(targetId)};
}
const schema = z.object({
 exchange_rate:z.number().finite().positive().max(1e15).optional(),id:uuid, kind:z.enum(['transfer','buy','sell','interest']), source_id:uuid, target_id:uuid,
 sent:amount, received:amount.positive(), source_value:amount, target_value:amount.positive(), fee:amount,
 date:isoDate, notes:z.string().max(2000),
 /** The side of a transfer between currencies that was typed and is kept exactly (migration 185); the amount sent when absent. */
 entered:z.enum(['sent','received']).optional(),
 /** A buy or a swap into a coin or a share the account does not hold yet: that holding, empty, saved with the trade in
  * one transaction (migration 189). It is what the trade receives. */
 holding:recordSchema.optional(),
}).refine(data=>!data.holding||(data.holding.id===data.target_id&&(data.kind==='buy'||data.kind==='sell'))).refine(data=>data.kind==='interest'?data.source_id===data.target_id&&data.sent===0:data.source_id!==data.target_id&&data.sent>0);
type Movement=Omit<z.infer<typeof schema>,'holding'>;
type Call={rpc:string;args:Record<string,unknown>};
const unavailable=()=>Response.json({error:'Could not load accounts or exchange history.'},{status:503});
/** A transfer between two currencies is saved with the official rate of its day (or the rate it was first saved with):
 * the call that does it, a refusal, or null when both sides share a currency and the plain movement is saved. */
async function transferWithRate(p:Movement,token:string):Promise<Call|Response|null>{
 const accountsResponse=await supa(`/rest/v1/finance_records?select=id,currency&id=in.(${p.source_id},${p.target_id})`,{},token);
 if(!accountsResponse.ok)return unavailable();
 const accounts=await accountsResponse.json() as {id:string;currency:string}[];
 const source=accounts.find(account=>account.id===p.source_id),target=accounts.find(account=>account.id===p.target_id);
 if(!source||!target)return Response.json({error:'Choose your own source and destination.'},{status:400});
 if(source.currency===target.currency)return null;
 if(!p.exchange_rate)return Response.json({error:'Check the dated exchange rate.'},{status:400});
 const priorResponse=await supa(`/rest/v1/asset_movements?select=exchange_rate,rate_date&id=eq.${p.id}`,{},token);
 if(!priorResponse.ok)return unavailable();
 const [prior]=await priorResponse.json() as {exchange_rate:number|null;rate_date:string}[];
 let rate:number,rateDate:string;
 if(prior){if(!prior.exchange_rate)return Response.json({error:'This operation was already saved with different details.'},{status:409});rate=Number(prior.exchange_rate);rateDate=prior.rate_date;}
 else{try{const quote=await loadOfficialRate(source.currency,target.currency,p.date);rate=quote.rate;rateDate=quote.effective_date;}catch{return Response.json({error:'Historical exchange rates are unavailable.'},{status:422});}}
 if(rate!==p.exchange_rate)return Response.json({error:'The exchange rate changed. Refresh the rate and review the amounts.'},{status:409});
 return {rpc:'record_transfer_with_fx',args:{p_data:p,p_rate:rate,p_rate_date:rateDate,p_source_currency:source.currency,p_target_currency:target.currency}};
}
export async function POST(req:Request) {
 if(!sameOrigin(req))return crossSite();
 try {
  const auth=await session();if(!auth)return signInAgain();
  const parsed=schema.safeParse(await readJson(req));if(!parsed.success)return Response.json({error:'Check the movement fields.'},{status:400});
  const {holding,...p}=parsed.data;
  const sides=p.kind==='buy'||p.kind==='sell'?await quotedSides(p.source_id,p.target_id,auth.token,holding as Entry|undefined):{};
  if(!sides)return unavailable();
  let call:Call=holding?{rpc:'record_trade_with_holding',args:{p_record:plainRecordPayload(holding),p_data:{...p,...sides}}}:{rpc:'record_asset_movement',args:{p_data:{...p,...sides}}};
  if(p.kind==='transfer'){const fx=await transferWithRate(p,auth.token);if(fx instanceof Response)return fx;if(fx)call=fx;}
  const response=await supa('/rest/v1/rpc/'+call.rpc,{method:'POST',body:JSON.stringify(call.args)},auth.token);
  if(!response.ok)return postgrestFailure(response,'Could not save the movement. Check that the latest migrations are installed.');
  // The holding is a new record, as when /api/records saved it in a request of its own.
  if(holding)queueMilestoneCheck(auth,{type:'record',created:true,kind:holding.kind,name:holding.name,amount:holding.amount,currency:holding.currency,date:holding.date||null,frequency:holding.frequency,category_id:holding.custom_category_id??null});
  queueMilestoneCheck(auth,{type:'movement',kind:p.kind,source_id:p.source_id,target_id:p.target_id,sent:p.sent,received:p.received,date:p.date});
  return Response.json({ok:true});
 }catch{return Response.json({error:'Connection unavailable. Please try again.'},{status:503});}
}
