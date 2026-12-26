import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { loadTS } from './helpers/load-ts.mjs';
import { createRenderer, hostModule, language, stubs, text } from './helpers/component-tree.mjs';

const { formatMoney, formatSignedMoney } = loadTS('lib/format.ts');
const usd = value => formatMoney(value, 'USD', 'en');
// The display currency as the workspace provides it: USD, with the market table 1 USD = 0.9 EUR and no GBP rate.
const displayMoney = context => loadTS('components/display-money.tsx', { react: { ...React, useContext: () => context }, '@/components/language-provider': language('en') }).useDisplayMoney();

test('listed amounts convert into the display currency, and one without a rate reads as missing (XAPP-019)', () => {
 const money = displayMoney({ currency: 'USD', rates: { EUR: 0.9 } });
 assert.equal(money.currency, 'USD');
 assert.equal(money.show(900, 'EUR'), usd(1000));
 assert.equal(money.show(250, 'USD'), usd(250));
 assert.equal(money.showSigned(-90, 'EUR'), '−' + usd(100));
 // No GBP rate: never the pound figure under a dollar sign.
 assert.equal(money.convert(1000, 'GBP'), null);
 assert.equal(money.show(1000, 'GBP'), '—');
 // A total across currencies is one figure, and missing when any part cannot be converted.
 assert.equal(money.showSum([{ amount: 146, currency: 'USD' }, { amount: 90, currency: 'EUR' }]), usd(246));
 assert.equal(money.sum([{ amount: 10, currency: 'USD' }, { amount: 10, currency: 'GBP' }]), null);
 assert.equal(money.showSum([{ amount: 10, currency: 'USD' }, { amount: 10, currency: 'GBP' }]), '—');
 // One transaction or schedule keeps what was entered: no conversion, no missing rate.
 assert.equal(money.entered(1000, 'GBP'), formatMoney(1000, 'GBP', 'en'));
 assert.equal(money.enteredSigned(-90, 'EUR'), formatSignedMoney(-90, 'EUR', 'en'));
});

test('outside a workspace amounts keep their own currency and different currencies are never added', () => {
 const money = displayMoney(null);
 assert.equal(money.currency, undefined);
 assert.equal(money.show(19, 'EUR'), formatMoney(19, 'EUR', 'en'));
 assert.equal(money.showSum([{ amount: 5, currency: 'EUR' }, { amount: 7, currency: 'EUR' }]), formatMoney(12, 'EUR', 'en'));
 assert.equal(money.sum([{ amount: 5, currency: 'EUR' }, { amount: 7, currency: 'USD' }]), null);
});

test('metals and vested equity are bought and sold by quantity like stocks and crypto (INV-047)', () => {
 const { isHolding, movementSources, movementTargets } = loadTS('lib/asset-movements.ts');
 const row = (id, kind) => ({ id, name: id, kind, currency: 'USD', amount: 100, quantity: 1 });
 const records = [row('cash', 'Cash'), row('gold', 'Precious metals'), row('rsu', 'Equity compensation'), row('aapl', 'Stock'), row('flat', 'Property')];
 assert.deepEqual(records.filter(isHolding).map(record => record.id), ['gold', 'rsu', 'aapl']);
 assert.deepEqual(movementSources('sell', records).map(record => record.id), ['gold', 'rsu', 'aapl']);
 // Selling 40 g of gold pays into cash, or converts into another holding; a property is never a trade target.
 assert.deepEqual(movementTargets('sell', records[1], records).map(record => record.id), ['cash', 'rsu', 'aapl']);
 assert.deepEqual(movementTargets('buy', records[0], records).map(record => record.id), ['gold', 'rsu', 'aapl']);
});

test('a fetched unit price is shown with at most eight decimals, while the stored price keeps its precision (INV-049)', async () => {
 const source = (await import('node:fs')).readFileSync('components/record-dialog/record-form.tsx', 'utf8');
 assert.match(source, /value=\{editing\.amount\} max=\{1e15\} displayFractionDigits=\{unitPricedKinds\.includes\(editing\.kind\) \? 8 : undefined\}/);
 const { numberInputValue } = loadTS('lib/format.ts');
 assert.equal(numberInputValue(132.50144508671133, 'en', 8), '132.50144509');
 // A purchase price worked out from a total shows to the cent from one up (52,612.18), eight decimals below one.
 assert.match(source, /const \[costDigits\]=useState\(\(\)=>quoteFractionDigits\(editing\.cost,editing\.currency\)\)/);
 assert.match(source, /value=\{editing\.cost\} required=\{false\} max=\{1e15\} displayFractionDigits=\{costDigits\}/);
});

