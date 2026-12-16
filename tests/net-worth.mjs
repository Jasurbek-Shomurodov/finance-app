import test from 'node:test';
import assert from 'node:assert/strict';
import { loadTS } from './helpers/load-ts.mjs';
const { totalValue } = loadTS('lib/finance.ts');
const { netWorthOf, netWorthBy, netWorthIn, netWorthPart } = loadTS('lib/net-worth.ts');
const { portfolioHoldings } = loadTS('lib/portfolio-performance.ts');
const { workspaceTotals } = loadTS('lib/workspace-totals.ts');
const { snapshotTotals } = loadTS('lib/portfolio-snapshots.ts');
const { wealthTotals } = loadTS('lib/report-figures.ts');
const { goalFinancials } = loadTS('lib/goal-projection.ts');
const { assistantContext } = loadTS('lib/assistant.ts');
const { demoWorkspace, demoMarket } = loadTS('lib/demo-finance.ts');
const { formatMoney } = loadTS('lib/format.ts');

let n = 0;
const entry = (kind, amount, extra = {}) => ({ id: `r${++n}`, name: kind, currency: 'USD', kind, amount, quantity: 0, cost: 0, rate: 0, date: '2026-01-01', frequency: 'Once', notes: '', ...extra });
const market = { rates: { USD: 1, UZS: 12500 }, fx: null, quotes: {}, errors: {} };

test('shared wealth totals apply ownership and quantities, include lending and exclude cash flow', () => {
 const entries = [entry('Cash', 100.25), entry('Stock', 2.5, { quantity: 4 }), entry('Crypto', 0.00000012, { quantity: 10 }), entry('Business', 1000, { ownership_percentage: 25 }), entry('Property', 500), entry('Deposit', 50), entry('Money lent', 80), entry('Mortgage', 600), entry('Loan', 30), entry('Debt', 10), entry('Salary', 5000), entry('Living expense', 100)];
 const totals = netWorthOf(entries);
 assert.equal(totals.totalAssets, 990.2500012);
 assert.equal(totals.totalDebt, 640);
 assert.equal(totals.netWorth, totals.totalAssets - 640);
 assert.equal(totals.receivable, 80);
 assert.equal(totals.netLending, -560);
 assert.equal(totals.cash, 100.25);
 assert.equal(totalValue(entries, ['Stock']), 10);
 assert.equal(totalValue([entry('Business', 100, { ownership_percentage: 0 })]), 0);
 assert.equal(netWorthOf([]).netWorth, 0);
 assert.equal(netWorthOf([entry('Debt', 10)]).netWorth, -10);
});

test('total assets is holdings plus cash accounts plus money owed to you, and holdings are what Investments lists', () => {
 // The reported case: Investments showed holdings $371,847 beside net worth $326,425 and debt $83,641, which did not add up.
 const records = [entry('Property', 300000), entry('Business', 60000), entry('Crypto', 11847, { quantity: 1 }), entry('Cash', 2000, { is_investment: true }), entry('Cash', 173), entry('Money lent', 38046), entry('Mortgage', 80000), entry('Loan', 3641)];
 const worth = netWorthOf(records);
 assert.equal(worth.holdings, totalValue(portfolioHoldings(records)));
 assert.equal(worth.holdings, 373847);
 assert.equal(worth.cash, 173);
 assert.equal(worth.receivable, 38046);
 assert.equal(worth.totalAssets, worth.holdings + worth.cash + worth.receivable);
 assert.equal(worth.totalDebt, 83641);
 assert.equal(worth.netWorth, worth.totalAssets - worth.totalDebt);
 assert.equal(worth.netWorth, 328425);
 assert.deepEqual(records.map(netWorthPart), ['holdings', 'holdings', 'holdings', 'holdings', 'cash', 'receivable', 'debt', 'debt']);
 assert.equal(netWorthPart(entry('Salary', 1)), null);
 // Cash in an investment account is a holding, not a spending account.
 assert.equal(netWorthPart(entry('Cash', 1, { holding_account_id: 'broker' })), 'holdings');
});

test('a record worth no figure leaves the total unknown, never quietly smaller', () => {
 const records = [entry('Cash', 100), entry('Loan', 40), entry('Salary', 5)];
 assert.equal(netWorthBy(records, record => record.kind === 'Loan' ? null : record.amount), null);
 assert.equal(netWorthBy(records, record => record.kind === 'Salary' ? null : record.amount).netWorth, 60);
 assert.equal(netWorthBy(records, () => Number.NaN), null);
});

test('a currency without a rate is left out and named, and owners never mix', () => {
 const mine = [entry('Cash', 1000), entry('Deposit', 12500000, { currency: 'UZS' }), entry('Debt', 100, { currency: 'EUR' })];
 const result = netWorthIn(mine, 'USD', market);
 assert.equal(result.worth.totalAssets, 2000);
 assert.equal(result.worth.totalDebt, 0);
 assert.deepEqual(result.excludedCurrencies, ['EUR']);
 assert.equal(result.complete, false);
 assert.equal(netWorthIn(mine.slice(0, 2), 'USD', market).complete, true);
 // Precision is kept: nothing is rounded on the way.
 assert.equal(netWorthIn([entry('Cash', 0.1), entry('Cash', 0.2)], 'USD', market).worth.cash, 0.1 + 0.2);
 // Another owner's records are not in the list given, so they never count.
 const theirs = [entry('Property', 999999, { user_id: 'other' })];
 assert.notEqual(netWorthIn([...mine, ...theirs], 'USD', market).worth.netWorth, result.worth.netWorth);
});

test('every surface reads the same net worth: workspace, reports, goals, snapshots and the assistant', () => {
 const today = '2026-12-16';
 const { records } = demoWorkspace(today);
 const expected = netWorthIn(records, 'USD', demoMarket).worth;
 const workspace = workspaceTotals({ records, planningRecords: [], currency: 'USD', market: demoMarket });
 assert.deepEqual(workspace.worth, expected);
 assert.equal(workspace.netWorth, expected.netWorth);
 assert.equal(workspace.totalDebt, expected.totalDebt);
 const report = wealthTotals(records.map(record => ({ record, amount: 1 })), 'USD', demoMarket);
 assert.deepEqual([report.assets, report.debt, report.net], [expected.totalAssets, expected.totalDebt, expected.netWorth]);
 assert.equal(goalFinancials(records, today.slice(0, 7), 'USD', demoMarket).netWorth, expected.netWorth);
 const snapshot = snapshotTotals(records, demoMarket);
 assert.ok(Math.abs(snapshot.assets - expected.totalAssets) < 1e-6 && Math.abs(snapshot.debt - expected.totalDebt) < 1e-6);
 const context = assistantContext({ records, categories: [], goals: [], occurrences: [], activity: [], investmentLinks: [], holdingAccounts: [], debtPayments: [] }, today, 'USD', demoMarket.rates, { market: demoMarket });
 const line = context.split('\n').find(text => text.startsWith('- Net worth '));
 assert.ok(line?.includes(formatMoney(expected.netWorth, 'USD', 'en-US')), line);
});
