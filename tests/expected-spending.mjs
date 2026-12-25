import test from 'node:test';
import assert from 'node:assert/strict';
import { loadTS } from './helpers/load-ts.mjs';
const { budgetsLeft, expectedSpending } = loadTS('lib/expected-spending.ts');
const { cashForecast } = loadTS('lib/cash-forecast.ts');
const { upcomingPayments, debtPaymentsFrom } = loadTS('lib/planning.ts');
const { monthActuals } = loadTS('lib/budget.ts');

const today = '2026-12-14', month = '2026-12', rates = { USD: 1, EUR: 0.5 };
const record = (id, kind, amount, extra = {}) => ({ id, name: id, kind, currency: 'USD', amount, quantity: 1, cost: 0, rate: 0, date: '2026-12-01', frequency: 'Once', notes: '', ...extra });
const bill = (id, kind, amount, date, extra = {}) => record(id, kind, amount, { date, frequency: 'Monthly', ...extra });
const line = (key, amount, categoryKeys = [key]) => ({ key, name: key, categoryKeys, amount });
const budgetOf = (lines, spent = {}, extra = {}) => ({ linesFor: () => ({ lines, missing: 0 }), spent: new Map(Object.entries(spent)), ...extra });

/** Cash flow's figure and the Forecast's, from the same records: `left` is Other expected spending, `forecast` this month's budget rows. */
function both({ records = [], occurrences = [], debtPayments, budget, currency = 'USD' }) {
 const items = upcomingPayments(records, occurrences, today, '2026-12-31', debtPayments ?? []);
 const { bills, left } = expectedSpending({ budget, items, payments: debtPayments, month, today, currency, rates });
 const projected = cashForecast({ records: [record('cash', 'Cash', 5000), ...records], occurrences, debtPayments, today, days: 90, currency, rates, budget });
 const rows = projected.events.filter(event => event.source === 'budget' && event.date.startsWith(month));
 return { bills, left, forecast: rows.reduce((sum, event) => sum - event.amount, 0), missing: projected.missing };
}

test('Cash flow and the Forecast expect the same spending: what is left of each budget, bills counted once', () => {
 const records = [bill('school', 'Living expense', 300, '2026-12-20'), bill('gift', 'Charity', 50, '2026-12-28')];
 const result = both({ records, budget: budgetOf([line('Living expense', 1000), line('Charity', 200)], { 'Living expense': 400, Charity: 20 }) });
 assert.deepEqual(result, { bills: 350, left: 300 + 130, forecast: 430, missing: 0 });
});

test('an overspent category or spending without a budget never uses up what another budget has left', () => {
 // The sample workspace showed $80 on Cash flow and $1,421 on the Forecast: Cash flow netted the overspending off.
 const budget = budgetOf([line('Living expense', 1000), line('Charity', 200)], { 'Living expense': 400, Charity: 900, 'Other expense': 700 });
 assert.deepEqual(both({ budget }), { bills: 0, left: 600, forecast: 600, missing: 0 });
});

test('without a budget only the bills are expected; in flex mode the bucket pools its categories', () => {
 const records = [bill('school', 'Living expense', 300, '2026-12-20')];
 assert.deepEqual(both({ records, budget: budgetOf([], { 'Living expense': 90 }) }), { bills: 300, left: 0, forecast: 0, missing: 0 });
 assert.deepEqual(both({ records, budget: budgetOf([line('flex:flexible', 1000, ['Living expense', 'Charity'])], { 'Living expense': 150, Charity: 250 }) }), { bills: 300, left: 300, forecast: 300, missing: 0 });
});

test('a paid bill is spending, an open one a bill, an overdue one a bill still owed: each leaves its budget once', () => {
 const records = [bill('rent', 'Living expense', 300, '2026-12-05')], lines = [line('Living expense', 1000)];
 // Paid on the 5th: it is in the spending so far.
 assert.deepEqual(both({ records, occurrences: [{ record_id: 'rent', due_on: '2026-12-05', status: 'paid' }], budget: budgetOf(lines, { 'Living expense': 300 }) }), { bills: 0, left: 700, forecast: 700, missing: 0 });
 // Not paid and overdue: Cash flow lists it under the bills, and the Forecast, which leaves overdue items out, does not take it as budget to spend.
 assert.deepEqual(both({ records, budget: budgetOf(lines) }), { bills: 300, left: 700, forecast: 700, missing: 0 });
 // An overdue bill of an earlier month is no part of this month's budget.
 assert.equal(both({ records: [bill('old', 'Living expense', 300, '2026-11-05', { end_date: '2026-11-30' })], budget: budgetOf(lines) }).left, 1000);
 // Bills above the budget leave nothing, never a negative rest.
 assert.deepEqual(both({ records, budget: budgetOf([line('Living expense', 200)]) }), { bills: 300, left: 0, forecast: 0, missing: 0 });
});

