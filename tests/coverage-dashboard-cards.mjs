import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {loadTS} from './helpers/load-ts.mjs';

const {formatMoney,formatDate,formatMonthYear}=loadTS('lib/format.ts');
const realDeposit=loadTS('lib/deposit-interest.ts');
const today='2026-10-20',month='2026-10';
const t=(message,values={})=>message.replace(/\{(\w+)\}/g,(_,key)=>String(values[key]));
const resources=[];let remote={data:null,loading:false};let budget={state:{mode:'category',applyForward:false,categories:[],amounts:[]},loading:false};
const completion=new Map();
const cards=loadTS('components/dashboard-cards.tsx',{
 '@/components/language-provider':{useLanguage:()=>({locale:'en-US',t})},
 '@/lib/deposit-interest':{...realDeposit,depositToday:()=>today,depositMonth:()=>month},
 '@/lib/expense-plans':{expensePlanMonth:()=>month},
 '@/hooks/use-owner-resource':{useOwnerResource:(url,owner,enabled,revision,empty)=>{resources.push({url,owner,enabled,revision});return {data:remote.data??empty,loading:remote.loading,awaiting:remote.awaiting??false,error:remote.error??'',retry(){}};}},
 '@/components/budget/budget-rows':{BudgetProgress:({row})=>React.createElement('meter',{'data-progress':row.progress.toFixed?String(Math.round(row.progress*100)):'','data-remaining':String(row.remaining)})},
 '@/lib/investment-goals':{investmentGoalCompletion:goal=>completion.get(goal.id)??null},
 'next/link':{__esModule:true,default:({children,href,...props})=>React.createElement('a',{href,...props},children)},
});
const render=(Component,props)=>renderToStaticMarkup(React.createElement(Component,props));
const plain=html=>html.replace(/<[^>]+>/g,' ').replace(/\s+/g,' ');
const entry=(id,kind,amount,date,extra={})=>({id,name:id,kind,amount,quantity:1,cost:0,rate:0,currency:'USD',frequency:'Once',date,notes:'',...extra});
const planning=(records=[],extra={})=>({records,categories:[],goals:[],occurrences:[],activity:[],...extra});

test('Transactions shows the newest income and spending with formatted dates and amounts',()=>{
 resources.length=0;
 const records=[entry('Groceries','Living expense',42.6,'2026-10-18'),entry('Salary','Salary',3000,'2026-10-19'),entry('Later','Living expense',9,'2026-10-25')];
 const html=render(cards.RecentTransactionsCard,{data:planning(records)});
 assert.ok(html.indexOf('Salary')<html.indexOf('Groceries'),'newest first');
 assert.doesNotMatch(html,/Later/,'future records wait');
 assert.match(plain(html),new RegExp(`Salary Salary · ${formatDate('2026-10-19','en-US')}`));
 // A run of one category names it once: the icon tile carries it on the rows beneath.
 const run=plain(render(cards.RecentTransactionsCard,{data:planning([entry('Cinema','Living expense',47,'2026-10-19'),entry('Clothes','Living expense',184,'2026-10-18'),entry('Soap','Charity',9,'2026-10-17'),entry('Shoes','Living expense',60,'2026-10-16')])}));
 assert.match(run,new RegExp(`Cinema Living expense · ${formatDate('2026-10-19','en-US')}`));
 assert.match(run,new RegExp(`Clothes ${formatDate('2026-10-18','en-US')}`),'the same category as the row above is not repeated');
 assert.match(run,new RegExp(`Soap Charity · ${formatDate('2026-10-17','en-US')}`));
 assert.match(run,new RegExp(`Shoes Living expense · ${formatDate('2026-10-16','en-US')}`),'named again once another category came between');
 assert.match(html,/<strong class="positive">\+\$3,000<\/strong>/);
 assert.ok(html.includes(`<strong>${formatMoney(42.6,'USD','en-US')}</strong>`),'spending in ink without a sign');
 assert.match(html,/href="\/transactions"/);
 assert.deepEqual(resources[0],{url:'/api/planning?scope=review&month=2026-10',owner:null,enabled:false,revision:0});
 assert.match(plain(render(cards.RecentTransactionsCard,{data:planning()})),/No transactions recorded this month or last\./);
 // A day's latest-added record leads, like the Transactions list; without saved times the order is by id.
 assert.deepEqual(cards.recentTransactions([{...entry('z','Salary',1,'2026-10-01'),created_at:'2026-10-01T08:00:00+00:00'},{...entry('a','Living expense',1,'2026-10-01'),created_at:'2026-10-01T09:00:00+00:00'}],today).map(row=>row.id),['a','z']);
 assert.deepEqual(cards.recentTransactions([entry('a','Living expense',1,'2026-10-01'),entry('c','Salary',1,'2026-10-01'),entry('b','Charity',1,'2026-10-01')],today).map(row=>row.id),['c','b','a']);
});

