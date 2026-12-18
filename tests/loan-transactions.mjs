import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { loadTS } from './helpers/load-ts.mjs';
const { withLoanLinks, loanFinder, loanChoices, inLoanFilter, loanLinkColumns } = loadTS('lib/loan-transactions.ts');
const { planningReadFilters } = loadTS('lib/planning-reads.ts');
const { transactionsHref, transactionsQuery, filtersTransactions, emptyTransactionFilter } = loadTS('lib/transaction-list.ts');

const row = (id, name, kind, extra = {}) => ({ id, name, kind, currency: 'USD', amount: 100, quantity: 1, cost: 0, rate: 0, date: '2026-12-01', frequency: 'Once', notes: '', ...extra });
const records = [
 row('m1', 'Beruniy&Qushbegi', 'Mortgage'),
 row('l1', 'Uncle Sherzod', 'Money lent'), row('l2', ' uncle  sherzod', 'Money lent'),
 row('d1', 'Uncle Sherzod', 'Debt'),
 row('cash', 'Wallet', 'Cash'),
];

test('a transaction names the loan its mortgage payment, Tracker event or account operation was made for', () => {
 const linked = withLoanLinks([
  ...records,
  row('t1', 'Mortgage payment', 'Other expense', { mortgage_payment_id: 'p1', loan_payment: { mortgage_id: 'm1' }, loan_event: null }),
  row('t2', 'Repayment', 'Other income', { history_event_id: 'h1', loan_payment: null, loan_event: { record_id: 'l2' } }),
  row('t3', 'Fee', 'Other expense', { operation_id: 'op1', loan_payment: null, loan_event: null }),
  row('t4', 'Valuation', 'Other income', { history_event_id: 'h2', loan_event: { record_id: 'cash' } }),
  row('t5', 'Groceries', 'Living expense'),
 ], [{ id: 'op1', target_id: 'd1' }]);
 const by = new Map(linked.map(entry => [entry.id, entry]));
 assert.equal(by.get('t1').loan_id, 'm1');
 assert.equal(by.get('t2').loan_id, 'l2');
 assert.equal(by.get('t3').loan_id, 'd1');
 assert.equal(by.get('t4').loan_id, undefined, 'a link to something that is not a loan sets nothing');
 assert.equal(by.get('t5').loan_id, undefined);
 assert.ok(linked.every(entry => !('loan_payment' in entry) && !('loan_event' in entry)), 'the embedded rows never reach the client');
});

test('the filter offers one choice per Loans & debts card, and keeps a person apart from a debt of the same name', () => {
 const finder = loanFinder(records);
 const transactions = [
  row('t1', 'Mortgage Beruniy&Qushbegi', 'Other expense', { loan_id: 'm1' }),
  row('t2', 'Mortgage Beruniy&Qushbegi', 'Other expense', { loan_id: 'm1' }),
  row('t3', 'Back from Sherzod', 'Other income', { loan_id: 'l1' }),
  row('t4', 'Back again', 'Other income', { loan_id: 'l2' }),
  row('t5', 'Groceries', 'Living expense'),
 ];
 const choices = loanChoices(finder, transactions);
 assert.deepEqual(choices.map(choice => [choice.name, choice.kind, choice.count]), [['Beruniy&Qushbegi', 'Mortgage', 2], ['Uncle Sherzod', 'Money lent', 2]], 'two loans to one person are one card; a card with no transaction is left out');
 const sherzod = choices[1].key;
 assert.deepEqual(transactions.filter(entry => inLoanFilter([sherzod], finder.keyOf(entry))).map(entry => entry.id), ['t3', 't4']);
 assert.deepEqual(transactions.filter(entry => inLoanFilter([], finder.keyOf(entry))).length, 5, 'nothing chosen shows everything');
 assert.deepEqual(loanChoices(finder, [], ['Debt|uncle sherzod']).map(choice => [choice.kind, choice.count]), [['Debt', 0]], 'a chosen card stays listed when the period has none of its transactions');
});

test('an unlinked transaction joins a loan only by its exact name, and never when two cards share it', () => {
 const finder = loanFinder(records);
 assert.equal(finder.keyOf({ name: '  beruniy&qushbegi ' }), 'Mortgage|beruniy&qushbegi');
 assert.equal(finder.keyOf({ name: 'Uncle Sherzod' }), null, 'money lent and a debt share the name: no guess');
 assert.equal(finder.keyOf({ name: 'Beruniy' }), null);
 assert.equal(finder.keyOf({ name: 'Anything', loan_id: 'unknown' }), null);
});

test('links open Transactions on chosen loans, and the Transactions read asks for the payment links', () => {
 const href = transactionsHref({ loans: ['Money lent|uncle sherzod', 'Mortgage|a, b'] });
 const query = transactionsQuery(href.split('?')[1], () => []);
 assert.deepEqual(query.filter.loans, ['Money lent|uncle sherzod', 'Mortgage|a, b'], 'a name with a comma survives');
 assert.equal(query.period, 'two_years');
 assert.equal(filtersTransactions({ ...emptyTransactionFilter, loans: ['x'] }), true);
 assert.equal(planningReadFilters('budget', '2026-12', '2026-10').records.select, loanLinkColumns);
 assert.equal(planningReadFilters('review', '2026-12').records.select, undefined, 'only the Transactions read pays for the links');
 const route = fs.readFileSync('app/api/planning/route.ts', 'utf8');
 assert.match(route, /scope==='budget'\)data\.records=withLoanLinks/);
 const screen = fs.readFileSync('components/workspace/screens/transactions-screen.tsx', 'utf8');
 assert.match(screen, /<LoanFilter /);
 assert.match(screen, /inLoanFilter\(filter\.loans, loans\.keyOf\(record\)\)/);
});
