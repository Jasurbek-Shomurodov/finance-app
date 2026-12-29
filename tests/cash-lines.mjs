import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {loadTS} from './helpers/load-ts.mjs';

const {cashLines,cashLinesByDay,cashRemainder}=loadTS('lib/cash-lines.ts');
const {netWorthBalances}=loadTS('lib/cash-ledger.ts');
const {portfolioHistory}=loadTS('lib/portfolio-history.ts');
const {netWorthLine}=loadTS('lib/hypothetical-net-worth.ts');
const {BenchmarkTooltip}=loadTS('components/benchmark-tooltip.tsx',{'@/components/language-provider':{useLanguage:()=>({locale:'en',t:(s,values={})=>s.replace(/\{(\w+)\}/g,(match,key)=>values[key]??match)})}});
const today='2026-12-29',at=day=>day+'T07:00:00Z',rates={USD:1,UZS:12000};
const record=(id,kind,amount,currency='USD',extra={})=>({id,name:id,kind,currency,amount,quantity:1,ownership_percentage:100,...extra});
const event=(id,record_id,date,event_type,balance,extra={})=>({id,record_id,occurred_on:date,created_at:at(date),event_type,amount:0,balance,ownership_percentage:100,principal:0,interest:0,notes:'',...extra});
const flow=(id,kind,amount,date,extra={})=>({id,name:id,kind,amount,currency:'USD',date,frequency:'Once',account_id:'wallet',created_at:at(date),...extra});
/** The day's lines and its Cash figure, worked out as the Overview does. */
function read(input,{fx=[],categories}={}){
 const {events,moves,rebuilt}=netWorthBalances(input,today);
 const points=netWorthLine(portfolioHistory(input.records,events,{currency:'USD',rates,today,includePartial:true,moves,fx}).points);
 const lines=cashLines(input,{currency:'USD',rates,fx,today,categories},rebuilt),byDay=cashLinesByDay(lines,points.map(point=>point.date));
 return {lines,byDay,day:date=>({change:points.find(point=>point.date===date)?.['move:Cash'],lines:byDay.get(date)??[]})};
}
// The owner's own day: groceries of 2,300,000 paid from a UZS account while the rate moved a little.
const groceries=()=>({
 records:[record('wallet','Cash',9700000,'UZS')],
 events:[event('open','wallet','2026-12-01','baseline',12000000),event('v','wallet','2026-12-29','valuation',9700000)],
 cashflows:[flow('Groceries','Living expense',2300000,'2026-12-29',{currency:'UZS',notes:' Korzinka, New Year table '})],
});

test('a day names what its cash was spent on, as entered, with the comment; lines and remainder come to the Cash figure',()=>{
 const fx=[{date:'2026-12-01',rates:{UZS:12000}},{date:'2026-12-29',rates:{UZS:12100}}];
 const {change,lines}=read(groceries(),{fx}).day('2026-12-29');
 assert.equal(lines.length,1);
 const [line]=lines;
 assert.deepEqual([line.name,line.label,line.notes,line.amount,line.currency,...line.transactionIds],['Groceries','Living expense','Korzinka, New Year table',-2300000,'UZS','Groceries']);
 assert.equal(line.link.href,'/transactions?q=Groceries&from=2026-12-29&to=2026-12-29');
 assert.ok(Math.abs(line.worth+2300000/12100)<1e-9,'at its own day\'s rate');
 // 12,000,000 at 12,000 was 1,000; at 12,100 it is 991.74: the rate took the other 8.26.
 const rest=cashRemainder(change,lines);
 assert.ok(Math.abs(rest-(12000000/12100-1000))<1e-9);
 assert.ok(Math.abs(line.worth+rest-change)<1e-9);
});

test('a transfer between own cash accounts is no line; only what it cost on the way is',()=>{
 const input=received=>({
  records:[record('wallet','Cash',500),record('card','Cash',received)],
  events:[event('w','wallet','2026-12-01','baseline',1000),event('c','card','2026-12-01','baseline',0),event('w2','wallet','2026-12-10','valuation',500),event('c2','card','2026-12-10','valuation',received)],
  operations:[{id:'t',action:'transfer',account_id:'wallet',target_id:'card',received,occurred_on:'2026-12-10',created_at:at('2026-12-10'),before_balance:1000,after_balance:500,notes:'To the card'}],
 });
 assert.deepEqual(read(input(500)).lines,[]);
 const {change,lines}=read(input(490)).day('2026-12-10');
 assert.deepEqual(lines.map(line=>[line.name,line.label,line.amount,line.currency,line.notes]),[['wallet → card','Transfer',-10,'USD','To the card']]);
 assert.equal(change,-10);assert.equal(cashRemainder(change,lines),null);
});

