import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {loadTS} from './helpers/load-ts.mjs';

const {depositToday}=loadTS('lib/deposit-interest.ts');
// The real comparisons, without the chart and the read behind the Spending pace card.
const {spentComparison,savedComparison}=loadTS('components/spending-pace-card.tsx',{'@/components/language-provider':{useLanguage:()=>({locale:'en-US',t:text=>text})},'@/components/charts-lazy':{SpendingPaceChart:()=>null},'@/hooks/use-owner-resource':{useOwnerResource:()=>({})}});
const {shiftDay}=loadTS('lib/calendar-days.ts');
const today=depositToday();
const {monthlyIncomeCards}=loadTS('lib/monthly-income-cards.ts');
const {incomeStillExpected}=loadTS('lib/cash-flow-outlook.ts');
const tile=({label,value,tone,href,aside,children})=>React.createElement('a',{href,'data-tone':tone},label,'=',value,aside&&React.createElement('small',null,aside),children);
const {DashboardHeadline,useHeadlineFigures}=loadTS('components/dashboard-headline.tsx',{
 '@/components/language-provider':{useLanguage:()=>({locale:'en-US',t:(text,values={})=>text.replace(/\{(\w+)\}/g,(_,key)=>values[key]??key)})},
 '@/components/presentation-foundation/stat-tile':{StatTiles:({children,columns})=>React.createElement('div',{'data-columns':columns},children),StatTile:tile},
 '@/components/spending-pace-card':{spentComparison,savedComparison},
 '@/components/presentation-foundation/info-hint':{InfoHint:({children})=>React.createElement('i',{'data-hint':true},children)},
 '@/components/presentation-foundation/rolling-text':{RollingText:({text})=>{assert.doesNotMatch(text,/\p{L}{2}/u,'only figures roll: split into characters, words in Hindi and Bengali come apart');return text;}},
});
// This month as the Monthly review totals it, which the spending read carries beside the pace.
const totals=(received,spent,missing=0)=>({received,spent,saved:received-spent,missing,categories:[]});
const review=totals(5000,3824);
/** The month's read: this month, last month by this day, and all of last month. */
const months=(month,before,previous,extra={})=>({loading:false,error:'',month,before,previous,pace:{spent:month.spent,previousToDate:before.spent,missing:false,points:[{previous:before.spent},{previous:previous.spent}]},...extra});
const compared=months(review,totals(4000,3059.2),totals(6000,4100));
const plan=(extra={})=>({month:today.slice(0,7),rows:[],plan:6200,spent:3824,watched:[],over:[],covered:new Set(['Living expense']),budgeted:true,loading:false,...extra});
const bill=(id,amount,extra={})=>({id,name:id,kind:'Living expense',amount,currency:'USD',frequency:'Monthly',date:today,notes:'',quantity:1,cost:0,rate:0,...extra});
const data={records:[bill('gym',60),bill('pay',5000,{kind:'Salary'})],occurrences:[],debtPayments:[],categories:[],goals:[],activity:[]};
const Headline=props=>React.createElement(DashboardHeadline,{...props,figures:useHeadlineFigures(props)});
const render=props=>renderToStaticMarkup(React.createElement(Headline,{netWorth:1484820,budget:plan(),spending:compared,data,currency:'USD',market:null,...props}));

