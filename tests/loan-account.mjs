import test from 'node:test';
import assert from 'node:assert/strict';
import { loadTS } from './helpers/load-ts.mjs';
const { loanOpening, loanAccountKinds } = loadTS('lib/loan-account.ts');
const LOAN='00000000-0000-4000-8000-000000000003',WALLET='00000000-0000-4000-8000-000000000001';

test('a loan saved through an account names it, with what moved in the account’s currency and the day',()=>{
 const events=[{id:'b',event_type:'baseline',occurred_on:'2026-11-25',balance:0,amount:0},
  {id:LOAN,event_type:'contribution',occurred_on:'2026-11-25',balance:1300000,amount:1300000,account_link:{account_id:WALLET,amount:-104,account_currency:'USD'}},
  {id:'r',event_type:'withdrawal',occurred_on:'2026-11-30',balance:1000000,amount:300000,account_link:null}];
 assert.deepEqual(loanOpening(LOAN,events),{amount:1300000,day:'2026-11-25',linked:{account:WALLET,amount:104,currency:'USD'}});
});

test('a loan saved without one opens with its first balance, and a later addition through an account is not its opening',()=>{
 const events=[{id:'b',event_type:'baseline',occurred_on:'2026-08-21',balance:500000,amount:0},
  {id:'a',event_type:'contribution',occurred_on:'2026-09-01',balance:700000,amount:200000,account_link:{account_id:WALLET,amount:-200000}}];
 assert.deepEqual(loanOpening(LOAN,events),{amount:500000,day:'2026-08-21',linked:null});
 assert.deepEqual(loanOpening(LOAN,[]),{amount:0,day:'',linked:null});
});

test('money lent, loans and debts move through an account; a mortgage does not',()=>{
 assert.deepEqual([...loanAccountKinds],['Money lent','Loan','Debt']);
});
