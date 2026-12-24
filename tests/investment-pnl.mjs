import test from 'node:test';
import assert from 'node:assert/strict';
import {loadTS} from './helpers/load-ts.mjs';
const {investmentPnl,groupPnl,sumPnl,realizedYears,realizedExportRows,historyPnl,pnlOf}=loadTS('lib/investment-pnl.ts');
const {investmentReturns,monthlyResults,moneyWeightedReturn,runningTotal}=loadTS('lib/investment-returns.ts');
const {pnlPeriods,pnlPeriodStart,periodResults,resultBucket}=loadTS('lib/pnl-periods.ts');
const {closeOn,priceMove,priceMarks}=loadTS('lib/pnl-price-marks.ts');
const {propertyYields,costLadder,dcaPlan,expectedPayouts,isBitcoin,priceAlertReached,newlyReached}=loadTS('lib/investment-insights.ts');

const today='2026-11-14';
const market={rates:{USD:1,EUR:.8,UZS:12000},quotes:{},errors:{},fx:null,stocksConfigured:false};
const record=(id,kind,amount,extra={})=>({id,name:id,kind,amount,currency:'USD',quantity:1,cost:0,rate:0,date:'2026-01-01',frequency:'Once',notes:'',...extra});
const event=(id,record_id,event_type,amount,occurred_on,balance=null,extra={})=>({id,record_id,event_type,amount,occurred_on,created_at:occurred_on+'T10:00:00Z',balance,ownership_percentage:100,principal:0,interest:0,notes:'',...extra});
const near=(actual,expected,message)=>assert.ok(Math.abs(actual-expected)<1e-6,`${message??''} ${actual} ≠ ${expected}`);
const run=(records,events,extra={})=>investmentPnl({records,events,market,currency:'USD',today,...extra});

test('a purchase, a part sale and the value today split into realized and unrealized by average cost',()=>{
 const pnl=run([record('flat','Valuables',900)],[
  event('buy','flat','contribution',1000,'2026-01-10',1000),
  event('value','flat','valuation',0,'2026-06-01',1500),
  // Half of the 1,500 is sold: half of the 1,000 cost goes with it.
  event('sell','flat','withdrawal',750,'2026-06-02',750),
 ]);
 const [holding]=pnl.holdings;
 near(holding.realized,250);near(holding.unrealized,400);near(holding.total,650);near(holding.invested,1000);near(holding.returnPercent,65);
 assert.deepEqual(pnl.sales.map(sale=>[sale.date,sale.proceeds,sale.cost,sale.gain]),[['2026-06-02',750,500,250]]);
 assert.equal(holding.currencyEffect,0);assert.equal(pnl.missing,0);
});

test('linked transactions count: rent as income, repairs and fees as costs, and never a Tracker copy twice',()=>{
 const row=(id,kind,amount,extra={})=>({...record(id,kind,amount),date:'2026-05-05',...extra});
 const pnl=run([record('home','Property',100000),record('shop','Business',5000)],[event('open','home','baseline',0,'2026-01-01',100000),event('rent-event','home','income',700,'2026-04-01'),event('shop-open','shop','baseline',0,'2026-01-01',5000)],{cashflows:[
  row('rent','Rent income',900,{income_source_id:'home'}),
  row('repair','Other expense',300,{property_id:'home'}),
  row('fee','Other expense',50,{property_id:'home',business_id:'shop'}),
  row('copy','Rent income',700,{income_source_id:'home',history_event_id:'rent-event'}),
  row('mortgage','Other expense',400,{property_id:'home',mortgage_payment_id:'m1'}),
  row('schedule','Rent income',900,{income_source_id:'home',frequency:'Monthly'}),
  row('future','Rent income',900,{income_source_id:'home',date:'2027-01-01'}),
  row('sales','Business income',1200,{business_id:'shop'}),
  row('salary','Salary',9000),
 ]});
 const home=pnl.holdings.find(item=>item.id==='home'),shop=pnl.holdings.find(item=>item.id==='shop');
 near(home.income,1600);near(home.costs,350);near(home.linked,550);near(home.total,1250);
 near(shop.income,1200);near(shop.linked,1200);
 assert.deepEqual(pnl.flows.filter(flow=>flow.linked).map(flow=>flow.id).sort(),['fee','rent','repair','sales']);
});

