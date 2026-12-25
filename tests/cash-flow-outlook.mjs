import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createRenderer } from './helpers/component-tree.mjs';
import { loadTS } from './helpers/load-ts.mjs';
const { incomeStillExpected, monthOutlook } = loadTS('lib/cash-flow-outlook.ts');
const { billsStillDue } = loadTS('lib/expected-spending.ts');

const same = amount => amount;
const card = (amount, receivedAmount, extra = {}) => ({ amount, receivedAmount, excluded: false, missing: 0, entry: { currency: 'USD' }, ...extra });
const due = (kind, amount, date, extra = {}) => ({ key: kind + date, record: { kind, currency: 'USD' }, date, amount, overdue: false, type: 'scheduled', ...extra });

test('income still expected is every source’s shortfall: a source ahead of its estimate never lowers another’s', () => {
 assert.equal(incomeStillExpected([card(1000, 0), card(500, 200), card(300, 450)], same), 1300);
 assert.equal(incomeStillExpected([card(1000, 0), card(700, 700, { excluded: true })], same), 1000, 'income outside a schedule expects nothing');
 // Each source converts from its own currency; one no rate converts leaves the total unknown, never too low.
 const convert = (amount, currency) => currency === 'USD' ? amount : currency === 'EUR' ? amount * 2 : null;
 assert.equal(incomeStillExpected([card(1000, 0), card(100, 40, { entry: { currency: 'EUR' } })], convert), 1120);
 assert.equal(incomeStillExpected([card(1000, 0), card(100, 0, { entry: { currency: 'GBP' } })], convert), null);
 assert.equal(incomeStillExpected([card(1000, 0, { missing: 1 })], same), null, 'a payment without a rate leaves what was received unknown');
});

test('bills still due are this month’s open scheduled bills and mortgage interest; principal, loan payments and income are not spending', () => {
 const items = [due('Living expense', 120, '2026-11-20'), due('Other expense', 30, '2026-11-28'), due('Salary', 5000, '2026-11-25'),
  due('Living expense', 99, '2026-10-20'), due('Living expense', 77, '2026-12-01'), due('Loan', 700, '2026-11-11', { type: 'installment' })];
 const mortgage = date => due('Mortgage', 1480, date, { type: 'installment', record: { kind: 'Mortgage', currency: 'USD', amount: 120000, rate: 6, estimated_monthly_payment: 1480 } });
 assert.equal(billsStillDue(items, '2026-11', same), 150);
 assert.equal(billsStillDue([...items, mortgage('2026-11-11'), mortgage('2026-12-11')], '2026-11', same), 150 + 600, 'a month of interest at 6% on 120,000, for this month’s payment only');
 assert.equal(billsStillDue(items, '2026-11', () => null), null);
 assert.equal(billsStillDue([], '2026-11', same), 0);
});

test('the outlook adds what is still to come to what the month has brought, for the running month only', () => {
 const base = { month: '2026-11', today: '2026-11-14', received: 4000, spent: 3000, incomeExpected: 6000, billsDue: 500, budgetLeft: 1500 };
 assert.deepEqual(monthOutlook(base), { day: 14, days: 30, through: '2026-11-30', income: 6000, bills: 500, other: 1500, surplus: 5000, rate: 50 });
 assert.equal(monthOutlook({ ...base, month: '2026-10' }), null, 'a past month has nothing still to come');
 // Every budget is used up: nothing more is expected beyond the bills, which are owed whatever the budgets say.
 const over = monthOutlook({ ...base, spent: 5200, budgetLeft: 0 });
 assert.deepEqual([over.other, over.surplus], [0, 4000 - 5200 + 6000 - 500]);
 // An unknown budget or an unconverted amount leaves the surplus unknown, never a partial figure.
 const unknown = monthOutlook({ ...base, budgetLeft: null });
 assert.deepEqual([unknown.income, unknown.bills, unknown.other, unknown.surplus, unknown.rate], [6000, 500, null, null, null]);
 assert.equal(monthOutlook({ ...base, received: null, spent: null }).surplus, null);
 assert.equal(monthOutlook({ ...base, received: 0, incomeExpected: 0 }).rate, null, 'no income, no rate');
});

