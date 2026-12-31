import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {loadTS} from './helpers/load-ts.mjs';
import {deliveryTable,recordsFor} from './helpers/telegram-cron.mjs';
const {digestMessage,digestCard,paymentsSection}=loadTS('lib/digest-message.ts');
const today='2026-09-30';
const record=(name,kind,amount,currency='UZS')=>({id:name,name,kind,amount,currency,date:today,frequency:'Monthly',quantity:0,cost:0,rate:0,notes:''});
const items=[
 {amount:3000000,key:'a',record:record('Rent','Rent expense',3000000),date:'2026-09-28',overdue:true,type:'scheduled'},
 {amount:1200,key:'b',record:record('Salary <sept>','Salary',1200,'USD'),date:today,overdue:false,type:'scheduled'},
 {amount:400,key:'c',record:record('Car loan','Loan',400,'USD'),date:'2026-10-02',overdue:false,type:'repayment'},
 {amount:5000,key:'d',record:record('Term deposit','Deposit',5000,'USD'),date:'2026-10-02',overdue:false,type:'maturity'},
];

const sun='\u2600\uFE0F',greeting=sun+' <b>Good morning, Aziz</b>\n<i>Every record you add makes tomorrow easier to plan.</i>';

const rates={UZS:12000};
test('the digest greets the owner by name, then lists overdue items first and each day, with income marked and names escaped',()=>{
 const text=digestMessage(items,'en',today,{name:'Aziz',currency:'USD',rates});
 assert.equal(text,[
  greeting,
  '',
  '<b>Upcoming payments</b> · 30 September 2026',
  '',
  '<b>Overdue</b>',
  '• Rent · UZS\u00a03,000,000 · 28 September 2026',
  '',
  '<b>Today</b>',
  '• Salary &lt;sept&gt; · +$1,200 · income',
  '',
  '<b>2 October 2026</b>',
  '• Car loan · $400 · repayment',
  '• Term deposit · $5,000 · deposit maturity',
 ].join('\n'));
});

test('without a name the greeting stands alone, a name is escaped, and the line of encouragement rotates by day',()=>{
 assert.ok(digestMessage([],'en',today).startsWith(sun+' <b>Good morning</b>\n<i>Every record'));
 assert.match(digestMessage([],'en',today,{name:'<b>X</b>'}),/Good morning, &lt;b&gt;X&lt;\/b&gt;/);
 const lines=new Set(['2026-09-30','2026-10-01','2026-10-02','2026-10-03'].map(day=>/<i>(.+)<\/i>/.exec(digestMessage([],'en',day))[1]));
 assert.equal(lines.size,4);
});

test('a day with nothing due still sends the greeting and says so',()=>{
 assert.equal(digestMessage([],'en',today,{name:'Aziz'}),greeting+'\n\nNothing is due soon.');
});

test('net worth shows how it moved this month, signed, and omits a change that rounds to nothing',()=>{
 assert.match(digestMessage([],'en',today,{currency:'USD',netWorth:{amount:12500.4,start:12190}}),/📈 Net worth: \$12,500 · \+\$310 this month\n/);
 assert.match(digestMessage([],'en',today,{currency:'USD',netWorth:{amount:12500,start:12580}}),/· −\$80 this month\n/);
 for(const start of [12500,12500.2,undefined])assert.match(digestMessage([],'en',today,{currency:'USD',netWorth:{amount:12500,start}}),/📈 Net worth: \$12,500\n/);
});

test('the digest covers this month from the 1st, against the same days of last month, cut at its end',()=>{
 const {digestPeriods}=loadTS('lib/digest-message.ts');
 assert.deepEqual(digestPeriods('2026-10-22'),{from:'2026-10-01',to:'2026-10-22',previousFrom:'2026-09-01',previousTo:'2026-09-22'});
 assert.deepEqual(digestPeriods('2026-03-31'),{from:'2026-03-01',to:'2026-03-31',previousFrom:'2026-02-01',previousTo:'2026-02-28'});
 assert.deepEqual(digestPeriods('2026-01-01'),{from:'2026-01-01',to:'2026-01-01',previousFrom:'2025-12-01',previousTo:'2025-12-01'});
});

test('this month\'s income and expenses lead the digest, and expenses are compared with last month by this day in plain words',()=>{
 const flow=(spending,previousSpending,income=1000)=>({currency:'USD',cashflow:{income,spending,categories:[],...(previousSpending===undefined?{}:{previous:{income:800,spending:previousSpending,categories:[]}})}});
 assert.match(digestMessage([],'en',today,flow(400,650)),/\n\n🧾 This month: income \$1,000, expenses \$400\.\n\nNothing is due soon\.$/);
 const detail=(...args)=>digestCard([],'en',today,flow(...args)).card.hero.detail;
 assert.equal(detail(400,650),'$250 less than last month by this day');
 assert.equal(detail(900,650),'$250 more than last month by this day');
 assert.equal(detail(400,400.3),'Same as last month by this day');
 const direction=(...args)=>digestCard([],'en',today,flow(...args)).card.hero.direction;
 assert.deepEqual([direction(400,650),direction(900,650),direction(400,400.3),direction(400)],['down','up',undefined,undefined]);
 for(const previous of [0,undefined])assert.equal(detail(400,previous),undefined);
 assert.deepEqual(digestCard([],'en',today,flow(400)).card.figures[0],{label:'Income',value:'$1,000',icon:'wallet'});
 assert.deepEqual(digestCard([],'en',today,flow(400,0)).card.figures[1],{label:'Net cash flow',value:'$600',icon:'arrowUpDown',detail:'60% of income',tone:'good'});
 assert.deepEqual(digestCard([],'en',today,flow(1400,0)).card.figures[1],{label:'Net cash flow',value:'−$400',icon:'arrowUpDown'});
 assert.deepEqual(digestCard([],'en',today,flow(0,0,0)).card.figures[1],{label:'Net cash flow',value:'$0',icon:'arrowUpDown'});
 assert.deepEqual(digestCard([],'en',today,flow(0,0,0)).card.charts,[],'a month with nothing in or out draws no flow');
});

