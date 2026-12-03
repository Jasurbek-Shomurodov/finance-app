import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {loadTS} from './helpers/load-ts.mjs';
import {deliveryTable,recordsFor} from './helpers/telegram-cron.mjs';
const {reportCardSvg,wrapText,estimateWidth,cardLanguage,drawable}=loadTS('lib/report-card.ts');
const {digestCard}=loadTS('lib/digest-message.ts');
const {recapCard,recapMessage}=loadTS('lib/recap-message.ts');
const {monthlyCard,monthlyMessage}=loadTS('lib/monthly-message.ts');
const today='2026-10-19';
const record=(name,kind,amount,currency='UZS')=>({id:name,name,kind,amount,currency,date:today,frequency:'Monthly',quantity:0,cost:0,rate:0,notes:''});
const items=[
 {amount:50000000,key:'a',record:record('Debt for Tracker car','Loan',50000000),date:'2026-10-05',overdue:true,type:'repayment'},
 {amount:1000000,key:'b',record:record('Sheep feed','Living expense',1000000),date:'2026-10-21',overdue:false,type:'scheduled'},
 {amount:5000000,key:'c',record:record('Solar Panel','Rent income',5000000),date:'2026-10-25',overdue:false,type:'scheduled'},
];
const extras={name:'HOGGISH',currency:'USD',netWorth:{amount:314690,start:309460},cashflow:{income:4200,spending:3270,categories:[
 {key:'Living expense',label:'Living expense',amount:1240},{key:'Rent expense',label:'Rent expense',amount:800},{key:'c-feed',label:'Sheep feed',amount:520},
 {key:'Charity',label:'Charity',amount:300},{key:'c-car',label:'Car',amount:210},{key:'Other expense',label:'Other expense',amount:120},{key:'c-x',label:'Phone',amount:80}],
 previous:{income:3900,spending:3810,categories:[{key:'Living expense',amount:1500},{key:'c-feed',amount:400},{key:'Other expense',amount:50},{key:'c-x',amount:30}]}}};

test('the digest card shows this month against last month, the budget, where the money went as a Sankey, the goal and the cash on hand, and the next payments',()=>{
 const {categoryColor}=loadTS('lib/category-colors.ts');
 const {card,caption}=digestCard(items,'en',today,extras);
 assert.equal(caption,'☀️ <b>Good morning, HOGGISH</b>');
 assert.equal(card.title,'Good morning, HOGGISH');
 assert.equal(card.period,'19 October 2026');assert.equal(card.list.title,'Upcoming payments');assert.equal(card.activity,undefined);
 // Spending is stated plainly either way, never coloured as good or bad news.
 assert.deepEqual(card.hero,{label:'Spent this month',value:'$3,270',detail:'$540 less than last month by this day',direction:'down'});
 assert.deepEqual(card.figures,[
  {label:'Income',value:'$4,200',icon:'wallet',detail:'Last month: $3,900'},
  {label:'Net cash flow',value:'$930',icon:'arrowUpDown',detail:'22% of income',tone:'good'},
  {label:'Net worth',value:'$314,690',icon:'chart',detail:'+$5,230 this month',tone:'good'},
 ]);
 const [flow]=card.charts;
 assert.equal(flow.kind,'flow');assert.equal(flow.title,'Where your money went');
 assert.deepEqual(flow.sources.map(node=>[node.label,node.value]),[['Income','$4,200']]);
 // The five largest keep their own colour and last month's amount by the same day; the rest fold into Other; then what stayed.
 assert.deepEqual(flow.targets.map(node=>[node.label,node.value,node.detail]),[
  ['Living expense','$1,240','30% · Last month: $1,500'],['Rent expense','$800','19%'],['Sheep feed','$520','12% · Last month: $400'],
  ['Charity','$300','7%'],['Car','$210','5%'],['Other','$200','5% · Last month: $80'],['Kept in accounts','$930','22%'],
 ]);
 assert.equal(flow.targets[0].color,categoryColor('Living expense'));assert.equal(flow.targets[2].color,categoryColor('c-feed'));
 // Each built-in category has its own icon; an added one is a tag, and what stayed is a piggy bank.
 assert.deepEqual(flow.targets.map(node=>node.icon),['house','building','tag','heart','tag','ellipsis','piggyBank']);
 assert.equal(digestCard(items,'en',today,{...extras,netWorth:{amount:1,start:5}}).card.figures[2].tone,'bad');
 // Spending past income draws the gap from savings, and nothing is saved.
 const over=digestCard([],'en',today,{currency:'USD',cashflow:{income:100,spending:250,categories:[{key:'Charity',label:'Charity',amount:250}]}}).card.charts[0];
 assert.deepEqual(over.sources.map(node=>[node.label,node.value]),[['Income','$100'],['From savings','$150']]);
 assert.deepEqual(over.targets.map(node=>node.label),['Charity']);
 // One list, each payment as it was entered with when it is due: overdue in red, income in green.
 assert.deepEqual(card.list.sections,[{rows:[
  {label:'Debt for Tracker car',value:'UZS\u00a050,000,000',detail:'Overdue · 5 October 2026 · repayment',icon:'landmark',detailTone:'bad',color:'#c0392b'},
  {label:'Sheep feed',value:'UZS\u00a01,000,000',detail:'21 October 2026',icon:'house'},
  {label:'Solar Panel',value:'+UZS\u00a05,000,000',detail:'25 October 2026 · income',icon:'wallet',tone:'good',color:'#3f7d3a'},
 ]}]);
 assert.equal(digestCard([{...items[1],date:today}],'en',today).card.list.sections[0].rows[0].detail,'Today');
 assert.equal(card.footer,'Totals are in USD');
 // Without a budget, a goal or a cash account, those cards are left out.
 assert.equal(card.meter,undefined);assert.deepEqual(card.panels,[]);
 const planned=digestCard(items,'en',today,{...extras,plan:{budget:{total:4000,spent:3270},goal:{name:'Emergency fund',saved:8400,target:10000,currency:'UZS'},cash:{balance:5320,due:1600}}}).card;
 // $730 over the 13 days left, today included, in whole amounts rounded down.
 assert.deepEqual(planned.meter,{title:'Monthly budget',total:'$4,000 total',remaining:'$730 left',share:3270/4000,tone:'good',note:'$56 a day to stay on budget'});
 // A goal reads in its own currency.
 assert.deepEqual(planned.panels,[
  {title:'Emergency fund',icon:'shield',value:'UZS\u00a08,400',detail:'of UZS\u00a010,000',share:0.84,note:'84% funded',noteTone:'good'},
  // Every cash account as one total in the display currency, and what is still to pay from it this month.
  {title:'Total cash',icon:'wallet',value:'$5,320',note:'$1,600 still due this month'},
 ]);
 const cashPanel=cash=>digestCard(items,'en',today,{...extras,plan:{cash}}).card.panels;
 // Payments the cash does not cover read in red; nothing due, or an amount no rate converts, leaves the line out.
 assert.deepEqual(cashPanel({balance:900,due:1600}),[{title:'Total cash',icon:'wallet',value:'$900',note:'$1,600 still due this month',noteTone:'bad'}]);
 assert.deepEqual(cashPanel({balance:900,due:0.2}),[{title:'Total cash',icon:'wallet',value:'$900'}]);
 assert.deepEqual(cashPanel({balance:-40}),[{title:'Total cash',icon:'wallet',value:'−$40'}]);
 const {digestMessage}=loadTS('lib/digest-message.ts');
 assert.match(digestMessage([],'en',today,{currency:'USD',plan:{cash:{balance:5320,due:1600}}}),/💵 Total cash: \$5,320 · \$1,600 still due this month/);
 assert.match(digestMessage([],'en',today,{currency:'USD',plan:{cash:{balance:5320}}}),/💵 Total cash: \$5,320\n/);
 const short=digestCard(items,'en',today,{...extras,plan:{budget:{total:3000,spent:3270}}}).card;
 assert.deepEqual([short.meter.remaining,short.meter.tone,short.meter.note],['$270 over','bad',undefined]);
});

