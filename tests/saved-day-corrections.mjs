import test from 'node:test';
import assert from 'node:assert/strict';
import {loadTS} from './helpers/load-ts.mjs';

const {correctedDays,correctSavedDays}=loadTS('lib/saved-day-corrections.ts');
const today='2026-12-31';
const club={id:'club',kind:'Business',name:'Club',currency:'USD',amount:50000,quantity:1,ownership_percentage:60,frequency:'Once',date:'2026-10-01'};
const event=(id,record_id,occurred_on,balance,more={})=>({id,record_id,event_type:'valuation',occurred_on,amount:0,balance,ownership_percentage:100,principal:0,interest:0,notes:'',created_at:occurred_on+'T09:00:00Z',account_link:null,...more});
const day=(occurred_on,assets,debt=0,more={})=>({occurred_on,assets,debt,rates:{USD:1,UZS:12000},updated_at:occurred_on+'T19:00:00Z',...more});
const history=(records,events,more={})=>({records,events,cashflows:[],movements:[],operations:[],prices:{},...more});
const totals=days=>days.map(({occurred_on,assets,debt})=>[occurred_on,assets,debt]);

test('a corrected starting value and a later one move every saved day they cover, at the owned share',()=>{
 const events=[event('b','club','2026-09-17',45000,{event_type:'baseline',ownership_percentage:60}),event('c','club','2026-10-10',50000,{event_type:'contribution',amount:6336,ownership_percentage:60})];
 const saved=[day('2026-09-16',10),day('2026-09-17',33000),day('2026-10-09',33000),day('2026-10-10',36000),day('2026-12-30',30000),day(today,36000)];
 const fixed=correctedDays(saved,history([club],events),today);
 assert.deepEqual(totals(fixed),[['2026-09-17',27000,0],['2026-10-09',27000,0],['2026-10-10',30000,0]],'a day before any record, a day already right and today stay as saved');
 assert.deepEqual(correctedDays(saved.map(item=>fixed.find(next=>next.occurred_on===item.occurred_on)??item),history([club],events),today),[],'a second run changes nothing');
});

test('each day converts at the rates it was saved with, so a rate that moved since corrects nothing',()=>{
 const shop={...club,id:'shop',currency:'UZS',ownership_percentage:100},events=[event('b','shop','2026-09-17',120000000)];
 const saved=[day('2026-09-17',10000),day('2026-09-18',12000,0,{rates:{USD:1,UZS:10000}})];
 assert.deepEqual(correctedDays(saved,history([shop],events),today),[]);
 assert.deepEqual(correctedDays([day('2026-09-17',1,0,{rates:{USD:1}})],history([shop],events),today),[],'no rate: the saved day is kept, never a total short of a record');
});

test('a payment typed late counts from its own day in the account and the debt alike',()=>{
 const cash={id:'cash',kind:'Cash',name:'Cash',currency:'USD',amount:900,quantity:1,ownership_percentage:100,frequency:'Once',opened_on:'2026-09-01'},debt={...cash,id:'debt',kind:'Debt',name:'Debt',amount:400};
 const events=[event('1','cash','2026-09-01',1000,{event_type:'baseline'}),event('2','debt','2026-09-01',500,{event_type:'baseline'}),
  event('3','debt','2026-09-10',400,{event_type:'withdrawal',amount:100,created_at:'2026-09-20T09:00:00Z',account_link:{account_id:'cash',amount:-100}}),event('4','cash','2026-09-20',900)];
 const fixed=correctedDays([day('2026-09-05',1000,500),day('2026-09-15',1000,500),day('2026-09-25',900,400)],history([cash,debt],events),today);
 assert.deepEqual(totals(fixed),[['2026-09-15',900,400]],'net worth never jumps by the payment');
});

