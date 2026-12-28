import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { loadTS } from './helpers/load-ts.mjs';

const language = { '@/components/language-provider': { useLanguage: () => ({ locale: 'en-US', t: (text, values = {}) => text.replace(/\{(\w+)\}/g, (_, key) => values[key] ?? key) }) } };

test('the dashboard board opens one column with its lead, ahead of the cards and not one of them', () => {
 const { DashboardBoard } = loadTS('components/dashboard-board.tsx', language);
 const { defaultDashboardLayout } = loadTS('lib/dashboard-layout.ts');
 const cards = { net_worth: React.createElement('section', null, 'NW'), goals: React.createElement('section', null, 'GO'), spending: null };
 const html = renderToStaticMarkup(React.createElement(DashboardBoard, { layout: defaultDashboardLayout, cards, lead: { column: 'right', node: React.createElement('b', null, 'FIGURES') }, onChange() {} }));
 const [left, right] = html.split('data-column=').slice(1);
 assert.ok(left.includes('NW') && !left.includes('FIGURES'));
 assert.match(right, /<div class="dashboard-lead"><b>FIGURES<\/b><\/div>.*GO/, 'the figures, then the column\'s cards');
 assert.equal(html.match(/dashboard-card/g).length, 2, 'the lead is no card: only net worth and goals are placed');
 assert.doesNotMatch(renderToStaticMarkup(React.createElement(DashboardBoard, { layout: defaultDashboardLayout, cards, onChange() {} })), /dashboard-lead/);
});


test('the month read compares with last month up to the same day, clamped to a shorter month, and holds all of last month', () => {
 const read = (today, records) => loadTS('components/spending-pace-card.tsx', { ...language, '@/components/charts-lazy': { SpendingPaceChart: () => null }, '@/hooks/use-owner-resource': { useOwnerResource: () => ({ data: { records: [] }, loading: false, error: '' }) }, '@/lib/deposit-interest': { depositToday: () => today } })
  .useSpendingPace({ demo: true, data: { records, occurrences: [], debtPayments: [], categories: [], goals: [], activity: [], investmentLinks: [] }, splits: [], currency: 'USD', market: null });
 const row = (id, kind, amount, date) => ({ id, name: id, kind, amount, currency: 'USD', frequency: 'Once', date, notes: '', quantity: 1, cost: 0, rate: 0 });
 const mid = read('2027-05-10', [row('a', 'Salary', 900, '2027-05-02'), row('b', 'Living expense', 250.5, '2027-05-10'), row('c', 'Salary', 700, '2027-04-10'), row('d', 'Living expense', 100, '2027-04-03'), row('e', 'Salary', 2000, '2027-04-25'), row('f', 'Living expense', 300, '2027-04-30'), row('g', 'Salary', 5000, '2027-03-31')]);
 assert.deepEqual([mid.month.saved, mid.before.saved, mid.previous.saved], [649.5, 600, 2300], 'pay after the 10th counts only in the whole of last month');
 assert.deepEqual([mid.pace.previousToDate, mid.pace.points.at(-1).previous], [100, 400], 'Spent uses the same cut');
 const end = read('2027-03-31', [row('a', 'Salary', 900, '2027-03-31'), row('b', 'Salary', 700, '2027-02-28')]);
 assert.deepEqual([end.month.saved, end.before.saved, end.previous.saved], [900, 700, 700], '31 March compares with all of February');
});
