import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { createRenderer, hostModule, language, text } from './helpers/component-tree.mjs';
import { loadTS } from './helpers/load-ts.mjs';

const r = createRenderer();
const { AccountActivity } = r.load('components/planning/accounts/account-activity.tsx', {
 '@/components/language-provider': language('en-US'),
 'next/link': { __esModule: true, default: 'a' }, 'lucide-react': hostModule(), '@/components/ui/skeleton': hostModule(),
 '@/lib/deposit-interest': { depositToday: () => '2026-11-05' },
 ...Object.fromEntries(['panel-title', 'pagination', 'category-icon'].map(name => ['@/components/presentation-foundation/' + name, hostModule()])),
});
const { activityRows } = loadTS('lib/account-activity-rows.ts');
const cash = { id: 'cash', kind: 'Cash', name: 'Checking', currency: 'USD' }, broker = { id: 'broker', kind: 'Cash', name: 'Broker', currency: 'USD' };
const mortgage = { id: 'home', kind: 'Mortgage', name: 'Home loan', currency: 'USD' };
const data = {
 categories: [],
 records: [cash, broker, mortgage, { id: 'nov1', kind: 'Salary', name: 'Pay', account_id: 'cash', date: '2026-11-01', amount: 1000, currency: 'USD', notes: '' }, { id: 'nov3', kind: 'Living expense', name: 'Rent', account_id: 'cash', date: '2026-11-03', amount: 400, currency: 'USD', notes: '' }],
 activity: [{ id: 'op', account_id: 'cash', action: 'reconcile', amount: 50, fee: 0, before_balance: 600, after_balance: 650, occurred_on: '2026-11-05', notes: '' },
  { id: 'pay', account_id: 'cash', target_id: 'home', action: 'mortgage', amount: 640, fee: 0, before_balance: 1394, after_balance: 754, occurred_on: '2026-11-02', notes: '' }],
 movements: [{ id: 'move', kind: 'transfer', source_id: 'cash', target_id: 'broker', sent: 100, received: 100, occurred_on: '2026-11-04', notes: '' }],
 investmentLinks: [],
};
const ready = { loading: false, error: null, retry() {} };
const bodyRows = () => r.all(node => node.type === 'tr' && node.props.className !== 'activity-day').slice(1);
const cells = row => r.all(node => node.type === 'td', [row]);

test('Recent activity is one newest-first list under one header, a heading for each day, no sections', () => {
 r.render(React.createElement(AccountActivity, { data, owner: 'me', booked: ready, currency: 'USD' }));
 assert.equal(r.all(node => node.type === 'table').length, 1, 'one table, so the columns line up');
 assert.deepEqual(r.all(node => node.type === 'th' && node.props.scope === 'col').map(text), ['Activity', 'Account', 'Amount']);
 // A mortgage payment of 2 November sits between the expense of 3 November and the income of 1 November.
 assert.deepEqual(r.all(node => node.type === 'tr' && node.props.className === 'activity-day').map(text), ['Today', 'Yesterday', '3 November 2026', '2 November 2026', '1 November 2026']);
 const rows = bodyRows();
 assert.equal(rows.length, 5);
 for (const row of rows) assert.equal(cells(row).length, 3, text(row));
 assert.deepEqual(rows.map(row => text(cells(row)[0]).slice(0, 4)), ['Reco', 'Brok', 'Rent', 'Home', 'PayS']);
});

test('every row names its category, and money out reads with a minus while money in reads green', () => {
 r.render(React.createElement(AccountActivity, { data, owner: 'me', booked: ready, currency: 'USD' }));
 const [correction, transfer, rent, payment, pay] = bodyRows();
 assert.match(text(cells(payment)[0]), /Home loan.*Mortgage payment/);
 assert.match(text(cells(rent)[0]), /Rent.*Living expense/);
 assert.match(text(cells(transfer)[0]), /Broker.*Transfer/);
 assert.match(text(cells(payment)[2]), /^−\$640/);
 assert.match(text(cells(payment)[2]), /Balance after \$754/);
 assert.match(text(cells(transfer)[2]), /^−\$100/);
 assert.match(text(cells(rent)[2]), /^−\$400/);
 assert.match(text(cells(pay)[2]), /^\+\$1,000/);
 assert.match(cells(pay)[2].props.className, /\bpositive\b/);
 assert.doesNotMatch(cells(payment)[2].props.className, /\bpositive\b/);
 assert.match(text(cells(correction)[2]), /^\+\$50/);
 // Only a transaction opens details.
 assert.equal(rent.props.role, undefined);
});