test('the exchange rate is its own line: prices at today\'s rate plus the currency effect is the total',()=>{
 // 10,000,000 UZS bought at 10,000 per dollar (1,000 USD), worth 12,000,000 UZS at 12,000 today (1,000 USD).
 const rate=(from,to,date)=>from==='UZS'&&to==='USD'?1/(date<'2026-06-01'?10000:12000):null;
 const pnl=run([record('gold','Valuables',12000000,{currency:'UZS'})],[event('buy','gold','contribution',10000000,'2026-01-10',10000000)],{rate});
 const [holding]=pnl.holdings;
 near(holding.unrealized,2000000/12000);near(holding.total,0);near(holding.currencyEffect,-2000000/12000);
 near(holding.realized+holding.unrealized+holding.income-holding.costs+holding.currencyEffect,holding.total);
 // Without dated rates everything converts at today's, so there is no currency line to show.
 near(run([record('gold','Valuables',12000000,{currency:'UZS'})],[event('buy','gold','contribution',10000000,'2026-01-10',10000000)]).holdings[0].currencyEffect,0);
});

test('a stock entered with its purchase price shows the gain its card shows, and an untracked holding shows none',()=>{
 const pnl=run([record('AAPL','Stock',150,{quantity:10,cost:100}),record('ring','Valuables',400)],[event('seen','AAPL','baseline',0,'2026-03-01',1400)]);
 near(pnl.holdings.find(item=>item.id==='AAPL').unrealized,500);
 near(pnl.holdings.find(item=>item.id==='ring').total,0);
 near(pnl.totals.total,500);near(pnl.totals.value,1900);
});

test('a holding or a payment no rate converts is left out and counted, never added under another currency',()=>{
 const pnl=run([record('lira','Valuables',500,{currency:'TRY'}),record('home','Property',1000)],[event('open','home','baseline',0,'2026-01-01',1000)],{cashflows:[{...record('rent','Rent income',100,{currency:'TRY',income_source_id:'home',day_rates:null}),date:'2026-05-05'}]});
 assert.equal(pnl.missing,2);assert.deepEqual(pnl.holdings.map(item=>item.id),['home']);near(pnl.totals.income,0);
});

test('a security moved between two of the owner\'s holdings keeps its cost and realizes nothing',()=>{
 const notes='Security transfer. Broker A to B';
 const pnl=run([record('a','Stock',0,{name:'VOO',quantity:0}),record('b','Stock',300,{name:'VOO',quantity:1})],[
  event('buy','a','contribution',200,'2026-01-10',200),
  event('in','b','contribution',300,'2026-05-01',300,{notes}),event('out','a','withdrawal',300,'2026-05-01',0,{notes}),
 ]);
 assert.equal(pnl.sales.length,0);near(pnl.totals.realized,0);near(pnl.totals.unrealized,100);near(pnl.totals.invested,200);
});

test('classes and accounts add up to the portfolio, and a year\'s sales export as plain rows',()=>{
 const pnl=run([record('a','Stock',120,{holding_account_id:'broker'}),record('b','Stock',80,{holding_account_id:'broker'}),record('c','Crypto',50)],[
  event('a1','a','contribution',100,'2026-01-10',100),event('b1','b','contribution',100,'2025-01-10',100),event('b2','b','withdrawal',22,'2025-03-01',110),event('c1','c','contribution',50,'2026-02-01',50),
 ]);
 const kinds=groupPnl(pnl.holdings,holding=>holding.kind),accounts=groupPnl(pnl.holdings,holding=>holding.accountId??'');
 assert.deepEqual(kinds.map(group=>[group.key,group.count]),[['Stock',2],['Crypto',1]]);
 assert.deepEqual(accounts.map(group=>group.key),['broker','']);
 near(kinds.reduce((sum,group)=>sum+group.total,0),pnl.totals.total);near(sumPnl(pnl.holdings).value,250);near(pnl.totals.realized,22-100/6);
 assert.deepEqual(realizedYears(pnl.sales),['2025']);
 assert.deepEqual(realizedExportRows(pnl.sales,'2025'),[{date:'2025-03-01',name:'b',kind:'Stock',currency:'USD',proceeds:22,cost:16.67,gain:5.33}]);
 assert.deepEqual(realizedExportRows(pnl.sales,'2026'),[]);
});