// The last row, and the note that may follow it.
const safe=html=>html.match(/<div class="month-compare-row" data-side="safe">.*<\/article>/)[0].replace(/<i data-hint.*?<\/i>/,'');
test('the key figures link what is safe to spend, and what was spent and saved this month to their pages',()=>{
 const html=render({});
 assert.match(html,/^<div data-columns="2">/,'one column of figures beside the Net worth over time card');
 assert.doesNotMatch(html,/Net worth=/,'the card beside the figures leads with net worth');
 assert.match(html,/<div class="month-compare-name"><h3><a class="stat-tile-cover" href="\/budget">Safe to spend<\/a><i data-hint="true">This month’s budget, minus what you have spent and the payments still due this month that no budget category covers\.<\/i><\/h3><\/div>/);
 assert.match(safe(html),/<i aria-hidden="true" data-split="left" style="--share:1"><b style="width:38\.32[0-9]*%"><\/b><\/i><strong>\$6,200 planned<\/strong><\/span><p class="month-compare-plan"><span><i aria-hidden="true"><\/i>\$3,824 spent<\/span><span class="positive"><i aria-hidden="true"><\/i>\$2,376 left<\/span><\/p>/,'6,200 planned − 3,824 spent, and the gym bill is inside its category’s plan');
 assert.equal(html.match(/<article/g).length,1,'one card holds them all');
 assert.ok(html.indexOf('data-side="saved"')<html.indexOf('month-compare-key')&&html.indexOf('month-compare-key')<html.indexOf('data-side="safe"'),'what is left closes the card, after the graph and its key');
 assert.match(html,/<a class="stat-tile-cover" href="\/transactions\?type=expense&amp;period=this_month">Spent this month<\/a>/);
 assert.doesNotMatch(html,/Budget left|Over budget/,'one figure says what is left');
 assert.match(html,/<a class="stat-tile-cover" href="\/income-expenses">Saved this month<\/a>/);
 assert.doesNotMatch(html,/Due in 7 days/,'the Upcoming payments card says what is due');
});

test('with the net worth card hidden, net worth joins the figures as a tile of its own',()=>{
 const html=render({netWorthTile:true});
 assert.match(html,/^<div data-columns="2"><a href="\/assets">Net worth=\$1,484,820<\/a>/);
});

test('safe to spend takes off what no budget category covers, says Over plan, and falls back to income without a budget',()=>{
 // The gym bill (60, due today) is outside the plan once its category has none: it comes off, and the tile says so.
 assert.match(safe(render({budget:plan({covered:new Set()})})),/Safe to spend<\/a><\/h3>.*<strong>\$6,200 planned<\/strong><\/span><p class="month-compare-plan"><span><i aria-hidden="true"><\/i>\$3,824 spent<\/span><span class="positive"><i aria-hidden="true"><\/i>\$2,316 left<\/span><span>\$60 still due this month<\/span><\/p>/,'6,200 − 3,824 − 60');
 assert.match(safe(render({budget:plan({plan:3000,spent:3824,loading:false})})),/href="\/budget">Over plan<\/a><\/h3>.*<i aria-hidden="true" data-split="over" style="--share:1"><b style="width:21\.54[0-9]*%"><\/b><\/i><strong>\$3,824 total<\/strong><\/span><p class="month-compare-plan"><span><i aria-hidden="true"><\/i>\$3,000 planned<\/span><span class="negative"><i aria-hidden="true"><\/i>\$824 over<\/span><\/p>/,'over is said by the label, not by colour alone; 824 of the 3,824 spent is red, and the bar is as long as Spent');
 assert.doesNotMatch(safe(render({budget:plan({plan:3824})})),/<b /,'spent to the plan exactly: no end part');
 assert.match(safe(render({budget:plan({plan:3823.6})})),/Safe to spend<\/a>.*<span class="positive"><i aria-hidden="true"><\/i>\$0 left<\/span>/,'less than one over reads as $0, so it is not Over plan');
 // Refunds beyond the spending leave more than the plan, which is still written as itself.
 assert.match(safe(render({budget:plan({plan:3000,spent:-100})})),/<strong>\$3,000 planned<\/strong>.*−\$100 spent<.*\$3,100 left</);
 // A payment still due that no category covers counts as used: the bar is longer than Spent by it.
 const owing=render({budget:plan({plan:3000,covered:new Set()})});
 assert.match(safe(owing),/data-split="over" style="--share:1"><b style="width:22\.76[0-9]*%">.*<strong>\$3,884 total<\/strong>.*\$3,000 planned<.*\$884 over<\/span><span>\$60 still due this month<\/span>/);
 assert.equal(said(spent(owing)).bars[0][0],'0.98','3,824 of 3,884');
 // Nothing to measure against: the amount stands without a bar and does not shrink the graph.
 const bare=render({data:{...data,records:[bill('car',9000,{kind:'Loan',frequency:'Once'})]},budget:plan({budgeted:false}),spending:months(totals(0,1000),totals(0,0),totals(0,0))});
 assert.match(safe(bare),/Over by<\/a>.*<strong class="negative">\$10,000<\/strong>/);assert.doesNotMatch(safe(bare),/data-split|month-compare-plan/);
 assert.equal(said(spent(bare)).bars[0][0],'1.00');
 // No saved budget: expected income (received and still expected) − spent − everything still due.
 const expected=incomeStillExpected(monthlyIncomeCards(data.records,today.slice(0,7),[],today,undefined),amount=>amount);
 const none=render({budget:plan({budgeted:false,plan:60,covered:new Set(['Living expense'])})});
 const left=5000+expected-3824-60;
 assert.ok(none.includes('With no budget set: the income expected this month, minus what you have spent and everything still due this month.'),'the hint says which sum it is');
 assert.ok(safe(none).includes(`</i>$${left.toLocaleString('en-US')} left</span>`),'bills alone are no budget: '+safe(none));
 assert.match(safe(none),/data-split="left" style="--share:1"/);
 assert.match(safe(none),/<strong>of \$[\d,]+ expected<\/strong>.*\$3,824 spent<.*<span>\$60 still due this month<\/span>/,'the income is named: it is not what is safe to spend');
 const beyond=render({data:{...data,records:[bill('gym',60)]},budget:plan({budgeted:false}),spending:months(totals(3000,3824),totals(0,0),totals(0,0))});
 assert.match(safe(beyond),/Over plan<\/a>.*<strong>\$3,884 total<\/strong>.*of \$3,000 expected<.*\$884 over</,'more than the month brings in');
});

