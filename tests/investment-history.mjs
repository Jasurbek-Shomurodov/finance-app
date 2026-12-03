import { apiFunction } from './helpers/api-function.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
import {z} from 'zod';
import {byHistoryDate,historyPerformance,historySeries} from '../lib/investment-history.ts';
import {loadTS} from './helpers/load-ts.mjs';
const {assetPaymentEvents,assetPaymentsQuery,assetSchedulesQuery,schedulePaymentsQuery}=loadTS('lib/asset-payments.ts');
const event=(id,date,type,amount,balance=null,ownership=100)=>({id,occurred_on:date,event_type:type,amount,balance,ownership_percentage:ownership,created_at:date+'T12:00:00Z',principal:0,interest:0});
test('birth valuations increase personal value without creating invested cash or income',()=>{
 const result=historySeries([event('a','2024-01-01','baseline',0,8000,50),event('b','2025-01-01','valuation',0,10000,50)]);
 assert.equal(result.balance,5000);assert.equal(result.fullBalance,10000);assert.equal(result.ownership,50);assert.equal(result.contributions,0);assert.equal(result.receipts,0);
 assert.deepEqual(result.points.map(p=>p.balance),[4000,5000]);
});
test('sorts historical entries, sums actual rent and costs, and separates cash invested from value',()=>{
 const result=historySeries([event('d','2026-01-01','withdrawal',100,900),event('a','2024-01-01','contribution',500,500),event('c','2025-01-01','income',70),event('b','2024-06-01','expense',20)]);
 assert.equal(result.balance,900);assert.equal(result.contributions,400);assert.equal(result.receipts,70);assert.equal(result.expenses,20);
 assert.equal(result.points[0].date,'2024-01-01');
});
test('mortgage payments show principal and interest without inventing a historic balance',()=>{
 const p={...event('a','2024-01-01','mortgage_payment',300),principal:200,interest:100};
 const result=historySeries([p,event('b','2026-01-01','baseline',0,9000)]);
 assert.equal(result.points[0].balance,null);assert.equal(result.balance,9000);assert.equal(result.principal,200);assert.equal(result.interest,100);
});
test('performance needs two dated values: one value has no change and no return',()=>{
 assert.deepEqual(historyPerformance([]),{first:null,firstDate:null,change:null,changePercent:null,result:null});
 assert.deepEqual(historyPerformance([event('a','2024-01-01','baseline',0,8000),event('i','2024-02-01','income',50)]),{first:8000,firstDate:'2024-01-01',change:null,changePercent:null,result:null});
});
test('value change is the latest tracked value minus the first, as a share of the first',()=>{
 assert.deepEqual(historyPerformance([event('b','2025-01-01','valuation',0,10000),event('a','2024-01-01','baseline',0,8000)]),{first:8000,firstDate:'2024-01-01',change:2000,changePercent:25,result:2000});
 const fall=historyPerformance([event('a','2024-01-01','baseline',0,8000),event('b','2025-01-01','valuation',0,6000)]);
 assert.equal(fall.change,-2000);assert.equal(fall.changePercent,-25);assert.equal(fall.result,-2000);
 // A first value of zero has no percentage to grow from.
 assert.equal(historyPerformance([event('a','2024-01-01','baseline',0,0),event('b','2025-01-01','valuation',0,500)]).changePercent,null);
});
test('total return takes money put in out of the value change, and adds income less costs',()=>{
 const invested=historyPerformance([event('a','2024-01-01','baseline',0,8000),event('c','2024-06-01','contribution',1500),event('b','2025-01-01','valuation',0,10000)]);
 assert.equal(invested.change,2000);assert.equal(invested.result,500,'1,500 of the rise was paid for');
 const earned=historyPerformance([event('a','2024-01-01','baseline',0,8000),event('i','2024-03-01','income',300),event('e','2024-04-01','expense',120),event('b','2025-01-01','valuation',0,10000)]);
 assert.equal(earned.result,2180);
 const sold=historyPerformance([event('a','2024-01-01','baseline',0,8000),event('w','2024-06-01','withdrawal',3000,5500),event('b','2025-01-01','valuation',0,6000)]);
 assert.equal(sold.change,-2000);assert.equal(sold.result,1000,'the 3,000 taken out comes back to the owner');
 // Capitalized interest raised the balance itself, so it is counted once, in the value change.
 assert.equal(historyPerformance([event('a','2024-01-01','baseline',0,10000),event('i','2024-02-01','income',100,10100),event('p','2024-03-01','income',40)]).result,140);
 // A movement after the latest value still counts: the money has moved.
 assert.equal(historyPerformance([event('a','2024-01-01','baseline',0,8000),event('b','2025-01-01','valuation',0,9000),event('i','2025-02-01','income',40)]).result,1040);
});
test('values are your share, at the ownership each event was recorded with',()=>{
 const result=historyPerformance([event('a','2024-01-01','baseline',0,10000,50),event('c','2024-06-01','contribution',4000),event('b','2025-01-01','valuation',0,12000,100)]);
 assert.deepEqual(result,{first:5000,firstDate:'2024-01-01',change:7000,changePercent:140,result:3000});
});
test('a linked payment no rate converts leaves the return unknown, never short; the value change stays known',()=>{
 const result=historyPerformance([event('a','2024-01-01','baseline',0,8000),{...event('p','2024-06-01','income',null),entered:{amount:500000,currency:'UZS',name:'Rent'}},event('b','2025-01-01','valuation',0,10000)]);
 assert.equal(result.change,2000);assert.equal(result.changePercent,25);assert.equal(result.result,null);
});
test('only what follows the first value counts: earlier money, and the cash recorded with the first value, are ignored',()=>{
 const before=[event('c','2023-01-01','contribution',900),event('i','2023-06-01','income',70),{...event('p','2023-07-01','expense',null),entered:{amount:1,currency:'UZS',name:'Fee'}}];
 const result=historyPerformance([...before,event('a','2024-01-01','contribution',500,8000),event('b','2025-01-01','valuation',0,10000)]);
 assert.deepEqual(result,{first:8000,firstDate:'2024-01-01',change:2000,changePercent:25,result:2000});
 // On the first value's own day, an entry later in the list's order counts and an earlier one does not.
 const sameDay=historyPerformance([{...event('z','2024-01-01','income',30),created_at:'2024-01-01T13:00:00Z'},{...event('y','2024-01-01','income',7),created_at:'2024-01-01T09:00:00Z'},event('a','2024-01-01','baseline',0,8000),event('b','2025-01-01','valuation',0,8000)]);
 assert.equal(sameDay.result,30);
});
const source=fs.readFileSync('app/api/investment-history/route.ts','utf8').replace(/^import .*;\n/gm,'').replace(/export async function/g,'async function');
const js=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
let signedIn=true,calls=[],rpcError=null,rpcCode='P0001',tableRows=()=>[];
const readAllPages=async(page,error)=>{const reply=await page('limit=500&offset=0');if(!reply.ok)throw Error(error);return reply.json();};
const dayRates={rows:[],withViewerDayRates:async(data,auth)=>{dayRates.rows.push([data.records.length,auth]);return {records:data.records.map(row=>row.day_rates===null?{...row,day_rates:{USD:1,UZS:12000}}:row)};}};
const api=apiFunction('z','assetPaymentEvents','assetPaymentsQuery','assetSchedulesQuery','schedulePaymentsQuery','byHistoryDate','session','supa','sameOrigin','readAllPages','withViewerDayRates',js+';return {GET,POST};')(z,assetPaymentEvents,assetPaymentsQuery,assetSchedulesQuery,schedulePaymentsQuery,byHistoryDate,async()=>signedIn?{token:'owner-token'}:null,async(path,init,token)=>{calls.push({path,init,token});return rpcError&&path.includes('/rpc/')?Response.json({code:rpcCode,message:rpcError},{status:400}):Response.json(path.includes('/rpc/')?{ok:true}:tableRows(path));},req=>req.headers.get('origin')==='https://local',readAllPages,dayRates.withViewerDayRates);
const body={id:'10000000-0000-4000-8000-000000000001',record_id:'10000000-0000-4000-8000-000000000002',type:'income',date:'2026-01-01',amount:400,balance:null,notes:'Rent'};
const request=patch=>new Request('https://local/api/investment-history',{method:'POST',headers:{origin:'https://local','Content-Type':'application/json'},body:JSON.stringify({...body,...patch})});
test('saves a cash receipt through the owner-scoped atomic RPC with a stable request id',async()=>{
 calls=[];assert.equal((await api.POST(request({account_id:'10000000-0000-4000-8000-000000000003'}))).status,200);
 assert.equal(calls[0].token,'owner-token');assert.equal(calls[0].path,'/rest/v1/rpc/record_investment_with_account');assert.equal(JSON.parse(calls[0].init.body).p_id,body.id);
});
test('principal additions and repayments send an amount without a client-supplied balance',async()=>{
 for(const type of ['contribution','withdrawal']){
  calls=[];assert.equal((await api.POST(request({type,amount:123.45,balance:null,account_id:'10000000-0000-4000-8000-000000000003'}))).status,200);
  const payload=JSON.parse(calls[0].init.body);
  assert.equal(calls[0].path,'/rest/v1/rpc/record_investment_with_account');assert.equal(payload.p_account,'10000000-0000-4000-8000-000000000003');
  assert.equal(payload.p_type,type);assert.equal(payload.p_amount,123.45);assert.equal(payload.p_balance,null);
 }
});
test('rejects invalid dates, mismatched balances, negative amounts, unauthenticated and cross-origin writes',async()=>{
 for(const patch of [{date:'2026-02-30'},{amount:-1},{amount:0},{balance:100},{type:'valuation',amount:0,balance:null},{record_id:'bad'},{type:'withdrawal',amount:100,balance:null},{type:'contribution',amount:100,balance:null},{account_id:'bad'}])assert.equal((await api.POST(request(patch))).status,400);
 signedIn=false;assert.equal((await api.POST(request({}))).status,401);signedIn=true;
 assert.equal((await api.POST(new Request('https://local',{method:'POST'}))).status,403);
});
test('history reads are scoped to the requested record and authenticated token',async()=>{
 calls=[];assert.equal((await api.GET(new Request('https://local?record='+body.record_id))).status,200);
 assert.ok(calls[0].path.includes('record_id=eq.'+body.record_id));assert.equal(calls[0].token,'owner-token');
 assert.ok(calls[1].path.includes('/finance_records?')&&calls[1].path.includes('business_id.eq.'+body.record_id));assert.equal(calls[1].token,'owner-token');
});
test('migration keeps owner RLS, atomic locks, idempotency and newer balances intact',()=>{
 const sql=fs.readFileSync('migrations/012_investment_history.sql','utf8');
 for(const required of ['ENABLE ROW LEVEL SECURITY','USING(user_id=auth.uid())','REVOKE ALL ON public.investment_history FROM PUBLIC,anon,authenticated','AND user_id=auth.uid() FOR UPDATE','existing.balance IS DISTINCT FROM p_balance','p_date>=last_date',"p_type IN ('income','expense')",'NEW.history_event_id','capture_mortgage_history'])assert.ok(sql.includes(required),required);
 assert.ok(fs.readFileSync('database/setup.sql','utf8').includes(sql));
});