test('returns: the days add up to the total, money added is not a gain, and a fall is measured from the peak',()=>{
 const pnl=run([record('fund','Retirement account',1800)],[
  event('buy','fund','contribution',1000,'2026-01-10',1000),
  event('up','fund','valuation',0,'2026-03-10',1200),
  event('more','fund','contribution',1000,'2026-03-11',2200),
  event('down','fund','valuation',0,'2026-06-10',1650),
  event('pay','fund','income',50,'2026-06-10'),
 ]);
 const returns=investmentReturns(pnl,today,()=>1);
 near(returns.days.reduce((sum,day)=>sum+day.pnl,0),pnl.totals.total);near(pnl.totals.total,-150);
 // +20%, then −25% + 50 paid on 2,200 (−22.73%), then +150 on 1,650 today.
 near(returns.timeWeighted,(1.2*(1700/2200)*(1800/1650)-1)*100);
 near(returns.maxDrawdown,(1700/2200-1)*100);
 assert.ok(returns.moneyWeighted<0&&returns.moneyWeighted>-20);
 const months=monthlyResults(returns.days,today);
 assert.equal(months.length,12);assert.equal(months.at(-1).month,'2026-11');
 near(months.find(item=>item.month==='2026-03').pnl,200);near(months.find(item=>item.month==='2026-06').pnl,-500);near(months.find(item=>item.month==='2026-08').pnl,0);
 assert.deepEqual(investmentReturns({flows:[],marks:[],totals:pnl.totals},today,()=>1),{days:[],timeWeighted:null,moneyWeighted:null,maxDrawdown:null});
});

test('the money-weighted return is the yearly rate that balances the dated amounts',()=>{
 near(moneyWeightedReturn([{date:'2025-11-14',amount:-1000},{date:'2026-11-14',amount:1100}]),10);
 assert.equal(moneyWeightedReturn([{date:'2026-11-01',amount:-1000},{date:'2026-11-14',amount:1100}]),null);
 assert.equal(moneyWeightedReturn([{date:'2025-11-14',amount:-1000},{date:'2026-11-14',amount:-5}]),null);
 assert.equal(moneyWeightedReturn([{date:'2025-11-14',amount:-1000}]),null);
});

test('a property\'s gross yield and cap rate read the last twelve months against its value',()=>{
 const pnl=run([record('home','Property',120000)],[event('open','home','baseline',0,'2024-01-01',120000),event('old','home','income',9999,'2025-11-01'),event('r1','home','income',6000,'2026-02-01'),event('r2','home','income',6000,'2026-08-01'),event('fix','home','expense',2400,'2026-09-01')]);
 const [home]=propertyYields(pnl.holdings,pnl.flows,today);
 near(home.rent,12000);near(home.costs,2400);near(home.grossYield,10);near(home.capRate,8);
 assert.equal(propertyYields([{...pnl.holdings[0],value:0}],pnl.flows,today)[0].capRate,null);
});

test('the cost ladder lists each purchase and prices earlier units so the average holds',()=>{
 const btc=record('btc','Crypto',60000,{name:'BTC',quantity:1.5,cost:40000});
 assert.ok(isBitcoin(btc));assert.ok(!isBitcoin(record('eth','Crypto',1,{name:'ETH'})));
 const move=(id,kind,extra)=>({id,kind,source_id:'cash',target_id:'btc',sent:0,received:0,source_value:0,target_value:0,fee:0,occurred_on:'2026-03-01',notes:'',...extra});
 const ladder=costLadder(btc,[move('m1','buy',{received:.5,target_value:25100,fee:100}),move('other','buy',{target_id:'eth',received:1,target_value:1})]);
 assert.deepEqual(ladder.lots.map(lot=>[lot.id,lot.units,lot.price]),[['earlier',1,35000],['m1',.5,50000]]);
 near(ladder.lots.reduce((sum,lot)=>sum+lot.cost,0)/ladder.units,40000);assert.equal(ladder.low,35000);assert.equal(ladder.high,50000);
 // After a sale the lots cannot be told apart: one step at the saved average.
 assert.deepEqual(costLadder(btc,[move('m1','buy',{received:.5,target_value:25000}),move('s','sell',{source_id:'btc',target_id:'cash',sent:.2})]).lots.map(lot=>[lot.units,lot.price]),[[1.5,40000]]);
 assert.equal(costLadder({...btc,quantity:0}),null);assert.equal(costLadder({...btc,cost:0}),null);
});

test('a DCA plan adds equal buys to what is held and reports the new average',()=>{
 const plan=dcaPlan({units:1,average:40000},{amount:1000,buys:2,price:50000,change:0});
 near(plan.units,1.04);near(plan.invested,42000);near(plan.average,42000/1.04);near(plan.value,52000);
 near(dcaPlan({units:0,average:0},{amount:100,buys:2,price:100,change:100}).units,1.5);
 for(const bad of [{amount:0},{buys:0},{buys:1.5},{price:0},{change:-100},{buys:601}])assert.equal(dcaPlan({units:1,average:1},{amount:1,buys:1,price:1,change:0,...bad}),null);
});

