import test from 'node:test';
import assert from 'node:assert/strict';
import {harness} from './helpers/hooks.mjs';
import {loadTS} from './helpers/load-ts.mjs';
const {emptyRecordFilters}=loadTS('lib/record-filters.ts');
const {emptyTransactionTools}=loadTS('lib/transaction-tools.ts');
const flush=()=>new Promise(resolve=>setImmediate(resolve));
test('page filters persist per section and reset between owners and demo sessions',()=>{
 const render=harness('hooks/use-record-filters.ts','useRecordFilters',{emptyRecordFilters});
 render('cashflow','one').setFilters({...emptyRecordFilters,category:'Living expense',query:'shop'});
 assert.equal(render('debts','one').filters.category,'all');
 assert.equal(render('cashflow','one').filters.query,'shop');
 assert.equal(render('cashflow','two').filters.query,'');
 assert.equal(render('cashflow','one').filters.query,'');
 render('cashflow','demo').setFilters({...emptyRecordFilters,query:'demo'});render('cashflow',null);
 assert.equal(render('cashflow','demo').filters.query,'');
});
test('transaction tools retain loaded data on a failed refresh, retry, and isolate a new owner',async()=>{
 const requests=[];const fetch=(url,options={})=>new Promise(resolve=>requests.push({url,options,reply:(data,status=200)=>resolve(Response.json(data,{status}))}));
 const run=harness('hooks/use-transaction-tools.ts','useTransactionTools',{emptyTransactionTools,fetch});
 const render=(owner='one',revision=0)=>run(owner,false,revision,()=>{});
 assert.equal(render().loading,true);const fixture={...emptyTransactionTools,rules:[{id:'rule'}]};requests[0].reply(fixture);await flush();assert.equal(render().data.rules.length,1);
 render('one',1);requests[1].reply({error:'Offline'},503);await flush();assert.equal(render('one',1).error,'Offline');assert.equal(render('one',1).data.rules.length,1);
 render('one',1).retry();render('one',1);requests[2].reply(fixture);await flush();assert.equal(render('one',1).error,'');
 assert.deepEqual(render('two',1).data,emptyTransactionTools);assert.equal(render('two',1).loading,true);
});
test('confirmed forecast assignments replace stale reads immediately and failed saves keep the last assignment',async()=>{
 const requests=[];const fetch=(url,options={})=>new Promise(resolve=>requests.push({options,reply:(data,status=200)=>resolve(Response.json(data,{status}))}));
 const run=harness('hooks/use-transaction-tools.ts','useTransactionTools',{emptyTransactionTools,fetch});const render=()=>run('one',false,0,()=>{});
 render();requests[0].reply(emptyTransactionTools);await flush();
 render().retry();render();const oldRead=requests[1];
 const save=render().save('forecast',{record_id:'salary',account_id:'cash'});requests[2].reply({ok:true});await save;
 assert.equal(oldRead.options.signal.aborted,true);assert.equal(render().data.assignments[0].account_id,'cash');
 oldRead.reply(emptyTransactionTools);await flush();assert.equal(render().data.assignments[0].account_id,'cash');
 const failure=render().save('forecast',{record_id:'salary',account_id:'other'});requests.at(-1).reply({error:'Failed'},409);await assert.rejects(failure,/Failed/);assert.equal(render().data.assignments[0].account_id,'cash');
});
test('shared owner resource aborts superseded reads, keeps errors visible, and clears another owner’s view',async()=>{
 const requests=[];const fetch=(url,options={})=>new Promise(resolve=>requests.push({url,options,reply:(data,status=200)=>resolve(Response.json(data,{status}))}));
 const run=harness('hooks/use-owner-resource.ts','useOwnerResource',{fetch});const empty={items:[]};const render=(owner='one',revision=0,enabled=true)=>run('/api/example',owner,enabled,revision,empty);
 assert.equal(render().loading,true);requests[0].reply({items:['one']});await flush();assert.deepEqual(render().data.items,['one']);render('one',1);assert.equal(requests[0].options.signal.aborted,true);assert.equal(render('two',1).data,empty);assert.equal(requests[1].options.signal.aborted,true);
 requests[1].reply({items:['stale']});await flush();assert.equal(render('two',1).data,empty);requests[2].reply({error:'Failed'},503);await flush();assert.equal(render('two',1).error,'Failed');render('two',1).retry();assert.equal(render('two',1).loading,true);requests[3].reply({items:['two']});await flush();assert.deepEqual(render('two',1).data.items,['two']);assert.equal(render(null,1,false).data,empty);const returning=render('two',1);assert.equal(returning.loading,true);assert.deepEqual(returning.data,empty);
});