test('a digest card with nothing due says so, a name is escaped only in the HTML caption, and a long list says what it left out',()=>{
 const empty=digestCard([],'en',today,{name:'<b>X</b>'});
 assert.deepEqual(empty.card.list,{title:'Upcoming payments',sections:[{rows:[]}],empty:'Nothing is due soon.'});assert.equal(empty.card.lines,undefined);assert.deepEqual(empty.card.figures,[]);assert.equal(empty.card.hero,undefined);assert.deepEqual(empty.card.charts,[]);assert.equal(empty.card.period,'19 October 2026');
 assert.match(reportCardSvg(empty.card),/>Nothing is due soon\.</);
 assert.equal(empty.card.title,'Good morning, <b>X</b>');assert.equal(empty.caption,'☀️ <b>Good morning, &lt;b&gt;X&lt;/b&gt;</b>');
 const many=Array.from({length:40},(_,index)=>({...items[1],key:'k'+index,record:record('Bill '+index,'Living expense',1000)}));
 const long=digestCard(many,'en',today).card;
 assert.equal(long.list.sections[0].rows.length,6);assert.equal(long.footer,'34 more · Totals are in USD');
 assert.equal(digestCard([],'ru',today,{name:'Анна'}).card.title,'Доброе утро, Анна');
});

test('the recap card shows the week as the saving and its figures with the share button, and a quiet week keeps its text',()=>{
 const input={name:'Aziz',currency:'USD',from:'2026-09-28',to:'2026-10-04',income:1000,spending:420,top:{label:'Living expense',amount:200},goalsMoved:2,shareOrigin:'https://hoggish.app'};
 const picture=recapCard(input,'en');
 assert.equal(picture.caption,'📊 <b>Your week, Aziz</b>');
 assert.equal(picture.card.period,'28 September 2026 – 4 October 2026');
 assert.deepEqual(picture.card.hero,{label:'Saved',value:'$580'});
 assert.deepEqual(picture.card.figures,[{label:'Income',value:'$1,000',icon:'wallet'},{label:'Spending',value:'$420',icon:'coins'},{label:'Top spending',value:'$200',detail:'Living expense',icon:'tag'}]);
 assert.deepEqual(picture.card.lines,['Goals moved forward: 2']);
 assert.deepEqual(picture.keyboard,recapMessage(input,'en').keyboard);
 assert.deepEqual(recapCard({...input,income:100,spending:400},'en').card.hero,{label:'Saved',value:'−$300'});
 const partial=recapCard({...input,missing:1},'en').card;
 assert.deepEqual(partial.hero,{label:'Saved',value:'—',detail:'Exchange rate unavailable.'});assert.deepEqual(partial.figures,[]);
 assert.equal(recapCard({...input,income:0,spending:0,goalsMoved:0,top:null},'en'),null);
});