test('expected payouts repeat a holding\'s latest amount at its own rhythm, and stop when it stopped paying',()=>{
 const records=[record('KO','Stock',100),record('bond','Bond',1000),record('gone','Stock',1),record('once','Stock',1),record('bank','Deposit',1)];
 const events=[
  event('k1','KO','income',10,'2026-02-15'),event('k2','KO','income',10,'2026-05-15'),event('k3','KO','income',12,'2026-08-15'),
  event('b1','bond','income',40,'2025-12-01'),event('b2','bond','income',40,'2026-06-01'),
  event('g1','gone','income',5,'2025-01-10'),event('g2','gone','income',5,'2025-04-10'),
  event('o1','once','income',5,'2026-10-01'),event('d1','bank','income',5,'2026-09-01'),event('d2','bank','income',5,'2026-10-01'),
 ];
 // KO's November payment is late, not cancelled: the rhythm continues from the last one that was paid.
 assert.deepEqual(expectedPayouts(records,events,today,'2027-06-30').map(item=>[item.recordId,item.date,item.amount]),[['KO','2026-11-15',12],['bond','2026-12-01',40],['KO','2027-02-15',12],['KO','2027-05-15',12],['bond','2027-06-01',40]]);
 assert.deepEqual(expectedPayouts(records,events,today,today),[]);
});

test('a bond or Treasury bill pays nothing after it matures, and a closed or sold-out holding pays nothing at all',()=>{
 const dated=(id,extra={})=>[event(id+'0',id,'baseline',0,'2026-06-20',1000),event(id+'1',id,'income',9,'2026-08-10'),event(id+'2',id,'income',9,'2026-09-10',null,extra)];
 const days=record=>expectedPayouts([record],dated(record.id),'2026-09-20','2027-09-20').map(item=>item.date);
 // The bill matures on 10 December: that day's interest is the last one.
 assert.deepEqual(days(record('bill','Treasury bill',1000,{date:'2026-12-10'})),['2026-10-10','2026-11-10','2026-12-10']);
 assert.deepEqual(days(record('bond','Bond',1000,{date:'2026-10-30'})),['2026-10-10']);
 // Coupons recorded a day or two late still leave the last one, on the maturity date, once.
 assert.deepEqual(days(record('late','Bond',1000,{date:'2026-11-08'})),['2026-10-10','2026-11-08']);
 // Already matured: nothing more, however recent the last coupon.
 assert.deepEqual(days(record('done','Bond',1000,{date:'2026-09-10'})),[]);
 // A maturity past the days asked for adds nothing at their end.
 assert.deepEqual(expectedPayouts([record('later','Bond',1000,{date:'2027-12-10'})],dated('later'),'2026-09-20','2026-11-08').map(item=>item.date),['2026-10-10']);
 // A date on or before the first balance is the day it was added, not a term; a share's date never ends its dividends.
 assert.equal(days(record('open','Bond',1000,{date:'2026-06-20'})).length,12);
 assert.equal(days(record('share','Stock',100,{date:'2026-12-10'})).length,12);
 assert.deepEqual(days(record('closed','Stock',100,{closed_on:'2026-09-15'})),[]);
 assert.deepEqual(days(record('sold','Stock',100,{quantity:0})),[]);
});

test('a price alert is reached at its price or beyond, and announced once',()=>{
 assert.ok(priceAlertReached({direction:'above',price:100},100));assert.ok(!priceAlertReached({direction:'above',price:100},99.99));
 assert.ok(priceAlertReached({direction:'below',price:100},90));assert.ok(!priceAlertReached({direction:'below',price:100},null));
 const alerts=[{id:'1',record_id:'a',direction:'above',price:100},{id:'2',record_id:'a',direction:'above',price:100,reached_on:'2026-11-01'},{id:'3',record_id:'b',direction:'below',price:5}];
 assert.deepEqual(newlyReached(alerts,id=>id==='a'?120:9).map(alert=>alert.id),['1']);
});

test('interest added to the balance is income once: it raises the cost, not the gain',()=>{
 const events=[event('open','cd','contribution',1000,'2026-01-10',1000),event('paid','cd','income',50,'2026-06-10'),event('seen','cd','valuation',0,'2026-06-11',1050)];
 const movements=[{kind:'interest',target_id:'cd',occurred_on:'2026-06-10',target_value:50},{kind:'buy',target_id:'cd',occurred_on:'2026-06-10',target_value:50}];
 const pnl=run([record('cd','Deposit',1050)],events,{movements});
 near(pnl.totals.income,50);near(pnl.totals.unrealized,0);near(pnl.totals.total,50);near(pnl.totals.invested,1000,'reinvested earnings are not new money');
 near(investmentReturns(pnl,today,()=>1).days.reduce((sum,day)=>sum+day.pnl,0),50);
 // The same without the movement, when the income entry itself carries the higher balance.
 near(run([record('cd','Deposit',1050)],[events[0],event('paid','cd','income',50,'2026-06-10',1050)]).totals.total,50);
 // Interest paid out to cash leaves the balance alone and is still income once.
 near(run([record('cd','Deposit',1000)],[events[0],event('paid','cd','income',50,'2026-06-10')]).totals.total,50);
});