test('a signed-in owner reads the month from the server, with a loading state, and the sample workspace does not',()=>{
 resources.length=0;
 remote={data:planning([{...entry('Rent','Rent expense','800','2026-10-02'),quantity:'1',cost:'0',rate:'0'}]),loading:true,awaiting:true};
 assert.match(plain(render(cards.RecentTransactionsCard,{owner:'me',revision:3,data:planning()})),/Loading records…/);
 assert.deepEqual(resources.at(-1),{url:'/api/planning?scope=review&month=2026-10',owner:'me',enabled:true,revision:3});
 // Opened again: the last reply stays on screen while the read runs behind it.
 remote.awaiting=false;assert.match(plain(render(cards.RecentTransactionsCard,{owner:'me',data:planning()})),/\$800/);
 remote.loading=false;
 const html=render(cards.RecentTransactionsCard,{owner:'me',data:planning()});
 assert.match(html,/<strong>\$800<\/strong>/,'server amounts are normalised to numbers');
 const demo=render(cards.RecentTransactionsCard,{owner:'me',demo:true,data:planning([entry('Coffee','Living expense',4,'2026-10-10')])});
 assert.match(demo,/Coffee/);assert.doesNotMatch(demo,/Rent/);
 assert.equal(resources.at(-1).enabled,false);
 remote={data:null,loading:false};
});

test('Goals shows savings, net-worth and investment goals with progress and targets',()=>{
 completion.set('shares',62.5);
 const goals=[
  {id:'trip',name:'Trip',kind:'savings',account_id:'cash',target:2000,allocated:500,target_date:'2027-06-01',archived:false},
  {id:'shares',name:'Shares',kind:'investment',target:0,allocated:0,target_date:null,archived:false},
  {id:'later',name:'Later',kind:'savings',target:10,allocated:0,target_date:null,archived:false},
 ];
 const html=render(cards.GoalsCard,{goals,order:['trip','shares'],data:{records:[{id:'cash',currency:'EUR'}]},currency:'USD',netWorth:()=>null});
 assert.match(plain(html),new RegExp(`Trip ${formatMoney(500,'EUR','en-US')}`));
 assert.match(plain(html),/€2,000 target · 1 June 2027/);
 assert.match(html,/width:25%/);
 assert.match(plain(html),/Shares 62\.5%|Shares 63%/);
 assert.match(html,/width:62\.5%/);
 assert.doesNotMatch(html,/Later/,'two goals at most');
 completion.clear();
 const unknown=render(cards.GoalsCard,{goals:[{...goals[1]},{id:'worth',name:'Worth',kind:'net_worth',currency:'USD',target:0,allocated:0,target_date:null,archived:false}],order:[],data:{records:[]},currency:'USD',netWorth:()=>null});
 assert.match(plain(unknown),/Shares — No target date/,'an investment goal without progress');
 assert.match(plain(unknown),/Worth — \$0 target/,'a net worth that cannot be converted');
 assert.equal((unknown.match(/width:0%/g)||[]).length,2);
 const capped=render(cards.GoalsCard,{goals:[{id:'worth',name:'Worth',kind:'net_worth',currency:'USD',target:100,allocated:0,target_date:null,archived:false}],order:[],data:{records:[]},currency:'USD',netWorth:()=>250});
 assert.match(capped,/width:100%/,'progress is capped');
 const zero=render(cards.GoalsCard,{goals:[{id:'z',name:'Zero',kind:'savings',target:0,allocated:5,target_date:null,archived:false}],order:[],data:{records:[]},currency:'USD',netWorth:()=>0});
 assert.match(zero,/width:0%/,'no target gives no progress');
 const empty=render(cards.GoalsCard,{goals:[],order:[],data:{records:[]},currency:'USD',netWorth:()=>0});
 assert.match(plain(empty),/Set a goal to watch your savings grow\. Add goal/);
});