test('safe to spend shows no figure while a read is loading, failed or holds an amount no rate converts',()=>{
 assert.match(safe(render({budget:plan({plan:6200,spent:0,loading:true})})),/Safe to spend<\/a><\/h3><\/div><div class="month-compare-bars"><span class="month-compare-bar"><strong>—<\/strong><\/span><\/div><\/div><\/article>/,'still loading: no figure and no note');
 assert.match(safe(render({spending:undefined})),/<strong>—<\/strong><\/span><\/div><\/div><\/article>/);
 assert.match(safe(render({budget:plan({error:'Could not load data.'})})),/<strong>—<\/strong><\/span><\/div><\/div><\/article>/,'a failed read never reads as the whole plan left');
 assert.match(safe(render({budget:plan({missing:1})})),/<strong>—<\/strong><\/span><p class="month-compare-plan">Exchange rate unavailable\.<\/p><\/div><\/div><\/article>/,'one amount left out would overstate what is left');
 const euro={...data,records:[bill('car',300,{kind:'Loan',currency:'EUR',frequency:'Once',date:today})]};
 assert.match(safe(render({data:euro})),/<strong>—<\/strong><\/span><p class="month-compare-plan">Exchange rate unavailable\.<\/p><\/div><\/div><\/article>/,'a payment due that no rate converts');
 assert.match(safe(render({budget:plan({budgeted:false}),spending:{...compared,month:{...review,missing:1}}})),/<strong>—<\/strong><\/span><p class="month-compare-plan">Exchange rate unavailable\.<\/p>/,'without a budget the month’s own totals must be whole');
 assert.match(safe(render({budget:plan({budgeted:false}),spending:{...compared,error:'Could not load data.'}})),/<strong>—<\/strong><\/span><\/div><\/div><\/article>/);
});

const row=side=>html=>html.match(new RegExp(`<div class="month-compare-row" data-side="${side}">.*?</div></div>`))[0].replace(/<i data-hint.*?<\/i>/g,'').replace(/<svg.*?class="lucide ([\w-]+)[^>]*>.*?<\/svg>/g,'[$1]');
const spent=row('spent'),saved=row('saved');
/** What a row says: its change, then each bar as [length of the longest, amount], last month's marked. */
const said=html=>({change:html.match(/<span class="(overview-delta[^"]*)">(.*?)<\/span>/)?.slice(1).join(' | ')??null,
 bars:[...html.matchAll(/<span class="month-compare-bar"(.*?)><i aria-hidden="true" style="--share:([\d.]+)"><\/i>.*?<(strong|span)>([^<]+)<\/\3><\/span>/g)].map(([,flags,share,,amount])=>[(flags.includes('data-before')?'before ':'')+(flags.includes('data-short')?'short ':'')+Number(share).toFixed(2),amount])});