test('a period counts each holding from what it was worth on its first day, and nothing earlier',()=>{
 const records=[record('fund','Retirement account',1500),record('new','Valuables',300),record('home','Property',900)];
 const events=[
  event('buy','fund','contribution',1000,'2025-03-01',1000),event('old-pay','fund','income',70,'2025-06-01'),event('old-sale','fund','withdrawal',100,'2025-07-01',1200),
  event('pay','fund','income',40,'2026-02-01'),event('up','fund','valuation',0,'2026-03-01',1400),
  event('new-buy','new','contribution',250,'2026-05-01',250),event('home-open','home','baseline',0,'2025-01-01',900),
 ];
 const cashflows=[{...record('old-rent','Rent income',500,{income_source_id:'home'}),date:'2025-12-31'},{...record('rent','Rent income',600,{income_source_id:'home'}),date:'2026-01-01'}];
 const pnl=run(records,events,{cashflows,start:'2026-01-01'});
 const fund=pnl.holdings.find(item=>item.id==='fund');
 // Worth 1,200 on 1 January, 1,500 today, 40 paid since.
 near(fund.invested,1200);near(fund.unrealized,300);near(fund.income,40);near(fund.realized,0);near(fund.total,340);
 near(pnl.holdings.find(item=>item.id==='new').total,50);near(pnl.holdings.find(item=>item.id==='home').income,600);
 assert.deepEqual(pnl.sales,[]);assert.ok(pnl.flows.every(flow=>flow.date>='2026-01-01'));
 const returns=investmentReturns(pnl,today,()=>1);
 assert.equal(returns.days[0].date,'2026-01-01');near(returns.days[0].pnl,600);near(returns.days.reduce((sum,day)=>sum+day.pnl,0),pnl.totals.total);
 // Without a start everything counts.
 near(run(records,events,{cashflows}).holdings.find(item=>item.id==='fund').realized,100-1000*100/1300);
});

test('a holding or an account reads its own result from the portfolio figures, and nothing before they load',()=>{
 const records=[record('a','Valuables',1200),record('b','Valuables',300),record('c','Valuables',50)];
 const events=[event('a1','a','contribution',1000,'2026-02-01',1000),event('a2','a','valuation',0,'2026-10-01',1200),event('b1','b','contribution',400,'2026-02-01',400),event('b2','b','valuation',0,'2026-10-01',300)];
 const pnl=historyPnl({records,events},{market,currency:'USD',today});
 assert.deepEqual(pnl,run(records,events),'the history read gives the same figures as the engine');
 near(pnlOf(pnl,['a']).total,200);near(pnlOf(pnl,['a']).returnPercent,20);
 // An account adds its holdings: +200 on 1,000 and −100 on 400 is +100 on 1,400.
 const account=pnlOf(pnl,['a','b']);near(account.total,100);near(account.invested,1400);near(account.returnPercent,100/1400*100);
 assert.equal(pnlOf(null,['a']),null,'nothing while the history loads');
 assert.equal(pnlOf(pnl,['missing']),null,'a holding with no figures falls back to what the card showed before');
 assert.equal(pnlOf(pnl,[]),null);
});

test('a reinvested dividend is income once and not new money; a split changes nothing',()=>{
 // What record_corporate_event writes: the gross dividend as income, the withholding as a cost, and the reinvested
 // part as a purchase of the same stock from the cash account, all on the payment day.
 const events=[
  event('buy','KO','contribution',1000,'2026-01-10',1000),
  event('div','KO','income',100,'2026-06-10',null,{created_at:'2026-06-10T10:00:00Z'}),
  event('tax','KO','expense',15,'2026-06-10',null,{created_at:'2026-06-10T10:00:01Z',notes:'Dividend withholding. '}),
  event('drip','KO','contribution',80,'2026-06-10',1080,{created_at:'2026-06-10T10:00:02Z',notes:'Dividend reinvestment. '}),
  event('split','KO','valuation',0,'2026-08-01',1080,{notes:'Stock split. 2 for 1'}),
 ];
 const pnl=run([record('KO','Stock',1080)],events);
 const [holding]=pnl.holdings;
 near(holding.invested,1000,'the reinvested dividend is not money put in');
 near(holding.income,100);near(holding.costs,15);near(holding.unrealized,0);near(holding.total,85);near(holding.returnPercent,8.5);
 const returns=investmentReturns(pnl,today,()=>1);
 near(returns.days.reduce((sum,day)=>sum+day.pnl,0),85);
 // The dividend day earned 85 on the 1,000 that was invested before it; the 80 put back is not fresh capital.
 near(returns.timeWeighted,8.5);
 assert.ok(returns.moneyWeighted>8.5,'85 earned on 1,000 in under a year is more than 8.5% a year');
 // A note typed on an ordinary purchase is not enough to make it a reinvestment.
 const typed=run([record('KO','Stock',1080)],[events[0],event('drip','KO','contribution',80,'2026-06-10',1080,{notes:'Dividend reinvestment. '})]);
 near(typed.holdings[0].invested,1080);
});