test('database refusals are shown in their own words as 409, like every other route; unknown failures and a missing function are not',async()=>{
 try{
  for(const error of ['Choose a cash account in the record currency.','Not enough money in the selected cash account.','This update was already saved without an account.']){
   rpcError=error;const result=await api.POST(request({account_id:'10000000-0000-4000-8000-000000000003'}));
   assert.equal(result.status,409);assert.equal((await result.json()).error,error);
  }
  rpcCode='23514';rpcError='secret row detail';let result=await api.POST(request({account_id:'10000000-0000-4000-8000-000000000003'}));
  assert.equal(result.status,409);assert.ok(!JSON.stringify(await result.json()).includes('secret'),'only the database\'s P0001 words travel');
  rpcCode='PGRST202';result=await api.POST(request({account_id:'10000000-0000-4000-8000-000000000003'}));
  assert.equal(result.status,503);assert.match((await result.json()).error,/needs an update/);
 }finally{rpcError=null;rpcCode='P0001';}
});

const assetRow=(id,kind,extra={})=>({id,name:id,kind,amount:0,currency:'UZS',date:'2026-10-21',notes:'',account_id:null,created_at:'2026-10-21T00:00:00Z',...extra});
test('a bill paid for an asset counts as money invested once, in the asset currency, without moving its value',()=>{
 const rows=[assetRow('sheep','Business',{amount:160000000}),assetRow('feed','Other expense',{name:'Sheep feed',amount:1000000,account_id:'cash',account_currency:'USD',account_exchange_rate:12012.3,day_rates:{USD:1,UZS:12012.3}}),assetRow('sold','Business income',{amount:400000,currency:'USD',day_rates:{USD:1,UZS:12000}})];
 const events=assetPaymentEvents(rows,'sheep');
 assert.deepEqual(events.map(e=>[e.id,e.event_type,e.amount,e.notes,e.balance]),[['feed','contribution',1000000,'Sheep feed',null],['sold','income',4800000000,'sold',null]]);
 assert.deepEqual(events[0].entered,{amount:1000000,currency:'UZS',name:'Sheep feed'});
 assert.deepEqual(events[1].entered,{amount:400000,currency:'USD',name:'sold'});
 assert.equal(events[0].account_link.amount,-1000000);
 assert.equal(events[1].account_link,null);
 const series=historySeries([{...events[0],created_at:'2026-10-21T00:00:00Z'}]);
 assert.equal(series.contributions,1000000);
 assert.equal(series.expenses,0);
 assert.equal(series.balance,null);
});
test('a linked payment no rate converts has no amount: the tiles it adds to are unknown, never short',()=>{
 const events=assetPaymentEvents([assetRow('sheep','Business'),assetRow('feed','Other expense',{amount:50,currency:'EUR',day_rates:null}),assetRow('sold','Business income',{amount:50,currency:'EUR',day_rates:null})],'sheep');
 assert.deepEqual(events.map(e=>e.amount),[null,null]);
 assert.deepEqual(events[0].entered,{amount:50,currency:'EUR',name:'feed'});
 const series=historySeries([event('a','2026-01-01','income',100),event('b','2026-01-02','contribution',200),...events]);
 assert.equal(series.receipts,null);assert.equal(series.contributions,null);assert.equal(series.missing,true);
 assert.deepEqual(series.points.map(p=>[p.contributions,p.receipts]),[[0,100],[200,100],[null,null]]);
 const costOnly=historySeries([event('a','2026-01-01','income',100),events[0]]);
 assert.equal(costOnly.receipts,100,'income stays known when only a contribution is missing');assert.equal(costOnly.contributions,null);
 const known=historySeries([event('a','2026-01-01','income',100)]);
 assert.equal(known.missing,false);
});
test('the Profit view runs income minus expenses per day, unknown from an expense no rate converts on',()=>{
 const series=historySeries([event('a','2026-01-01','income',100),event('b','2026-01-02','expense',30.5),event('c','2026-01-03','income',0.25),event('d','2026-01-04','expense',null),event('e','2026-01-05','income',10)]);
 assert.deepEqual(series.points.map(p=>[p.costs,p.net]),[[0,100],[30.5,69.5],[30.5,69.75],[null,null],[null,null]]);
 const unknownIncome=historySeries([event('a','2026-01-01','income',null),event('b','2026-01-02','expense',5)]);
 assert.deepEqual(unknownIncome.points.map(p=>[p.costs,p.net]),[[0,null],[5,null]]);
});
test('the history read gives a payment saved without its day rates those rates, and follows rent that names only its schedule',async()=>{
 const flat='10000000-0000-4000-8000-000000000009';
 const asset=assetRow(flat,'Property',{currency:'USD'}),direct=assetRow('tax','Other expense',{amount:1200000,currency:'UZS',day_rates:null}),rent=assetRow('rent','Rent income',{amount:2400000,currency:'UZS',day_rates:null});
 tableRows=path=>path.includes('/investment_history')?[]:path.includes('occurrence_record_id=in.(plan)')?[rent,direct]:path.includes('select=id&kind=eq.Rent%20income')?[{id:'plan'}]:[asset,direct];
 dayRates.rows=[];
 try{
  const result=await (await api.GET(new Request('https://local/api/investment-history?record='+flat))).json();
  assert.deepEqual(result.map(e=>[e.id,e.event_type,e.amount]).sort(),[['rent','income',200],['tax','contribution',100]],'each payment once, at its day rate');
  assert.deepEqual(dayRates.rows,[[3,{token:'owner-token'}]]);
  // A stock has no payments, so no rates are read for it.
  dayRates.rows=[];tableRows=path=>path.includes('/investment_history')?[]:path.includes('select=id&')?[]:[assetRow(flat,'Stock')];
  assert.deepEqual(await (await api.GET(new Request('https://local/api/investment-history?record='+flat))).json(),[]);
  assert.deepEqual(dayRates.rows,[]);
 }finally{tableRows=()=>[];}
});
test('only a business or property shows linked payments, and the read skips tracker copies and transfers',()=>{
 assert.deepEqual(assetPaymentEvents([assetRow('debt','Debt'),assetRow('feed','Other expense')],'debt'),[]);
 assert.deepEqual(assetPaymentEvents([assetRow('feed','Other expense')],'sheep'),[]);
 assert.deepEqual(assetPaymentEvents([assetRow('shop','Business'),assetRow('till','Cash'),assetRow('undated','Other expense',{date:null})],'shop'),[]);
 const query=assetPaymentsQuery('shop');
 for(const part of ['frequency.eq.Once','history_event_id.is.null','movement_id.is.null','operation_id.is.null','mortgage_payment_id.is.null','business_id.eq.shop','property_id.eq.shop','income_source_id.eq.shop','frequency'])assert.ok(query.includes(part),part);
 const named=schedulePaymentsQuery(['a','b']);
 for(const part of ['occurrence_record_id=in.(a,b)','frequency=eq.Once','history_event_id=is.null','movement_id=is.null','operation_id=is.null','mortgage_payment_id=is.null'])assert.ok(named.includes(part),part);
});
