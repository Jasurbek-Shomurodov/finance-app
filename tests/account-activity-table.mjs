import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { createRenderer, hostModule, language, text } from './helpers/component-tree.mjs';

const r = createRenderer();
const { AccountActivity } = r.load('components/planning/accounts/account-activity.tsx', {
 '@/components/language-provider': language('en-US'),
 'next/link': { __esModule: true, default: 'a' }, 'lucide-react': hostModule(), '@/components/ui/skeleton': hostModule(),
 ...Object.fromEntries(['panel-title', 'pagination'].map(name => ['@/components/presentation-foundation/' + name, hostModule()])),
});
const cash = { id: 'cash', kind: 'Cash', name: 'Checking', currency: 'USD' }, broker = { id: 'broker', kind: 'Cash', name: 'Broker', currency: 'USD' };
const data = {
 records: [cash, broker, { id: 'nov1', kind: 'Salary', name: 'Pay', account_id: 'cash', date: '2026-11-01', amount: 1000, currency: 'USD' }, { id: 'nov3', kind: 'Living expense', name: 'Rent', account_id: 'cash', date: '2026-11-03', amount: 400, currency: 'USD' }],
 activity: [{ id: 'op', account_id: 'cash', action: 'reconcile', amount: 50, fee: 0, after_balance: 650, occurred_on: '2026-11-05' }],
 movements: [{ id: 'move', kind: 'transfer', source_id: 'cash', target_id: 'broker', sent: 100, received: 100, occurred_on: '2026-11-04' }],
 investmentLinks: [],
};
const ready = { loading: false, error: null, retry() {} };

test('every Recent activity row sits in the same five columns under one header, income and expenses newest first', () => {
 r.render(React.createElement(AccountActivity, { data, owner: 'me', booked: ready, currency: 'USD' }));
 assert.equal(r.all(node => node.type === 'table').length, 1, 'one table, so the columns line up');
 assert.deepEqual(r.all(node => node.type === 'th' && node.props.scope === 'col').map(text), ['Date', 'Account', 'Activity', 'Amount', 'Balance after']);
 const rows = r.all(node => node.type === 'tr' && node.props.className !== 'activity-group').slice(1);
 assert.equal(rows.length, 4);
 for (const row of rows) assert.equal(r.all(node => node.type === 'td', [row]).length, 5, text(row));
 assert.deepEqual(rows.map(row => text(r.all(node => node.type === 'td', [row])[2]).slice(0, 4)), ['Reco', 'Tran', 'Rent', 'Pay']);
 for (const row of rows) assert.match(r.all(node => node.type === 'td', [row])[3].props.className, /\bamount\b/);
});

test('loading keeps the header and columns of the loaded table', () => {
 r.render(React.createElement(AccountActivity, { data, owner: 'me', booked: { ...ready, loading: true }, currency: 'USD' }));
 assert.deepEqual(r.all(node => node.type === 'th').map(text), ['Date', 'Account', 'Activity', 'Amount', 'Balance after']);
 assert.ok(r.all(node => node.type === 'tr').slice(1).every(row => r.all(node => node.type === 'td', [row]).length === 5));
});

test('cash moved into a business in another currency shows the amount that was entered', () => {
 const sheep = { id: 'sheep', kind: 'Business', name: 'Sheep', currency: 'UZS' };
 const moved = { id: 'link', account_id: 'cash', amount: -1669.4103959483346453, exchange_rate: 11980.2776169, account_currency: 'USD', record_currency: 'UZS', investment_history: { occurred_on: '2026-11-26', record_id: 'sheep', event_type: 'contribution' } };
 const same = { id: 'usd', account_id: 'cash', amount: -2075, investment_history: { occurred_on: '2026-10-31', record_id: 'sheep', event_type: 'contribution' } };
 r.render(React.createElement(AccountActivity, { data: { records: [cash, sheep], activity: [], movements: [], investmentLinks: [moved, same] }, owner: 'me', booked: ready, currency: 'USD' }));
 const amounts = r.all(node => node.type === 'tr' && node.props.className !== 'activity-group').slice(1).map(row => text(r.all(node => node.type === 'td', [row])[3]));
 assert.equal(amounts.length, 2);
 assert.match(amounts[0], /UZS/); assert.match(amounts[0], /20,000,000/); assert.doesNotMatch(amounts[0], /1,669/);
 assert.match(amounts[1], /2,075/); assert.doesNotMatch(amounts[1], /UZS/);
});