test('Income this month names the category a person added, and the general one when it cannot be found', () => {
 const r = createRenderer();
 const { CashflowPreview } = r.load('components/cashflow-preview.tsx', {
  ...stubs().modules, '@/components/language-provider': language('en'),
  ...Object.fromEntries(['progress-line', 'category-icon', 'inline-error', 'loading-placeholder', 'panel-title'].map(name => ['@/components/presentation-foundation/' + name, hostModule()])),
 });
 const row = custom_category_id => {
  r.mount(React.createElement(CashflowPreview, { entries: [{ id: 'r1', name: 'Lessons', kind: 'Other income', custom_category_id, currency: 'USD', amount: 800, date: '2026-10-08', frequency: 'Once', quantity: 1, cost: 0, rate: 0, notes: '' }], categories: [{ id: 'tutoring', name: 'Tutoring', direction: 'income' }], sources: [], month: '2026-10', currency: 'USD', loading: false, error: '', onRetry() {}, onIncome() {}, onAddSource() {} }));
  return text(r.all(node => node.type === 'tr')[1]);
 };
 assert.match(row('tutoring'), /Not scheduled · Tutoring/);
 for (const missing of [null, 'gone']) assert.match(row(missing), /Not scheduled · Other income/);
});

test('Cash flow lists five income sources and every other one that brought money in, then all after Show more (CF-042)', () => {
 const r = createRenderer();
 const ui = stubs();
 const { CashflowPreview } = r.load('components/cashflow-preview.tsx', {
  ...ui.modules,
  '@/components/language-provider': language('en'),
  ...Object.fromEntries(['done-tick', 'progress-line', 'category-icon', 'inline-error', 'loading-placeholder', 'panel-title'].map(name => ['@/components/presentation-foundation/' + name, hostModule()])),
  '@/components/expense-plan-chart': hostModule(),
 });
 const source = (n, approx) => ({ id: 's' + n, name: 'Source ' + n, kind: 'Other income', currency: 'USD', mode: 'variable', approx_monthly: approx, archived: false });
 const sources = [6000, 5000, 4000, 3000, 2500, 2000, 1500].map((approx, index) => source(index + 1, approx));
 const received = { id: 'r1', name: 'Source 6', kind: 'Other income', currency: 'USD', amount: 800, date: '2026-10-08', frequency: 'Once', earning_source_id: 's6', quantity: 1, cost: 0, rate: 0, notes: '' };
 r.mount(React.createElement(CashflowPreview, { entries: [received], sources, plans: [], month: '2026-10', currency: 'USD', loading: false, error: '', onRetry() {}, onIncome() {}, onSpending() {}, mortgages: null, watchlists: null }));
 const panel = () => r.find(node => node.props?.className === 'panel cashflow-income-preview');
 const rows = () => r.all(node => node.type === 'tr', [panel()]).slice(1).map(text);
 // The 2026 redesign: the sixth source brought money in, so it is listed and the Received column adds up to the headline.
 assert.equal(rows().length, 6);
 assert.ok(!rows().some(row => row.includes('Source 7')), 'the seventh source waits behind Show more');
 const sixth = rows().find(row => row.includes('Source 6'));
 assert.ok(sixth.includes(usd(2000)) && sixth.includes('+' + usd(800)) && sixth.includes('Partly received'), sixth);
 assert.ok(rows()[0].includes('Expected') && !rows()[0].includes('Received'), 'a source with nothing yet is still expected');
 assert.deepEqual(r.all(node => node.type === 'th', [panel()]).map(text), ['Source', 'Status', 'Expected', 'Received', 'Progress']);
 const showMore = () => r.all(node => node.type?.displayName === 'Button' && text(node) === 'Show more');
 r.fire(showMore()[0], 'onClick');
 assert.equal(rows().length, 7);
 assert.equal(showMore().length, 0);
});