test('a quoted holding follows its closes, a day later than the last one waits, and a metal without a daily history reads as on the chart',()=>{
 const coin={id:'coin',kind:'Crypto',name:'BTC',currency:'USD',amount:100,quantity:1,ownership_percentage:100,frequency:'Once'};
 const events=[event('k','coin','2026-09-17',100)],prices={'crypto:BTC':[{date:'2026-09-17',close:50},{date:'2026-09-18',close:75}]};
 assert.deepEqual(totals(correctedDays([day('2026-09-17',90),day('2026-09-18',90),day('2026-09-19',90)],history([coin],events,{prices}),today)),[['2026-09-17',100,0],['2026-09-18',150,0]]);
 assert.deepEqual(totals(correctedDays([day('2026-09-25',90)],history([club,{...coin,quantity:0}],[event('b','club','2026-09-17',45000,{ownership_percentage:60}),...events,event('z','coin','2026-09-18',0)],{prices}),today)),[['2026-09-25',27000,0]],'a holding sold since needs no price');
 const silver={...coin,id:'silver',kind:'Precious metals',name:'Silver',metal:'XAG',metal_unit:'g'};
 assert.deepEqual(totals(correctedDays([day('2026-09-18',90)],history([silver],[event('s','silver','2026-09-17',100)]),today)),[['2026-09-18',100,0]]);
});
test('a backdated purchase leaves the account and joins the holding on the same day',()=>{
 const cash={id:'cash',kind:'Cash',name:'Cash',currency:'USD',amount:0,quantity:1,ownership_percentage:100,frequency:'Once',opened_on:'2026-11-01'},coin={id:'coin',kind:'Crypto',name:'BTC',currency:'USD',amount:1000,quantity:1,ownership_percentage:100,frequency:'Once'};
 const events=[event('1','cash','2026-11-01',1000,{event_type:'baseline'}),event('2','cash','2026-12-01',0,{event_type:'withdrawal',amount:1000,created_at:'2026-12-20T09:00:00Z'}),event('3','coin','2026-12-01',1000,{event_type:'contribution',amount:1000,created_at:'2026-12-20T09:00:00Z'})];
 const prices={'crypto:BTC':[{date:'2026-12-01',close:10},{date:'2026-12-30',close:10}]};
 assert.deepEqual(correctedDays([day('2026-11-20',1000),day('2026-12-10',1000)],history([cash,coin],events,{prices}),today),[]);
});
test('each corrected day keeps every record’s own part, so a record deleted later leaves nothing behind',()=>{
 const flat={...club,id:'flat',kind:'Property',name:'Flat',ownership_percentage:100},loan={...club,id:'loan',kind:'Loan',name:'Loan',ownership_percentage:100};
 const [fixed]=correctedDays([day('2026-09-20',99,1,{parts:{club:33000,gone:5}})],history([club,flat,loan],[event('a','club','2026-09-17',45000,{ownership_percentage:60}),event('b','flat','2026-09-17',1000),event('c','loan','2026-09-17',400)]),today);
 assert.deepEqual(fixed.parts,{club:27000,flat:1000,loan:400});assert.deepEqual([fixed.assets,fixed.debt],[28000,400]);
});
test('a record counts from its opening day, and leaves on its closing day',()=>{
 const flat={...club,id:'flat',kind:'Property',name:'Flat',ownership_percentage:100,opened_on:'2026-09-10',closed_on:'2026-09-30'};
 assert.deepEqual(totals(correctedDays([day('2026-09-09',7),day('2026-09-12',7),day('2026-09-29',7),day('2026-09-30',7)],history([flat],[event('b','flat','2026-09-17',1000)]),today)),[['2026-09-12',1000,0],['2026-09-29',1000,0],['2026-09-30',0,0]]);
});
test('a day whose own rates lack a held currency is kept, though later days have it',()=>{
 const shop={...club,id:'shop',currency:'UZS',ownership_percentage:100};
 assert.deepEqual(totals(correctedDays([day('2026-09-17',1,0,{rates:{USD:1}}),day('2026-09-18',1)],history([shop],[event('b','shop','2026-09-17',12000000)]),today)),[['2026-09-18',1000,0]]);
});