test('the digest is translated',()=>{
 const ru=digestMessage(items,'ru',today,{name:'Азиз',currency:'UZS',rates});
 assert.ok(ru.startsWith(sun+' <b>Доброе утро, Азиз</b>\n<i>'));
 assert.match(ru,/<b>Предстоящие платежи<\/b> · 30 сентября 2026\n\n<b>Просрочено<\/b>\n• Rent · 3\s000\s000\sUZS · 28 сентября 2026\n\n<b>Сегодня<\/b>/);
 assert.match(ru,/погашение/);
 assert.match(digestMessage(items,'uz',today,{currency:'UZS',rates}),/<b>.+<\/b> · 30 sentabr 2026\n\n<b>.+<\/b>\n• Rent · 3\s000\s000\sso.m/);
 assert.match(digestMessage([],'de',today,{spending:{current:10,previous:30}}),/Guten Morgen/);
});

test('the bot\'s Upcoming answer is the payments block alone, with no greeting',()=>{
 assert.equal(paymentsSection([],'en',today,{currency:'USD'}),null);
 assert.match(paymentsSection(items,'en',today,{currency:'USD',rates}),/^<b>Upcoming payments<\/b> · 30 September 2026\n\n<b>Overdue<\/b>/);
});

test('every payment is shown as entered, in its own currency, whatever the display currency, and needs no rate',()=>{
 // The user's rule (10 October 2026): one payment reads as it was entered; only totals convert.
 for(const display of [{currency:'UZS',rates},{currency:'EUR',rates},{currency:'USD'}]){
  const text=paymentsSection(items,'en',today,display);
  assert.match(text,/• Salary &lt;sept&gt; · \+\$1,200 · income/);assert.match(text,/• Rent · UZS\u00a03,000,000/);
  assert.doesNotMatch(text,/Exchange rate unavailable|—/);
 }
 assert.match(digestMessage(items,'ru',today,{currency:'USD'}),/1\s200\s\$/);
});

test('the digest cron is scheduled in the morning and documented',()=>{
 const vercel=JSON.parse(fs.readFileSync('vercel.json','utf8'));
 assert.deepEqual(vercel.crons.find(cron=>cron.path==='/api/cron/telegram-digest'),{path:'/api/cron/telegram-digest',schedule:'0 4 * * *'});
 assert.match(fs.readFileSync('VERCEL.md','utf8'),/telegram-digest/);
});