test('a metal is counted by its weight and other holdings in units (INV-051)', () => {
 const { holdingQuantity } = loadTS('lib/asset-movements.ts');
 const t = (key, values = {}) => key.replace(/\{(\w+)\}/g, (_, name) => String(values[name]));
 assert.equal(holdingQuantity(t, { kind: 'Precious metals', metal_unit: 'oz' }, 6, 'en'), '6 troy oz');
 assert.equal(holdingQuantity(t, { kind: 'Precious metals', metal_unit: 'g' }, 100, 'en'), '100 g');
 assert.equal(holdingQuantity(t, { kind: 'Stock' }, 4, 'en'), '4 units');
 assert.equal(holdingQuantity(t, { kind: 'Crypto' }, 1, 'en'), '1 unit');
});

test('holding rows and Recently deleted show amounts in the display currency, quotes with their decimals (XAPP-020)', async () => {
 const money = displayMoney({ currency: 'EUR', rates: { EUR: 0.9 } });
 // A converted quote reads to the cent (or four significant digits below one), never a calculation tail.
 assert.equal(money.show(711.28, 'USD', true), formatMoney(640.15, 'EUR', 'en', true));
 assert.doesNotMatch(money.show(711.28, 'USD', true), /\.\d{3,}/);
 assert.equal(money.show(0.00012345, 'USD', true), formatMoney(0.0001111, 'EUR', 'en', true));
 // A quote already in the display currency keeps its own decimals.
 assert.equal(displayMoney({ currency: 'USD', rates: { EUR: 0.9 } }).show(0.00012345, 'USD', true), formatMoney(0.00012345, 'USD', 'en', true));
 assert.equal(money.show(2845, 'USD'), formatMoney(2845 * 0.9, 'EUR', 'en'));
 // A unit price in a holdings list reads to the cent even in its own currency: $46,678.59, never a feed's $46,678.585.
 const dollars = displayMoney({ currency: 'USD', rates: { EUR: 0.9 } });
 assert.equal(dollars.showQuote(46678.585, 'USD'), '$46,678.59');
 assert.equal(dollars.showQuote(0.00012345, 'USD'), '$0.0001234');
 assert.equal(money.showQuote(100, 'USD'), formatMoney(90, 'EUR', 'en'));
 assert.equal(displayMoney({ currency: 'GBP', rates: { EUR: 0.9 } }).showQuote(100, 'USD'), '—');
 const fs = await import('node:fs');
 for (const file of ['components/planning/accounts/holding-rows.tsx', 'components/deleted-items/deleted-row.tsx', 'components/deleted-items/restore-panel.tsx']) {
  const source = fs.readFileSync(file, 'utf8');
  assert.match(source, /useDisplayMoney\(\)/, file);
  assert.doesNotMatch(source, /formatMoney\(/, file + ' formats no amount in its own currency');
 }
});

// Screens mounted with the display currency EUR (1 USD = 0.9 EUR) and no GBP rate: every amount reads in euros, and a
// pound amount reads "—" with the "Exchange rate unavailable." note, never under its own label (MONEY-008).
const eur = value => formatMoney(value, 'EUR', 'en');
const inEuros = { '@/components/display-money': { useDisplayMoney: () => displayMoney({ currency: 'EUR', rates: { EUR: 0.9 } }) }, '@/components/language-provider': language('en') };
const market = { rates: { EUR: 0.9 }, fx: null, quotes: {}, errors: {}, stocksConfigured: false };
const entry = (id, kind, currency, amount, extra = {}) => ({ id, name: id, kind, currency, amount, quantity: 1, cost: 0, rate: 0, date: '2026-10-01', frequency: 'Once', notes: '', ...extra });
const missingRate = shown => { assert.ok(shown.includes('—'), shown); assert.ok(shown.includes('Exchange rate unavailable.'), shown); assert.doesNotMatch(shown, /£|GBP|\$/, shown); };
const mountScreen = (file, name, props, modules = {}) => { const r = createRenderer(), ui = stubs(); const Component = r.load(file, { ...ui.modules, ...inEuros, ...modules })[name]; r.mount(React.createElement(Component, props)); return text(r.tree); };
const foundation = (...names) => Object.fromEntries(names.map(name => ['@/components/presentation-foundation/' + name, hostModule()]));

// One transaction or schedule reads as it was entered, whatever the display currency (the user's rule, 10 October 2026).
const usdEn = value => formatMoney(value, 'USD', 'en'), gbpEn = value => formatMoney(value, 'GBP', 'en');
const asEntered = shown => { assert.doesNotMatch(shown, /€|Exchange rate unavailable/, shown); };

test('Recurring › Reminders lists each reminder as entered, in its own currency, with euros on display', () => {
 const reminders = [{ key: 'rent', record: entry('Rent', 'Rent expense', 'USD', 1000), amount: 1000, date: '2026-10-10', overdue: false }, { key: 'tv', record: entry('Licence', 'Other expense', 'GBP', 50), amount: 50, date: '2026-10-12', overdue: true }];
 const shown = mountScreen('components/reminder-panel.tsx', 'ReminderPanel', { data: {}, preferences: { data: { preferences: [] }, save: async () => {} } }, { '@/lib/daily-finance': { dueReminders: () => reminders }, ...foundation('panel-title') });
 assert.ok(shown.includes(usdEn(1000)) && shown.includes(gbpEn(50)), shown);
 asEntered(shown);
});

test('Transactions suggestions and duplicates show each transaction as entered, in its own currency', () => {
 const insights = { cadenceLabels: { monthly: 'Monthly' }, recurringPlanDraft: () => ({}), recurringSuggestions: () => [{ id: 's', record: entry('Gym', 'Other expense', 'USD', 50), cadence: 'monthly', next: '2026-11-01', changed: true, previous: 40 }], suspectedDuplicates: () => [[entry('Coffee', 'Other expense', 'GBP', 10), entry('Coffee', 'Other expense', 'GBP', 10)]] };
 const shown = mountScreen('components/transaction-insights.tsx', 'TransactionInsights', { owner: null, records: [], today: '2026-10-09', onReview() {} }, { '@/lib/recurring-insights': insights, '@/hooks/use-owner-resource': { useOwnerResource: () => ({}) }, '@/lib/planning': { emptyPlanning: {} }, ...foundation('resource-state') });
 assert.ok(shown.includes(usdEn(50)) && shown.includes('Last amount changed from ' + usdEn(40) + '.'), shown);
 asEntered(shown);
});

test('Transactions suggestions show the first five and keep the rest behind Show more', () => {
 const many = Array.from({ length: 8 }, (_, index) => ({ id: 's' + index, record: entry('Plan ' + index, 'Other expense', 'USD', 10 + index), cadence: 'monthly', next: '2026-11-01', changed: false, previous: 0 }));
 const insights = { cadenceLabels: { monthly: 'Monthly' }, recurringPlanDraft: () => ({}), recurringSuggestions: () => many, suspectedDuplicates: () => [] };
 const shown = mountScreen('components/transaction-insights.tsx', 'TransactionInsights', { owner: null, records: [], today: '2026-10-09', onReview() {} }, { '@/lib/recurring-insights': insights, '@/hooks/use-owner-resource': { useOwnerResource: () => ({}) }, '@/lib/planning': { emptyPlanning: {} }, ...foundation('resource-state', 'panel-title') });
 assert.ok(shown.includes('Plan 4') && !shown.includes('Plan 5'), shown);
 assert.ok(shown.includes('Show more'), shown);
});

test('monthly mortgage payments show each loan as entered, in its own currency', () => {
 const props = { records: [entry('Home', 'Mortgage', 'USD', 100000, { estimated_monthly_payment: 1000 }), entry('Flat', 'Mortgage', 'GBP', 80000, { estimated_monthly_payment: 700 })], currency: 'EUR', market, loading: false, error: '', onPay() {}, onEdit() {} };
 const shown = mountScreen('components/monthly-mortgage-payments.tsx', 'MonthlyMortgagePayments', props, foundation('category-icon', 'inline-error', 'panel-title', 'row-menu', 'loading-placeholder'));
 assert.ok(shown.includes(usdEn(1000)) && shown.includes(usdEn(100000)) && shown.includes(gbpEn(700)) && shown.includes(gbpEn(80000)), shown);
 asEntered(shown);
});

const AssetCard = Object.assign(({ record, worth, fact, note, details }) => React.createElement('article', { 'data-id': record.id }, worth, ' ', fact?.value, note, details), { displayName: 'AssetCard' });
const assetModules = { '@/components/presentation-foundation/asset-card': { AssetCard }, ...foundation('count', 'inline-error', 'loading-placeholder', 'partial-total', 'empty-state', 'animated-money', 'segmented', 'pagination'), 'next/link': hostModule(), 'lucide-react': hostModule(), '@/components/ui/dropdown-menu': hostModule() };

test('an investment account card shows its total and each holding in the display currency (MONEY-008)', () => {
 const account = (id, currency) => ({ id, kind: 'Stock', name: id, currency });
 const holdings = [entry('AAA', 'Stock', 'USD', 100, { quantity: 2, holding_account_id: 'usd' }), entry('BBB', 'Stock', 'GBP', 10, { holding_account_id: 'usd' }), entry('CCC', 'Stock', 'USD', 50, { holding_account_id: 'pounds' })];
 const card = (accounts, records) => mountScreen('components/asset-accounts.tsx', 'AssetAccounts', { currency: 'EUR', portfolioTotal: 1000, onEdit() {}, onTrack() {}, demo: false, accountCount: 0, children: null, accounts, records, market, loading: false, error: '', onRetry() {}, onAdd() {} }, assetModules);
 const shown = card([account('usd', 'USD')], holdings.slice(0, 1));
 assert.equal(shown.split(eur(180)).length - 1, 2, 'the total and the holding both in euros: ' + shown);
 assert.doesNotMatch(shown, /\$/);
 // A USD account's pound holding reads "—", and so does the account total that needs it.
 const partial = card([account('usd', 'USD')], holdings.slice(0, 2));
 assert.ok(partial.startsWith('Accounts') && partial.includes('— ') && partial.includes('BBB—') && partial.includes('The account total is unavailable.') && !/£|\$/.test(partial), partial);
 // A GBP account (no rate) never shows its total in pounds; its dollar holding still converts.
 const pounds = card([account('pounds', 'GBP')], holdings.slice(2));
 assert.ok(pounds.includes(eur(45)) && pounds.includes('—') && !pounds.includes('£'), pounds);
});

// An account's holdings are one line each: name over quantity, its value and a ⋯ menu; the sample workspace has no
// Tracker, and an empty account says how to start (14 December 2026). A coin opens its Tracker and has no Edit: it
// changes only through Buy, Sell or Swap; cash still edits (16 December 2026).
test('an investment account lists each holding on one line with its actions behind ⋯, and an empty account shows its panel', () => {
 const holdings = [entry('Bitcoin', 'Crypto', 'USD', 100, { quantity: 2 }), entry('Spare cash', 'Cash', 'USD', 50)];
 const list = demo => mountScreen('components/asset-account-holdings.tsx', 'AccountHoldingList', { holdings, worths: [eur(180), eur(45)], onEdit() {}, onTrack() {}, demo }, assetModules);
 const live = list(false);
 assert.ok(live.includes('Bitcoin') && live.includes(eur(180)) && live.includes('Open Tracker for Bitcoin'), live);
 assert.ok(!live.includes('Edit Bitcoin') && live.includes('Edit Spare cash'), 'a coin offers no Edit; cash does');
 const sample = list(true);
 assert.ok(!sample.includes('Open Tracker') && !sample.includes('Edit Bitcoin'), 'the sample workspace has no Tracker, and a coin still no Edit');
 assert.equal(mountScreen('components/asset-account-holdings.tsx', 'AccountHoldingsEmpty', {}, assetModules), 'Add a holding to start tracking this account.');
});

test('a holding card converts, its converted price per unit reads to the cent, and one without a rate reads as missing (MONEY-006, MONEY-008)', () => {
 const props = { accounts: [], accountsLoading: false, accountsError: '', onRetryAccounts() {}, onAddHolding() {}, currency: 'EUR', market, worth: { holdings: 0, cash: 0, receivable: 0, totalAssets: 0, totalDebt: 0, netWorth: 0, netLending: 0 }, forecast: {}, forecastReady: true, loading: false, demo: false, onAdd() {}, onEdit() {}, onTrack() {}, onDelete() {}, quoteLabel: () => 'Manual' };
 const dashboard = records => mountScreen('components/asset-dashboard.tsx', 'AssetDashboard', { ...props, records }, { ...assetModules, '@/components/asset-accounts': hostModule() });
 const shown = dashboard([entry('AAA', 'Stock', 'USD', 711.28, { quantity: 2 })]);
 assert.ok(shown.includes(eur(1280.304)) && shown.includes('€640.15'), shown);
 assert.doesNotMatch(shown, /€\d+\.\d{3,}/, 'no calculation tail');
 // A quote already in the display currency keeps the decimals the person typed.
 assert.ok(dashboard([entry('BBB', 'Stock', 'EUR', 0.12345678)]).includes('€0.12345678'));
 // Without a rate the worth, gain and price read "—"; only the labelled saved value keeps the record's own currency.
 missingRate(dashboard([entry('CCC', 'Stock', 'GBP', 10, { cost: 5 })]).replace(/Saved value.*/, ''));
});

test('Cash flow’s income headline shows neither its received nor its estimate total while a source has no rate (MONEY-008)', () => {
 const r = createRenderer(), ui = stubs();
 const { CashflowPreview } = r.load('components/cashflow-preview.tsx', { ...ui.modules, ...inEuros, ...foundation('done-tick', 'progress-line', 'category-icon', 'inline-error', 'loading-placeholder', 'panel-title') });
 const source = (id, currency, approx) => ({ id, name: id, kind: 'Other income', currency, mode: 'variable', approx_monthly: approx, archived: false });
 const mount = sources => { r.mount(React.createElement(CashflowPreview, { entries: [], sources, month: '2026-10', currency: 'EUR', loading: false, error: '', onRetry() {}, onIncome() {}, mortgages: null, watchlists: null, budget: null })); return text(r.find(node => node.type === 'PanelTitle').props.title); };
 assert.ok(mount([source('Pay', 'USD', 1000)]).endsWith(eur(0) + ' / ' + eur(900)));
 assert.ok(mount([source('Pay', 'USD', 1000), source('Rent', 'GBP', 500)]).endsWith('— / —'), 'a pound estimate without a rate leaves both totals missing');
 assert.ok(text(r.tree).includes('Exchange rate unavailable.'));
});

test('an account’s balance and what goals hold of it are display-currency figures, — with the note without a rate (MONEY-008)', () => {
 const foundationStubs = foundation('category-icon', 'count', 'sortable', 'rolling-text', 'animated-money');
 const account = currency => entry('Wallet', 'Cash', currency, 1000, { date: '2026-01-01' });
 const r = createRenderer(), ui = stubs();
 const { BalanceAccountCard } = r.load('components/planning/accounts/account-cards.tsx', { ...ui.modules, ...inEuros, ...foundationStubs, 'lucide-react': hostModule(), '@/components/ui/dropdown-menu': hostModule(), './account-menu': { AccountMenu: ({ children }) => children }, './holding-rows': hostModule(), './accounts-lazy': hostModule(), ...foundation('resource-state') });
 const story = { context: { data: { records: [], activity: [] }, currency: 'EUR', today: '2026-11-14', rates: { USD: 1, EUR: 0.9 } }, loading: false, error: null, retry() {}, onViewAll() {} };
 const card = currency => { r.mount(React.createElement(BalanceAccountCard, { account: account(currency), goals: [{ id: 'g', name: 'Trip', account_id: 'Wallet', allocated: 250, target: 500, archived: false }], story, onEdit() {}, onDelete() {}, onMove() {}, onOperation() {} })); return r.all(node => node.type === 'RollingText').map(node => node.props.text).join(' ') + ' ' + text(r.tree); };
 assert.ok(card('USD').startsWith([900, 225, 675].map(eur).join(' ')), card('USD'));
 missingRate(card('GBP'));
});

test('Recently deleted names an unnamed transaction as Transactions does, and shows no empty state over an error', async () => {
 const fs = await import('node:fs');
 const source = fs.readFileSync('components/recently-deleted.tsx', 'utf8');
 assert.match(source, /!visible\.length\?<BinEmpty failed=\{!!loadError\}/, 'InlineError and the empty state never render together');
 assert.match(source, /if\(failed\)return null;/);
 const r = createRenderer(), ui = stubs();
 const { RecentlyDeleted } = r.load('components/recently-deleted.tsx', { ...ui.modules, ...inEuros, ...foundation('confirm-dialog', 'empty-state', 'inline-error', 'page-header', 'segmented', 'screen-skeletons', 'pagination', 'row-menu', 'category-icon', 'delete-button', 'info-hint', 'progress-line'), 'lucide-react': hostModule(), '@/lib/api-client': { requestJson: async () => ({}) }, '@/lib/feedback': { showDeleted() {}, showNotice() {} } });
 const unnamed = { id: 'd1', source: 'finance_records', deleted_at: '2026-10-20T10:00:00Z', data: { ...entry('Living expense', 'Living expense', 'USD', 12), notes: 'Coffee beans' } };
 r.mount(React.createElement(RecentlyDeleted, { demo: true, demoItems: [unnamed], onRestore() {}, onDelete() {}, onSaved() {} }));
 const shown = text(r.find(node => node.props?.className === 'recovery-info'));
 assert.ok(shown.startsWith('Coffee beans'), shown);
});

test('a schedule’s details show each payment as entered, and its totals and chart in the display currency picked in the top bar', () => {
 const pay = entry('Pay', 'Salary', 'USD', 1000, { date: '2026-08-15', frequency: 'Monthly' });
 const data = currency => ({ records: [{ ...pay, currency }, entry('a', 'Salary', currency, 800, { date: '2026-08-15' })], occurrences: [{ id: 'o', record_id: 'Pay', due_on: '2026-08-15', status: 'paid', transaction_id: 'a' }], debtPayments: [] });
 const item = currency => ({ key: 'Pay:2026-10-15', record: { ...pay, currency }, date: '2026-10-15', status: 'due', direction: 'income', amount: 1000 });
 const h = React.createElement, pass = name => Object.assign(({ children, data: points }) => h('div', { 'data-part': name, 'data-points': points && JSON.stringify(points) }, children), { displayName: name });
 const recharts = { ...Object.fromEntries(['ResponsiveContainer', 'BarChart', 'CartesianGrid', 'XAxis', 'YAxis', 'Tooltip'].map(name => [name, pass(name)])), Bar: () => h('span', { 'data-bar': true }) };
 const r = createRenderer();
 const { RecurringDetails } = r.load('components/planning/recurring-details.tsx', { ...stubs().modules, ...inEuros, recharts, '@/components/presentation-foundation/rolling-text': { RollingText: ({ text: value }) => value } });
 const usd = value => formatMoney(value, 'USD', 'en');
 r.mount(React.createElement(RecurringDetails, { item: item('USD'), data: data('USD'), today: '2026-10-20', onClose() {} }));
 const shown = text(r.tree), eur = value => formatMoney(value, 'EUR', 'en');
 // The schedule and the payment as entered; what adds payments up (received, scheduled, the average) in euros.
 assert.ok(shown.includes('Salary · ' + usd(1000)) && shown.includes('Received' + usd(800) + 'of ' + usd(1000)), shown);
 assert.ok(shown.includes('Received in this period' + eur(720)) && shown.includes('Average a month' + eur(720)), shown);
 assert.ok(!shown.includes('Received in this period' + usd(800)) && !shown.includes('Exchange rate unavailable.'), shown);
 const points = JSON.parse(r.find(node => node.props?.['data-part'] === 'BarChart').props['data-points']);
 assert.deepEqual(points.find(point => point.month === '2026-08'), { month: '2026-08', scheduled: 900, recorded: 720 });
 // A schedule in a currency no rate converts: its totals read — with the note, never pounds under a euro label; the
 // payments still read as entered and the chart keeps the schedule's own currency.
 r.mount(React.createElement(RecurringDetails, { item: item('GBP'), data: data('GBP'), today: '2026-10-20', onClose() {} }));
 const missing = text(r.tree);
 assert.ok(missing.includes('Received in this period—') && missing.includes('Exchange rate unavailable.'), missing);
 assert.ok(missing.includes(formatMoney(800, 'GBP', 'en')));
 assert.deepEqual(JSON.parse(r.find(node => node.props?.['data-part'] === 'BarChart').props['data-points']).find(point => point.month === '2026-08'), { month: '2026-08', scheduled: 1000, recorded: 800 });
 assert.ok(r.all(node => node.props?.['data-bar']).length > 0);
});

test('tapping any card in Other assets opens the Tracker on Money invested; details always show, the sample workspace and accounts keep their tap', () => {
 const invested = [];
 const cards = [];
 const Spy = Object.assign(props => { cards.push(props); return React.createElement('article', { 'data-id': props.record.id }, props.children); }, { displayName: 'AssetCard' });
 const props = { accounts: [], accountsLoading: false, accountsError: '', onRetryAccounts() {}, onAddHolding() {}, currency: 'USD', market, worth: { holdings: 0, cash: 0, receivable: 0, totalAssets: 0, totalDebt: 0, netWorth: 0, netLending: 0 }, loading: false, onAdd() {}, onEdit() {}, onTrack() {}, onDelete() {}, quoteLabel: () => '', onInvest: record => invested.push(record.id) };
 const records = [entry('Club', 'Business', 'USD', 33000), entry('Flat', 'Property', 'USD', 60000), entry('Car', 'Vehicle', 'USD', 9000), entry('Term', 'Deposit', 'USD', 1000)];
 const mount = demo => { cards.length = 0; const r = createRenderer(), ui = stubs(); const { AssetDashboard } = r.load('components/asset-dashboard.tsx', { ...ui.modules, ...inEuros, ...assetModules, '@/components/presentation-foundation/asset-card': { AssetCard: Spy }, '@/components/asset-accounts': hostModule() }); r.mount(React.createElement(AssetDashboard, { ...props, records, demo })); return r; };
 const r = mount(false);
 const other = id => cards.find(card => card.record.id === id);
 assert.deepEqual(['Flat', 'Club', 'Car'].map(id => other(id).openLabel), ['Open Tracker for Flat', 'Open Tracker for Club', 'Open Tracker for Car']);
 assert.ok(cards.every(card => !('detailsOpen' in card) && card.details), 'every card shows its details, with no switch to hide them');
 ['Flat', 'Club', 'Car'].forEach(id => other(id).onOpen());
 assert.deepEqual(invested, ['Flat', 'Club', 'Car']);
 assert.equal(other('Term').onOpen, undefined, 'a deposit stays in Accounts and keeps opening its details');
 assert.ok(!text(r.tree).includes('Add investment'), 'the button is gone');
 r.find(node => node.props?.['aria-label'] === 'Compact view').props.onClick();
 r.update();
 assert.ok(cards.every(card => !('detailsOpen' in card) && card.details), 'compact view shows the details too');
 mount(true);
 assert.equal(other('Flat').onOpen, undefined, 'the sample workspace has no Tracker');
});

test('a part-owned asset card gives the whole value under the owned figure, and a counted one keeps its count line', () => {
 const notes = new Map();
 const Spy = Object.assign(props => React.createElement('article', { 'data-id': props.record.id }, props.note), { displayName: 'AssetCard' });
 const props = { accounts: [], accountsLoading: false, accountsError: '', onRetryAccounts() {}, onAddHolding() {}, currency: 'USD', market, worth: { holdings: 0, cash: 0, receivable: 0, totalAssets: 0, totalDebt: 0, netWorth: 0, netLending: 0 }, loading: false, onAdd() {}, onEdit() {}, onTrack() {}, onDelete() {}, quoteLabel: () => '', onInvest() {} };
 const records = [entry('Club', 'Business', 'USD', 60000, { ownership_percentage: 60 }), entry('Herd', 'Business', 'USD', 85, { quantity: 1300, unit_label: 'sheep', ownership_percentage: 50 }), entry('Lot', 'Property', 'USD', 500, { quantity: 4, unit_label: 'hectares' }), entry('Car', 'Vehicle', 'USD', 9000)];
 const r = createRenderer(), ui = stubs();
 const { AssetDashboard } = r.load('components/asset-dashboard.tsx', { ...ui.modules, '@/components/display-money': { useDisplayMoney: () => displayMoney({ currency: 'USD', rates: { USD: 1 } }) }, '@/components/language-provider': language('en'), ...assetModules, '@/components/presentation-foundation/asset-card': { AssetCard: Spy }, '@/components/asset-accounts': hostModule() });
 r.mount(React.createElement(AssetDashboard, { ...props, records, demo: false }));
 for (const card of r.all(node => node.type === 'article')) notes.set(card.props['data-id'], text(r.all(node => node.props?.className === 'asset-owned-note', card)));
 const money = amount => formatMoney(amount, 'USD', 'en');
 // The card's figure is the owned $36,000; the note gives the missing number, the whole $60,000, and never repeats the share.
 assert.equal(notes.get('Club'), `You own 60% of ${money(60000)}`);
 assert.ok(!notes.get('Club').includes(money(36000)) && !notes.get('Club').includes('your share'));
 assert.equal(notes.get('Herd'), `1,300 sheep × ${money(85)} · You own 50% of ${money(110500)}`);
 assert.equal(notes.get('Lot'), `4 hectares × ${money(500)}`);
 assert.equal(notes.get('Car'), '', 'owned in full and not counted: no note');
});