test('a transaction row opens its details', () => {
 const opened = [];
 r.render(React.createElement(AccountActivity, { data, owner: 'me', booked: ready, currency: 'USD', onOpen: record => opened.push(record.id) }));
 const rows = bodyRows();
 assert.equal(rows[3].props.className, undefined, 'a mortgage payment operation has no transaction to open');
 rows[2].props.onClick({ currentTarget: { contains: () => true }, target: { closest: () => null }, preventDefault() {} });
 assert.deepEqual(opened, ['nov3']);
});

test('loading keeps the header and columns of the loaded table', () => {
 r.render(React.createElement(AccountActivity, { data, owner: 'me', booked: { ...ready, loading: true }, currency: 'USD' }));
 assert.deepEqual(r.all(node => node.type === 'th' && node.props.scope === 'col').map(text), ['Activity', 'Account', 'Amount']);
 assert.ok(bodyRows().every(row => cells(row).length === 3));
});

test('cash moved into a business in another currency shows the amount that was entered', () => {
 const sheep = { id: 'sheep', kind: 'Business', name: 'Sheep', currency: 'UZS' };
 const moved = { id: 'link', account_id: 'cash', amount: -1669.4103959483346453, exchange_rate: 11980.2776169, account_currency: 'USD', record_currency: 'UZS', investment_history: { occurred_on: '2026-11-26', record_id: 'sheep', event_type: 'contribution' } };
 const same = { id: 'usd', account_id: 'cash', amount: -2075, investment_history: { occurred_on: '2026-10-31', record_id: 'sheep', event_type: 'contribution' } };
 r.render(React.createElement(AccountActivity, { data: { categories: [], records: [cash, sheep], activity: [], movements: [], investmentLinks: [moved, same] }, owner: 'me', booked: ready, currency: 'USD' }));
 const amounts = bodyRows().map(row => text(cells(row)[2]));
 assert.equal(amounts.length, 2);
 assert.match(amounts[0], /UZS/); assert.match(amounts[0], /20,000,000/); assert.doesNotMatch(amounts[0], /1,669/);
 assert.match(amounts[1], /2,075/); assert.doesNotMatch(amounts[1], /UZS/);
 assert.match(text(r.all(node => node.type === 'td')[0]), /Sheep.*Business/);
});

test('rows are told from their account: a repayment of money lent comes in, a purchase leaves cash, a sale returns to it', () => {
 const lent = { id: 'lent', kind: 'Money lent', name: 'Friend', currency: 'USD' }, stock = { id: 'aapl', kind: 'Stock', name: 'Apple', currency: 'USD' };
 const rows = activityRows({
  activity: [{ id: 'rep', account_id: 'cash', target_id: 'lent', action: 'repayment', amount: 200, fee: 0, before_balance: 100, after_balance: 300, occurred_on: '2026-11-03', notes: '' }],
  movements: [{ id: 'buy', kind: 'buy', source_id: 'cash', target_id: 'aapl', sent: 500, received: 2, occurred_on: '2026-11-02', notes: '' },
   { id: 'sell', kind: 'sell', source_id: 'aapl', target_id: 'cash', sent: 1, received: 260, occurred_on: '2026-11-01', notes: '' }],
  cashFlow: [],
 }, { records: [cash, lent, stock], categories: [] }, 'USD');
 assert.deepEqual(rows.map(row => [row.id, row.amount, row.account, row.name, row.category.label, row.category.icon]), [
  ['rep', 200, 'Checking', 'Friend', 'Repayment', 'Money lent'],
  ['buy', -500, 'Checking', 'Apple', 'Buy', 'Stock'],
  ['sell', 260, 'Checking', 'Apple', 'Sell / convert holding', 'Stock'],
 ]);
 assert.deepEqual(rows[0].balance, { amount: 300, currency: 'USD' });
});

test('an added category names the row by its own name; a reconciliation saved without its balance shows no amount', () => {
 const groceries = { id: 'nov9', kind: 'Living expense', custom_category_id: 'cat', name: 'Market', account_id: 'cash', date: '2026-11-09', amount: 20, currency: 'USD', notes: 'weekly' };
 const rows = activityRows({ activity: [{ id: 'rec', account_id: 'cash', action: 'reconcile', amount: 5, fee: 0, before_balance: null, after_balance: null, occurred_on: '2026-11-08', notes: '' }], movements: [], cashFlow: [{ kind: 'records', row: groceries }] },
  { records: [cash], categories: [{ id: 'cat', name: '🥕 Food' }] }, 'USD');
 assert.deepEqual(rows[0].category, { label: '🥕 Food', named: true, icon: '🥕 Food' });
 assert.equal(rows[0].notes, 'weekly');
 assert.equal(rows[1].amount, null);
 assert.equal(rows[1].balance, undefined);
});