const month={name:'Aziz',currency:'USD',month:'2026-09-01',income:3000,spending:1800,previous:{spending:2000},categories:[{key:'Living expense',label:'Living expense',amount:900},{label:'Pets',amount:450}],netWorth:{amount:314690,change:5200}};
test('the monthly report states the month\'s saving, spending against the month before, the top categories and net worth',()=>{
 assert.equal(monthlyMessage(month,'en'),[
  '📅 <b>Your month, Aziz</b>','September 2026','',
  '💰 You saved $1,200 this month.',
  '🧾 Spending: $1,800 · $200 less than the month before',
  '🏷 Top spending: Living expense · $900',
  '🏷 Top spending: Pets · $450',
  '📈 Net worth: $314,690 · +$5,200 this month',
 ].join('\n'));
 const {card,caption}=monthlyCard(month,'en');
 assert.equal(caption,'📅 <b>Your month, Aziz</b> · September 2026');
 assert.equal(card.period,'September 2026');
 assert.deepEqual(card.hero,{label:'Saved',value:'$1,200'});
 assert.deepEqual(card.figures,[
  {label:'Income',value:'$3,000',icon:'wallet'},
  {label:'Spending',value:'$1,800',icon:'coins',detail:'$200 less than the month before'},
  {label:'Net worth',value:'$314,690',icon:'chart',detail:'+$5,200 this month',tone:'good'},
 ]);
 // Each category has a bar for its share of the month's spending, in its own colour when its key is known.
 const {categoryColor}=loadTS('lib/category-colors.ts');
 assert.deepEqual(card.list,{title:'Top spending',sections:[{rows:[{label:'Living expense',value:'$900',detail:'50%',share:0.5,icon:'house',color:categoryColor('Living expense')},{label:'Pets',value:'$450',detail:'25%',share:0.25}]}]});
 assert.equal(monthlyCard({...month,income:1000},'en').card.hero.value,'−$800');
 assert.match(monthlyMessage({...month,income:1000,previous:{spending:1000}},'en'),/You spent \$800 more than you earned this month\.\n🧾 Spending: \$1,800 · \$800 more than the month before/);
 assert.ok(monthlyMessage({...month,name:'',netWorth:undefined},'ru').startsWith('📅 <b>Ваш месяц</b>\n'));
});

test('a quiet, incomplete or first month never shows a guessed total or comparison',()=>{
 const quiet=monthlyCard({...month,income:0,spending:0,categories:[],netWorth:undefined},'en').card;
 assert.deepEqual(quiet.lines,["A quiet month. Add this month's records to see your report."]);assert.deepEqual(quiet.figures,[]);assert.equal(quiet.hero,undefined);
 const missing=monthlyCard({...month,missing:2},'en').card;
 assert.deepEqual(missing.hero,{label:'Saved',value:'—',detail:'Exchange rate unavailable.'});assert.equal(missing.list,undefined);assert.deepEqual(missing.figures.map(tile=>tile.label),['Net worth']);
 assert.match(monthlyMessage({...month,missing:2},'en'),/💰 Saved: Exchange rate unavailable\.\n📈 Net worth/);
 // The month before was incomplete or empty: the spending stands alone.
 for(const previous of [{spending:2000,missing:1},{spending:0},undefined])assert.deepEqual(monthlyCard({...month,previous},'en').card.figures[1],{label:'Spending',value:'$1,800',icon:'coins'});
 assert.deepEqual(monthlyCard({...month,netWorth:{amount:100,change:null}},'en').card.figures[2],{label:'Net worth',value:'$100',icon:'chart'});
 assert.deepEqual(monthlyCard({...month,netWorth:{amount:100,change:-40}},'en').card.figures[2],{label:'Net worth',value:'$100',icon:'chart',detail:'−$40 this month',tone:'bad'});
});

