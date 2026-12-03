import test from 'node:test';
import assert from 'node:assert/strict';
import {loadTS} from './helpers/load-ts.mjs';
const {digestDays,dayItemsShown}=loadTS('lib/digest-day.ts');
const {digestCard,digestMessage}=loadTS('lib/digest-message.ts');
const today='2026-10-19',period={from:'2026-10-01',today,currency:'USD',rates:{UZS:12500}};
const once=(id,kind,amount,date,extra={})=>({id,name:id,kind,amount,currency:'USD',date,frequency:'Once',quantity:0,cost:0,rate:0,notes:'',...extra});
const label=(category,incoming)=>category==='c-feed'?'Sheep feed':category==='c-gone'?(incoming?'Other income':'Other expense'):category;

test('yesterday adds its spending and income in the display currency and lists its largest transactions as entered',()=>{
 const records=[
  once('Groceries','Living expense',1250000,'2026-10-18',{currency:'UZS'}),once('Feed','Other expense',52,'2026-10-18',{custom_category_id:'c-feed'}),
  once('Coffee','Living expense',4,'2026-10-18'),once('Taxi','Living expense',9,'2026-10-18'),once('Flat rent','Rent income',800,'2026-10-18'),
  once('Earlier','Living expense',300,'2026-10-03'),once('This morning','Living expense',20,today),once('Last month','Living expense',999,'2026-09-30'),
  // A schedule and a holding are not cash flow.
  once('Rent bill','Rent expense',500,'2026-10-18',{frequency:'Monthly'}),once('Wallet','Cash',5000,'2026-10-18'),
 ];
 const {yesterday,daily}=digestDays({records},period,label);
 assert.equal(dayItemsShown,3);
 assert.deepEqual({...yesterday,items:undefined},{spent:100+52+4+9,income:800,count:5,missing:false,items:undefined});
 // Largest first by what they are worth, each in its own amount and currency; a category names itself by its key.
 assert.deepEqual(yesterday.items,[
  {name:'Flat rent',key:'Rent income',label:'Rent income',amount:800,currency:'USD',income:true},
  {name:'Groceries',key:'Living expense',label:'Living expense',amount:1250000,currency:'UZS',income:false},
  {name:'Feed',key:'c-feed',label:'Sheep feed',amount:52,currency:'USD',income:false},
 ]);
 // One figure for each day from the 1st to today; last month's spending is in none of them.
 assert.equal(daily.length,19);assert.equal(daily[2],300);assert.equal(daily[17],165);assert.equal(daily[18],20);
 assert.equal(daily.reduce((sum,value)=>sum+value,0),485);
});

test('a split is named by its largest part, an unnamed record by its category, and an amount without a rate is never guessed',()=>{
 const records=[once('Market','Living expense',100,'2026-10-18'),once('','Other expense',30,'2026-10-18',{custom_category_id:'c-gone'}),once('Euro shop','Living expense',40,'2026-10-18',{currency:'EUR'})];
 const {yesterday,daily}=digestDays({records,splits:[{record_id:'Market',category_id:'Living expense',amount:30},{record_id:'Market',category_id:'c-feed',amount:70}]},period,label);
 assert.deepEqual(yesterday.items.map(item=>[item.name,item.label,item.amount,item.currency]),[['Market','Sheep feed',100,'USD'],['Other expense','Other expense',30,'USD'],['Euro shop','Living expense',40,'EUR']]);
 // The euro has no rate: the day's total is marked incomplete and the bars leave it out.
 assert.deepEqual([yesterday.spent,yesterday.count,yesterday.missing],[130,3,true]);assert.equal(daily[17],130);
});

test('on the 1st, yesterday is the last day of the month before, and the bars start again',()=>{
 const {yesterday,daily}=digestDays({records:[once('Dinner','Living expense',60,'2026-09-30'),once('Bread','Living expense',3,'2026-10-01')]},{...period,today:'2026-10-01'},label);
 assert.deepEqual([yesterday.spent,yesterday.count],[60,1]);assert.deepEqual(daily,[3]);
 const quiet=digestDays({records:[]},period,label);
 assert.deepEqual(quiet.yesterday,{spent:0,income:0,count:0,missing:false,items:[]});assert.equal(quiet.daily.length,19);
});