const amount=(category_key,value,extra={})=>({category_key,month,amount:value,currency:'USD',applies_forward:false,...extra});
test('Budget compares this month’s spending with the plan and lists the categories closest to their limit',()=>{
 resources.length=0;
 budget={state:{mode:'category',applyForward:false,categories:[],amounts:[amount('Living expense',500),amount('Rent expense',1000),amount('Charity',50),amount('pets',40),amount('Salary',4000)]},loading:false};
 const records=[entry('Food','Living expense',620,'2026-10-05'),entry('Rent','Rent expense',1000,'2026-10-01'),entry('Gift','Charity',10,'2026-10-03'),entry('Vet','Other expense',55,'2026-10-04',{custom_category_id:'pets'}),entry('Pay','Salary',4000,'2026-10-01')];
 const html=render(cards.BudgetCard,{budget,data:planning(records,{categories:[{id:'pets',name:'Pets',direction:'expense'}]}),currency:'USD',market:null,splits:[]});
 const text=plain(html);
 assert.match(html,/aria-label="Budget"/);
 assert.match(text,new RegExp(`Budget ${formatMonthYear(month,'en-US')}`));
 assert.equal(formatMonthYear(month,'en-US'),'October 2026');
 // The card shows the share used ($1,685 of $1,590); what was spent and what is left are the headline's figures.
 assert.match(text,/106% used of \$1,590/,'income budgets are left out');
 assert.doesNotMatch(text,/\$1,685|\$4,000|remaining/);
 let figures;
 const Probe=()=>{figures=cards.useMonthBudget({budget,data:planning(records,{categories:[{id:'pets',name:'Pets',direction:'expense'}]}),currency:'USD',market:null,splits:[]});return null;};
 renderToStaticMarkup(React.createElement(Probe));
 assert.deepEqual([figures.spent,figures.plan],[1685,1590],'the Salary budget and the pay are left out of both');
 assert.deepEqual(figures.over.map(row=>[row.key,row.amount]),[['Living expense',120],['pets',15]],'what spent past its plan, and by how much');
 assert.equal(figures.budgeted,true);
 // Three categories, the most used first: Pets (138%), Living expense (124%), Rent (100%); Charity is left out.
 const list=html.slice(html.indexOf('dashboard-budget-list'));
 assert.ok(list.indexOf('Pets')<list.indexOf('Living expense')&&list.indexOf('Living expense')<list.indexOf('Rent expense'));
 assert.doesNotMatch(list,/Charity/,'three at most');
 assert.ok(list.includes(`data-tone="negative">${formatMoney(120,'USD','en-US')} over</strong>`),'an overspent category says how far over');
 assert.ok(list.includes(`<strong>${formatMoney(0,'USD','en-US')} left</strong>`),'a category spent exactly to its limit');
 assert.ok(list.includes('href="/transactions?type=expense&amp;category=pets&amp;period=this_month"'),'a category opens its spending this month');
 assert.doesNotMatch(list,/data-tone="(positive|neutral)"/,'only an overspent category is coloured; what is left reads in ink');
 // Six months of history are read for the averages.
 assert.equal(resources[0].url,'/api/planning?scope=budget&month=2026-10&from=2026-04');
});