test('the card wraps long text, escapes names and draws what the bundled font has',()=>{
 assert.deepEqual(wrapText('one two three',estimateWidth('one two',10)+1,10,estimateWidth),['one two','three']);
 assert.deepEqual(wrapText('a b c d e f',estimateWidth('a b',10)+1,10,estimateWidth,{limit:2}),['a b','c…']);
 assert.deepEqual(wrapText('abcdefgh',estimateWidth('abc',10)+1,10,estimateWidth),['abc','def','gh']);
 assert.equal(drawable('−$422'),'–$422');
 const svg=reportCardSvg({title:'Good morning, <Ann & Bob>',figures:[{label:'Net worth',value:'−$5'}],list:{sections:[{title:'Today',rows:[{label:'Rent "flat"',value:'$1'}]},{title:'Empty',rows:[]}]},lines:['Goals moved forward: 2'],footer:'3 more'});
 assert.match(svg,/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="1080" height="\d+"/);
 assert.match(svg,/Good morning, &lt;Ann &amp; Bob&gt;/);assert.match(svg,/Rent &quot;flat&quot;/);assert.match(svg,/–\$5/);assert.doesNotMatch(svg,/−/);
 assert.match(svg,/>Net worth</);assert.match(svg,/>TODAY</);assert.match(svg,/3 more/);assert.doesNotMatch(svg,/EMPTY/,'a section without rows is left out');
 // The figures share one card the width of the content.
 assert.match(svg,/<rect x="76" y="[\d.]+" width="928"/);
 const height=card=>Number(/height="(\d+)"/.exec(reportCardSvg(card))[1]);
 const listOf=rows=>({title:'T',list:{sections:[{title:'S',rows}]}});
 assert.ok(height(listOf([{label:'a',value:'1'},{label:'b',value:'2'}]))>height(listOf([{label:'a',value:'1'}])));
 // Four figures sit two to a row, so none is left alone; a detail too long for its column takes a second line.
 const tile=(label,detail)=>({label,value:'$1',...(detail?{detail}:{})});
 assert.ok(height({title:'T',figures:[tile('a'),tile('b'),tile('c'),tile('d')]})>height({title:'T',figures:[tile('a'),tile('b'),tile('c')]}));
 assert.ok(height({title:'T',figures:[tile('a','one two three four five six seven eight nine ten eleven twelve'),tile('b'),tile('c')]})>height({title:'T',figures:[tile('a','one'),tile('b'),tile('c')]}));
 // A row with an icon draws it in its colour, a share draws a bar that long, and an empty list says so.
 const rows=reportCardSvg({title:'T',activity:{title:'Yesterday',aside:'Spent: $5',sections:[],empty:'Nothing was recorded yesterday.'},list:{title:'Top spending',sections:[{rows:[{label:'Food',value:'$5',detail:'50%',share:0.5,icon:'house',color:'#123456'}]}]}});
 assert.match(rows,/>Nothing was recorded yesterday\.</);assert.match(rows,/>Spent: \$5</);assert.match(rows,/fill="#123456" fill-opacity="0.16"/);assert.match(rows,/height="8" rx="4" fill="#123456"/);assert.match(rows,/text-anchor="end" fill="#6d7468">50%</);
});

test('the picture is drawn for languages the bundled font covers; the others keep the text',()=>{
 for(const code of ['en','ru','uz','uk','de','vi','tr','pl'])assert.ok(cardLanguage(code),code);
 for(const code of ['ar','ur','fa','he','hi','bn','th','zh','ja','ko'])assert.ok(!cardLanguage(code),code);
});

test('the card renders as a PNG in the bundled font',async()=>{
 const {renderReportCard}=loadTS('lib/report-card-render.ts');
 const png=await renderReportCard(digestCard(items,'en',today,extras).card);
 assert.deepEqual([...png.subarray(0,8)],[137,80,78,71,13,10,26,10]);
 // The width is in the PNG header, big-endian at byte 16.
 assert.equal(new DataView(png.buffer,png.byteOffset).getUint32(16),1080);
 const {next}=JSON.parse(fs.readFileSync('package.json','utf8')).dependencies,sharp=JSON.parse(fs.readFileSync('package.json','utf8')).dependencies.sharp;
 assert.ok(next&&sharp,'sharp is a dependency of its own, not only one Next may skip');
 assert.match(fs.readFileSync('next.config.ts','utf8'),/outputFileTracingIncludes:\{'\/api\/cron\/telegram-\*':\['\.\/public\/fonts\/NotoSans-Regular\.ttf'\]\}/);
});

test('a photo is uploaded as multipart with its caption and keyboard, and its outcome read like a message\'s',async()=>{
 const {deliverTelegramPhoto}=loadTS('lib/telegram.ts');
 const config={token:'T',webhookSecret:'S',botUsername:'b'};
 let call;
 const outcome=await deliverTelegramPhoto({chat_id:7,photo:new Uint8Array([1,2,3]),filename:'card.png',caption:'<b>Hi</b>',keyboard:{inline:[[{text:'Share',url:'https://x'}]]}},config,async(url,init)=>{call={url,init};return Response.json({ok:true});});
 assert.equal(outcome,'sent');
 assert.equal(call.url,'https://api.telegram.org/botT/sendPhoto');
 const form=call.init.body;
 assert.equal(form.get('chat_id'),'7');assert.equal(form.get('caption'),'<b>Hi</b>');assert.equal(form.get('parse_mode'),'HTML');
 assert.deepEqual(JSON.parse(form.get('reply_markup')),{inline_keyboard:[[{text:'Share',url:'https://x'}]]});
 const photo=form.get('photo');assert.equal(photo.name,'card.png');assert.equal(photo.type,'image/png');assert.deepEqual([...new Uint8Array(await photo.arrayBuffer())],[1,2,3]);
 let plain;
 await deliverTelegramPhoto({chat_id:7,photo:new Uint8Array([1]),filename:'p.png'},config,async(url,init)=>{plain=init.body;return Response.json({ok:true});});
 assert.equal(plain.get('caption'),null);assert.equal(plain.get('reply_markup'),null);
 assert.equal(await deliverTelegramPhoto({chat_id:7,photo:new Uint8Array([1]),filename:'p.png'},config,async()=>Response.json({description:'Forbidden: bot was blocked by the user'},{status:403})),'blocked');
 assert.equal(await deliverTelegramPhoto({chat_id:7,photo:new Uint8Array([1]),filename:'p.png'},config,async()=>{throw Error('offline');}),'failed');
 // A send Telegram turns away for now (429, 5xx) is tried once more; a second refusal is a failure, a timeout is not retried.
 const {deliverTelegramMessage}=loadTS('lib/telegram.ts');
 const replies=list=>{const calls=[];return {calls,fetcher:async(url,init)=>{calls.push(init.body);return list[calls.length-1];}};};
 let flaky=replies([Response.json({ok:false,parameters:{retry_after:0}},{status:429}),Response.json({ok:true})]);
 assert.equal(await deliverTelegramMessage({chat_id:7,text:'hi'},config,flaky.fetcher),'sent');assert.equal(flaky.calls.length,2);assert.equal(flaky.calls[0],flaky.calls[1]);
 flaky=replies([new Response(null,{status:503}),new Response(null,{status:502})]);
 assert.equal(await deliverTelegramMessage({chat_id:7,text:'hi'},config,flaky.fetcher),'failed');assert.equal(flaky.calls.length,2);
 flaky=replies([Response.json({description:'Bad Request: message is too long'},{status:400})]);
 assert.equal(await deliverTelegramMessage({chat_id:7,text:'hi'},config,flaky.fetcher),'failed');assert.equal(flaky.calls.length,1,'a refusal for good is not retried');
 let thrown=0;
 assert.equal(await deliverTelegramMessage({chat_id:7,text:'hi'},config,async()=>{thrown++;throw Error('timeout');}),'failed');assert.equal(thrown,1);
});