test('purchases, repayments, mortgage payments and balance updates are named by what the money went to',()=>{
 const input={
  records:[record('wallet','Cash',5000),record('NVDA','Stock',10),record('Car loan','Loan',900),record('Home','Mortgage',90000),record('BTC','Crypto',1)],
  events:[event('open','wallet','2026-12-01','baseline',8000),
   event('buy','NVDA','2026-12-05','contribution',null,{amount:1000,notes:'Dip',account_link:{account_id:'wallet',amount:-1000}}),
   event('v','wallet','2026-12-08','valuation',5000)],
  cashflows:[flow('pay','Living expense',700,'2026-12-07',{name:'Mortgage December',mortgage_payment_id:'m',notes:'Early'})],
  operations:[{id:'r',action:'repayment',account_id:'wallet',target_id:'Car loan',occurred_on:'2026-12-06',created_at:at('2026-12-06'),before_balance:7000,after_balance:6900},
   {id:'m',action:'mortgage',account_id:'wallet',target_id:'Home',occurred_on:'2026-12-07',created_at:at('2026-12-07'),before_balance:6900,after_balance:6200},
   {id:'a',action:'reconcile',account_id:'wallet',target_id:null,occurred_on:'2026-12-08',created_at:at('2026-12-08'),before_balance:6200,after_balance:6000}],
  movements:[{id:'b',kind:'buy',source_id:'wallet',target_id:'BTC',occurred_on:'2026-12-08',created_at:at('2026-12-08'),source_before:6000,source_after:5000,target_before:0,target_after:1,notes:'Long term'}],
 };
 const {day}=read(input),shown=date=>day(date).lines.map(line=>[line.name,line.label,line.amount,line.notes,line.link?.href.split('?')[0]]);
 assert.deepEqual(shown('2026-12-05'),[['NVDA','Buy',-1000,'Dip','/assets']]);
 assert.deepEqual(shown('2026-12-06'),[['Car loan','Repayment',-100,'','/loans-debts']]);
 assert.deepEqual(shown('2026-12-07'),[['Mortgage December','Mortgage payment',-700,'Early','/transactions']]);
 assert.deepEqual(shown('2026-12-08'),[['BTC','Buy holding',-1000,'Long term','/assets'],['wallet','Balance update',-200,'','/transactions']]);
 for(const date of ['2026-12-05','2026-12-06','2026-12-07','2026-12-08'])assert.equal(cashRemainder(day(date).change,day(date).lines),null,date);
});

test('income and expenses recorded on a holding keep their own category, never read as a mortgage payment',()=>{
 const input={
  records:[record('wallet','Cash',1050),record('AAPL','Stock',10),record('Flat','Property',90000)],
  events:[event('open','wallet','2026-12-01','baseline',1000),
   event('div','AAPL','2026-12-05','income',null,{amount:100,account_link:{account_id:'wallet',amount:100}}),
   event('fix','Flat','2026-12-06','expense',null,{amount:50,account_link:{account_id:'wallet',amount:-50}}),event('v','wallet','2026-12-06','valuation',1050)],
  // The database saves each one's transaction under the event's own id.
  cashflows:[flow('div','Other income',100,'2026-12-05',{name:'AAPL dividend',history_event_id:'div'}),flow('fix','Rent expense',50,'2026-12-06',{name:'Boiler',history_event_id:'fix'})],
 };
 const {day}=read(input),shown=date=>day(date).lines.map(line=>[line.name,line.label,line.amount,...line.transactionIds]);
 assert.deepEqual(shown('2026-12-05'),[['AAPL dividend','Other income',100,'div']]);
 assert.deepEqual(shown('2026-12-06'),[['Boiler','Rent expense',-50,'fix']]);
});

test('a repayment or trade stands for the interest or fee saved beside it, so neither is listed again',()=>{
 const input={
  records:[record('wallet','Cash',690),record('Car loan','Loan',900),record('BTC','Crypto',1)],
  events:[event('open','wallet','2026-12-01','baseline',1000),event('v','wallet','2026-12-05','valuation',690)],
  cashflows:[flow('interest','Other expense',10,'2026-12-05',{operation_id:'r'}),flow('fee','Other expense',5,'2026-12-05',{movement_id:'b'})],
  operations:[{id:'r',action:'repayment',account_id:'wallet',target_id:'Car loan',occurred_on:'2026-12-05',created_at:at('2026-12-05'),before_balance:1000,after_balance:890}],
  movements:[{id:'b',kind:'buy',source_id:'wallet',target_id:'BTC',occurred_on:'2026-12-05',created_at:at('2026-12-05'),source_before:890,source_after:690,target_before:0,target_after:1}],
 };
 const {byDay,day}=read(input);
 assert.deepEqual(day('2026-12-05').lines.map(line=>[line.name,line.amount,...line.transactionIds]),[['BTC',-200,'fee'],['Car loan',-110,'interest']]);
 const fundingDetails=['interest','fee'].map(id=>({id:'expense:'+id,date:'2026-12-05',name:id,amount:5,currency:'USD',reused:0,source:'expense',kind:'Other expense'}));
 assert.ok(!card({cash:byDay,fundingDetails,payload:[{payload:{date:'2026-12-05',contributed:0,'move:Cash':-310}}]}).includes('Expense funding'));
});