test('the digest shows yesterday under the figures, the daily bars beside the month\'s spending, and both lines in the text',()=>{
 const {categoryColor}=loadTS('lib/category-colors.ts');
 const days={yesterday:{spent:165,income:800,count:5,missing:false,items:[
  {name:'Flat rent',key:'Rent income',label:'Rent income',amount:800,currency:'USD',income:true},
  {name:'Groceries',key:'Living expense',label:'Living expense',amount:1250000,currency:'UZS',income:false},
  {name:'Sheep feed',key:'c-feed',label:'Sheep feed',amount:52,currency:'USD',income:false}]},daily:[0,0,300,165,20]};
 const extras={currency:'USD',cashflow:{income:800,spending:485,categories:[]},plan:{budget:{total:1000,spent:485}},days};
 const {card}=digestCard([],'en','2026-10-05',extras);
 // The total is in the display currency; each transaction reads as it was entered, and a name equal to its category is not said twice.
 assert.deepEqual(card.activity,{title:'Yesterday',aside:'Spent: $165 · Income: $800',sections:[{rows:[
  {label:'Flat rent',value:'+$800',detail:'Rent income',icon:'building',color:categoryColor('Rent income'),tone:'good'},
  {label:'Groceries',value:'UZS 1,250,000',detail:'Living expense',icon:'house',color:categoryColor('Living expense')},
  {label:'Sheep feed',value:'$52',icon:'tag',color:categoryColor('c-feed')},
 ]}]});
 // Yesterday's bar is the solid one, and the average is over the days so far.
 assert.deepEqual(card.hero.spark,{values:days.daily,highlight:3,caption:'Average a day: $97'});
 // $515 left over the 27 days from the 5th to the 31st.
 assert.equal(card.meter.note,'$19 a day to stay on budget');
 const text=digestMessage([],'en','2026-10-05',extras);
 assert.match(text,/🗓 Yesterday: spent \$165, income \$800\.\n🧾 This month: income \$800, expenses \$485\./);
 assert.match(text,/🎯 Monthly budget: \$515 left · \$19 a day to stay on budget/);
 // An incomplete day shows no total, a day without spending no income of zero, and an empty day says so.
 const partial=digestCard([],'en','2026-10-05',{...extras,days:{...days,yesterday:{...days.yesterday,missing:true}}});
 assert.equal(partial.card.activity.aside,'Exchange rate unavailable.');
 assert.doesNotMatch(digestMessage([],'en','2026-10-05',{...extras,days:{...days,yesterday:{...days.yesterday,missing:true}}}),/Yesterday/);
 assert.equal(digestCard([],'en','2026-10-05',{...extras,days:{...days,yesterday:{...days.yesterday,income:0}}}).card.activity.aside,'Spent: $165');
 const empty={...days,yesterday:{spent:0,income:0,count:0,missing:false,items:[]}};
 assert.deepEqual(digestCard([],'en','2026-10-05',{...extras,days:empty}).card.activity,{title:'Yesterday',sections:[],empty:'Nothing was recorded yesterday.'});
 assert.doesNotMatch(digestMessage([],'en','2026-10-05',{...extras,days:empty}),/Yesterday/);
 // Over budget, or with less than one whole unit a day left, no allowance is stated.
 assert.equal(digestCard([],'en','2026-10-05',{...extras,plan:{budget:{total:400,spent:485}}}).card.meter.note,undefined);
 assert.equal(digestCard([],'en','2026-10-05',{...extras,plan:{budget:{total:500,spent:485}}}).card.meter.note,undefined);
 assert.equal(digestCard([],'ru','2026-10-05',extras).card.meter.note,'19 $ в день, чтобы уложиться в бюджет');
});