test('bills in another currency convert; one no rate converts leaves the budget unknown on both screens', () => {
 const lines = [line('Living expense', 1000), line('Charity', 200)];
 assert.deepEqual(both({ records: [bill('school', 'Living expense', 100, '2026-12-20', { currency: 'EUR' })], budget: budgetOf(lines) }), { bills: 200, left: 1000, forecast: 1000, missing: 0 });
 const unknown = both({ records: [bill('school', 'Living expense', 100, '2026-12-20', { currency: 'GBP' })], budget: budgetOf(lines) });
 assert.deepEqual([unknown.bills, unknown.left, unknown.forecast], [null, null, 200], 'the Forecast keeps the known budget and says something is missing');
 assert.ok(unknown.missing > 0);
 // An overdue bill has no movement of its own in the Forecast, so its unknown budget must be counted there.
 assert.ok(both({ records: [bill('rent', 'Living expense', 100, '2026-12-05', { currency: 'GBP', end_date: '2026-12-31' })], budget: budgetOf(lines) }).missing > 0);
 const noRate = { linesFor: () => ({ lines, missing: 1 }), spent: new Map() };
 assert.equal(both({ budget: noRate }).left, null, 'a budget no rate converts');
});

test('spending no rate converts leaves its own budget unknown this month, never another budget, an income or a later month', () => {
 const data = records => ({ records, activity: [], investmentLinks: [] });
 const actuals = kind => monthActuals(data([record('tea', kind, 5, { currency: 'GBP', date: '2026-12-02' })]), [], month, 'USD', today, rates);
 assert.deepEqual([actuals('Salary').missing, [...actuals('Salary').unknown]], [1, []]);
 assert.deepEqual([actuals('Living expense').missing, [...actuals('Living expense').unknown]], [1, ['Living expense']]);
 const { unknown } = actuals('Living expense');
 const budget = budgetOf([line('Living expense', 1000)], {}, { unknown });
 const result = both({ budget });
 assert.deepEqual([result.left, result.forecast, result.missing], [null, 0, 1]);
 assert.equal(budgetsLeft({ budget, items: [], month: '2027-01', today, currency: 'USD', rates }).missing, 0);
 // Without a budget on that category the projected cash stays known, so the Dashboard's lowest balance keeps its figure.
 assert.equal(both({ budget: budgetOf([], {}, { unknown }) }).missing, 0);
 assert.deepEqual(both({ budget: budgetOf([line('Charity', 200)], {}, { unknown }) }), { bills: 0, left: 200, forecast: 200, missing: 0 });
});

test('unpaid mortgage interest is a bill inside the budget its payments are filed under, so paying it changes nothing', () => {
 const home = record('home', 'Mortgage', 120000, { rate: 6, estimated_monthly_payment: 1480, opened_on: '2026-01-20', date: '2036-01-20' });
 const lines = [line('Other expense', 1000), line('housing', 900)];
 const november = { record_id: 'home', date: '2026-11-20', category: 'housing' };
 assert.deepEqual(both({ records: [home], debtPayments: [november], budget: budgetOf(lines) }), { bills: 600, left: 1000 + 300, forecast: 1300, missing: 0 }, 'as its latest payment was filed');
 assert.deepEqual(both({ records: [home], debtPayments: [november, { record_id: 'home', date: '2026-12-10', category: 'housing' }], budget: budgetOf(lines, { housing: 600 }) }), { bills: 0, left: 1300, forecast: 1300, missing: 0 }, 'paid: the interest is spending now');
 assert.deepEqual(both({ records: [home], budget: budgetOf(lines) }), { bills: 600, left: 400 + 900, forecast: 1300, missing: 0 }, 'a first payment is filed under Other expense');
});

test('a mortgage payment carries the category of its own transaction', () => {
 const row = { id: 'p', mortgage_id: 'home', paid_on: '2026-11-20' };
 const category = transaction => debtPaymentsFrom([], [{ ...row, transaction }])[0].category;
 assert.equal(category({ kind: 'Other expense', custom_category_id: 'housing' }), 'housing');
 assert.equal(category([{ kind: 'Living expense', custom_category_id: null }]), 'Living expense');
 assert.deepEqual([category(null), category(undefined), category([])], [undefined, undefined, undefined]);
});

test('a later month spends its whole budget beside its bills, whatever this month spent', () => {
 const records = [bill('school', 'Living expense', 300, '2026-12-20')];
 const items = upcomingPayments(records, [], today, '2027-01-31');
 assert.deepEqual(budgetsLeft({ budget: budgetOf([line('Living expense', 1000)], { 'Living expense': 950 }), items, month: '2027-01', today, currency: 'USD', rates }).lines.map(item => item.amount), [700]);
});