test('Budget in flex mode shares one bucket among flexible categories and lists fixed ones only',()=>{
 budget={state:{mode:'flex',applyForward:false,categories:[],amounts:[amount('flex:flexible',100),amount('Rent expense',300)]},loading:false};
 const data=planning([entry('Rent','Rent expense',300,'2026-10-01'),entry('Food','Living expense',150,'2026-10-02')]);
 const html=render(cards.BudgetCard,{budget,data,currency:'USD',market:{rates:{USD:1}},splits:[]});
 assert.match(plain(html),/113% used of \$400/,'$450 of the $400 bucket and fixed plans');
 const list=html.slice(html.indexOf('dashboard-budget-list'));
 assert.match(list,/Rent expense/);
 assert.doesNotMatch(list,/Living expense/,'flexible categories share the bucket in flex mode');
 budget={state:{mode:'flex',applyForward:false,categories:[],amounts:[amount('Rent expense',300)]},loading:false};
 assert.match(plain(render(cards.BudgetCard,{budget,data,currency:'USD',market:null,splits:[]})),/150% used of \$300/,'no flexible bucket counts as zero');
});

test('Budget waits for loading, falls back to the market rate and invites a plan when empty',()=>{
 budget={state:{mode:'category',applyForward:false,categories:[],amounts:[]},loading:true};
 assert.match(plain(render(cards.BudgetCard,{budget,data:planning(),currency:'USD',market:null,splits:[]})),/Loading records…/);
 budget={...budget,loading:false};
 remote={data:planning(),loading:true,awaiting:true};
 assert.match(plain(render(cards.BudgetCard,{budget,owner:'me',data:planning(),currency:'USD',market:null,splits:[]})),/Loading records…/);
 remote={data:planning([{...entry('Food','Living expense','30','2026-10-02'),quantity:'1',cost:'0',rate:'0'}]),loading:false};
 budget={state:{mode:'category',applyForward:false,categories:[],amounts:[amount('Living expense',100)]},loading:false};
 const html=render(cards.BudgetCard,{budget,owner:'me',data:planning(),currency:'USD',market:{fx:{rate:{USD:1}}},splits:[]});
 assert.match(plain(html),/30% used of \$100/,'a signed-in owner reads spending from the server');
 remote={data:null,loading:false};
 budget={state:{mode:'category',applyForward:false,categories:[],amounts:[]},loading:false};
 const empty=plain(render(cards.BudgetCard,{budget,data:planning(),currency:'USD',market:null,splits:[]}));
 assert.match(empty,/Plan this month’s spending to track it here\. Set up a budget/);
});

test('a failed read says so: never an empty list, no spending or an invitation to start',()=>{
 remote={data:null,loading:false,error:'Could not load data.'};
 const recent=plain(render(cards.RecentTransactionsCard,{owner:'me',data:planning()}));
 assert.match(recent,/Could not load data\./);assert.doesNotMatch(recent,/No transactions recorded/);
 budget={state:{mode:'category',applyForward:false,categories:[],amounts:[amount('Living expense',100)]},loading:false};
 const card=plain(render(cards.BudgetCard,{budget,owner:'me',data:planning(),currency:'USD',market:null,splits:[]}));
 assert.match(card,/Could not load data\./);assert.doesNotMatch(card,/% used|remaining/,'not the whole plan left');
 remote={data:null,loading:false};
 budget={state:{mode:'category',applyForward:false,categories:[],amounts:[]},loading:false,error:'Could not load the budget.'};
 const saved=plain(render(cards.BudgetCard,{budget,data:planning(),currency:'USD',market:null,splits:[]}));
 assert.match(saved,/Could not load the budget\./);assert.doesNotMatch(saved,/Set up a budget/,'a person who has a budget is not asked to start one');
});