test('an amount entered for a whole business counts at the owner\'s share; an added category and an unnamed record read as such',()=>{
 const input={records:[record('wallet','Cash',900)],events:[event('open','wallet','2026-12-01','baseline',1000),event('v','wallet','2026-12-05','valuation',900)],
  cashflows:[flow('stock','Other expense',200,'2026-12-05',{name:'',amount_basis:'whole',business_id:'b',business_share:50,custom_category_id:'c1'})]};
 const [line]=read(input,{categories:[{id:'c1',name:'Supplies'}]}).day('2026-12-05').lines;
 assert.deepEqual([line.name,line.category,line.amount],['','Supplies',-100]);
 assert.equal(line.link.href,'/transactions?from=2026-12-05&to=2026-12-05');
});

test('what was already inside the opening balance is no line, and transactions without an account moved no cash',()=>{
 const input=groceries();
 input.cashflows.push(flow('Before','Other expense',5,'2026-11-20',{currency:'UZS'}),flow('Cash in hand','Other expense',5,'2026-12-29',{account_id:null}));
 assert.deepEqual(read(input).lines.map(line=>line.name),['Groceries']);
});

test('each drawn day takes what happened since the day drawn before it, largest first; the first day takes nothing',()=>{
 const line=(id,date,worth)=>({id,date,worth});
 const byDay=cashLinesByDay([line('d','2026-12-04',-9),line('a','2026-12-01',-1),line('b','2026-12-02',-2),line('c','2026-12-03',30)],['2026-12-01','2026-12-03']);
 assert.deepEqual([...byDay].map(([day,lines])=>[day,lines.map(item=>item.id)]),[['2026-12-03',['c','b']]]);
});

test('with a missing rate the rest is unknown and never claimed; under one unit is nothing',()=>{
 assert.equal(cashRemainder(-100,[{worth:null}]),null);
 assert.equal(cashRemainder(-100,[{worth:-99.5}]),null);
 assert.equal(cashRemainder(-12,[]),-12,'a day only the exchange rate moved');
});

const card=(props={})=>{
 const {byDay}=read(groceries());
 return renderToStaticMarkup(React.createElement(BenchmarkTooltip,{active:true,currency:'USD',series:[],receipts:[],cash:byDay,payload:[{payload:{date:'2026-12-29',contributed:0,'move:Cash':-190,'move:Crypto':-209}}],
  fundingDetails:[{id:'expense:Groceries',date:'2026-12-29',name:'Groceries',amount:2300000,currency:'UZS',reused:0,source:'expense',kind:'Living expense'}],...props}));
};
test('the hover card and the details show the spending under Cash with its comment, once',()=>{
 for(const linked of [false,true]){
  const html=card({linked});
  assert.ok(html.indexOf('>Cash<')<html.indexOf('>Groceries<'));
  for(const text of ['−UZS 2,300,000','Living expense','Korzinka, New Year table'])assert.ok(html.replaceAll('\u00a0',' ').includes(text),text);
  assert.equal(html.split('<strong>Groceries</strong>').length,2,'not again as investment activity');
  assert.ok(!html.includes('Investment activity on this date</h4>'));assert.ok(!html.includes('No new investment funding'));
  assert.equal(html.includes('href="/transactions?q=Groceries'),linked);
 }
});
test('spending stays in investment activity when Cash is not shown, and purchases always do',()=>{
 assert.ok(card({payload:[{payload:{date:'2026-12-29',contributed:0}}]}).includes('Expense funding'));
 const buy={id:'buy',date:'2026-12-29',name:'SPY shares',amount:500,currency:'USD',reused:0};
 assert.ok(card({fundingDetails:[buy]}).includes('Fresh investment funding'));
});
test('the hover card keeps to the three largest lines and counts the rest; the details list all',()=>{
 const lines=Array.from({length:5},(_,index)=>({id:'l'+index,date:'2026-12-29',name:'Item '+index,label:'Other expense',notes:'',amount:-50+index,currency:'USD',worth:-50+index,link:null,transactionIds:[]}));
 const cash=new Map([['2026-12-29',lines]]);
 const hover=card({cash});assert.ok(hover.includes('2 more'));assert.ok(!hover.includes('Item 3'));
 const all=card({cash,linked:true});assert.ok(all.includes('Item 4'));assert.ok(!all.includes('2 more'));
});
test('long details scroll in their dialog instead of being cut off',async()=>{
 const css=(await import('node:fs')).readFileSync(new URL('../app/styles/accounts-cash-flow.css',import.meta.url),'utf8');
 assert.match(css,/\.chart-point-details \.portfolio-tooltip\{[^}]*min-height:max-content/);
});