test('the closing card and the month bar read whole amounts, written dates and a dash for what is unknown', () => {
 const language = { useLanguage: () => ({ locale: 'en-US', t: (text, values = {}) => text.replace(/\{(\w+)\}/g, (_, key) => values[key] ?? key) }) };
 const plain = tag => function Plain({ children, ...props }) { return React.createElement(tag, Object.fromEntries(Object.entries(props).filter(([key]) => ['className', 'href', 'disabled', 'aria-label'].includes(key))), children); };
 const modules = { '@/components/language-provider': language, '@/components/presentation-foundation/drawer-link': { DrawerLink: plain('a') }, '@/components/ui/button': { Button: plain('button') },
  '@/components/presentation-foundation/date-picker': { DatePicker: function DatePicker({ value }) { return React.createElement('time', null, value); } }, '@/lib/deposit-interest': { depositToday: () => '2026-11-14' } };
 const { StillToCome } = loadTS('components/cash-flow/still-to-come.tsx', modules);
 const outlook = { day: 14, days: 30, through: '2026-11-30', income: 6000.4, bills: 500, other: 1500, surplus: 5000.4, rate: 50 };
 const card = renderToStaticMarkup(React.createElement(StillToCome, { outlook, month: '2026-11', currency: 'USD' }));
 // The ⓘ rides inside the month's span, so on a narrow card the two wrap under the title together and the ⓘ never drops alone.
 assert.match(card, /Still to come <span class="panel-figure">November 2026<button[^>]*class="info-hint"[^>]*>.*?<\/button><\/span><\/h2>/);
 assert.match(card, /Income expected<\/dt><dd class="positive">\+\$6,000</);
 assert.match(card, /<a class="cashflow-still-link" href="\/upcoming">.*?Bills due<\/a><\/dt><dd>\$500</, 'the bills open Recurring');
 assert.match(card, /<a class="cashflow-still-link" href="\/budget">.*?Other expected spending<\/a><\/dt><dd>\$1,500</, 'the rest of the spending opens the Budget');
 assert.doesNotMatch(card, /<button[^>]*cashflow-still-link/, 'without onIncome the income line stays plain');
 const linked = renderToStaticMarkup(React.createElement(StillToCome, { outlook, month: '2026-11', currency: 'USD', onIncome() {} }));
 assert.match(linked, /<button type="button" class="cashflow-still-link">.*?Income expected<\/button><\/dt><dd class="positive">\+\$6,000</, 'with onIncome the income line opens the income sources');
 assert.match(card, /Projected net cash flow<\/dt><dd class="positive">\+\$5,000</);
 assert.doesNotMatch(card, /\$[\d,]+\.\d/, 'no decimal tails');
 const unknown = renderToStaticMarkup(React.createElement(StillToCome, { outlook: { ...outlook, other: null, surplus: null }, month: '2026-11', currency: 'USD' }));
 assert.match(unknown, /Other expected spending<\/a><\/dt><dd>—</);
 assert.match(unknown, /Projected net cash flow<\/dt><dd>—</);
 const { CashFlowMonthBar } = loadTS('components/cash-flow/month-bar.tsx', modules);
 const bar = (month, shown) => renderToStaticMarkup(React.createElement(CashFlowMonthBar, { month, onChange() {}, outlook: shown, currency: 'USD' }));
 assert.match(bar('2026-11', outlook), /Day 14 of 30/);
 assert.match(bar('2026-11', outlook), /\$6,000 income still expected/);
 assert.match(bar('2026-11', outlook), /aria-label="Next month" disabled=""/, 'no month after the running one');
 assert.doesNotMatch(bar('2026-10', null), /Day \d|still expected|aria-label="Next month" disabled/);
});

test('the month outlook adds the review totals to the open income and bills, converted into the display currency', () => {
 const calls = {};
 const record = (name, ...args) => { calls[name] = args; };
 const data = { records: ['records'], occurrences: ['occurrences'], activity: ['activity'], investmentLinks: ['links'], debtPayments: ['payments'] };
 // EUR is worth twice the dollar; GBP has no rate.
 const income = [card(1000, 400), card(100, 0, { entry: { currency: 'EUR' } })];
 let review = { received: 4000, spent: 3000, missing: 0 }, bills = [due('Living expense', 120, '2026-11-20'), due('Living expense', 50, '2026-11-25', { record: { kind: 'Living expense', currency: 'EUR' } })];
 const r = createRenderer();
 const { useMonthOutlook } = r.load('components/cash-flow/use-month-outlook.ts', {
  '@/lib/deposit-interest': { depositToday: () => '2026-11-14' },
  '@/lib/transaction-tools': { monthlyReview: (...args) => { record('review', ...args); return review; } },
  '@/lib/monthly-income-cards': { monthlyIncomeCards: (...args) => { record('income', ...args); return income; } },
  '@/lib/planning': { upcomingPayments: (...args) => { record('upcoming', ...args); return bills; } },
 });
 let outlook;
 const Probe = props => { outlook = useMonthOutlook(props); return null; };
 const input = { data, sources: ['source'], splits: ['split'], month: '2026-11', currency: 'USD', market: { rates: { EUR: 0.5 } }, budget: { linesFor: () => ({ lines: [{ key: 'Living expense', name: 'Living expense', categoryKeys: ['Living expense'], amount: 2000 }], missing: 0 }), spent: new Map([['Living expense', 500]]) } };
 r.mount(React.createElement(Probe, input));
 assert.deepEqual(outlook, monthOutlook({ month: '2026-11', today: '2026-11-14', received: 4000, spent: 3000, incomeExpected: 600 + 200, billsDue: 120 + 100, budgetLeft: 2000 - 500 - 220 }));
 assert.deepEqual(calls.review, [['records'], ['split'], [], '2026-11', 'USD', '2026-11-14', ['activity'], { EUR: 0.5, USD: 1 }, ['links']]);
 assert.deepEqual(calls.income, [['records'], '2026-11', ['source'], '2026-11-14', { EUR: 0.5, USD: 1 }]);
 assert.deepEqual(calls.upcoming, [['records'], ['occurrences'], '2026-11-14', '2026-11-30', ['payments']], 'the open due dates up to the month\'s end, mortgage months with the payments made');
 r.mount(React.createElement(Probe, { ...input, budget: null }));
 assert.deepEqual([outlook.bills, outlook.other, outlook.surplus], [220, null, null], 'a budget that could not be read leaves the rest unknown, never the bills');
 // A review with an amount no rate converts leaves what was received and spent unknown, never a partial figure.
 review = { received: 4000, spent: 3000, missing: 1 };
 r.mount(React.createElement(Probe, { ...input, splits: ['a'] }));
 assert.equal(outlook.surplus, null);
 bills = [due('Living expense', 50, '2026-11-25', { record: { kind: 'Living expense', currency: 'GBP' } })];
 r.mount(React.createElement(Probe, { ...input, splits: ['b'] }));
 assert.equal(outlook.bills, null, 'a bill no rate converts leaves the bills unknown');
 r.mount(React.createElement(Probe, { ...input, month: '2026-10' }));
 assert.equal(outlook, null, 'only the running month has anything still to come');
});