test('a "Whole business" payment counts at the owner\'s share in profit and loss and in the benchmark payouts (MONEY-017)',()=>{
 const {assetIncomePayouts}=loadTS('lib/investment-benchmarks-funding.ts');
 // A quarter of a 100,000 business; one 10,000 sale entered for the whole business is 2,500 of the owner's money.
 const sale={...record('sale','Business income',10000,{business_id:'shop',business_share:25,amount_basis:'whole'}),date:'2026-05-05'};
 const mine={...record('fee','Business expense',400,{business_id:'shop'}),date:'2026-05-06'};
 const pnl=run([record('shop','Business',100000,{ownership_percentage:25})],[event('open','shop','baseline',0,'2026-01-01',100000,{ownership_percentage:25})],{cashflows:[sale,mine]});
 near(pnl.holdings[0].income,2500,'income at the share');
 assert.deepEqual(assetIncomePayouts([sale],new Set(['shop']),[],today),[{date:'2026-05-05',amount:2500,currency:'USD'}]);
});

test('every period has a first day: this month, three and six months back, this year, twelve months, or a day picked',()=>{
 assert.deepEqual(pnlPeriods,['month','quarter','half','year','months','all','custom']);
 assert.deepEqual(pnlPeriods.map(period=>pnlPeriodStart(period,today,'2026-09-09')),['2026-11-01','2026-08-14','2026-05-14','2026-01-01','2025-11-14',null,'2026-09-09']);
 // The first of the month is its own first day, and a month back from the 31st is the month's last day, never the next month.
 assert.equal(pnlPeriodStart('month','2026-03-01'),'2026-03-01');
 assert.deepEqual([pnlPeriodStart('quarter','2026-05-31'),pnlPeriodStart('half','2026-08-31'),pnlPeriodStart('quarter','2026-01-15')],['2026-02-28','2026-02-28','2025-10-15']);
 // A custom period with no day, a day that has not come or something that is not a day counts everything.
 for(const custom of [undefined,null,'','2026-11-15','14.11.2026','2026-13-40'])assert.equal(pnlPeriodStart('custom',today,custom),null,String(custom));
 assert.equal(pnlPeriodStart('custom',today,today),today);
});