test('spent and saved are one graph: this month over last month by the same day, on one scale, with the change in percent',()=>{
 const html=render({});
 assert.equal(html.match(/class="stat-tile month-compare" style="--letters:11"/g).length,1);
 // Every bar is measured against the longest, the 6,200 planned; 3,059 and 941 are last month by this day, never the whole month (4,100 and 1,900).
 assert.deepEqual(said(spent(html)),{change:'overview-delta | [lucide-trending-up]+25%',bars:[['0.62','$3,824'],['before 0.49','$3,059']]});
 assert.deepEqual(said(saved(html)),{change:'overview-delta positive | [lucide-trending-up]+25%',bars:[['0.19','$1,176'],['before 0.15','$941']]},'5,000 − 3,824 against 4,000 − 3,059');
 assert.match(html,/<p class="month-compare-key" aria-hidden="true"><i><\/i>Last month by this day<\/p>/);
 assert.match(spent(html),/<span class="sr-only">Last month by this day<\/span>/,'a screen reader hears whose bar it is');
 assert.doesNotMatch(html,/Lowest balance|in total/);
});

test('the change is green only when it is good news, and an amount where a percentage would mislead',()=>{
 const change=(side,...parts)=>said(side(render({spending:months(...parts)}))).change;
 assert.equal(change(spent,totals(5000,2000),totals(0,4000),totals(0,5000)),'overview-delta positive | [lucide-trending-down]−50%','spending less is good news');
 assert.equal(change(spent,totals(0,100),totals(0,100),totals(0,100)),'overview-delta | 0%','no arrow when it is the same');
 assert.equal(change(spent,totals(0,300),totals(0,0),totals(0,900)),'overview-delta | [lucide-trending-up]+$300','nothing spent by this day last month: no percentage of zero');
 assert.equal(change(saved,totals(1000,900),totals(0,400),totals(3000,2000)),'overview-delta positive | [lucide-trending-up]+$500','no percentage of a loss');
});

test('an overspent month is drawn by its size, in red, with its sign; nothing recorded last month draws no second bar',()=>{
 const over=said(saved(render({spending:months(totals(1000,1500),totals(2000,1000),totals(2000,1800))})));
 assert.deepEqual(over,{change:'overview-delta | [lucide-trending-down]−150%',bars:[['short 0.08','−$500'],['before 0.16','$1,000']]});
 const first=render({spending:months(review,totals(0,0),totals(0,0))});
 assert.deepEqual([said(spent(first)),said(saved(first))],[{change:null,bars:[['0.62','$3,824']]},{change:null,bars:[['0.19','$1,176']]}]);
 assert.doesNotMatch(first,/Last month by this day/);
 assert.deepEqual(said(spent(render({spending:months(totals(0,0),totals(0,0),totals(0,0))}))).bars,[['0.00','$0']],'an empty month divides by nothing');
});

test('spent is the Spending pace card’s own figure, and waits for it',()=>{
 // The Spending card's own figure (monthlyReview.spent, every category), not the Budget card's, which drops excluded categories (DRY-001).
 assert.equal(said(spent(render({spending:{...compared,pace:{...compared.pace,spent:4100}}}))).bars[0][1],'$4,100');
 assert.match(spent(render({spending:{...compared,loading:true}})),/<div class="month-compare-bars"><strong>—<\/strong><\/div>/,'while the pace loads the graph waits rather than showing a different figure');
 assert.equal(said(spent(render({spending:months(totals(0,0),totals(0,0),totals(0,0)),budget:plan({plan:6200,spent:3824,loading:true})}))).bars[0][1],'$0','the pace is the figure even while the Budget card still loads');
});