const owner='10000000-0000-4000-8000-000000000001';
function database({fail=false,records=[club],misses=0}={}){
 const reads=[],writes=[];
 const stored=(...args)=>{const row=day(...args);return {...row,was_assets:row.assets+'.10',was_debt:String(row.debt)};};
 const tables={portfolio_snapshots:[stored('2026-09-17',33000),stored('2026-09-18',27000)],investment_history:[event('b',records[0].id,'2026-09-17',45000,{ownership_percentage:60})],finance_records:records};
 return {reads,writes,tables,db:{
  read:async path=>{reads.push(path);const table=path.split('?')[0].split('/').pop();return table==='finance_records'&&!path.includes('Business,')?[]:tables[table]??[];},
  write:async(path,init)=>{writes.push({path,method:init.method,body:JSON.parse(init.body)});return fail?new Response(null,{status:500}):Response.json(misses-->0?[]:[{occurred_on:'2026-09-17'}]);},
 }};
}
test('only the owner’s rows are read, the saved days first, and only the days that differ are saved again',async()=>{
 const {db,reads,writes}=database(),answer=await correctSavedDays(db,owner,today);
 assert.ok(reads.length>=7);assert.ok(reads.every(path=>path.includes(`&user_id=eq.${owner}&`)),'the service role passes row security, so each read names the owner');assert.match(reads[0],/portfolio_snapshots/);
 assert.equal(writes.length,1);assert.equal(writes[0].method,'PATCH');assert.ok(writes[0].path.startsWith(`/rest/v1/portfolio_snapshots?user_id=eq.${owner}&occurred_on=eq.2026-09-17&`));
 assert.ok(writes[0].path.includes('&updated_at=eq.2026-09-17T19%3A00%3A00Z&assets=eq.33000.10&debt=eq.0&'),'only the row as it was read is replaced, digit for digit');
 assert.deepEqual([writes[0].body.assets,writes[0].body.debt,writes[0].body.parts],[27000,0,{club:27000}]);
 assert.deepEqual(totals(answer),[['2026-09-17',27000,0]]);assert.ok(!('parts' in answer[0]),'the browser never receives the parts');
});
test('a day another run saved meanwhile is read again, a few times at most, and a failed save is an error',async()=>{
 const once=database({misses:1});assert.equal((await correctSavedDays(once.db,owner,today)).length,1);assert.equal(once.writes.length,2);
 const always=database({misses:99});assert.deepEqual(await correctSavedDays(always.db,owner,today),[]);assert.equal(always.writes.length,3);
 await assert.rejects(correctSavedDays(database({fail:true}).db,owner,today),/Could not correct a saved day/);
});
test('closes that could not be read stop the run with an error; a holding the feed has no history for keeps its recorded value and blocks nothing',async()=>{
 const shares={...club,id:'shares',kind:'Stock',name:'UZTL',ownership_percentage:100};
 const refused=Object.assign(Error('Unavailable'),{name:'NoPriceHistory'});
 const run=keptSeries=>loadTS('lib/saved-day-corrections.ts',{'./holding-price-reader':{keptSeries}}).correctSavedDays;
 const failed=database({records:[club,shares]});failed.tables.investment_history.push(event('s','shares','2026-09-17',500));await assert.rejects(run(async()=>{throw Error('feed down');})(failed.db,owner,today),/Past prices could not be read/);assert.equal(failed.writes.length,0);
 for(const answer of [async()=>{throw refused;},async()=>[]]){
  const unlisted=database({records:[club,shares]});unlisted.tables.investment_history.push(event('s','shares','2026-09-17',500));
  assert.deepEqual(totals(await run(answer)(unlisted.db,owner,today)),[['2026-09-17',27500,0],['2026-09-18',27500,0]]);
 }
});
test('the feeds tell a series they do not list from one they could not answer for now',async()=>{
 const {stockHistory,cryptoHistory,hasNoPriceHistory}=loadTS('lib/price-feeds.ts'),original=globalThis.fetch,warn=console.warn;console.warn=()=>{};
 const kind=async(reply,read)=>{globalThis.fetch=async()=>reply();return read().then(()=>'answered',hasNoPriceHistory);};
 const stock=()=>stockHistory('UZTL','2026-09-17',today,'key','splits'),coin=()=>cryptoHistory('2026-09-17',today,'NOPE');
 try{
  assert.equal(await kind(()=>Response.json({code:404,status:'error'}),stock),true);assert.equal(await kind(()=>new Response('',{status:404}),stock),true);
  assert.equal(await kind(()=>Response.json({meta:{symbol:'UZTL',currency:'UZS'},values:[]}),stock),true);
  assert.equal(await kind(()=>Response.json({code:429,status:'error'}),stock),false,'the feed’s own limit is not an unknown ticker');assert.equal(await kind(()=>new Response('',{status:503}),stock),false);
  assert.equal(await kind(()=>new Response('',{status:404}),coin),true);assert.equal(await kind(()=>new Response('',{status:503}),coin),false);
 }finally{globalThis.fetch=original;console.warn=warn;}
});

const route=(correct,db={})=>{
 const reported=[];
 const handlers=loadTS('app/api/portfolio-snapshots/route.ts',{'@/lib/supabase':{sameOrigin:()=>true,session:async()=>({token:'t',user:{id:'member'},owner}),supa:async path=>path.includes('/rpc/')?Response.json({occurred_on:today}):Response.json([])},
  '@/lib/portfolio-snapshots':{snapshotTotals:()=>({assets:1,debt:0,rates:{USD:1},parts:{}})},'@/lib/market-cache':{cachedMarket:async()=>({})},'@/lib/rate-limit':{limits:{},rateLimited:async()=>false},
  '@/lib/service-role':{serviceDatabase:()=>db},'@/lib/saved-day-corrections':{correctSavedDays:correct},'@/lib/monitoring':{reportError:async(...args)=>{reported.push(args);}}});
 return {reported,post:async()=>{const response=await handlers.POST(new Request('https://local',{method:'POST'}));return [response.status,await response.json()];}};
};
test('saving today’s day answers with the corrected ones of the open workspace, and still saves when they fail',async()=>{
 let asked;
 const good=route(async(_db,id)=>{asked=id;return [day('2026-09-17',27000)];}),[status,body]=await good.post();
 assert.equal(status,200);assert.equal(asked,owner,'a household member corrects the workspace they have open, not their own');assert.equal(body.corrected[0].assets,27000);
 const bad=route(async()=>{throw Error('offline');}),answer=await bad.post();
 assert.deepEqual(answer,[200,{snapshot:{occurred_on:today},corrected:[]}]);assert.equal(bad.reported.length,1);
 assert.deepEqual((await route(async()=>assert.fail('no server key'),null).post())[1].corrected,[]);
});