test('spending no rate converts leaves the Budget card unknown, with the note',()=>{
 remote={data:null,loading:false};
 budget={state:{mode:'category',applyForward:false,categories:[],amounts:[amount('Living expense',100)]},loading:false};
 const data=planning([entry('Food','Living expense',30,'2026-10-02'),entry('Gift','Living expense',9,'2026-10-03',{currency:'EUR'})]);
 const text=plain(render(cards.BudgetCard,{budget,data,currency:'USD',market:{rates:{USD:1}},splits:[]}));
 assert.match(text,/— of \$100 Exchange rate unavailable\./);assert.doesNotMatch(text,/\$30|% used|remaining/);
});

test('the month’s budget stands on its own read: schedules and range never wait on planning, and it starts once',()=>{
 let figures;
 const probe=props=>{const Probe=()=>{figures=cards.useMonthBudget({currency:'USD',market:null,splits:[],...props});return null;};renderToStaticMarkup(React.createElement(Probe));};
 budget={state:{mode:'category',applyForward:false,categories:[],amounts:[amount('Rent expense',100)]},loading:false};
 remote={data:planning([entry('Flat','Rent expense',900,'2026-01-05',{frequency:'Monthly'})]),loading:false};
 probe({owner:'me',budget,data:planning()});
 assert.equal(figures.plan,900,'the bill the read carries raises the plan though planning has not arrived');
 resources.length=0;
 const rollover={category_key:'pets',budget_type:'flexible',rollover:true,rollover_start:'2025-12-01',excluded:false};
 probe({owner:'me',budget:{...budget,loading:true},data:planning()});
 assert.equal(resources.at(-1).enabled,false,'it waits for the saved settings that fix its range');
 probe({owner:'me',budget:{...budget,state:{...budget.state,categories:[rollover]}},data:planning()});
 assert.deepEqual([resources.at(-1).url,resources.at(-1).enabled],['/api/planning?scope=budget&month=2026-10&from=2025-12',true],'a custom fund reaches the range without its category being known');
 remote={data:null,loading:false};
});

test('figures worked out by the caller are shown without a read of their own',()=>{
 resources.length=0;
 const html=render(cards.BudgetCard,{currency:'USD',figures:{month,plan:100,spent:30,missing:0,watched:[],loading:false,error:''}});
 assert.match(plain(html),/30% used of \$100/);assert.equal(resources.length,0);
});

test('Transactions names the category a person added, and the general one when there is none or it cannot be found',()=>{
 const records=[entry('Mum birthday','Other expense',100,'2026-10-19',{custom_category_id:'gifts'}),entry('Present','Other expense',20,'2026-10-18',{custom_category_id:'gifts'}),entry('Repair','Other expense',30,'2026-10-17'),entry('Lesson','Other income',40,'2026-10-16',{custom_category_id:'tutoring'}),entry('Lost','Other expense',50,'2026-10-15',{custom_category_id:'gone'})];
 const data=planning(records,{categories:[{id:'gifts',name:'Gifts',direction:'expense'},{id:'tutoring',name:'Tutoring',direction:'income'}]});
 const day=date=>formatDate(date,'en-US');
 const check=html=>{const shown=plain(html);
  for(const part of [`Mum birthday Gifts · ${day('2026-10-19')}`,`Present ${day('2026-10-18')}`,`Repair Other expense · ${day('2026-10-17')}`,`Lesson Tutoring · ${day('2026-10-16')}`,`Lost Other expense · ${day('2026-10-15')}`])assert.ok(shown.includes(part),part+' in '+shown);};
 check(render(cards.RecentTransactionsCard,{data}));
 // Signed in, the names come with the same read as the transactions.
 remote={data,loading:false};
 check(render(cards.RecentTransactionsCard,{owner:'me',data:planning()}));
 remote={data:null,loading:false};
});
