import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {loadTS} from './helpers/load-ts.mjs';

// Regressions from the whole-app logic review of 7 December 2026: one payment or record must read the same wherever it
// is shown, and a save must never report success without saving.
const id=n=>`77000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const WALLET=id(1),LOAN=id(2),MORTGAGE=id(3),PAYMENT=id(4);

test('a mortgage payment from an account in another currency is accepted when principal and interest add up in decimals',async()=>{
 const calls=[];
 const {POST}=loadTS('app/api/investment-history/exchange/route.ts',{
  '@/lib/supabase':{session:async()=>({token:'owner'}),sameOrigin:()=>true,supa:async(path,init)=>{
   if(path.includes('finance_records?'))return Response.json([{id:MORTGAGE,kind:'Mortgage',currency:'USD'},{id:WALLET,kind:'Cash',currency:'UZS'}]);
   if(path.includes('investment_account_links?'))return Response.json([]);
   calls.push(JSON.parse(init.body));return Response.json({ok:true});
  }},
  '@/lib/official-rate':{loadOfficialRate:async()=>({rate:0.00008,effective_date:'2026-11-02'})},
 });
 const send=patch=>POST(new Request('https://local',{method:'POST',body:JSON.stringify({id:PAYMENT,record_id:MORTGAGE,account_id:WALLET,type:'mortgage_payment',amount:760.3,balance:null,date:'2026-11-03',notes:'',exchange_rate:0.00008,principal:640.1,interest:120.2,...patch})}));
 // 640.1 + 120.2 is 760.3000000000001 in binary floating point; the payment is still the sum of its parts.
 assert.equal((await send()).status,200);
 assert.deepEqual([calls[0].p_amount,calls[0].p_principal,calls[0].p_interest],[760.3,640.1,120.2]);
 // A total that is not the sum is still refused, before anything is written.
 assert.equal((await send({amount:760.31})).status,400);
 assert.equal((await send({balance:5})).status,400);
 assert.equal(calls.length,1);
});

function recordsRoute(state){
 return loadTS('app/api/records/route.ts',{
  '@/lib/supabase':{session:async()=>({token:'owner',user:{id:id(9)}}),sameOrigin:()=>true,supa:async(path,init={})=>{
   if(path.includes('/rpc/')){state.calls.push({path,body:JSON.parse(init.body)});return Response.json([{id:LOAN}]);}
   if(path.includes('investment_account_links'))return Response.json(state.link);
   if(path.includes('investment_history'))return Response.json([{occurred_on:'2026-11-01'}]);
   if(path.includes('select=revision'))return state.revisionFails?new Response('{}',{status:500}):Response.json([{revision:state.stored}]);
   return Response.json([{id:WALLET,kind:'Cash',currency:'USD'}]);
  }},
 }).POST;
}
const lent=patch=>new Request('https://local',{method:'POST',body:JSON.stringify({id:LOAN,name:'Ali',kind:'Money lent',currency:'USD',amount:1000,quantity:0,cost:0,rate:0,date:'',lent_date:'2026-11-01',frequency:'Once',notes:'',lent_from:WALLET,...patch})});

test('an edit of a loan that is already linked to its account is saved, not taken for a retry and dropped',async()=>{
 const state={calls:[],link:[{account_id:WALLET,exchange_rate:1,rate_date:'2026-11-01'}],stored:3};
 const POST=recordsRoute(state);
 // The form still carried the account it was linked to a moment ago; the stored record waits at the form's revision.
 assert.equal((await POST(lent({revision:3,name:'Ali Karimov',amount:1200}))).status,200);
 assert.equal(state.calls[0].path,'/rest/v1/rpc/save_finance_record');
 assert.deepEqual([state.calls[0].body.p_expected_revision,state.calls[0].body.p_record.name,state.calls[0].body.p_record.amount,state.calls[0].body.p_account],[3,'Ali Karimov',1200,undefined]);
 assert.ok(!('lent_from' in state.calls[0].body.p_record)&&!('lent_exchange_rate' in state.calls[0].body.p_record));
 // The stored revision has moved on: this is the retry of a save that went through, which changes nothing.
 state.stored=4;
 assert.equal((await POST(lent({revision:3}))).status,200);
 assert.equal(state.calls[1].path,'/rest/v1/rpc/save_loan_with_account');
 // Unknown is refused rather than guessed either way.
 state.revisionFails=true;
 assert.equal((await POST(lent({revision:3}))).status,503);
 assert.equal(state.calls.length,2);
});

test('a loan linked for the first time, new or on Edit, still saves and links in one call',async()=>{
 const state={calls:[],link:[],stored:3};
 const POST=recordsRoute(state);
 assert.equal((await POST(lent())).status,200);
 assert.equal((await POST(lent({revision:3}))).status,200);
 assert.deepEqual(state.calls.map(call=>[call.path,call.body.p_account,call.body.p_rate]),[['/rest/v1/rpc/save_loan_with_account',WALLET,1],['/rest/v1/rpc/save_loan_with_account',WALLET,1]]);
 // A new loan whose first save went through and whose answer was lost: the retry finds the link and stays a retry.
 state.link=[{account_id:WALLET,exchange_rate:1,rate_date:'2026-11-01'}];
 assert.equal((await POST(lent())).status,200);
 assert.equal(state.calls[2].path,'/rest/v1/rpc/save_loan_with_account');
});

test('the saved loan shown before the reload no longer names the account it was linked to',()=>{
 const {withSavedRecord}=loadTS('lib/record-balance.ts');
 const saved={id:LOAN,name:'Ali',kind:'Money lent',currency:'USD',amount:1000,quantity:0,cost:0,rate:0,date:'',frequency:'Once',notes:'',lent_from:WALLET,lent_exchange_rate:1};
 // What the save hook shows: the record without the two form-only fields, also over a copy that still had them.
 const [shown]=withSavedRecord([saved],{...saved,name:'Ali Karimov',lent_from:undefined,lent_exchange_rate:undefined});
 assert.deepEqual([shown.name,shown.lent_from,shown.lent_exchange_rate],['Ali Karimov',undefined,undefined]);
 assert.match(fs.readFileSync('components/workspace/state/use-record-save.ts','utf8'),/const shown = \{ \.\.\.record, amount_from: undefined, lent_from: undefined, lent_exchange_rate: undefined \};/);
});

const {withTrackerRepayments,debtPaymentsFrom,paidInstallmentAmounts}=loadTS('lib/planning.ts');
test('a loan installment paid from an account in another currency counts what the loan received, at the rate it was paid',()=>{
 // 500 USD repaid from a UZS account at 12,650: the account lost 6,325,000 and 12,650 of interest (1 USD).
 const activity=[{id:'pay',action:'repayment',target_id:'loan',occurred_on:'2026-10-06',amount:6_325_000,fee:12_650,account_id:'uzs'}];
 const tracked=[{id:'pay',record_id:'loan',occurred_on:'2026-10-06',amount:500,account_link:{account_id:'uzs',exchange_rate:1/12_650}}];
 const currencyOf=new Map([['loan','USD'],['uzs','UZS']]);
 const [payment,...rest]=debtPaymentsFrom(withTrackerRepayments(activity,tracked),[],currencyOf);
 assert.equal(rest.length,0,'one payment under one id is counted once');
 assert.deepEqual({...payment,amount:Math.round(payment.amount*1e6)/1e6},{record_id:'loan',date:'2026-10-06',amount:501,currency:'USD',account_id:'uzs'});
 assert.equal(Math.round(paidInstallmentAmounts([payment],currencyOf).get('loan:2026-10')*1e6)/1e6,501,'never 6,337,650 UZS converted again at a later rate');
 // Without the saved rate the account's amount stands, to be converted by the read as before.
 const plain=debtPaymentsFrom(withTrackerRepayments(activity,[{...tracked[0],account_link:{account_id:'uzs'}}]),[],currencyOf);
 assert.deepEqual(plain,[{record_id:'loan',date:'2026-10-06',amount:6_337_650,currency:'UZS',account_id:'uzs'}]);
 // A mortgage payment keeps its own table's amounts.
 assert.equal(withTrackerRepayments([{id:'m',action:'mortgage',target_id:'home',occurred_on:'2026-10-06',amount:1,fee:0}],[{id:'m',record_id:'home',occurred_on:'2026-10-06',amount:9,account_link:{account_id:'uzs',exchange_rate:2}}])[0].amount,1);
});

test('the bot reads a transaction with the rates it was saved and paid at, as the web app does',async()=>{
 const {ownerCashflowSince}=loadTS('lib/telegram-owner.ts');
 const paths=[];
 await ownerCashflowSince({read:async path=>{paths.push(path);return [];}},'owner','2026-10-01');
 const select=new URLSearchParams(paths[0].split('?')[1]).get('select').split(',');
 for(const column of ['day_rates','account_currency','account_exchange_rate','amount_basis','business_share'])assert.ok(select.includes(column),column);
 // With them, a 100 USD expense paid from a UZS account at 12,650 adds 1,265,000 UZS, not the day table's 1,270,000.
 const {ratesOf}=loadTS('lib/transaction-rates.ts');
 const paid={currency:'USD',date:'2026-10-06',day_rates:{USD:1,UZS:12_700},account_currency:'UZS',account_exchange_rate:1/12_650};
 assert.equal(Math.round(100*ratesOf(paid).UZS),1_265_000);
});

test('a saved day table that lacks a currency is completed from the kept table, and the saved rates still win',async()=>{
 const {withPlanningDayRates}=loadTS('lib/day-rate-tables.ts',{'./service-role':{serviceDatabase:()=>null}});
 const looked=[];
 const db={read:async path=>{const url=decodeURIComponent(path),days=url.match(/day=in\.\((.*?)\)/)?.[1].split(',')??[url.match(/day=eq\.([\d-]+)/)?.[1]].filter(Boolean);looked.push(...days);return days.map(day=>({day,rates:{USD:1,UZS:12_500,EUR:0.9,KZT:480},source:'CBU'}));},write:async()=>new Response(null,{status:201})};
 const record=(id,day_rates)=>({id,name:'x',kind:'Living expense',currency:'USD',amount:10,date:'2026-10-15',frequency:'Once',day_rates});
 const out=await withPlanningDayRates({records:[record('empty',{}),record('partial',{USD:1,UZS:11_963.16}),record('whole',{USD:1,UZS:11_963.16,KZT:470})]},['UZS','KZT'],{db,today:'2026-10-20'});
 assert.deepEqual(out.records.map(item=>item.day_rates),[{USD:1,UZS:12_500,KZT:480},{USD:1,UZS:11_963.16,KZT:480},{USD:1,UZS:11_963.16,KZT:470}]);
 assert.ok(looked.includes('2026-10-15'));
});
