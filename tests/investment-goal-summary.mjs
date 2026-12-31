import test from 'node:test';
import assert from 'node:assert/strict';
import {loadTS} from './helpers/load-ts.mjs';
const {investmentGoalPlan,investmentGoalStatus,investmentGoalProgress,investmentGoalHistory}=loadTS('lib/investment-goals.ts');
const {holdingAccountValue}=loadTS('lib/holding-accounts.ts');
const goal={kind:'investment',holding_account_id:'wallet',asset_kind:'Crypto',asset_symbol:'BTC',target:1,target_date:'2027-09-18'};
test('goal status handles sufficient plans, shortfalls, missing accounts, no date and overdue goals',()=>{
 const plan=monthly=>investmentGoalPlan(goal,.4,'2026-09-18',monthly);
 assert.equal(investmentGoalStatus(1,.4,plan(.05)),'On track with this plan');
 assert.equal(investmentGoalStatus(1,.4,plan(.01)),'Below target with this plan');
 assert.equal(investmentGoalStatus(1,null,plan(.05)),'Progress unavailable');
 assert.equal(investmentGoalStatus(1,.4,null),'Set a target date');
 const overdue=investmentGoalPlan(goal,.4,'2027-09-19',.05);
 assert.equal(investmentGoalStatus(1,.4,overdue),'Target date passed');
 assert.equal(investmentGoalStatus(1,1.1,overdue),'Target reached');
 const soon=investmentGoalPlan({...goal,target_date:'2026-09-19'},.4,'2026-09-18',1);
 assert.equal(investmentGoalStatus(1,.4,soon),'Below target with this plan');
});
test('linked account balance includes its holdings and cash, uses display currency, and does not change unit progress',()=>{
 const account={id:'wallet',kind:'Crypto',name:'Wallet',currency:'USD'};
 const record={id:'btc',name:'BTC',kind:'Crypto',holding_account_id:'wallet',quantity:.4,amount:100,currency:'USD',cost:0};
 const records=[record,{...record,id:'cash',kind:'Cash',amount:20,quantity:1},{...record,id:'elsewhere',holding_account_id:'other',quantity:100}];
 const before=structuredClone(records),data={records,holdingAccounts:[account]};
 assert.equal(holdingAccountValue(account,records,null).total,60);
 assert.equal(holdingAccountValue({...account,currency:'EUR'},records,{rates:{USD:1,EUR:.9},quotes:{}}).total,54);
 assert.equal(holdingAccountValue({...account,currency:'EUR'},records,null).total,null);
 assert.equal(investmentGoalProgress(goal,data).current,.4);
 assert.equal(investmentGoalProgress(goal,data).percent,40);
 assert.deepEqual(records,before);
});

test('a goal path starts with what the account held on past days, trades undone, and ends at today',()=>{
 const target={holding_account_id:'wallet',asset_kind:'Crypto',asset_symbol:'BTC'};
 const coin=(id,quantity,opened_on,extra={})=>({id,kind:'Crypto',name:'Bitcoin (BTC)',holding_account_id:'wallet',quantity,opened_on,date:opened_on,amount:1,currency:'USD',...extra});
 const swap={source_id:'usdt',target_id:'btc',sent:1500,received:.03363229,occurred_on:'2026-12-15'};
 const history=(records,movements=[],today='2027-01-01',events=[])=>investmentGoalHistory(target,records,movements,events,today);
 const btc=coin('btc',.17472129,'2026-12-03');
 assert.deepEqual(history([btc],[swap]),[{date:'2026-12-03',held:.141089},{date:'2026-12-15',held:.17472129},{date:'2027-01-01',held:.17472129}]);
 // Another account's coin and another coin never count.
 assert.deepEqual(history([btc,coin('other',9,'2026-12-01',{holding_account_id:'else'}),coin('ton',5,'2026-12-01',{name:'TON'})],[swap]),history([btc],[swap]));
 // A second holding joins on its own day; one sold to nothing still counts while it was held.
 assert.deepEqual(history([coin('a',1,'2026-11-01'),coin('b',0,'2026-10-01')],[{source_id:'b',target_id:'cash',sent:2,received:5,occurred_on:'2026-12-01'}]).map(point=>[point.date,point.held]),[['2026-10-01',2],['2026-11-01',3],['2026-12-01',1],['2027-01-01',1]]);
 // At most a year back, opening on what was held that day.
 assert.deepEqual(history([coin('old',2,'2020-05-01')]),[{date:'2026-01-01',held:2},{date:'2027-01-01',held:2}]);
 assert.deepEqual(history([]),[]);assert.deepEqual(history([coin('new',1,'2027-01-01')]),[],'nothing before today draws no past');
 // Before a split or a security transfer the trades alone give a wrong count (40 now, 10 bought before a 2-for-1), so the past starts there.
 const trade={source_id:'cash',target_id:'btc',sent:1,received:.5,occurred_on:'2026-12-20'};
 for(const notes of ['Stock split. ','Security transfer. Moved'])assert.deepEqual(history([coin('btc',8,'2026-02-01')],[trade],'2027-01-01',[{record_id:'btc',occurred_on:'2026-12-10',notes},{record_id:'btc',occurred_on:'2026-12-22',notes:'Price update'},{record_id:'elsewhere',occurred_on:'2026-12-28',notes}]),[{date:'2026-12-10',held:7.5},{date:'2026-12-20',held:8},{date:'2027-01-01',held:8}]);
 assert.deepEqual(history([coin('btc',8,'2026-02-01')],[],'2027-01-01',[{record_id:'btc',occurred_on:'2027-01-01',notes:'Stock split. '}]),[],'a split today leaves no known past');
});