test('portfolio history is discarded on logout even when the next account uses the same email identifier',async()=>{
 const requests=[];const fetch=(url,options={})=>new Promise(resolve=>requests.push({url,options,reply:data=>resolve(Response.json(data))}));
 const run=harness('hooks/use-portfolio-snapshots.ts','usePortfolioSnapshots',{fetch,depositToday:loadTS('lib/deposit-interest.ts').depositToday});const render=owner=>run(owner,null,false,0);
 render('same@example.com');requests[0].reply({snapshots:[{occurred_on:'2026-09-18',assets:100,debt:0,rates:{USD:1},updated_at:'2026-09-18T00:00:00Z'}]});await flush();assert.equal(render('same@example.com').snapshots.length,1);assert.deepEqual(render(null).snapshots,[]);assert.deepEqual(render('same@example.com').snapshots,[]);
});
test('today\'s snapshot is posted once per owner and day, not on every price refresh, and again when the day or records change',async()=>{
 const requests=[];let today='2026-10-24';
 const fetch=(url,options={})=>{requests.push({url,options});return Promise.resolve(Response.json(options.method==='POST'?{snapshot:{occurred_on:today,assets:1,debt:0,rates:{USD:1},updated_at:today+'T00:00:00Z'}}:{snapshots:[]}));};
 const run=harness('hooks/use-portfolio-snapshots.ts','usePortfolioSnapshots',{fetch,depositToday:()=>today});
 const posts=()=>requests.filter(request=>request.options.method==='POST').length;
 const market=()=>({quotes:{},rates:{USD:1},fx:null});
 run('one',null,true,0);assert.equal(posts(),0,'nothing is posted before prices arrive');
 run('one',market(),true,0);assert.equal(posts(),1);
 run('one',market(),true,0);run('one',market(),true,0);assert.equal(posts(),1,'a fresh market object every five minutes posts nothing new');
 today='2026-10-25';run('one',market(),true,0);assert.equal(posts(),2,'a new day records its own point');
 run('one',market(),true,1);assert.equal(posts(),3,'changed records refresh today\'s point');
 run('two',market(),true,1);assert.equal(posts(),4,'another owner records their own');
 await flush();assert.equal(run('two',market(),true,1).snapshots.length,1);
});
test('days an earlier capture corrected are kept when a second save starts before it answers, and never reach another owner',async()=>{
 const today='2026-10-24',posts=[],day=(occurred_on,assets,updated_at)=>({occurred_on,assets,debt:0,rates:{USD:1},updated_at});
 const fetch=(url,options={})=>options.method==='POST'?new Promise(resolve=>posts.push({options,reply:body=>resolve(Response.json(body))})):Promise.resolve(Response.json({snapshots:[day('2026-10-01',36000,'2026-10-01T19:00:00Z')]}));
 const run=harness('hooks/use-portfolio-snapshots.ts','usePortfolioSnapshots',{fetch,depositToday:()=>today}),market={quotes:{},rates:{USD:1},fx:null};
 run('one',market,true,0);run('one',market,true,1);assert.equal(posts.length,2);
 posts[1].reply({snapshot:day(today,2,today+'T10:00:01Z'),corrected:[]});posts[0].reply({snapshot:day(today,1,today+'T10:00:00Z'),corrected:[day('2026-10-01',30000,today+'T10:00:00Z')]});
 await flush();assert.deepEqual(run('one',market,true,1).snapshots.map(item=>item.assets),[30000,2],'the corrected day, and the newest capture of today');
 run('one',market,true,2);run('two',market,true,2);assert.equal(posts[2].options.signal.aborted,true);
});
test('the JSON client sends the body, returns the reply and shapes failures with their translation key',async()=>{
 const original=globalThis.fetch,calls=[];let reply=()=>Response.json({ok:true});
 globalThis.fetch=async(url,options)=>{calls.push({url,options});return reply();};
 try{
  const {requestJson}=loadTS('lib/api-client.ts');
  assert.deepEqual(await requestJson('/api/example',{body:{action:'save',data:{id:1}}}),{ok:true});
  assert.equal(calls[0].options.method,'POST');assert.equal(calls[0].options.headers['Content-Type'],'application/json');assert.deepEqual(JSON.parse(calls[0].options.body),{action:'save',data:{id:1}});
  await requestJson('/api/example',{method:'DELETE',body:{id:2}});assert.equal(calls[1].options.method,'DELETE');
  reply=()=>Response.json({error:'Name is taken.'},{status:409});
  await assert.rejects(requestJson('/api/example',{body:{},fallback:'Could not save changes.'}),error=>error.message==='Name is taken.'&&error.confirmedFailure===true&&error.status===409);
  reply=()=>new Response('Bad gateway',{status:502});
  await assert.rejects(requestJson('/api/example',{body:{},fallback:'Could not save changes.'}),error=>error.message==='Could not save changes.'&&error.confirmedFailure===false,'a reply without JSON uses the fallback, and a server failure may have saved');
  // A GET sends no body and is never cached; it carries the caller's signal.
  reply=()=>Response.json({records:2});calls.length=0;
  const controller=new AbortController();
  assert.deepEqual(await requestJson('/api/categories?id=x',{method:'GET',signal:controller.signal}),{records:2});
  assert.deepEqual(calls[0].options,{method:'GET',cache:'no-store',signal:controller.signal});
  // The account wrappers: an HTML error page from a proxy reads as the fallback, never as a JSON parse error.
  reply=()=>new Response('<html>502</html>',{status:502});
  const {requestAccountAccess}=loadTS('lib/account-access-request.ts');
  await assert.rejects(requestAccountAccess({action:'signup',email:'a@b.c',password:'x'}),error=>error.message==='Account service is unavailable. Please try again.'&&error.status===502);
  assert.equal(calls.at(-1).url,'/api/account-access');assert.deepEqual(JSON.parse(calls.at(-1).options.body),{action:'signup',email:'a@b.c',password:'x'});
 }finally{globalThis.fetch=original;}
});
test('the Telegram link shows a load failure, retries, and keeps a later answer from a save',async()=>{
 const requests=[];const fetch=(url,options={})=>new Promise(resolve=>requests.push({url,options,reply:(data,status=200)=>resolve(Response.json(data,{status}))}));
 const run=harness('hooks/use-telegram-link.ts','useTelegramLink',{fetch,telegramBotUrl:name=>'https://t.me/'+name});
 assert.equal(run(false).status,null);requests[0].reply({error:'Could not load data.'},503);await flush();
 assert.equal(run(false).loadError,'Could not load data.');run(false).retry();assert.equal(run(false).loadError,'');
 const linked={configured:true,linked:true,digest_enabled:true,actions_enabled:true,bot_username:'bot'};
 requests[1].reply(linked);await flush();assert.deepEqual(run(false).status,linked);
 const saving=run(false).setToggles(false,true);requests[2].reply({...linked,digest_enabled:false});await saving;
 assert.equal(JSON.parse(requests[2].options.body).action,'settings');assert.equal(run(false).status.digest_enabled,false);
 assert.equal(run(true).status.configured,false,'the sample workspace shows the sample status');
});
test('waiting for the Telegram link checks one request at a time and a late answer after Stop waiting changes nothing',async()=>{
 const requests=[],timers=[];let saved=0;
 const fetch=(url,options={})=>new Promise(resolve=>requests.push({url,options,reply:(data,status=200)=>resolve(Response.json(data,{status}))}));
 const run=harness('hooks/use-telegram-link.ts','useTelegramLink',{fetch,telegramBotUrl:name=>'https://t.me/'+name,window:{open:()=>{}},showSaved:()=>{saved++;},
  setInterval:callback=>{timers.push({callback,cleared:false});return timers.length-1;},clearInterval:index=>{timers[index].cleared=true;}});
 const waiting={configured:true,linked:false,digest_enabled:true,actions_enabled:true,bot_username:'bot'};
 run(false);requests[0].reply(waiting);await flush();
 run(false).connect();assert.equal(run(false).waiting,true);
 const [timer]=timers;
 timer.callback();timer.callback();
 assert.equal(requests.length,2,'a tick while a check is under way is skipped');
 requests[1].reply(waiting);await flush();
 timer.callback();assert.equal(requests.length,3,'the next tick checks again');
 run(false).stopWaiting();run(false);
 assert.equal(timer.cleared,true);assert.equal(requests[2].options.signal.aborted,true,'stopping cancels the check under way');
 requests[2].reply({...waiting,linked:true});await flush();
 assert.equal(run(false).status.linked,false);assert.equal(run(false).waiting,false);assert.equal(saved,0,'no toast after stopping');
 // A new wait that sees the link reports it once.
 run(false).connect();run(false);
 timers[1].callback();requests[3].reply({...waiting,linked:true});await flush();
 assert.equal(run(false).status.linked,true);assert.equal(run(false).waiting,false);assert.equal(saved,1);
});
test('identical reads that start together share one request, each with its own copy, and later reads ask again',async()=>{
 const requests=[];
 const refreshRead=(url,options)=>new Promise(resolve=>requests.push({url,signal:options.signal,reply:(data,status=200)=>resolve(Response.json(data,{status}))}));
 const {sharedRead}=loadTS('hooks/use-owner-resource.ts',{'@/lib/refresh-read':{refreshRead},'@/lib/feedback':{showSaved:()=>{}},'@/lib/api-client':{requestJson:async()=>({})},react:{useEffect:()=>{},useRef:()=>({}),useState:()=>[]}});
 const reader=()=>new AbortController();
 // Two cards of one screen asking for the same month: one request, two separate copies.
 const [a,b]=[reader(),reader()];
 const first=sharedRead('one:/api/planning?scope=review',`/api/planning?scope=review`,a.signal),second=sharedRead('one:/api/planning?scope=review','/api/planning?scope=review',b.signal);
 const other=sharedRead('two:/api/planning?scope=review','/api/planning?scope=review',reader().signal);
 assert.equal(requests.length,2,'another owner never shares a read');
 requests[0].reply({records:[{id:'r'}]});
 const [one,two]=await Promise.all([first,second]);
 const parsed=[JSON.parse(one.text),JSON.parse(two.text)];parsed[0].records.push({id:'changed'});
 assert.deepEqual(parsed[1].records,[{id:'r'}]);assert.equal(one.ok,true);
 requests[1].reply({error:'Offline'},503);assert.equal((await other).ok,false);
 // A read that is already under way is not joined later: it may have started before a save.
 await new Promise(resolve=>setTimeout(resolve,0));
 const later=sharedRead('one:/api/planning?scope=review','/api/planning?scope=review',reader().signal);
 assert.equal(requests.length,3);requests[2].reply({records:[]});assert.deepEqual(JSON.parse((await later).text),{records:[]});
 // The request is cancelled only when every reader has let go of it.
 const [c,d]=[reader(),reader()];
 const kept=sharedRead('one:/api/x','/api/x',c.signal);sharedRead('one:/api/x','/api/x',d.signal).catch(()=>{});
 d.abort();assert.equal(requests[3].signal.aborted,false);requests[3].reply({ok:1});assert.deepEqual(JSON.parse((await kept).text),{ok:1});
 const [e,f]=[reader(),reader()];
 sharedRead('one:/api/y','/api/y',e.signal).catch(()=>{});sharedRead('one:/api/y','/api/y',f.signal).catch(()=>{});
 e.abort();f.abort();assert.equal(requests[4].signal.aborted,true);
 // Once cancelled, a reader starting in the same task (a remount) asks again rather than joining the cancelled one.
 sharedRead('one:/api/y','/api/y',reader().signal).catch(()=>{});assert.equal(requests.length,6);
});
test('a session resource is the owner loader keyed to the session: its fallback names the read, and a proxy page is no parse error',async()=>{
 const requests=[];const fetch=(url,options={})=>new Promise(resolve=>requests.push({url,options,reply:response=>resolve(response)}));
 const run=harness('hooks/use-owner-resource.ts','useSessionResource',{fetch});const empty={records:0};
 const render=(revision=0,enabled=true)=>run('/api/categories?id=x',enabled,revision,empty,'Could not load category usage. Please try again.');
 assert.equal(render().loading,true);
 requests[0].reply(new Response('<html>502</html>',{status:502}));await flush();
 assert.equal(render().error,'Could not load category usage. Please try again.','an HTML error page reads as the fallback');assert.deepEqual(render().data,empty);
 render().retry();render();requests[1].reply(Response.json({error:'Signed out.'},{status:401}));await flush();
 assert.equal(render().error,'Signed out.','the reply\'s own message comes first');
 render().retry();render();requests[2].reply(Response.json({records:3}));await flush();
 assert.deepEqual(render().data,{records:3});assert.equal(render().error,'');
 render().retry();render();requests[3].reply(new Response('not json',{status:200}));await flush();
 assert.match(render().error,/JSON/,'an OK reply must be JSON');assert.deepEqual(render().data,{records:3},'the data already shown stays');
 assert.equal(requests.every(request=>request.url==='/api/categories?id=x'),true);
 const disabled=render(0,false);assert.equal(disabled.loading,false,'a disabled read never loads');assert.deepEqual(disabled.data,empty);assert.equal(requests.length,4);
});
test('a dated exchange rate is read once per pair and day, rejects an unusable or mismatched quote, and asks again on retry',async()=>{
 const requests=[];const fetch=(url,options={})=>new Promise(resolve=>requests.push({url,options,reply:(data,status=200)=>resolve(Response.json(data,{status}))}));
 const run=harness('hooks/use-dated-exchange-rate.ts','useDatedExchangeRate',{fetch});
 const same=run('USD','USD','2026-10-01');assert.deepEqual([same.rate,same.quote,same.error,same.loading],[1,undefined,undefined,false],'the same currency needs no read');
 assert.equal(requests.length,0);assert.equal(run(undefined,'UZS','2026-10-01').rate,null);
 assert.equal(run('USD','UZS','2026-10-01').loading,true);assert.equal(requests.length,1);
 assert.equal(requests[0].url,'/api/exchange-rate?from=USD&to=UZS&date=2026-10-01');
 const quote={from:'USD',to:'UZS',date:'2026-10-01',rate:12000,source:'CBU'};
 requests[0].reply(quote);await flush();
 const loaded=run('USD','UZS','2026-10-01');assert.equal(loaded.rate,12000);assert.deepEqual(loaded.quote,quote);assert.equal(loaded.loading,false);assert.equal(loaded.error,undefined);
 // Another day asks again; a quote for a day other than the one asked is unusable.
 run('USD','UZS','2026-10-02');requests[1].reply({...quote,date:'2026-10-01'});await flush();
 const other=run('USD','UZS','2026-10-02');assert.equal(other.rate,null);assert.equal(other.quote,undefined);assert.equal(other.error,'Historical exchange rates are unavailable.');
 other.retry();run('USD','UZS','2026-10-02');requests[2].reply({...quote,date:'2026-10-02',rate:0});await flush();
 assert.equal(run('USD','UZS','2026-10-02').error,'Historical exchange rates are unavailable.','a zero rate is unusable');
 run('USD','UZS','2026-10-02').retry();run('USD','UZS','2026-10-02');requests[3].reply({error:'Rates are unavailable.'},503);await flush();
 assert.equal(run('USD','UZS','2026-10-02').error,'Rates are unavailable.');assert.equal(run('USD','UZS','2026-10-02').loading,false);
 // A server failure is retried before it is reported.
 assert.equal(requests.length,4);
});
test('signing out forgets kept and running reads, so the next account on this page asks for its own',async()=>{
 const requests=[];
 const refreshRead=(url,options)=>new Promise(resolve=>requests.push({url,signal:options.signal,reply:data=>resolve(Response.json(data))}));
 const {sharedRead,warmRead,ownerReadKey,forgetSharedReads}=loadTS('hooks/use-owner-resource.ts',{'@/lib/refresh-read':{refreshRead},'@/lib/feedback':{showSaved:()=>{}},'@/lib/api-client':{requestJson:async()=>({})},react:{useEffect:()=>{},useRef:()=>({}),useState:()=>[]}});
 const url='/api/comparison-profile';
 warmRead('session',url,0);requests[0].reply({preferences:'first account'});
 await new Promise(resolve=>setTimeout(resolve,0));
 warmRead('session','/api/deleted-items?page=1',0);
 forgetSharedReads();
 assert.equal(requests[1].signal.aborted,true,'a read under way is cancelled');
 void sharedRead(ownerReadKey('session',url,0),url,new AbortController().signal);
 assert.equal(requests.length,3,'the kept reply is not handed to the next account');
});