test('a report goes as its picture, as text where the language has none, and as text only when the render fails',async()=>{
 const sent=[],reported=[];
 const telegram={...loadTS('lib/telegram.ts'),deliverTelegramPhoto:async photo=>{sent.push(['photo',photo]);return 'sent';},deliverTelegramMessage:async message=>{sent.push(['text',message]);return 'sent';}};
 const {deliverReport}=loadTS('lib/telegram-report.ts',{'./telegram':telegram,'./monitoring':{reportError:async(...args)=>{reported.push(args);}}});
 const picture={card:{title:'T'},caption:'<b>T</b>',filename:'t.png',keyboard:{inline:[]}};
 const png=new Uint8Array([9]);
 assert.equal(await deliverReport({chat_id:1,language:'en',text:'text',picture},null,async()=>png),'sent');
 assert.deepEqual(sent.pop(),['photo',{chat_id:1,photo:png,filename:'t.png',caption:'<b>T</b>',keyboard:{inline:[]}}]);
 await deliverReport({chat_id:1,language:'ja',text:'text',keyboard:{inline:[]},picture},null,async()=>{throw Error('must not render');});
 assert.deepEqual(sent.pop(),['text',{chat_id:1,text:'text',keyboard:{inline:[]}}]);
 await deliverReport({chat_id:1,language:'en',text:'quiet',picture:null},null,async()=>{throw Error('must not render');});
 assert.deepEqual(sent.pop(),['text',{chat_id:1,text:'quiet',keyboard:undefined}]);
 await deliverReport({chat_id:1,language:'en',text:'text',picture},null,async()=>{throw Error('no sharp');});
 assert.deepEqual(sent.pop(),['text',{chat_id:1,text:'text',keyboard:undefined}]);
 assert.equal(reported.length,1);assert.equal(reported[0][1].message,'no sharp');
 // A failed upload is not followed by the text: Telegram may have shown the picture already.
 const failing=loadTS('lib/telegram-report.ts',{'./telegram':{...telegram,deliverTelegramPhoto:async()=>'failed'},'./monitoring':{reportError:async()=>{}}});
 assert.equal(await failing.deliverReport({chat_id:1,language:'en',text:'text',picture},null,async()=>png),'failed');
 assert.equal(sent.length,0);
});