test('this month counts only this month: the opening value, the sale, the income and the cost of its days',()=>{
 const records=[record('fund','Retirement account',1300),record('home','Property',900)];
 const events=[
  event('buy','fund','contribution',1000,'2026-03-01',1000),event('old-pay','fund','income',70,'2026-10-20'),event('oct','fund','valuation',0,'2026-10-31',1200),
  // In November: 25 paid, a fee of 5, a tenth sold for 125 at 1,250, and 1,300 left today.
  event('pay','fund','income',25,'2026-11-03'),event('fee','fund','expense',5,'2026-11-04'),event('up','fund','valuation',0,'2026-11-05',1250),
  event('sale','fund','withdrawal',125,'2026-11-10',1125),event('home-open','home','baseline',0,'2025-01-01',900),
 ];
 const cashflows=[{...record('oct-rent','Rent income',500,{income_source_id:'home'}),date:'2026-10-31'},{...record('rent','Rent income',600,{income_source_id:'home'}),date:'2026-11-01'}];
 const start=pnlPeriodStart('month',today),pnl=run(records,events,{cashflows,start});
 const fund=pnl.holdings.find(item=>item.id==='fund');
 // Opened at 1,200. A tenth of that cost (120) left with the sale for 125; the 1,080 left is worth 1,300.
 near(fund.invested,1200);near(fund.realized,5);near(fund.unrealized,220);near(fund.income,25);near(fund.costs,5);near(fund.total,245);
 near(fund.returnPercent,245/1200*100);
 near(pnl.holdings.find(item=>item.id==='home').income,600,'rent on the first day counts, the day before does not');
 near(pnl.totals.total,845);near(pnl.totals.unrealized+pnl.totals.realized+pnl.totals.income-pnl.totals.costs+pnl.totals.currencyEffect,pnl.totals.total,'the five lines add up');
 assert.deepEqual(pnl.sales.map(sale=>[sale.date,sale.gain]),[['2026-11-10',5]]);
 assert.ok(pnl.flows.every(flow=>flow.date>=start)&&pnl.marks.every(mark=>mark.date>=start));
 const returns=investmentReturns(pnl,today,()=>1);
 assert.equal(returns.days[0].date,start);
 near(returns.days.reduce((sum,day)=>sum+day.pnl,0),pnl.totals.total,'the days add up to the headline');
 near(runningTotal(returns.days).at(-1).total,pnl.totals.total);
 assert.equal(returns.moneyWeighted,null,'a yearly rate needs 30 days');
 assert.ok(returns.timeWeighted>0&&returns.maxDrawdown<=0);
 // Day by day: the bars cover every day of the period, quiet ones included, and add up to the same result.
 const bars=periodResults(returns.days,start,today);
 assert.equal(bars.bucket,'day');assert.deepEqual([bars.results.length,bars.results[0].key,bars.results.at(-1).key],[14,'2026-11-01',today]);
 near(bars.results.reduce((sum,bar)=>sum+bar.pnl,0),pnl.totals.total);
 near(bars.results.find(bar=>bar.key==='2026-11-01').pnl,600);near(bars.results.find(bar=>bar.key==='2026-11-02').pnl,0);
 // A period of one day: today alone.
 const oneDay=run(records,events,{cashflows,start:today});
 // The fund was last recorded at 1,125 after the sale and is worth 1,300 today.
 near(oneDay.totals.total,175);near(oneDay.totals.invested,2025);
 assert.deepEqual(periodResults(investmentReturns(oneDay,today,()=>1).days,today,today).results.map(bar=>bar.key),[today]);
});

test('a quoted holding opens a period at its price that day, not at the value it was saved with',()=>{
 // Bought for 1,000 at a close of 100 and never touched; 140 at the end of October, 150 worth of price today.
 const closes=[['2026-01-09',100],['2026-01-12',101],['2026-06-30',120],['2026-10-30',140],['2026-11-02',139],['2026-11-13',149]].map(([date,close])=>({date,close}));
 const records=[record('KO','Stock',1500)],events=[event('buy','KO','contribution',1000,'2026-01-10',1000)];
 const prices=new Map([['KO',closes]]);
 const start='2026-11-01',month=run(records,events,{start,prices});
 near(month.totals.invested,1400);near(month.totals.unrealized,100);near(month.totals.total,100);
 near(run(records,events,{start}).totals.total,500,'without closes the whole gain lands in the period');
 // Since the beginning the totals are the same with and without closes; the days in between now carry their own share.
 const all=run(records,events,{prices});
 near(all.totals.total,500);near(all.totals.invested,1000);
 const returns=investmentReturns(all,today,()=>1);
 near(returns.days.reduce((sum,day)=>sum+day.pnl,0),500);
 const months=Object.fromEntries(monthlyResults(returns.days,today).map(item=>[item.month,item.pnl]));
 near(months['2026-01'],10);near(months['2026-06'],190);near(months['2026-10'],200);near(months['2026-11'],100);
 // The fall from 140 to 139 is a drawdown the flat line never showed.
 near(returns.maxDrawdown,(1390/1400-1)*100);
 assert.equal(investmentReturns(run(records,events),today,()=>1).maxDrawdown,0);
 // The history read hands the closes on by series.
 near(historyPnl({records,events,prices:{'shares:KO':closes}},{market,currency:'USD',today,start}).totals.total,100);
 // Income with no balance of its own does not pull the value back to the saved one on its day.
 const paid=investmentReturns(run(records,[...events,event('div','KO','income',7,'2026-11-05')],{start,prices}),today,()=>1);
 near(paid.days.find(day=>day.date==='2026-11-05').value,1390);near(paid.days.find(day=>day.date==='2026-11-05').pnl,7);
 // A later purchase is a new snapshot: closes carry it from its own day.
 const more=run([record('KO','Stock',3100)],[...events,event('buy2','KO','contribution',1490,'2026-11-13',2980)],{start,prices});
 near(more.totals.invested,2890);near(more.totals.unrealized,210);
});