test('an early dashboard read is found by the card that mounts later, while ordinary reads still ask again',async()=>{
 const requests=[];
 const refreshRead=(url,options)=>new Promise(resolve=>requests.push({url,signal:options.signal,reply:(data,status=200)=>resolve(Response.json(data,{status}))}));
 const {sharedRead,warmRead,ownerReadKey}=loadTS('hooks/use-owner-resource.ts',{'@/lib/refresh-read':{refreshRead},'@/lib/feedback':{showSaved:()=>{}},'@/lib/api-client':{requestJson:async()=>({})},react:{useEffect:()=>{},useRef:()=>({}),useState:()=>[]}});
 const url='/api/portfolio-history';
 warmRead('owner',url,3);
 assert.equal(requests.length,1);
 requests[0].reply({records:[{id:'kept'}]});
 await new Promise(resolve=>setTimeout(resolve,0));
 // The card mounts after the reply: it reads the same answer, with no second request.
 const card=new AbortController(),reply=await sharedRead(ownerReadKey('owner',url,3),url,card.signal);
 assert.equal(requests.length,1);assert.deepEqual(JSON.parse(reply.text),{records:[{id:'kept'}]});
 // Leaving does not cancel or forget it for a second card; a new revision asks again.
 card.abort();
 await sharedRead(ownerReadKey('owner',url,3),url,new AbortController().signal);assert.equal(requests.length,1);
 void sharedRead(ownerReadKey('owner',url,4),url,new AbortController().signal);assert.equal(requests.length,2);
 // A failed early read is not kept: the card asks again.
 warmRead('other',url,0);requests[2].reply({error:'Offline'},503);await new Promise(resolve=>setTimeout(resolve,0));
 void sharedRead(ownerReadKey('other',url,0),url,new AbortController().signal);assert.equal(requests.length,4);
});