function cronRoute({subscriptions,records={},splits={},links={},movements={},budgets={},goals={},occurrences={},languages={},names={},currencies={},snapshots={},reminders={},events={},dayRates=[],sendResult=true,failFor='',failTidy=false,deliveries=deliveryTable()}){
 const sent=[],reads=[],tidied=[];
 const db={
  async read(path){
   reads.push(path);
   const owner=/user_id=eq\.([\w-]+)/.exec(path)?.[1];
   if(failFor&&owner===failFor)throw Error('Database request failed.');
   if(path.startsWith('/rest/v1/telegram_subscriptions'))return subscriptions;
   if(path.startsWith('/rest/v1/finance_records'))return recordsFor(records[owner]??[],path);
   if(path.startsWith('/rest/v1/payment_occurrences'))return occurrences[owner]??[];
   if(path.startsWith('/rest/v1/user_preferences'))return owner in languages||owner in names||owner in currencies?[{language:languages[owner],display_name:names[owner],currencies:currencies[owner]}]:[];
   if(path.startsWith('/rest/v1/portfolio_snapshots'))return [...(snapshots[owner]??[])].reverse();
   if(path.startsWith('/rest/v1/transaction_categories'))return [];
   if(path.startsWith('/rest/v1/workspace_preferences'))return owner in reminders?[{data:reminders[owner]}]:[];
   if(path.startsWith('/rest/v1/account_activity')||path.startsWith('/rest/v1/mortgage_payments'))return [];
   if(path.startsWith('/rest/v1/investment_history'))return events[owner]??[];
   if(path.startsWith('/rest/v1/exchange_rate_days'))return dayRates;
   if(path.startsWith('/rest/v1/transaction_splits'))return splits[owner]??[];
   if(path.startsWith('/rest/v1/investment_account_links'))return links[owner]??[];
   if(path.startsWith('/rest/v1/asset_movements'))return movements[owner]??[];
   if(path.startsWith('/rest/v1/budget_settings'))return budgets[owner]?.settings??[];
   if(path.startsWith('/rest/v1/budget_categories'))return budgets[owner]?.categories??[];
   if(path.startsWith('/rest/v1/budget_amounts'))return budgets[owner]?.amounts??[];
   if(path.startsWith('/rest/v1/savings_goals'))return goals[owner]??[];
   throw Error('unexpected '+path);
  },
  // The digest writes nothing but its delivery claims, and the daily tidy-up of the webhook's update numbers.
  write:(path,init)=>path.startsWith('/rest/v1/telegram_updates')?(tidied.push({path,method:init.method}),Promise.resolve(new Response(null,{status:failTidy?500:204}))):deliveries.write(path,init),
 };
 const route=loadTS('app/api/cron/telegram-digest/route.ts',{
  '@/lib/day-rate-tables':{withDayRates:async records=>records,keepDayRates:async()=>{}},
  '@/lib/service-role':{serviceDatabase:()=>db},
  '@/lib/telegram':{telegramConfig:()=>({token:'T',webhookSecret:'S',botUsername:'b'}),escapeHtml:text=>text.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')},
  // The report as built: its text, and the picture sent in its place where the language has one.
  '@/lib/telegram-report':{deliverReport:async report=>{sent.push(report);return sendResult;}},
  '@/lib/deposit-interest':{...loadTS('lib/deposit-interest.ts'),depositToday:()=>'2026-09-30'},
 });
 return {sent,reads,tidied,deliveries,GET:()=>route.GET(new Request('https://local',{headers:{authorization:'Bearer test-secret'}}))};
}
const rent={id:'rent',name:'Rent',kind:'Rent expense',amount:3000000,currency:'UZS',date:'2026-09-01',frequency:'Monthly',quantity:0,cost:0,rate:0,notes:''};

test('the digest never shows this month\'s totals when they left out amounts without a rate',()=>{
 const missing={cashflow:{income:10,spending:40,missing:true,categories:[{key:'Charity',label:'Charity',amount:40}]}};
 const text=digestMessage([],'en','2026-09-30',missing);
 assert.match(text,/🧾 This month: Exchange rate unavailable\./);assert.doesNotMatch(text,/income \$/);
 const card=digestCard([],'en','2026-09-30',missing).card;
 assert.deepEqual(card.hero,{label:'Spent this month',value:'—',detail:'Exchange rate unavailable.'});assert.deepEqual(card.figures,[]);assert.deepEqual(card.charts,[]);
});

test('the daily run forgets Telegram update numbers older than three days, and a failure there never holds the digest back',async()=>{
 // telegram_updates is kept per chat, not per account, so deleting an account does not remove its row: age does.
 process.env.CRON_SECRET='test-secret';
 const cron=cronRoute({subscriptions:[{user_id:'anna',chat_id:1}],records:{anna:[rent]}});
 const before=Date.now(),response=await cron.GET();
 assert.equal(response.status,200);assert.equal(cron.sent.length,1);
 assert.equal(cron.tidied.length,1);assert.equal(cron.tidied[0].method,'DELETE');
 const cut=Date.parse(decodeURIComponent(/^\/rest\/v1\/telegram_updates\?updated_at=lt\.(.+)$/.exec(cron.tidied[0].path)[1]));
 assert.ok(Math.abs(before-3*86400000-cut)<5000,'three days back from now');
 const failing=cronRoute({subscriptions:[{user_id:'anna',chat_id:1}],records:{anna:[rent]},failTidy:true});
 const errors=[],log=console.error;console.error=line=>errors.push(line);
 try{assert.equal((await failing.GET()).status,200);}finally{console.error=log;}
 assert.equal(failing.sent.length,1,'the digest is still sent');
 assert.ok(errors.some(line=>line.includes('Old Telegram update numbers were not removed.')),'and the failure is reported');
});

test('the cron sends one digest per linked owner in their language and window, greeting them by the name saved in the app',async()=>{
 process.env.CRON_SECRET='test-secret';
 const cron=cronRoute({subscriptions:[{user_id:'anna',chat_id:1},{user_id:'bob',chat_id:2}],records:{anna:[rent],bob:[{...rent,id:'far',date:'2026-10-25'}]},languages:{anna:'ru'},names:{anna:'Анна'},reminders:{anna:{enabled:false,days_ahead:3,snoozed:[]}}});
 const response=await cron.GET();
 assert.equal(response.status,200);
 assert.deepEqual(await response.json(),{sent:2,failed:0,blocked:0});
 assert.equal(cron.sent.length,2);assert.equal(cron.sent[0].chat_id,1);
 assert.match(cron.sent[0].text,/<b>Предстоящие платежи<\/b>/);assert.match(cron.sent[0].text,/Rent/);
 assert.match(cron.sent[0].text,/Доброе утро, Анна/);
 // The other owner has nothing due in the window but still gets a greeting, and no name when none is saved in the app.
 assert.match(cron.sent[1].text,/Good morning<\/b>/);assert.match(cron.sent[1].text,/Nothing is due soon\./);
 assert.ok(cron.reads.every(path=>!path.includes('telegram_subscriptions')||path.includes('chat_id=not.is.null&digest_enabled=is.true')));
 assert.ok(cron.reads.some(path=>path.includes('finance_records')&&path.includes('user_id=eq.anna')));
});

test('a snoozed item stays out of the digest and one failing owner does not block the rest',async()=>{
 process.env.CRON_SECRET='test-secret';
 const cron=cronRoute({subscriptions:[{user_id:'broken',chat_id:9},{user_id:'anna',chat_id:1}],records:{anna:[{...rent,date:'2026-10-01'},{...rent,id:'car',name:'Car loan',kind:'Loan',amount:400,currency:'USD',date:'2026-10-03',frequency:'Once'}]},reminders:{anna:{enabled:true,days_ahead:7,snoozed:[{key:'rent:2026-10-01',until:'2026-10-05'}]}},failFor:'broken'});
 const response=await cron.GET();
 assert.equal(response.status,503);
 assert.deepEqual(await response.json(),{sent:1,failed:1,blocked:0,error:'Database request failed.'},'the first failure\'s reason goes into the run\'s record');
 assert.equal(cron.sent.length,1);
 assert.ok(!cron.sent[0].text.includes('Rent'));assert.ok(cron.sent[0].text.includes('Car loan'));
});

test('the cron refuses a missing or wrong secret before touching the database',async()=>{
 process.env.CRON_SECRET='test-secret';
 const cron=cronRoute({subscriptions:[{user_id:'anna',chat_id:1}]});
 const route=loadTS('app/api/cron/telegram-digest/route.ts',{'@/lib/service-role':{serviceDatabase:()=>{throw Error('must not be called');}}});
 assert.equal((await route.GET(new Request('https://local'))).status,401);
 assert.equal((await route.GET(new Request('https://local',{headers:{authorization:'Bearer wrong'}}))).status,401);
 assert.equal(cron.reads.length,0);
 const unconfigured=loadTS('app/api/cron/telegram-digest/route.ts',{'@/lib/service-role':{serviceDatabase:()=>null}});
 assert.equal((await unconfigured.GET(new Request('https://local',{headers:{authorization:'Bearer test-secret'}}))).status,503);
});

test('a long payment list stays within one Telegram message and says how many items it left out',()=>{
 // Live QA 2026-10-03: 137 items (96 overdue) made a 5,660-character reply that Telegram refused, so the bot stayed silent.
 const many=Array.from({length:137},(_,index)=>({amount:45,key:'k'+index,record:record('QA Gym membership '+index,'Living expense',45,'USD'),date:index<96?'2026-09-'+String(1+index%28).padStart(2,'0'):'2026-10-'+String(1+index%28).padStart(2,'0'),overdue:index<96,type:'scheduled'}));
 const text=digestMessage(many,'en',today,{name:'Aziz',netWorth:{amount:241100,start:241884},cashflow:{income:5000,spending:4207,categories:[],previous:{income:5000,spending:3935,categories:[]}}});
 assert.ok(text.length<4096,'digest is '+text.length+' characters');
 const shown=(text.match(/^• QA Gym/gm)||[]).length;
 assert.ok(shown>0&&shown<137);
 assert.match(text,new RegExp('• '+(137-shown)+' more$','m'));
 // At most ten overdue items, newest first, so the days ahead still appear.
 assert.equal((text.split('<b>Overdue</b>')[1].split('\n\n')[0].match(/^• QA Gym/gm)||[]).length,10);
 assert.match(text,/<b>1 October 2026<\/b>/);
 // A short list is unchanged: no "more" line.
 assert.doesNotMatch(paymentsSection(items,'en',today,{currency:'USD',rates}),/more/);
});

test('the digest and the recap share one subscriber loop: only linked private chats with the digest on, each owner counted on its own',async()=>{
 const {deliverToSubscribers,digestSubscribersPath}=loadTS('lib/telegram-owner.ts');
 assert.match(digestSubscribersPath,/chat_id=not\.is\.null/);assert.match(digestSubscribersPath,/digest_enabled=is\.true/);
 assert.match(digestSubscribersPath,/chat_id=gt\.0/,'a group chat (negative id) never receives a digest');
 const reads=[],delivered=[],deliveries=deliveryTable(),digest={kind:'digest',period:'2026-09-30'};
 const db={read:async path=>{reads.push(path);return [{user_id:'a',chat_id:1},{user_id:'b',chat_id:2},{user_id:'c',chat_id:3}];},write:deliveries.write};
 const counts=await deliverToSubscribers(db,digest,async subscriber=>{delivered.push(subscriber.chat_id);if(subscriber.user_id==='b')throw Error('boom');return subscriber.user_id==='a';});
 assert.deepEqual(counts,{sent:1,failed:2,blocked:0,error:'boom'});assert.deepEqual(delivered,[1,2,3]);assert.deepEqual(reads,[digestSubscribersPath+'&limit=500&offset=0']);
 // Only the delivered message keeps its claim; the failed ones are given back for a retry.
 assert.deepEqual(deliveries.rows,[{user_id:'a',...digest,delivered:true}]);
 await assert.rejects(deliverToSubscribers({read:async()=>{throw Error('down');}},digest,async()=>true),/down/);
 // A claim that cannot be written counts as a failure, and nothing is sent.
 const unsent=[];
 assert.deepEqual(await deliverToSubscribers({read:async()=>[{user_id:'a',chat_id:1}],write:async()=>new Response(null,{status:500})},digest,async()=>{unsent.push(1);return true;}),{sent:0,failed:1,blocked:0,error:'Database request failed.'});
 assert.deepEqual(unsent,[]);
 for(const file of ['app/api/cron/telegram-digest/route.ts','app/api/cron/telegram-recap/route.ts']){
  const source=fs.readFileSync(file,'utf8');
  assert.match(source,/deliverToSubscribers\(db,/,file);assert.doesNotMatch(source,/telegram_subscriptions/,file);
 }
});

test('a retried digest run sends nothing twice, and a digest that failed is sent on the retry',async()=>{
 process.env.CRON_SECRET='test-secret';
 const deliveries=deliveryTable();
 const subscriptions=[{user_id:'anna',chat_id:1},{user_id:'bob',chat_id:2}];
 const first=cronRoute({subscriptions,failFor:'bob',deliveries});
 assert.deepEqual(await (await first.GET()).json(),{sent:1,failed:1,blocked:0,error:'Database request failed.'});
 assert.deepEqual(deliveries.rows,[{user_id:'anna',kind:'digest',period:'2026-09-30',delivered:true}]);
 // The retry (or a second run that overlaps it) reaches only Bob.
 const retry=cronRoute({subscriptions,deliveries});
 const response=await retry.GET();
 assert.equal(response.status,200);assert.deepEqual(await response.json(),{sent:1,failed:0,blocked:0});
 assert.deepEqual(retry.sent.map(message=>message.chat_id),[2]);
 const again=cronRoute({subscriptions,deliveries});
 assert.deepEqual(await (await again.GET()).json(),{sent:0,failed:0,blocked:0});assert.equal(again.sent.length,0);
 // A message Telegram refused keeps no claim, so the next run tries it again.
 const refused=deliveryTable(),declined=cronRoute({subscriptions:[{user_id:'anna',chat_id:1}],sendResult:false,deliveries:refused});
 assert.equal((await declined.GET()).status,503);assert.deepEqual(refused.rows,[]);
 // The next day is a new digest.
 assert.ok(!deliveries.rows.some(row=>row.period!=='2026-09-30'));
});

test('the digest reads schedules and holdings in full but cash flow only from the 1st of last month',async()=>{
 process.env.CRON_SECRET='test-secret';
 const old={id:'old',name:'Groceries',kind:'Living expense',amount:999,currency:'USD',date:'2026-08-01',frequency:'Once'};
 const recent={...old,id:'recent',amount:40,date:'2026-09-29'};
 const cron=cronRoute({subscriptions:[{user_id:'anna',chat_id:1}],records:{anna:[rent,old,recent]}});
 await cron.GET();
 const recordReads=cron.reads.filter(path=>path.startsWith('/rest/v1/finance_records'));
 assert.equal(recordReads.length,2);
 assert.ok(recordReads.some(path=>path.includes('frequency=eq.Once')&&path.includes('date=gte.2026-08-01')&&!path.includes('select=*')),'cash flow from the 1st of last month, narrow columns');
 assert.ok(recordReads.every(path=>path.includes('order=id.asc')&&path.includes('limit=500')),'paged by id');
 assert.ok(cron.reads.some(path=>path.startsWith('/rest/v1/account_activity')&&path.includes('action=in.(repayment,mortgage)')));
 assert.match(cron.sent[0].text,/Rent/);
});

test('background work over many owners runs a few at a time, finishes every item and stops after a failure',async()=>{
 const {forEachLimited}=loadTS('lib/bounded-concurrency.ts');
 let open=0,peak=0;const done=[];
 await forEachLimited(Array.from({length:20},(_,index)=>index),3,async item=>{open++;peak=Math.max(peak,open);await new Promise(resolve=>setTimeout(resolve,1));open--;done.push(item);});
 assert.equal(peak,3);assert.deepEqual([...done].sort((a,b)=>a-b),Array.from({length:20},(_,index)=>index));
 await forEachLimited([],8,async()=>{throw Error('never called');});
 const started=[];
 await assert.rejects(forEachLimited([1,2,3,4,5],1,async item=>{started.push(item);if(item===2)throw Error('capture failed');}),/capture failed/);
 assert.deepEqual(started,[1,2],'no new item starts after a failure');
});

test('the bot\'s Upcoming payments answer shows each bill as entered, in its own currency, reading paid debts in pages',async()=>{
 const {upcomingReply}=loadTS('lib/telegram-bot/replies.ts');
 const reads=[];
 const db=(activity=[])=>({async read(path){
  reads.push(path);
  if(path.startsWith('/rest/v1/finance_records'))return recordsFor([{...rent,currency:'USD',amount:500,date:'2026-09-02'}],path);
  if(path.startsWith('/rest/v1/account_activity'))return path.includes('offset=0')?activity:[];
  if(path.startsWith('/rest/v1/payment_occurrences')||path.startsWith('/rest/v1/mortgage_payments')||path.startsWith('/rest/v1/investment_history'))return [];
  throw Error('unexpected '+path);
 }});
 // A USD bill reads in dollars although the primary currency is UZS: no rate is needed, so neither preferences nor snapshots are read.
 const text=await upcomingReply(db(),'anna','en',today);
 assert.match(text,/• Rent · \$500/);assert.doesNotMatch(text,/Exchange rate unavailable/);
 assert.ok(!reads.some(path=>path.startsWith('/rest/v1/user_preferences')||path.startsWith('/rest/v1/portfolio_snapshots')));
 for(const table of ['account_activity','mortgage_payments'])assert.ok(reads.some(path=>path.startsWith('/rest/v1/'+table)&&path.includes('limit=500&offset=0')),table+' is paged');
 // A full page of repayments asks for the next one.
 reads.length=0;
 await upcomingReply(db(Array.from({length:500},()=>({action:'repayment',target_id:null,occurred_on:'2026-09-01'}))),'anna','en',today);
 assert.ok(reads.some(path=>path.startsWith('/rest/v1/account_activity')&&path.includes('offset=500')));
});

test('a chat that blocked the bot keeps its claim, has its digest switched off and is not counted as a failure; a refused release is reported',async()=>{
 // Review BOT-005: a blocked bot failed every run, gave the claim back and alerted the operator forever.
 const reported=[];
 const {deliverToSubscribers}=loadTS('lib/telegram-owner.ts',{'./monitoring':{...loadTS('lib/monitoring.ts'),reportError:async(...args)=>{reported.push(args);}}});
 const deliveries=deliveryTable(),patches=[],digest={kind:'digest',period:'2026-09-30'};
 const db={read:async()=>[{user_id:'a',chat_id:1},{user_id:'b',chat_id:2},{user_id:'c',chat_id:3}],async write(path,init){
  if(path.startsWith('/rest/v1/telegram_subscriptions')){patches.push({path,method:init.method,body:JSON.parse(init.body)});return new Response(null,{status:204});}
  return deliveries.write(path,init);
 }};
 const outcomes={a:'sent',b:'blocked',c:'failed'};
 assert.deepEqual(await deliverToSubscribers(db,digest,async({user_id})=>outcomes[user_id]),{sent:1,failed:1,blocked:1,error:'Telegram did not accept the message.'});
 assert.deepEqual(deliveries.rows.map(row=>row.user_id),['a','b'],'the blocked chat keeps its claim; the failed one is given back');
 assert.equal(patches.length,1);assert.equal(patches[0].method,'PATCH');assert.match(patches[0].path,/user_id=eq\.b&chat_id=eq\.2/);
 assert.equal(patches[0].body.digest_enabled,false);assert.equal('chat_id' in patches[0].body,false,'the chat stays linked');
 // When switching the digest off fails, the message counts as failed and is tried again.
 const failing=deliveryTable();
 assert.deepEqual(await deliverToSubscribers({read:db.read,write:(path,init)=>path.startsWith('/rest/v1/telegram_subscriptions')?Promise.resolve(new Response(null,{status:500})):failing.write(path,init)},digest,async()=>'blocked'),{sent:0,failed:3,blocked:0,error:'Database request failed.'});
 assert.deepEqual(failing.rows,[]);
 // A claim that cannot be given back is reported, and the run goes on.
 assert.equal(reported.length,0);
 const stuck=deliveryTable();
 assert.deepEqual(await deliverToSubscribers({read:async()=>[{user_id:'a',chat_id:1}],write:(path,init)=>init.method==='DELETE'?Promise.resolve(new Response(null,{status:500})):stuck.write(path,init)},digest,async()=>false),{sent:0,failed:1,blocked:0,error:'Telegram did not accept the message.'});
 assert.equal(reported.length,1);assert.equal(reported[0][0],'telegram-delivery');
});

test('the digest cron answers 200 and raises no alert when the only undelivered digests went to chats that blocked the bot',async()=>{
 process.env.CRON_SECRET='test-secret';
 const table=deliveryTable(),muted=[];
 const cron=cronRoute({subscriptions:[{user_id:'anna',chat_id:1}],sendResult:'blocked',deliveries:{rows:table.rows,write:(path,init)=>path.startsWith('/rest/v1/telegram_subscriptions')?(muted.push(path),Promise.resolve(new Response(null,{status:204}))):table.write(path,init)}});
 const response=await cron.GET();
 assert.equal(response.status,200);assert.deepEqual(await response.json(),{sent:0,failed:0,blocked:1});
 assert.equal(muted.length,1);assert.equal(table.rows.length,1,'not retried on the next run');
});

test('sending tells a chat that refuses the bot for good apart from a failure a retry may fix',async()=>{
 const {deliverTelegramMessage,sendTelegramMessage}=loadTS('lib/telegram.ts');
 const config={token:'T',webhookSecret:'S',botUsername:'b'},reply=(status,description)=>async()=>Response.json({ok:false,error_code:status,description},{status});
 assert.equal(await deliverTelegramMessage({chat_id:1,text:'hi'},config,async()=>Response.json({ok:true})),'sent');
 assert.equal(await deliverTelegramMessage({chat_id:1,text:'hi'},config,reply(403,'Forbidden: bot was blocked by the user')),'blocked');
 assert.equal(await deliverTelegramMessage({chat_id:1,text:'hi'},config,reply(403,'Forbidden: user is deactivated')),'blocked');
 assert.equal(await deliverTelegramMessage({chat_id:1,text:'hi'},config,reply(400,'Bad Request: chat not found')),'blocked');
 assert.equal(await deliverTelegramMessage({chat_id:1,text:'hi'},config,reply(400,"Bad Request: can't parse entities")),'failed');
 assert.equal(await deliverTelegramMessage({chat_id:1,text:'hi'},config,reply(429,'Too Many Requests')),'failed');
 assert.equal(await deliverTelegramMessage({chat_id:1,text:'hi'},config,async()=>new Response('not json',{status:400})),'failed');
 assert.equal(await deliverTelegramMessage({chat_id:1,text:'hi'},config,async()=>{throw Error('offline');}),'failed');
 assert.equal(await deliverTelegramMessage({chat_id:1,text:'hi'},null),'failed');
 // Existing callers still get a plain yes or no.
 assert.equal(await sendTelegramMessage({chat_id:1,text:'hi'},config,reply(403,'Forbidden: bot was blocked by the user')),false);
 assert.equal(await sendTelegramMessage({chat_id:1,text:'hi'},config,async()=>Response.json({ok:true})),true);
});

test('where the month\'s money went besides spending: income by source, investing, mortgage principal, debts and lending',()=>{
 const {monthMoves}=loadTS('lib/digest-flow.ts');
 const account=(id,kind,currency='USD')=>({id,name:id,kind,amount:0,currency,date:'2026-01-01',frequency:'Once',quantity:1,cost:0,rate:0,notes:''});
 const once=(id,kind,amount,date,extra={})=>({...account(id,kind),amount,date,...extra});
 const records=[account('cash','Cash'),account('bank','Deposit'),account('stock','Stock'),account('home','Mortgage'),account('car','Loan'),account('friend','Money lent'),
  once('pay','Salary',3000,'2026-09-05',{account_id:'cash'}),once('rent-in','Rent income',500,'2026-09-06',{account_id:'cash'}),once('old','Salary',999,'2026-08-31',{account_id:'cash'}),
  once('m1','Other expense',700,'2026-09-10',{account_id:'cash',mortgage_payment_id:'mp',payment_principal:600,payment_interest:100})];
 const activity=[
  {id:'m1',action:'mortgage',account_id:'cash',target_id:'home',amount:700,received:0,fee:0,occurred_on:'2026-09-10',notes:''},
  {id:'r1',action:'repayment',account_id:'cash',target_id:'car',amount:250,received:0,fee:0,occurred_on:'2026-09-11',notes:''},
  // Moving cash between two accounts of one's own is neither.
  {id:'t1',action:'transfer',account_id:'cash',target_id:'bank',amount:400,received:400,fee:0,occurred_on:'2026-09-12',notes:''},
  {id:'r0',action:'repayment',account_id:'cash',target_id:'car',amount:999,received:0,fee:0,occurred_on:'2026-08-20',notes:''},
 ];
 const movements=[
  {id:'b1',kind:'buy',source_id:'cash',target_id:'stock',source_value:1000,target_value:1000,occurred_on:'2026-09-14'},
  {id:'s1',kind:'sell',source_id:'stock',target_id:'bank',source_value:300,target_value:300,occurred_on:'2026-09-15'},
  {id:'l1',kind:'transfer',source_id:'cash',target_id:'friend',source_value:150,target_value:150,occurred_on:'2026-09-16'},
 ];
 const investmentLinks=[{id:'k1',account_id:'cash',amount:-200,investment_history:{occurred_on:'2026-09-17',record_id:'stock',event_type:'contribution'}}];
 const moves=monthMoves(records,{activity,movements,investmentLinks},[],{from:'2026-09-01',to:'2026-09-30',currency:'USD',rates:{}});
 assert.deepEqual(moves.income,{'k:Salary':3000,'k:Rent income':500});
 // Bought 1,000 and added 200 through the Tracker, sold 300: 900 net. Only the mortgage payment's principal counts.
 assert.deepEqual(moves.moved,{invested:900,mortgage:600,debt:250,lent:150});
 assert.equal(moves.missing,0);
 // An amount without a rate is counted as missing, never guessed.
 const uzs=monthMoves([...records,once('uz','Salary',100,'2026-09-20',{currency:'UZS'})],{activity:[],movements:[],investmentLinks:[]},[],{from:'2026-09-01',to:'2026-09-30',currency:'USD',rates:{}});
 assert.equal(uzs.missing,1);
});

test('the digest Sankey flows each income source into spending, investing, debts and what stayed in the accounts',()=>{
 const cashflow={income:5000,spending:2000,categories:[{key:'Charity',label:'Charity',amount:2000}],sources:[{key:'Salary',label:'Salary',amount:4000},{key:'c-x',label:'Tutoring',amount:1000}],moved:{invested:1500,mortgage:600,debt:0,lent:-50}};
 const [flow]=digestCard([],'en',today,{currency:'USD',cashflow}).card.charts;
 assert.deepEqual(flow.sources.map(node=>[node.label,node.value]),[['Salary','$4,000'],['Tutoring','$1,000']]);
 // Nothing is shown for a destination that took nothing or got money back.
 assert.deepEqual(flow.targets.map(node=>[node.label,node.value,node.detail]),[['Charity','$2,000','40%'],['Investments','$1,500','30%'],['Mortgage','$600','12% · Principal'],['Kept in accounts','$900','18%']]);
 // More moved out than came in: the rest came from savings, and nothing stayed.
 const over=digestCard([],'en',today,{currency:'USD',cashflow:{...cashflow,moved:{invested:4000}}}).card.charts[0];
 assert.deepEqual(over.sources.map(node=>[node.label,node.value]),[['Salary','$4,000'],['Tutoring','$1,000'],['From savings','$1,000']]);
 assert.ok(!over.targets.some(node=>node.label==='Kept in accounts'));
 // Sources that do not add up to the income fall back to one Income source.
 const partial=digestCard([],'en',today,{currency:'USD',cashflow:{...cashflow,sources:[{key:'Salary',label:'Salary',amount:4000}]}}).card.charts[0];
 assert.deepEqual(partial.sources.map(node=>node.label),['Income']);
});

test('the digest cron reads only this month\'s transfers, buys and Tracker moves, and names income by source',async()=>{
 process.env.CRON_SECRET='test-secret';
 const cash={id:'cash',name:'Wallet',kind:'Cash',amount:0,currency:'USD',date:'2026-01-01',frequency:'Once',quantity:0,cost:0,rate:0,notes:''};
 const stock={...cash,id:'stock',name:'ETF',kind:'Stock'};
 const salary={...cash,id:'pay',name:'Pay',kind:'Salary',amount:2000,date:'2026-09-05',account_id:'cash'};
 const cron=cronRoute({subscriptions:[{user_id:'anna',chat_id:1}],records:{anna:[cash,stock,salary]},movements:{anna:[{id:'b1',kind:'buy',source_id:'cash',target_id:'stock',source_value:500,target_value:500,occurred_on:'2026-09-08'}]}});
 await cron.GET();
 assert.ok(cron.reads.some(path=>path.startsWith('/rest/v1/asset_movements')&&path.includes('occurred_on=gte.2026-09-01')&&path.includes('kind=neq.interest')));
 assert.ok(cron.reads.some(path=>path.startsWith('/rest/v1/account_activity')&&path.includes('action=in.(transfer,repayment,mortgage)')&&path.includes('occurred_on=gte.2026-09-01')));
 assert.ok(cron.reads.some(path=>path.startsWith('/rest/v1/investment_account_links')&&path.includes('event_type=neq.expense')));
 const [flow]=cron.sent[0].picture.card.charts;
 assert.deepEqual(flow.sources.map(node=>[node.label,node.value]),[['Salary','$2,000']]);
 assert.deepEqual(flow.targets.map(node=>[node.label,node.value]),[['Investments','$500'],['Kept in accounts','$1,500']]);
});

test('the month ahead: the budget against spending in its categories, the goal funded first, and the cash on hand',()=>{
 const {digestBudget,digestGoal,digestCash}=loadTS('lib/digest-plan.ts');
 const source=(amounts,extra={})=>({categories:[{id:'c-feed',name:'Sheep feed',direction:'expense'}],removed:[],state:{mode:'category',applyForward:false,categories:[],amounts,...extra}});
 const amount=(category_key,value,currency='USD',month='2026-09')=>({category_key,month,amount:value,currency,applies_forward:true});
 // Only spending in budgeted categories counts against the budget.
 assert.deepEqual(digestBudget(source([amount('Living expense',500),amount('c-feed',300)]),'2026-09','USD',{},{'k:Living expense':200,'c:c-feed':350,'k:Charity':999}),{total:800,spent:550});
 assert.deepEqual(digestBudget(source([amount('Living expense',1200000,'UZS')]),'2026-09','USD',{UZS:12000},{}),{total:100,spent:0});
 // No budget, or one no rate converts, shows nothing rather than a wrong total.
 assert.equal(digestBudget(source([]),'2026-09','USD',{},{}),undefined);
 assert.equal(digestBudget(source([amount('Living expense',5,'EUR')]),'2026-09','USD',{},{}),undefined);
 const goal=(id,extra)=>({id,name:id,kind:'savings',target:1000,allocated:100,archived:false,account_id:'cash',...extra});
 const records=[{id:'cash',kind:'Cash',currency:'UZS',amount:0}];
 assert.deepEqual(digestGoal([goal('Trip',{funding_priority:5}),goal('Emergency fund',{funding_priority:1}),goal('Old',{archived:true,funding_priority:0}),goal('Done',{completed_on:'2026-09-01',funding_priority:0}),goal('Worth',{kind:'net_worth',funding_priority:0})],records,'USD'),{name:'Emergency fund',saved:100,target:1000,currency:'UZS'});
 assert.equal(digestGoal([goal('Worth',{kind:'net_worth'})],records,'USD'),undefined);
 // The cash on hand: every cash account today as one total, and the bills still to pay from it by month end.
 const cash={id:'cash',name:'Wallet',kind:'Cash',currency:'USD',amount:1000,date:'2026-01-01',frequency:'Once',quantity:0,cost:0,rate:0,notes:''};
 const som={...cash,id:'som',name:'Som',currency:'UZS',amount:2400000};
 const rent={...cash,id:'rent',name:'Rent',kind:'Rent expense',amount:1200,date:'2026-09-28',frequency:'Monthly',account_id:'cash'};
 const pay={...rent,id:'pay',name:'Pay',kind:'Salary',amount:3000,date:'2026-09-25'};
 const base={occurrences:[],debtPayments:[],today:'2026-09-20',currency:'USD',rates:{UZS:12000}};
 assert.deepEqual(digestCash({...base,records:[cash,som,rent,pay]}),{balance:1200,due:1200},'income on its way is not a payment due');
 // A bill due next month is not this month's; one already late still is.
 assert.deepEqual(digestCash({...base,records:[cash,{...rent,date:'2026-10-02'}]}),{balance:1000,due:0});
 assert.deepEqual(digestCash({...base,records:[cash,{...rent,date:'2026-09-05'}]}),{balance:1000,due:1200});
 // No cash account, or a balance no rate converts, shows nothing; a bill no rate converts only drops what is due.
 assert.equal(digestCash({...base,records:[rent]}),undefined);
 assert.equal(digestCash({...base,records:[{...cash,currency:'EUR'}]}),undefined);
 assert.deepEqual(digestCash({...base,records:[cash,{...rent,currency:'EUR'}]}),{balance:1000});
});

test('the digest cron reads the budget and goals, and a failed read leaves those cards out without holding the digest back',async()=>{
 process.env.CRON_SECRET='test-secret';
 const cash={id:'cash',name:'Wallet',kind:'Cash',amount:500,currency:'USD',date:'2026-01-01',frequency:'Once',quantity:0,cost:0,rate:0,notes:''};
 const food={...cash,id:'food',name:'Food',kind:'Living expense',amount:120,date:'2026-09-10',account_id:'cash'};
 const cron=cronRoute({subscriptions:[{user_id:'anna',chat_id:1}],records:{anna:[cash,food]},
  budgets:{anna:{settings:[{mode:'category',apply_forward:false}],amounts:[{category_key:'Living expense',month:'2026-09-01',amount:400,currency:'USD',applies_forward:true}]}},
  goals:{anna:[{id:'g',name:'Emergency fund',kind:'savings',target:1000,allocated:250,archived:false,account_id:'cash',currency:'USD'}]}});
 await cron.GET();
 const card=cron.sent[0].picture.card;
 // On the month's last day, what is left of the budget is the day's own allowance.
 assert.deepEqual(card.meter,{title:'Monthly budget',total:'$400 total',remaining:'$280 left',share:0.3,tone:'good',note:'$280 a day to stay on budget'});
 // Each day's spending from the 1st is read from the same records, and a day without records says so.
 assert.equal(card.hero.spark.values.length,30);assert.equal(card.hero.spark.values[9],120);assert.equal(card.hero.spark.highlight,28);assert.equal(card.hero.spark.caption,'Average a day: $4');
 assert.deepEqual(card.activity,{title:'Yesterday',sections:[],empty:'Nothing was recorded yesterday.'});
 assert.deepEqual(card.panels.map(panel=>[panel.title,panel.value,panel.note]),[['Emergency fund','$250','25% funded'],['Total cash','$500',undefined]]);
 assert.ok(cron.reads.some(path=>path.startsWith('/rest/v1/budget_amounts')&&path.includes('user_id=eq.anna')));
 assert.ok(cron.reads.some(path=>path.startsWith('/rest/v1/savings_goals')&&path.includes('user_id=eq.anna')));
 const failing=cronRoute({subscriptions:[{user_id:'anna',chat_id:1}],records:{anna:[cash,food]},goals:{get anna(){throw Error('goals down');}}});
 await failing.GET();
 assert.equal(failing.sent.length,1);
 assert.equal(failing.sent[0].picture.card.meter,undefined);assert.deepEqual(failing.sent[0].picture.card.panels,[]);
});

test('the digest\'s investment result converts a foreign holding at this month\'s kept rates, read once',async()=>{
 process.env.CRON_SECRET='test-secret';
 const deposit={id:'dep',name:'Deposit',kind:'Deposit',amount:12000000,currency:'UZS',date:'2026-06-01',frequency:'Once',quantity:1,cost:0,rate:0,notes:''};
 const opened={id:'e',record_id:'dep',event_type:'contribution',amount:12000000,occurred_on:'2026-06-01',created_at:'2026-06-01T10:00:00Z',balance:12000000,ownership_percentage:100,principal:0,interest:0,notes:''};
 const options={subscriptions:[{user_id:'anna',chat_id:1}],records:{anna:[deposit]},events:{anna:[opened]},currencies:{anna:['USD']},snapshots:{anna:[{snapshot_date:'2026-09-30',totals:{},rates:{USD:1,UZS:12500}}]}};
 const cron=cronRoute({...options,dayRates:[{day:'2026-08-31',UZS:12000}]});
 await cron.GET();
 // $1,000 on 1 September at 12,000 a dollar, $960 today at 12,500.
 assert.match(cron.sent[0].text,/Investments: −\$40 this month/);
 assert.equal(cron.reads.filter(path=>path.startsWith('/rest/v1/exchange_rate_days')).length,1);
 const without=cronRoute(options);
 await without.GET();
 assert.equal(without.sent.length,1);assert.doesNotMatch(without.sent[0].text,/Investments:/,'no kept rates: today\'s stands in, and nothing moved');
});
