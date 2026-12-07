import test from 'node:test';
import assert from 'node:assert/strict';
import {loadTS} from './helpers/load-ts.mjs';
const {applyRecordChange,withSavedRecord,accountAmount,savedAccountRate}=loadTS('lib/record-balance.ts');
test('accountAmount is the one division into the account currency (DRY-001): the dated rate, 1 without one, never a bad rate',()=>{
 assert.equal(accountAmount(250.125,2),125.0625);
 assert.equal(accountAmount(40,null),40);assert.equal(accountAmount(40,undefined),40);
 for(const rate of [0,-1,NaN,Infinity])assert.throws(()=>accountAmount(40,rate),/Check the dated exchange rate\./);
 assert.throws(()=>applyRecordChange([cash],undefined,{...expense,account_exchange_rate:0}),/Check the dated exchange rate\./,'the cash effect goes through the same guard');
});
const cash={id:'cash',kind:'Cash',amount:1000,currency:'USD'};
const expense={id:'expense',kind:'Other expense',amount:250.125,account_id:'cash',frequency:'Once',account_exchange_rate:2,currency:'EUR'};
test('create, edit, delete and restore apply exactly one precise cash effect',()=>{
 const start=[cash];const saved=applyRecordChange(start,undefined,expense);
 assert.equal(saved.find(row=>row.id==='cash').amount,874.9375);assert.equal(cash.amount,1000);
 const edited={...expense,amount:300.125};const changed=applyRecordChange(saved,expense,edited);
 assert.equal(changed.find(row=>row.id==='cash').amount,849.9375);
 const removed=applyRecordChange(changed,edited);assert.equal(removed[0].amount,1000);
 assert.deepEqual(applyRecordChange(removed,undefined,edited),changed);
});
test('failed reversals and invalid linked accounts leave input untouched',()=>{
 const income={...expense,kind:'Other income',amount:3000};
 assert.throws(()=>applyRecordChange([cash,income],income),/Not enough/);
 assert.throws(()=>applyRecordChange([],undefined,expense),/cash account/);
 assert.throws(()=>applyRecordChange([cash],undefined,{...expense,account_exchange_rate:0}),/exchange rate/);
 assert.throws(()=>applyRecordChange([cash,expense],cash),/linked records/);
 assert.throws(()=>applyRecordChange([cash],undefined,{...expense,account_exchange_rate:undefined}),/exchange rate/);
 assert.equal(cash.amount,1000);
});
test('a saved edit shows at once in place, with its cash account moved, before the reload returns',()=>{
 const other={id:'other',kind:'Other expense',amount:5,frequency:'Once',currency:'USD'};
 const stored=applyRecordChange([cash,other],undefined,expense);
 const order=stored.map(row=>row.id);
 const edited=withSavedRecord(stored,{...expense,amount:300.125,notes:'edited'});
 assert.deepEqual(edited.map(row=>row.id),order);
 assert.equal(edited.find(row=>row.id==='expense').amount,300.125);
 assert.equal(edited.find(row=>row.id==='cash').amount,849.9375);
 // Fields the form does not send stay as stored.
 const tagged=withSavedRecord([{...expense,revision:3}],{...expense,amount:1});
 assert.equal(tagged[0].revision,3);assert.equal(tagged[0].amount,1);
 // A new record comes first; the input is never changed.
 assert.equal(withSavedRecord([cash],expense)[0].id,'expense');assert.equal(cash.amount,1000);
});
test('a saved record whose account is not in the list still shows its new values',()=>{
 const page=[expense,{id:'x',kind:'Other income',amount:1,frequency:'Once',currency:'USD'}];
 const edited=withSavedRecord(page,{...expense,amount:10});
 assert.deepEqual(edited.map(row=>[row.id,row.amount]),[['expense',10],['x',1]]);
 assert.equal(withSavedRecord([],expense)[0].id,'expense');
});

test('an edit that leaves the account, currency and day alone keeps the rate the transaction was saved at',()=>{
 const account={id:'cash',currency:'USD'};
 const saved={id:'gift',currency:'UZS',date:'2026-12-06',account_id:'cash',account_currency:'USD',account_exchange_rate:12032.55195268};
 // A rename, a new amount or a note: the saved rate, to its last digit, whatever the day's table says now.
 assert.equal(savedAccountRate({id:'gift',currency:'UZS',date:'2026-12-06'},account,saved),12032.55195268);
 assert.equal(savedAccountRate({id:'gift',currency:'UZS',date:'2026-12-06'},account,{...saved,account_exchange_rate:'12032.55195268'}),12032.55195268,'the database hands numerics over as text');
 // Another day, currency or account asks for that day's rate again.
 assert.equal(savedAccountRate({id:'gift',currency:'UZS',date:'2026-12-07'},account,saved),null);
 assert.equal(savedAccountRate({id:'gift',currency:'EUR',date:'2026-12-06'},account,saved),null);
 assert.equal(savedAccountRate({id:'gift',currency:'UZS',date:'2026-12-06'},{id:'other',currency:'USD'},saved),null);
 assert.equal(savedAccountRate({id:'gift',currency:'UZS',date:'2026-12-06'},{id:'cash',currency:'EUR'},saved),null,'the account changed currency');
 // Never another record's rate, and never a rate that is not a positive number.
 assert.equal(savedAccountRate({id:'other',currency:'UZS',date:'2026-12-06'},account,saved),null);
 for(const rate of [null,undefined,0,-3,NaN,'x'])assert.equal(savedAccountRate({id:'gift',currency:'UZS',date:'2026-12-06'},account,{...saved,account_exchange_rate:rate}),null);
 assert.equal(savedAccountRate({id:'gift',currency:'UZS',date:'2026-12-06'},account,undefined),null);
 assert.equal(savedAccountRate({id:'gift',currency:'UZS',date:'2026-12-06'},account,null),null);
});