test('past closes: the last one on or before a day, a move between two days, and marks between snapshots',()=>{
 const points=[{date:'2026-01-05',close:10},{date:'2026-01-06',close:11},{date:'2026-01-09',close:12}];
 assert.deepEqual(['2026-01-04','2026-01-05','2026-01-08','2026-02-01'].map(date=>closeOn(points,date)),[null,10,11,12]);
 assert.equal(closeOn([],'2026-01-05'),null);assert.equal(closeOn(undefined,'2026-01-05'),null);
 near(priceMove(points,'2026-01-05','2026-01-09'),1.2);
 // No closes, no earlier close, no day or the same day: the value stays as recorded.
 for(const [from,to,series] of [['2026-01-01','2026-01-09',points],['2026-01-05','2026-01-09',undefined],[null,'2026-01-09',points],['2026-01-09','2026-01-09',points],['2026-01-05','2026-01-09',[{date:'2026-01-05',close:0},{date:'2026-01-09',close:5}]]])assert.equal(priceMove(series,from,to),1);
 const mark=(date,value,recordId='a')=>({date,recordId,currency:'USD',value});
 assert.deepEqual(priceMarks([mark('2026-01-05',100),mark('2026-01-09',500),mark('2026-01-05',1,'other')],new Map([['a',points]]),'2026-01-10'),[mark('2026-01-06',110)],'between two snapshots; the last one has no later close before today');
 assert.deepEqual(priceMarks([mark('2026-01-01',100)],new Map([['a',points]]),'2026-01-10'),[],'a snapshot before the first close keeps its value');
});

test('the result bars: days for a month, weeks from Monday for half a year, months for two years, then years',()=>{
 assert.deepEqual([[today,today],['2026-10-15',today],['2026-10-14',today],['2026-05-13',today],['2026-05-12',today],['2024-10-26',today],['2024-10-25',today]].map(([start,end])=>resultBucket(start,end)),['day','day','week','week','month','month','year']);
 assert.equal(resultBucket(null,today),'month');
 const day=(date,pnl)=>({date,value:0,pnl,index:1,drawdown:0});
 // 14 November 2026 is a Saturday. The first week is cut at the period's first day, a Wednesday.
 const weeks=periodResults([day('2026-10-14',.1),day('2026-10-18',.2),day('2026-10-19',5),day('2026-11-14',-3)],'2026-10-14',today);
 assert.equal(weeks.bucket,'week');
 assert.deepEqual(weeks.results.map(bar=>bar.key),['2026-10-14','2026-10-19','2026-10-26','2026-11-02','2026-11-09']);
 near(weeks.results[0].pnl,.3);near(weeks.results[1].pnl,5);assert.equal(weeks.results[2].pnl,0);near(weeks.results[4].pnl,-3);
 const months=periodResults([day('2025-11-14',1),day('2026-11-14',2)],'2025-11-14',today);
 assert.deepEqual([months.bucket,months.results.length,months.results[0],months.results.at(-1)],['month',13,{key:'2025-11',pnl:1},{key:'2026-11',pnl:2}]);
 const years=periodResults([day('2023-06-01',1),day('2026-02-01',2),day('2026-03-01',3)],'2023-03-01',today);
 assert.deepEqual([years.bucket,years.results],['year',[{key:'2023',pnl:1},{key:'2024',pnl:0},{key:'2025',pnl:0},{key:'2026',pnl:5}]]);
 // Everything recorded keeps the last twelve months.
 const all=periodResults([day('2026-11-14',2),day('2020-01-01',9)],null,today);
 assert.deepEqual([all.bucket,all.results.length,all.results[0].key,all.results.at(-1)],['month',12,'2025-12',{key:'2026-11',pnl:2}]);
});

test('a period in another currency: the five lines still add up to the total, to the cent',()=>{
 // A euro holding shown in dollars: 1.25 dollars a euro today, 1.10 when the period opened, 1.20 on the income day.
 const rate=(from,to,date)=>from==='EUR'&&to==='USD'?date<='2026-11-01'?1.1:1.2:null;
 const records=[record('bund','Bond',1033.33,{currency:'EUR'})];
 const events=[event('buy','bund','contribution',1000,'2026-02-01',1000),event('coupon','bund','income',10.01,'2026-11-06'),event('fee','bund','expense',.07,'2026-11-07')];
 const pnl=run(records,events,{rate,start:pnlPeriodStart('month',today)});
 const {totals}=pnl;
 near(totals.invested,1100);near(totals.value,1033.33*1.25);
 near(totals.unrealized,33.33*1.25);near(totals.income,10.01*1.25);near(totals.costs,.07*1.25);
 near(totals.total,1033.33*1.25-1100+10.01*1.2-.07*1.2);
 near(totals.unrealized+totals.realized+totals.income-totals.costs+totals.currencyEffect,totals.total);
 const returns=investmentReturns(pnl,today,(currency,date)=>rate(currency,'USD',date));
 near(returns.days.reduce((sum,day)=>sum+day.pnl,0),totals.total);
});
