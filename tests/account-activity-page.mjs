import test from 'node:test';
import assert from 'node:assert/strict';
import {loadTS} from './helpers/load-ts.mjs';
const {accountActivityPage,enteredCashMove}=loadTS('lib/account-activity-page.ts');
const data={activity:[{id:'op',occurred_on:'2026-09-25'}],movements:[{id:'move',occurred_on:'2026-09-24'}],records:Array.from({length:19},(_,i)=>({id:String(i).padStart(2,'0'),account_id:'cash',date:'2026-09-23',amount:123.456})),investmentLinks:[{id:'link',investment_history:{occurred_on:'2026-09-22'}}]};
const ids=page=>[...page.activity,...page.movements,...page.records,...page.investmentLinks].map(row=>row.id);
test('ten rows per page covers all activity sources without omissions or overlapping pages',()=>{
 const before=structuredClone(data);
 const pages=[1,2,3].map(page=>accountActivityPage(data,page));
 assert.deepEqual(pages.map(page=>ids(page).length),[10,10,2]);
 assert.equal(new Set(pages.flatMap(ids)).size,22);
 assert.equal(pages[0].activity[0].id,'op');assert.equal(pages[2].investmentLinks[0].id,'link');
 assert.equal(pages[0].records[0].amount,123.456);assert.deepEqual(data,before);
});
test('empty and shrinking datasets clamp pages and unrelated owners cannot retain previous rows',()=>{
 assert.equal(accountActivityPage(data,99).page,3);
 const empty=accountActivityPage({activity:[],records:[]},3);
 assert.equal(empty.page,1);assert.equal(empty.pages,1);assert.equal(empty.total,0);assert.deepEqual(ids(empty),[]);
 const other=accountActivityPage({activity:[{id:'other',occurred_on:'2026-09-26'}],records:[{id:'unlinked'}]},3);
 assert.deepEqual(ids(other),['other']);assert.equal(other.page,1);
});
test('income, spending and investment cash read as one newest-first list',()=>{
 const page=accountActivityPage({activity:[],records:[{id:'nov1',account_id:'cash',date:'2026-11-01'},{id:'nov5',account_id:'cash',date:'2026-11-05'}],investmentLinks:[{id:'nov3',investment_history:{occurred_on:'2026-11-03'}}]},1);
 assert.deepEqual(page.cashFlow.map(item=>item.row.id),['nov5','nov3','nov1']);
 assert.deepEqual(page.cashFlow.map(item=>item.kind),['records','investmentLinks','records']);
});
test('cash moved for a holding, a business or a loan reads as it was entered, not in the account currency it left in',()=>{
 // 3 December 2026: UZS 20,000,000 put into a business from a USD account read "-$1,669", and UZS 1,300,000 lent "-$108".
 assert.deepEqual(enteredCashMove({amount:'-1669.4103959483346453',exchange_rate:'11980.2776169',account_currency:'USD',record_currency:'UZS'},'USD'),{amount:-20000000,currency:'UZS'});
 assert.deepEqual(enteredCashMove({amount:-107.9814383497909372,exchange_rate:12039.10616368,account_currency:'USD',record_currency:'UZS'},'USD'),{amount:-1300000,currency:'UZS'});
 // A repayment received keeps its sign.
 assert.deepEqual(enteredCashMove({amount:995.3632661186638907,exchange_rate:12055.9,account_currency:'USD',record_currency:'UZS'},'USD'),{amount:12000000,currency:'UZS'});
 // In the account's own currency nothing is converted, and a row without a usable rate is never shown under another label.
 assert.deepEqual(enteredCashMove({amount:-2075,exchange_rate:null,account_currency:null,record_currency:null},'USD'),{amount:-2075,currency:'USD'});
 assert.deepEqual(enteredCashMove({amount:-50,exchange_rate:1,account_currency:'USD',record_currency:'USD'},'EUR'),{amount:-50,currency:'USD'});
 for(const rate of [null,0,-3,'x'])assert.deepEqual(enteredCashMove({amount:-10,exchange_rate:rate,account_currency:'USD',record_currency:'UZS'},'USD'),{amount:-10,currency:'USD'});
});