function monthlyRoute({subscriptions,records={},categories={},prefs={},snapshots={},sendResult=true,deliveries=deliveryTable(),today='2026-10-01'}){
 const sent=[],reads=[];
 const db={
  async read(path){
   reads.push(path);
   const who=/user_id=eq\.([\w-]+)/.exec(path)?.[1];
   if(path.startsWith('/rest/v1/telegram_subscriptions'))return subscriptions;
   if(path.startsWith('/rest/v1/finance_records'))return recordsFor(records[who]??[],path);
   if(path.startsWith('/rest/v1/transaction_categories'))return categories[who]??[];
   if(path.startsWith('/rest/v1/transaction_splits')||path.startsWith('/rest/v1/investment_account_links'))return [];
   if(path.startsWith('/rest/v1/user_preferences'))return who in prefs?[prefs[who]]:[];
   if(path.startsWith('/rest/v1/portfolio_snapshots')){const day=/occurred_on=lte\.([\d-]+)/.exec(path)[1];return (snapshots[who]??[]).filter(row=>row.occurred_on<=day).sort((a,b)=>b.occurred_on.localeCompare(a.occurred_on)).slice(0,1);}
   throw Error('unexpected '+path);
  },
  write:deliveries.write,
 };
 const route=loadTS('app/api/cron/telegram-monthly/route.ts',{
  '@/lib/day-rate-tables':{withDayRates:async records=>records,keepDayRates:async()=>{}},
  '@/lib/service-role':{serviceDatabase:()=>db},
  '@/lib/telegram':{telegramConfig:()=>({token:'T',webhookSecret:'S',botUsername:'b'}),escapeHtml:text=>text.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')},
  '@/lib/telegram-report':{deliverReport:async report=>{sent.push(report);return sendResult;}},
  '@/lib/deposit-interest':{depositToday:()=>today},
 });
 return {sent,reads,deliveries,GET:()=>route.GET(new Request('https://local',{headers:{authorization:'Bearer test-secret'}}))};
}
const once=(id,kind,amount,date,extra={})=>({id,name:id,kind,amount,currency:'USD',date,frequency:'Once',quantity:0,cost:0,rate:0,notes:'',...extra});
const snapshot=(occurred_on,assets)=>({occurred_on,assets,debt:0,rates:{USD:1},updated_at:occurred_on+'T18:00:00Z'});

test('the monthly cron reports the month that ended, in the owner\'s language and names, once per month',async()=>{
 process.env.CRON_SECRET='test-secret';
 const deliveries=deliveryTable();
 const setup={deliveries,subscriptions:[{user_id:'anna',chat_id:1}],prefs:{anna:{language:'en',display_name:'Anna',currencies:['USD']}},
  records:{anna:[once('pay','Salary',3000,'2026-09-05'),once('food','Living expense',900,'2026-09-10'),once('vet','Other expense',450,'2026-09-12',{custom_category_id:'c-pets'}),once('aug','Living expense',2000,'2026-08-20'),once('oct','Living expense',99,'2026-10-01')]},
  categories:{anna:[{id:'c-pets',name:'Pets'}]},
  snapshots:{anna:[snapshot('2026-08-31',10000),snapshot('2026-09-30',12500),snapshot('2026-10-01',99999)]}};
 const cron=monthlyRoute(setup);
 const response=await cron.GET();
 assert.equal(response.status,200);assert.deepEqual(await response.json(),{sent:1,failed:0,blocked:0});
 const [report]=cron.sent;
 assert.equal(report.chat_id,1);assert.equal(report.language,'en');assert.equal(report.picture.filename,'hoggish-2026-09.png');
 assert.equal(report.picture.caption,'📅 <b>Your month, Anna</b> · September 2026');
 assert.deepEqual(report.picture.card.hero,{label:'Saved',value:'$1,650'});
 assert.deepEqual(report.picture.card.figures,[
  {label:'Income',value:'$3,000',icon:'wallet'},
  {label:'Spending',value:'$1,350',icon:'coins',detail:'$650 less than the month before'},
  {label:'Net worth',value:'$12,500',icon:'chart',detail:'+$2,500 this month',tone:'good'},
 ]);
 // The route hands each category's key over, so a built-in one has its icon and an added one a tag.
 assert.deepEqual(report.picture.card.list.sections[0].rows.map(row=>[row.label,row.value,row.icon]),[['Living expense','$900','house'],['Pets','$450','tag']]);
 assert.match(report.text,/You saved \$1,650 this month\./);
 // Cash flow is read from the month before on, and only up to it.
 assert.ok(cron.reads.some(path=>path.includes('finance_records')&&path.includes('date=gte.2026-08-01')));
 assert.deepEqual(deliveries.rows,[{user_id:'anna',kind:'monthly',period:'2026-09-01',delivered:true}]);
 // A retry on the 2nd reports the same month and sends nothing twice.
 const retry=monthlyRoute({...setup,today:'2026-10-02'});
 assert.deepEqual(await (await retry.GET()).json(),{sent:0,failed:0,blocked:0});assert.equal(retry.sent.length,0);
});

test('the monthly cron leaves out a net worth from outside the month, refuses a wrong secret and is scheduled for the 1st',async()=>{
 process.env.CRON_SECRET='test-secret';
 const stale=monthlyRoute({subscriptions:[{user_id:'anna',chat_id:1}],prefs:{anna:{language:'ru',display_name:'',currencies:['USD']}},snapshots:{anna:[snapshot('2026-06-30',5000),snapshot('2026-09-15',8000)]}});
 await stale.GET();
 const [report]=stale.sent;
 // The month's snapshot shows, but its change only against a snapshot from the month before.
 assert.deepEqual(report.picture.card.figures,[{label:'Чистый капитал',value:report.picture.card.figures[0].value,icon:'chart'}]);
 assert.match(report.text,/Тихий месяц/);
 const old=monthlyRoute({subscriptions:[{user_id:'anna',chat_id:1}],prefs:{anna:{language:'en',display_name:'',currencies:['USD']}},snapshots:{anna:[snapshot('2026-07-31',5000)]}});
 await old.GET();assert.deepEqual(old.sent[0].picture.card.figures,[]);
 const failing=monthlyRoute({subscriptions:[{user_id:'anna',chat_id:1}],prefs:{anna:{language:'en',display_name:'',currencies:['USD']}},sendResult:false});
 assert.equal((await failing.GET()).status,503);assert.deepEqual(failing.deliveries.rows,[],'a failed send gives its claim back for the retry');
 const route=loadTS('app/api/cron/telegram-monthly/route.ts',{'@/lib/service-role':{serviceDatabase:()=>{throw Error('must not be called');}}});
 assert.equal((await route.GET(new Request('https://local',{headers:{authorization:'Bearer wrong'}}))).status,401);
 const vercel=JSON.parse(fs.readFileSync('vercel.json','utf8'));
 assert.deepEqual(vercel.crons.find(cron=>cron.path==='/api/cron/telegram-monthly'),{path:'/api/cron/telegram-monthly',schedule:'0 5 1 * *'});
 assert.match(fs.readFileSync('VERCEL.md','utf8'),/telegram-monthly/);
});

test('migration 147 lets a monthly report claim its delivery and is in setup.sql',{skip:!process.env.PGLITE_MODULE},async()=>{
 const setup=fs.readFileSync('database/setup.sql','utf8'),migration=fs.readFileSync('migrations/147_telegram_monthly_report.sql','utf8');
 assert.ok(setup.includes(migration));
 const {PGlite}=await import(process.env.PGLITE_MODULE);const d=new PGlite();
 const user='f1000000-0000-4000-8000-000000000001';
 try{
  await d.exec(`CREATE ROLE anon;CREATE ROLE authenticated;CREATE SCHEMA auth;CREATE TABLE auth.users(id uuid PRIMARY KEY);CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;INSERT INTO auth.users VALUES('${user}');`);
  await d.exec(setup.slice(0,setup.indexOf(migration)));
  await assert.rejects(d.exec(`INSERT INTO telegram_deliveries(user_id,kind,period) VALUES('${user}','monthly','2026-09-01')`),/telegram_deliveries_kind_check/);
  await d.exec(migration);await d.exec(migration);
  await d.exec(`INSERT INTO telegram_deliveries(user_id,kind,period) VALUES('${user}','monthly','2026-09-01'),('${user}','recap','2026-09-01'),('${user}','digest','2026-09-01')`);
  await assert.rejects(d.exec(`INSERT INTO telegram_deliveries(user_id,kind,period) VALUES('${user}','yearly','2026-01-01')`),/telegram_deliveries_kind_check/);
  assert.equal((await d.query('SELECT finance_capabilities() AS c')).rows[0].c.schema_version,147);
 }finally{await d.close();}
});

test('the edges of each card: unnamed owners, a list that fills the card across days, and quiet or empty months',()=>{
 const bills=(date,count,overdue=false)=>Array.from({length:count},(_,index)=>({...items[1],key:date+index,date,overdue,record:record(`Bill ${date} ${index}`,'Living expense',1000)}));
 const card=digestCard([...bills('2026-10-01',12,true),...bills('2026-10-20',10),...bills('2026-10-21',10)],'en',today).card;
 // Three overdue items at most, then the days ahead until the card holds six rows.
 assert.deepEqual(card.list.sections[0].rows.map(row=>row.detail),[...Array(3).fill('Overdue · 1 October 2026'),...Array(3).fill('20 October 2026')]);
 assert.equal(card.footer,'26 more · Totals are in USD');
 const week={currency:'USD',from:'2026-09-28',to:'2026-10-04',income:10,spending:5,top:null,goalsMoved:0,shareOrigin:null};
 const recap=recapCard(week,'en');
 assert.equal(recap.caption,'📊 <b>Your week</b>');assert.equal(recap.keyboard,undefined);assert.equal(recap.card.lines,undefined);
 const quiet={currency:'USD',month:'2026-09-01',income:0,spending:0,categories:[]};
 assert.equal(monthlyMessage(quiet,'en'),"📅 <b>Your month</b>\nSeptember 2026\n\nA quiet month. Add this month's records to see your report.");
 assert.equal(monthlyCard(quiet,'en').caption,'📅 <b>Your month</b> · September 2026');
 // A category without spending to divide by shows no share.
 assert.deepEqual(monthlyCard({...quiet,income:5,categories:[{label:'Pets',amount:0}]},'en').card.list.sections[0].rows,[{label:'Pets',value:'$0'}]);
});

test('the monthly cron names a deleted category as Other expense and answers 503 when Telegram is not configured',async()=>{
 process.env.CRON_SECRET='test-secret';
 const cron=monthlyRoute({subscriptions:[{user_id:'anna',chat_id:1}],prefs:{anna:{language:'en',display_name:'',currencies:['USD']}},records:{anna:[once('gone','Other expense',70,'2026-09-03',{custom_category_id:'c-gone'})]}});
 await cron.GET();
 assert.deepEqual(cron.sent[0].picture.card.list.sections[0].rows.map(row=>[row.label,row.value,row.detail,row.share]),[['Other expense','$70','100%',1]]);
 const unconfigured=loadTS('app/api/cron/telegram-monthly/route.ts',{'@/lib/service-role':{serviceDatabase:()=>null}});
 const response=await unconfigured.GET(new Request('https://local',{headers:{authorization:'Bearer test-secret'}}));
 assert.equal(response.status,503);assert.deepEqual(await response.json(),{error:'Telegram monthly report is not configured.'});
});

test('the card draws the period and a large figure with daily bars in its header, then the figures, a budget bar, a Sankey and small cards',()=>{
 const svg=reportCardSvg({title:'T',period:'October 2026',hero:{label:'Spent this month',value:'$300',detail:'$20 less than last month by this day',direction:'down',spark:{values:[10,0,40,20],highlight:2,caption:'Average a day: $75'}},figures:[{label:'Income',value:'$400',icon:'wallet'},{label:'Saved',value:'$100'}],
  meter:{title:'Monthly budget',total:'$500 total',remaining:'$200 left',share:0.6,note:'$20 a day to stay on budget'},list:{title:'Upcoming payments',sections:[{rows:[{label:'Rent',value:'$1',detail:'Today',icon:'house'}]}]},charts:[
  {kind:'flow',title:'Where your money went',sources:[{label:'Income',value:'$400',amount:400,color:'#2f7d32'}],targets:[
   {label:'Food',value:'$300',amount:300,color:'hsl(48 60% 48%)',detail:'75%',icon:'house'},{label:'Saved',value:'$100',amount:100,color:'#4d7c0f'}]},
 ],panels:[{title:'Month-end forecast',icon:'trendingUp',lead:'On track',leadTone:'good',label:'Projected balance',value:'$2,140'}]});
 assert.match(svg,/OCTOBER 2026/);assert.match(svg,/>Upcoming payments</);assert.match(svg,/>Where your money went</);assert.match(svg,/>Spent this month</);
 // The large figure reads light on the dark header, with a bar for each day: only the highlighted one is solid, and the tallest is the largest day.
 assert.match(svg,/font-size="92" font-weight="700" fill="#f8f5ea">\$300</);assert.match(svg,/>Average a day: \$75</);assert.match(svg,/>\$20 a day to stay on budget</);
 const bars=[...svg.matchAll(/<rect x="[\d.]+" y="[\d.]+" width="14" height="([\d.]+)" rx="3" fill="#d8b87c"( fill-opacity="0.38")?\/>/g)];
 assert.deepEqual(bars.map(bar=>[Number(bar[1]),!bar[2]]),[[16.5,false],[3,false],[66,true],[33,false]]);
 // Fewer than three days, or a figure that needs the room, leaves the bars out.
 assert.doesNotMatch(reportCardSvg({title:'T',hero:{label:'L',value:'$1',spark:{values:[5,6]}}}),/fill="#d8b87c" fill-opacity="0.38"/);
 assert.doesNotMatch(reportCardSvg({title:'T',hero:{label:'L',value:'UZS 150,000,000,000',spark:{values:[5,6,7]}}}),/fill="#d8b87c" fill-opacity="0.38"/);
 // Icons are the app's lucide shapes, stroked in their colour: the calendar, the arrow, the wallet and the category.
 assert.match(svg,/stroke="#f8f5ea"[^>]*><path d="M8 2v3"/);assert.match(svg,/stroke="#4a6b45"/);assert.match(svg,/stroke="hsl\(48 60% 48%\)"/);
 // The budget bar fills 60% of its width.
 assert.match(svg,/width="872" height="16" rx="8" fill="#ebe8dc"\/>\n<rect x="104" y="[\d.]+" width="523.2" height="16"/);
 // The source flows into the total in its colour, and the total out to each target in the target's colour, as wide as its amount.
 const ribbons=[...svg.matchAll(/<path d="M[\d.]+,[\d.]+ C[^L]+ [\d.]+,([\d.]+) L[\d.]+,([\d.]+) C[^Z]+Z" fill="([^"]+)" fill-opacity="0.3"\/>/g)];
 assert.deepEqual(ribbons.map(match=>match[3]),['#2f7d32','hsl(48 60% 48%)','#4d7c0f']);
 const widths=ribbons.map(match=>Number(match[2])-Number(match[1]));
 assert.ok(Math.abs(widths[1]-3*widths[2])<0.5&&Math.abs(widths[0]-widths[1]-widths[2])<0.5,'flows are as wide as their amounts');
 assert.match(svg,/<rect x="[\d.]+" y="[\d.]+" width="14" height="[\d.]+" rx="4" fill="#1f3a2b"\/>/,'one total bar in the middle');
 assert.match(svg,/>75%</);assert.match(svg,/>On track</);assert.match(svg,/>\$200 left</);
 // A long amount shrinks to fit its card instead of running into the next.
 const wide=reportCardSvg({title:'T',figures:[{label:'A',value:'UZS 150,000,000,000'},{label:'B',value:'1'},{label:'C',value:'2'}]});
 assert.doesNotMatch(wide,/font-size="36" font-weight="700" fill="#1c2a20">UZS/);
 // A second source, such as what came from savings, has its own bar; a named total sits over the middle bar.
 const over=reportCardSvg({title:'T',charts:[{kind:'flow',title:'F',sources:[{label:'Income',value:'$1',amount:1,color:'#2f7d32'},{label:'From savings',value:'$2',amount:2,color:'#9aa38f'}],targets:[{label:'Rent',value:'$3',amount:3,color:'#123456'}]}]});
 assert.match(over,/>From savings</);
});

test('a Sankey with several sources flows each into the total, and the total out to each target',()=>{
 const svg=reportCardSvg({title:'T',charts:[{kind:'flow',title:'F',sources:[{label:'Salary',value:'$300',amount:300,color:'#111111'},{label:'Rent',value:'$100',amount:100,color:'#222222'}],targets:[
  {label:'Food',value:'$200',amount:200,color:'#aa0000'},{label:'Saved',value:'$200',amount:200,color:'#00aa00'}]}]});
 // Salary and Rent each flow into the total; the total flows out to Food and Saved: four flows, one per node.
 assert.equal((svg.match(/fill-opacity="0.3"/g)||[]).length,4);
 for(const fill of ['#111111','#222222','#aa0000','#00aa00'])assert.equal((svg.match(new RegExp(`fill="${fill}" fill-opacity="0.3"`,'g'))||[]).length,1);
 assert.match(svg,/text-anchor="end" fill="#6d7468">Salary</);assert.match(svg,/>Rent</);
});