const unknown=/<div class="month-compare-bars"><strong>—<\/strong><\/div>/,note=html=>/month-compare".*<p>Exchange rate unavailable\.<\/p>/.test(html);
test('a figure is unknown rather than partial, and only the comparison goes when last month is the unknown one',()=>{
 for(const spending of [undefined,{...compared,loading:true},{...compared,error:'Could not load data.'}]){const html=render({spending});assert.match(saved(html),unknown);assert.ok(!note(html));}
 const income=render({spending:{...compared,month:totals(5000,3824,1)}});
 assert.match(saved(income),unknown);assert.ok(note(income));assert.equal(said(spent(income)).bars[0][1],'$3,824','an income without a rate leaves spending known');
 assert.deepEqual(said(saved(render({spending:{...compared,previous:totals(6000,4100,1)}}))),{change:null,bars:[['0.19','$1,176']]});
 const spending=render({spending:{...compared,pace:{...compared.pace,spent:400,missing:true}}});
 assert.match(spent(spending),unknown,'never the $400 that could be converted');assert.ok(note(spending));
 assert.match(safe(spending),/<strong>\$6,200 planned<\/strong>.*\$2,376 left<\/span>/,'the budget is still known');
 assert.ok(spending.indexOf('Exchange rate unavailable.')<spending.indexOf('data-side="safe"'),'the note stands with the graph, not under a figure that is right');
 const budget=extra=>render({spending:undefined,budget:plan({plan:6200,loading:false,...extra})});
 assert.match(spent(budget({missing:2})),unknown);assert.ok(note(budget({missing:2})));
 assert.match(spent(budget({spent:0,error:'Could not load data.'})),unknown,'a failed read is not $0');
});

test('the cash forecast behind the below-zero warning waits for a saved Budget that is loading or failed',()=>{
 const cash={id:'cash',name:'Everyday checking',kind:'Cash',amount:100,currency:'USD',frequency:'One time',date:today,notes:'',quantity:1,cost:0,rate:0};
 const low={...data,records:[cash,bill('rent',900,{date:shiftDay(today,3)})]};
 const Read=props=>{const {forecast}=useHeadlineFigures({data:low,currency:'USD',market:null,...props});return forecast?`below zero: ${forecast.totals[0].belowZero}`:'no forecast';};
 const forecast=props=>renderToStaticMarkup(React.createElement(Read,props));
 assert.equal(forecast({}),`below zero: ${shiftDay(today,3)}`,'$100 does not cover the $900 rent');
 assert.equal(forecast({forecastLoading:true}),'no forecast');
 assert.equal(forecast({forecastError:true}),'no forecast','a Budget that could not be read is not left out silently');
 assert.equal(forecast({data:null}),'no forecast');
});

test('the headline works out its figures once, for both spots it stands in',()=>{
 assert.match(fs.readFileSync('components/workspace/screens/overview-screen.tsx','utf8'),/const figures = useHeadlineFigures\(/);
 assert.equal([...fs.readFileSync('components/workspace/screens/overview-screen.tsx','utf8').matchAll(/useHeadlineFigures\(/g)].length,1);
});

test('a surplus no goal has yet is offered to Plan funding; nothing shows when all of it is assigned or it is unknown',()=>{
 const goal=(monthly,extra={})=>({id:'g'+monthly,name:'Goal',kind:'savings',currency:'USD',funding_monthly:monthly,funding_enabled:true,funding_priority:10,target:100000,allocated:0,archived:false,...extra});
 const withGoals=goals=>({data:{...data,goals},surplus:5000.4,surplusReady:true});
 const html=render(withGoals([goal(128)]));
 assert.match(html,/<article class="stat-tile surplus-nudge">.*<h3>Unassigned monthly surplus<\/h3><strong>\$4,872<\/strong>.*<a[^>]*href="\/goals#plan-funding"[^>]*>Plan funding<\/a><\/article><\/div>$/,'5,000 − 128 planned, a whole amount, after the graph');
 assert.doesNotMatch(render(withGoals([goal(5000.4)])),/surplus-nudge/,'every dollar has a goal');
 assert.doesNotMatch(render(withGoals([])),/surplus-nudge/,'no goal to fund');
 assert.doesNotMatch(render({...withGoals([goal(128)]),surplusReady:false}),/surplus-nudge/,'the estimate is not ready: no figure rather than a partial one');
 assert.doesNotMatch(render({...withGoals([goal(128,{currency:'EUR'})])}),/surplus-nudge/,'a funded goal no rate converts');
 assert.doesNotMatch(render({...withGoals([goal(128)]),data:null}),/surplus-nudge/);
});
