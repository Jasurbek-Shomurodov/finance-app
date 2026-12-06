import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import React from 'react';
import { loadTS } from './helpers/load-ts.mjs';
import { byLabel, byType, createRenderer, hostModule, stubs, text } from './helpers/component-tree.mjs';

const { formatMoney, formatDate } = loadTS('lib/format.ts');
const { demoHousehold } = loadTS('lib/household.ts');
const directory = loadTS('lib/account-directory.ts');
const usd = (value, currency = 'USD') => formatMoney(value, currency, 'en-US');
// The page reads the address for the bar's Add → Transfer (#transfer).
const address = { hash: '', pathname: '/accounts', search: '' }, replaced = [];
globalThis.window = { location: address, history: { replaceState: (...args) => { replaced.push(args[2]); address.hash = ''; } }, addEventListener() {}, removeEventListener() {} };

const r = createRenderer();
const pnlReads = [];
const pnlHolding = (id, invested, total) => ({ id, value: invested + total, invested, realized: 0, unrealized: total, income: 0, costs: 0, linked: 0, currencyEffect: 0, total, returnPercent: total / invested * 100 });
const earned = { holdings: [pnlHolding('aapl', 1500, 500), pnlHolding('btc', 31000, -1000)], missing: 0 };
const ui = stubs();
const errors = [], reorders = [], resources = [];
const booked = { data: { records: [] }, loading: false, error: '' };
let search = '';
const { AccountsPage } = r.load('components/planning/accounts-page.tsx', {
 ...ui.modules,
 '@/components/ui/dialog': { ...ui.modules['@/components/ui/dialog'], DialogTrigger: 'DialogTrigger' },
 '@/components/ui/dropdown-menu': hostModule(), '@/components/ui/input': hostModule(), 'lucide-react': hostModule(),
 'next/link': { __esModule: true, default: 'a' },
 // Recent activity rows open their Sankey in Cash flow.
 'next/navigation': { useRouter: () => ({ push() {} }) },
 ...Object.fromEntries(['page-header', 'segmented', 'empty-state', 'panel-title', 'stat-tile', 'animated-money', 'business-filter', 'business-mark', 'owner-filter', 'person-avatar', 'category-icon', 'count', 'sortable', 'pagination', 'rolling-text', 'info-hint']
  .map(name => ['@/components/presentation-foundation/' + name, hostModule()])),
 './accounts/accounts-lazy': hostModule(), './accounts-lazy': hostModule(),
 '@/hooks/use-location-search': { useLocationSearch: () => search, queryList: (query, key) => new URLSearchParams(query).getAll(key) },
 '@/hooks/use-display-order': { useDisplayOrder: (key, items) => ({ items, reorder: (...move) => reorders.push(move), disabled: false, error: '' }) },
 '@/lib/feedback': { showError: message => errors.push(message) },
 // A signed-in Recent activity reads what was booked to the accounts on its own.
 // What each holding earned since tracking began, as the Investments screen reads it.
 '@/hooks/use-investment-pnl': { useInvestmentPnl: options => { pnlReads.push(options); return { pnl: earned }; } },
 '@/hooks/use-owner-resource': { useOwnerResource: (url, owner, enabled, revision, empty) => { resources.push({ url, owner, enabled, revision }); return { data: enabled ? booked.data : empty, initialLoading: enabled && booked.loading, error: enabled ? booked.error : '', retry() {} }; } },
 // Shown in a USD display currency at 1 USD = 0.9 EUR.
 '@/components/display-money': { useDisplayMoney: () => {
  const convert = (amount, from) => from === 'EUR' ? amount / 0.9 : amount, sum = list => list.reduce((total, row) => total + convert(row.amount, row.currency), 0);
  return { currency: 'USD', convert, sum, show: (amount, from) => usd(convert(amount, from)), showQuote: (amount, from) => usd(convert(amount, from)), showSum: list => usd(sum(list)), entered: (amount, from) => usd(amount, from) };
 } },
});

const wallet = { id: 'wallet', name: 'Wallet', kind: 'Cash', currency: 'USD', amount: 1000, rate: 0, date: '2026-01-01', shared: true };
const euro = { id: 'euro', name: 'Euro cash', kind: 'Cash', currency: 'EUR', amount: 500, rate: 0, date: '2026-01-01', business_id: 'b1', shared: false, member_id: demoHousehold.people[1].id };
const deposit = { id: 'dep', name: 'Savings deposit', kind: 'Deposit', currency: 'USD', amount: 2000, rate: 4.5, date: '2027-03-01', estimated_monthly_income: 7.5, shared: true };
const apple = { id: 'aapl', name: 'AAPL', kind: 'Stock', currency: 'USD', amount: 200, quantity: 10, holding_account_id: 'broker' };
const loose = { id: 'btc', name: 'Bitcoin', kind: 'Crypto', currency: 'USD', amount: 60000, quantity: 0.5 };
const van = { id: 'van', name: 'Delivery van', kind: 'Property', currency: 'USD', amount: 30000, quantity: 1, business_id: 'b1' };
const broker = { id: 'broker', name: 'Broker', kind: 'Stock', currency: 'USD' };
const lunch = { id: 'lunch', name: 'Lunch', kind: 'Living expense', currency: 'USD', amount: 25, date: '2026-10-02', account_id: 'wallet', frequency: 'Once' };
const data = {
 records: [wallet, euro, deposit, apple, loose, van, lunch], holdingAccounts: [broker], categories: [], occurrences: [],
 goals: [{ id: 'g1', account_id: 'wallet', allocated: 300, archived: false }, { id: 'g2', account_id: 'wallet', allocated: 999, archived: true }],
 activity: [{ id: 'op1', action: 'reconcile', account_id: 'wallet', target_id: null, amount: 40, fee: 0, occurred_on: '2026-10-01', notes: 'Counted', before_balance: 960, after_balance: 1000 }],
 movements: [{ id: 'm1', kind: 'buy', source_id: 'wallet', target_id: 'aapl', sent: 2000, received: 10, source_value: 2000, target_value: 2000, occurred_on: '2026-09-30', notes: '' }],
};

function open(props = {}) {
 const calls = { added: [], edited: [], deleted: [], assigned: [], saved: [], closing: [] };
 const closing = Object.fromEntries(['onClose', 'onReopen', 'onCloseAccount', 'onReopenAccount', 'onDeleteAccount'].map(name => [name, item => calls.closing.push([name, item.id])]));
 r.mount(React.createElement(AccountsPage, {
  owner: 'me', onSaved() {}, data, save: async (action, payload) => { calls.saved.push([action, payload]); },
  onAdd: (...args) => calls.added.push(args), onEdit: record => calls.edited.push(record.id), onTrack() {}, onDelete: record => calls.deleted.push(record.id),
  demo: true, preferences: {}, market: null, currencies: ['USD', 'EUR'], currency: 'USD', saveAccount: async () => {},
  assignHolding: async (record, account) => { calls.assigned.push([record.id, account]); if (account === 'fail') throw Error('Could not move it.'); },
  businesses: [{ id: 'b1', name: 'Bakery' }], onAccountBusiness: async () => 0, household: null, onAccountOwner: async () => 0, closing, ...props,
 }));
 return calls;
}
const html = () => r.html();
const button = label => r.find(node => node.type === ui.Button && text(node).includes(label));
const item = label => r.find(node => node.type === 'DropdownMenuItem' && text(node) === label);
const labelled = label => r.find(node => node.type === ui.Button && node.props['aria-label'] === label);
const total = () => r.find(node => node.type === 'AnimatedMoney', [r.find(node => node.props?.className === 'accounts-hero-figure')]).props.value;
const rowNames = () => r.all(node => node.type === 'span' && node.props.className === 'account-list-title').map(text);
const component = name => node => node.type?.name === name;
const showActivity = () => r.fire(r.find(byType('PageHeader')).props.tabs, 'onChange', 'activity');
const select = name => { r.fire(r.find(node => node.type === 'button' && node.props.className === 'account-list-row' && text(node).startsWith(name)), 'onClick'); };

test('the directory lists balances and investment accounts by group, with one total per currency', () => {
 const items = directory.directoryItems(data, null);
 assert.deepEqual(items.map(item => [item.key, item.group, item.total, item.count]), [['record:wallet', 'cash', 1000, null], ['record:euro', 'cash', 500, null], ['record:dep', 'deposits', 2000, null], ['investment:broker', 'investments', 2000, 1]]);
 assert.deepEqual(directory.currencyTotals(items), [{ currency: 'USD', total: 5000 }, { currency: 'EUR', total: 500 }]);
 assert.deepEqual(directory.currencyTotals([...items, { ...items[3], account: { ...broker, currency: 'EUR' }, total: null }]).map(item => item.total), [5000, null], 'a currency with an unpriced account has no total');
 assert.equal(directory.allocatedToGoals(data.goals, 'wallet'), 300, 'archived goals hold nothing');
 assert.deepEqual([directory.directoryBusiness(items[1]), directory.directoryBusiness(items[3])], ['b1', null]);
 assert.deepEqual(directory.unassignedHoldings(data.records).map(record => record.id), ['btc']);
});

test('Accounts shows one total in the display currency, the grouped directory and the selected cash account', () => {
 const calls = open();
 // One total in the display currency, never a figure per currency (XAPP-019): wallet 1,000 + €500 / 0.9 + deposit 2,000 + broker 10 × 200.
 assert.equal(r.all(node => node.props?.className === 'accounts-hero-figure').length, 1);
 assert.ok(text(r.find(node => node.props?.className === 'accounts-hero-figure')).startsWith('Total across 4 accounts'));
 assert.equal(Math.round(total()), 5556);
 // The mix under it: cash, deposits and the brokerage in the display currency, then the cash no goal holds (1,000 − 300 + €500 / 0.9).
 const mix = r.find(node => node.type === 'section' && node.props.className === 'panel accounts-mix');
 assert.deepEqual(r.all(node => node.type === 'li', [mix]).map(text), ['Cash' + usd(1000 + 500 / 0.9), 'Deposits' + usd(2000), 'Stock' + usd(2000), 'Available to spend' + usd(700 + 500 / 0.9)]);
 // A group's total rolls: read it from its RollingText.
 const groups = r.all(node => node.type === 'details').map(node => text(node.children[0]) + r.all(child => child.type === 'RollingText', node.children[0]).map(child => child.props.text).join(''));
 assert.equal(groups.length, 3);
 assert.ok(groups[0].startsWith('Cash') && groups[0].includes(usd(1000 + 500 / 0.9)) && !groups[0].includes('€'), groups[0]);
 // A business is named beside its account, apart from the name for a screen reader (never "Euro cashB").
 const euroRow = r.find(node => node.type === 'button' && node.props.className === 'account-list-row' && text(node).startsWith('Euro cash'));
 assert.ok(text(euroRow).startsWith('Euro cash, Bakery, '), text(euroRow));
 // A row's second line carries facts, never the account type: what goals hold, an own-currency balance, a deposit's rate and maturity.
 const rows = r.all(node => node.type === 'button' && node.props.className === 'account-list-row').map(text);
 assert.ok(rows[0].includes(usd(300) + ' in goals') && !rows[0].includes('Cash account'), rows[0]);
 assert.ok(rows[1].includes(usd(500, 'EUR')), rows[1]);
 assert.ok(rows[2].includes('4.5% annual interest · Matures ' + formatDate('2027-03-01', 'en-US')), rows[2]);
 assert.ok(rows[3].includes('1 holdings'), rows[3]);
 assert.equal(r.all(node => node.props?.['aria-label'] === 'Search accounts').length, 0, 'no search with six accounts or fewer');
 // The first account is selected: its goals' share and what is left.
 const card = r.find(node => node.type === 'article');
 assert.ok(text(card).includes('Wallet') && text(card).includes('Allocated to goals') && text(card).includes('Available'));
 // The balance, its goals' share and what is left are display-currency figures through `show` (MONEY-008).
 assert.deepEqual(r.all(node => node.type === 'RollingText', [card]).map(node => node.props.text), [usd(1000), usd(300), usd(700)]);
 // What the row cannot show: six months of balance ending today, this month's money in and out, and the newest activity.
 const chart = r.find(byType('AccountBalanceChart'), [card]).props;
 assert.equal(chart.points.length, 6);assert.equal(chart.points.at(-1).balance, 1000);assert.equal(chart.currency, 'USD');
 assert.ok(text(card).includes('In this month') && text(card).includes('Out this month'));
 const latest = r.all(node => node.type === 'li' && node.props.className === 'account-activity-row', [card]);
 assert.ok(latest.length >= 1 && latest.length <= 3);
 assert.ok(latest.some(row => text(row).includes('Lunch') && text(row).includes(usd(-25))), 'a transaction booked to the account, as it was entered');
 r.fire(r.find(node => node.type === 'button' && text(node) === 'View all', [card]), 'onClick');
 assert.ok(r.find(node => node.type === 'section' && node.props.className === 'panel account-activity'), 'View all opens Recent activity');
 r.fire(r.find(byType('PageHeader')).props.tabs, 'onChange', 'accounts');
 r.fire(button('Adjust balance'), 'onClick');
 assert.deepEqual(r.find(byType('AccountOperation')).props.operation, { action: 'reconcile', account_id: 'wallet', amount: 1000 });
 r.fire(button('Reconcile statement'), 'onClick');
 assert.equal(r.find(byType('StatementReconciliation')).props.account.id, 'wallet');
 r.fire(labelled('Edit Wallet'), 'onClick');
 assert.deepEqual(calls.edited, ['wallet']);
 // Delete always opens its confirmation, which says what still uses the account and offers Close; Close opens its own dialog.
 r.fire(item('Delete'), 'onSelect');
 assert.deepEqual(calls.deleted, ['wallet']);assert.equal(errors.length, 0);
 r.fire(item('Close Wallet'), 'onSelect');
 assert.deepEqual(calls.closing, [['onClose', 'wallet']]);
 assert.equal(r.all(node => node.type === 'section' && node.props.className?.includes('closed-fold')).length, 0, 'no Closed fold while nothing is closed');
 // Dragging an account reorders it within its group.
 r.fire(r.find(node => node.type === 'SortableList' && node.props.id === 'accounts-cash'), 'onMove', 'euro', 'wallet');
 assert.deepEqual(reorders.at(-1), ['euro', 'wallet', ['wallet', 'euro']]);
});

test('Total follows the search and the filters, as the groups below it do', () => {
 search = 'business=b1';
 open();
 const narrowed = total();
 search = '';
 assert.equal(Math.round(narrowed), Math.round(500 / 0.9), 'the Bakery’s one account, not the whole workspace');
});

test('a read that failed leaves no invitation to add a first account', () => {
 const empty = { ...data, records: [], holdingAccounts: [] };
 open({ data: empty });
 assert.equal(r.all(byType('EmptyState')).length, 1);
 open({ data: empty, loadFailed: true });
 assert.equal(r.all(byType('EmptyState')).length, 0);
});

test('an investment account’s balance is a display-currency figure, like the directory beside it', () => {
 open({ data: { ...data, holdingAccounts: [{ ...broker, currency: 'EUR' }] }, market: { rates: { USD: 1, EUR: 0.9 }, quotes: {}, errors: {} } });
 select('Broker');
 const figure = r.find(node => node.type === 'article').children ? r.find(node => node.type === 'AnimatedMoney' && node.props.currency === 'USD' && node.props.value === 2000) : null;
 assert.ok(figure, '€1,800 of holdings reads $2,000, never € beside the directory’s $');
 open({ data: { ...data, holdingAccounts: [{ ...broker, currency: 'EUR' }] }, market: null });
 select('Broker');
 const card = text(r.find(node => node.type === 'article'));
 assert.ok(card.includes('Exchange rates are missing.'), 'no rate, no figure');
});

test('the closed dialogs are not in the page’s first code (PERF-018)', () => {
 const source = fs.readFileSync('components/planning/accounts-page.tsx', 'utf8');
 assert.doesNotMatch(source, /^import \{[^}]*\} from '\.\/(statement-reconciliation|corporate-event-dialog|holding-account-dialog)'|^import \{ (AssetMovementDialog|AccountOperation)\b/m);
 for (const file of ['account-businesses-dialog', 'account-owners-dialog', 'account-operation', 'asset-movement-dialog', 'corporate-event-dialog', 'holding-account-dialog', 'statement-reconciliation'])
  assert.match(fs.readFileSync('components/planning/accounts/accounts-lazy.tsx', 'utf8'), new RegExp(`import\\('[^']*${file}'\\)`));
});

test('the owner and business lists read a holding as the page does: at its quote, in the display currency', () => {
 const money = (amount, from) => usd(amount * (from === 'EUR' ? 2 : 1));
 const modules = { ...ui.modules, '@/components/presentation-foundation/category-icon': hostModule(), '@/components/display-money': { useDisplayMoney: () => ({ show: money }) }, '@/lib/feedback': { showError() {}, showNotice() {} } };
 const market = { rates: { USD: 1, EUR: 1 }, quotes: { 'Stock:AAPL': { usd: 300 } }, errors: {} };
 const held = { id: 'aapl', name: 'AAPL', kind: 'Stock', currency: 'USD', amount: 200, quantity: 10 };
 const { AccountOwnersDialog } = r.load('components/account-owners-dialog.tsx', modules);
 r.mount(React.createElement(AccountOwnersDialog, { records: [held], accounts: [{ ...broker, currency: 'EUR' }], market, household: demoHousehold, owners: [], onChange: async () => 0, onClose() {} }));
 assert.ok(html().includes(usd(3000)), 'the live $300, not the saved $200');
 const { AccountBusinessesDialog } = r.load('components/account-businesses-dialog.tsx', modules);
 const van = { id: 'cash', name: 'Till', kind: 'Cash', currency: 'EUR', amount: 50 };
 r.mount(React.createElement(AccountBusinessesDialog, { records: [van], market, businesses: [], onChange: async () => 0, onClose() {} }));
 assert.ok(html().includes(usd(100)), 'in the display currency');
});

test('reconciling a statement waits for a signed-in owner', () => {
 open({ owner: null });
 const reconcile = button('Reconcile statement');
 assert.equal(reconcile.props['aria-disabled'], true);assert.equal(reconcile.props.title, 'Available after you sign in.');
 r.fire(reconcile, 'onClick');
 assert.equal(r.all(byType('StatementReconciliation')).length, 0);
});

test('a deposit tops up, withdraws, records interest and shows its details', () => {
 open();
 select('Savings deposit');
 assert.ok(text(r.find(node => node.type === 'article')).includes('Annual interest4.5%'));
 r.fire(button('Top-up'), 'onClick');
 assert.deepEqual(r.find(byType('AssetMovementDialog')).props.initial, { kind: 'transfer', target_id: 'dep' });
 r.fire(button('Withdraw'), 'onClick');
 assert.deepEqual(r.find(byType('AssetMovementDialog')).props.initial, { kind: 'transfer', source_id: 'dep' });
 r.fire(item('Record capitalized interest'), 'onSelect');
 assert.deepEqual(r.find(byType('AssetMovementDialog')).props.initial, { kind: 'interest', source_id: 'dep' });
 const details = html();
 assert.ok(details.includes(usd(7.5)) && details.includes(formatDate('2027-03-01', 'en-US')));
 r.fire(r.find(byType('AssetMovementDialog')), 'onClose');
 assert.equal(r.all(byType('AssetMovementDialog')).length, 0);
});

test('an investment account lists its holdings, which move, sell and change account from their rows', async () => {
 const calls = open();
 select('Broker');
 const card = text(r.find(node => node.type === 'article'));
 assert.ok(card.includes('1 holdings · USD') && card.includes('Stock account'));
 // What its holdings earned, in the display currency, beside the value; the sample workspace reads its own history.
 assert.ok(card.includes('Profit & loss+$500 · +33.3%'), card);
 assert.equal(r.find(node => node.type === 'p' && node.props.className === 'account-card-pnl').children.at(-1).props.className, 'positive');
 assert.deepEqual(pnlReads.map(({ currency, demo }) => [currency, demo]).at(-1), ['USD', true]);
 assert.equal(r.all(byType('AccountBalanceChart')).length, 0, 'no stored value history: no line for an investment account');
 r.fire(button('Add holding'), 'onClick');
 r.fire(item('Add cash balance'), 'onSelect');
 assert.deepEqual(calls.added, [['Stock', 'broker'], ['Cash', 'broker']]);
 // Its menu closes it with its holdings; one that still names a holding is not deleted, and says why at once.
 r.fire(item('Close Broker'), 'onSelect');
 const before = errors.length;
 r.fire(item('Delete'), 'onSelect');
 assert.deepEqual(calls.closing, [['onCloseAccount', 'broker']]);
 assert.equal(errors.at(-1), 'This account still has holdings. Move or delete them first, or close the account instead.');assert.equal(errors.length, before + 1);
 r.fire(labelled('Edit Broker'), 'onClick');
 assert.equal(r.find(byType('HoldingAccountDialog')).props.existing, true);
 r.fire(r.all(node => node.type === 'DropdownMenuItem' && text(node) === 'Sell / convert')[0], 'onSelect');
 assert.deepEqual(r.find(byType('AssetMovementDialog')).props.initial, { kind: 'sell', source_id: 'aapl' });
 r.fire(r.all(node => node.type === 'DropdownMenuItem' && text(node) === 'Investment events')[0], 'onSelect');
 assert.equal(r.find(byType('CorporateEventDialog')).props.record.id, 'aapl');
 // The holding without an account sits in its own panel; moving it into one goes through assignHolding.
 const unassigned = r.find(node => node.type === 'section' && node.props.className === 'panel account-unassigned');
 assert.ok(text(unassigned).includes('Profit & loss: \u2212$1,000 · \u22123.2%'), 'each holding row shows its own result');
 const choose = r.all(node => node.type === ui.NativeSelect, [unassigned])[0];
 await choose.props.onChange({ target: { value: 'fail' } });r.update();
 assert.deepEqual(calls.assigned, [['btc', 'fail']]);
 assert.ok(html().includes('Could not move it.'));
});

test('Add account hands back cash and deposits, and opens the investment account form for the rest', () => {
 const calls = open();
 r.fire(button('Add account'), 'onClick');
 const dialog = r.find(component('AddAccountDialog'));
 assert.equal(dialog.props.open, true);
 const choose = title => r.fire(r.find(node => node.type === 'button' && text(node).startsWith(title)), 'onClick');
 choose('Interest-bearing deposit');
 assert.deepEqual(calls.added, [['Deposit']]);
 assert.equal(r.find(component('AddAccountDialog')).props.open, false);
 choose('Cash investment account');
 assert.deepEqual({ ...r.find(byType('HoldingAccountDialog')).props.account, id: undefined }, { id: undefined, kind: 'Cash', name: '', currency: 'USD' });
 assert.equal(r.find(byType('HoldingAccountDialog')).props.existing, false);
});

test('a business filter from the link narrows the accounts and lists the business’s other assets', () => {
 search = '?business=b1';
 open();
 search = '';
 assert.deepEqual(rowNames(), ['Euro cash']);
 assert.ok(text(r.find(node => node.type === 'section' && node.props.className === 'panel account-business-holdings')).includes('Delivery van'));
});

test('a shared household filters accounts by owner and shows who owns each', () => {
 open({ household: demoHousehold });
 // Rare lists sit behind ⋯ in the top bar; Transfer money and Add account stay buttons.
 assert.ok(item('Edit owners') && item('Edit businesses') && button('Transfer money') && button('Add account'));
 const filter = r.find(byType('OwnerFilter'));
 assert.deepEqual(filter.props.owners.map(owner => owner.name), ['Shared', 'Alex', 'Sam']);
 r.fire(filter, 'onChange', [demoHousehold.people[1].id]);
 assert.deepEqual(rowNames(), ['Euro cash']);
 assert.equal(r.all(byType('OwnerAvatar')).length, 1);
 r.fire(item('Edit owners'), 'onSelect');
 assert.ok(r.find(byType('AccountOwnersDialog')));
});

test('more than six accounts bring a search, and an empty workspace offers to add the first account', () => {
 const many = Array.from({ length: 7 }, (_, i) => ({ ...wallet, id: 'w' + i, name: 'Wallet ' + i }));
 open({ data: { ...data, records: many, holdingAccounts: [] } });
 const box = r.find(byLabel('Search accounts'));
 r.fire(box, 'onChange', { target: { value: 'wallet 3' } });
 assert.deepEqual(rowNames(), ['Wallet 3']);
 r.fire(r.find(byLabel('Search accounts')), 'onChange', { target: { value: 'nothing' } });
 assert.ok(html().includes('No accounts match your search.'));
 open({ data: { ...data, records: [], holdingAccounts: [] } });
 assert.ok(r.find(byType('EmptyState')));
});

test('Recent activity lists operations, movements and income and expenses a page at a time', () => {
 open();
 showActivity();
 const page = html();
 assert.ok(page.includes('Reconcile balance') && page.includes('Balance correction · Counted') && page.includes(usd(40)));
 assert.ok(page.includes('Buy') && page.includes('AAPL') && page.includes(usd(-2000)), 'a purchase is money out of the wallet');
 assert.ok(!page.includes('Income &amp; expenses') && page.includes(usd(-25)), 'spending is money out, in the same list');
 const pages = r.find(byType('Pagination')).props;
 assert.deepEqual([pages.summary, pages.page, pages.pageCount, pages.hasNext], ['Page 1 of 1 · 3 records', 1, 1, false]);
 open({ data: { ...data, activity: [], movements: [], records: [wallet] } });
 showActivity();
 assert.ok(html().includes('No account operations yet.'));
});

test('signed in, Recent activity reads the income and spending booked to accounts, which the Accounts read leaves out', () => {
 const lunchless = { ...data, records: data.records.filter(record => record.id !== 'lunch') };
 booked.loading = true; resources.length = 0;
 open({ demo: false, data: lunchless, revision: 4 });
 // The overview reads them too: the selected account's panel and the rows' month figures are told from them.
 assert.deepEqual(resources.at(-1), { url: '/api/planning?scope=account-activity', owner: 'me', enabled: true, revision: 4 });
 assert.ok(html().includes('Loading records…') && r.all(byType('AccountBalanceChart')).length === 0 && !html().includes('this month'), 'the panel waits rather than draw half a story');
 showActivity();
 assert.ok(html().includes('Loading records…') && !html().includes('Page 1 of'), 'the view waits for the booked records');
 booked.loading = false; booked.data = { records: [lunch, wallet] };
 open({ demo: false, data: lunchless, revision: 4 });
 showActivity();
 const page = html();
 assert.ok(page.includes('Lunch') && page.includes(usd(-25)), 'booked spending is listed');
 assert.ok(page.includes('Page 1 of 1 · 3 records'), 'a record already loaded is listed once');
 booked.data = { records: [] }; resources.length = 0;
 open({ demo: true, data: lunchless });
 showActivity();
 assert.equal(resources.at(-1).enabled, false, 'the sample workspace has its records already');
});

test('a row of Recent activity opens as the whole stored record, and its form keeps the revision (ERR-006)', () => {
 const { storedEntry, savedRecord } = loadTS('lib/record-table.ts');
 const row = { id: 'old', name: 'Lunch', kind: 'Living expense', amount: 25, currency: 'USD', date: '2026-01-02', account_id: 'wallet', frequency: 'Once', notes: 'Team', custom_category_id: 'food', revision: 7 };
 const opened = storedEntry(row, { history: [], planning: [], rows: [], summary: [] }, false);
 assert.deepEqual([opened.frequency, opened.notes, opened.custom_category_id, opened.revision], ['Once', 'Team', 'food', 7]);
 assert.equal(savedRecord(opened.id, [], [], opened)?.revision, 7, 'Edit saves against the revision it read');
 const { planningReadFilters } = loadTS('lib/planning-reads.ts');
 assert.deepEqual(planningReadFilters('account-activity', '2026-10').records, { frequency: 'eq.Once', or: '(account_id.not.is.null,mortgage_payment_id.not.is.null)' }, 'no narrowed select: a missing frequency stopped the details dialog');
});

test('the bar’s Add → Transfer arrives as #transfer and opens Transfer money once', () => {
 address.hash = '#transfer';
 open();
 assert.equal(r.find(byType('AssetMovementDialog')).props.initial.kind, 'transfer');
 assert.deepEqual(replaced.at(-1), '/accounts', 'the address is cleared, so it opens once');
 assert.equal(address.hash, '');
});

test('closed accounts wait in a fold at the foot of the page, with Reopen and Delete; an empty investment account is deleted', () => {
 const shut = { ...wallet, id: 'old', name: 'Old wallet', amount: 0, closed_on: '2026-10-05' }, soldOut = { ...apple, id: 'sold', quantity: 0, closed_on: '2026-10-06' };
 const emptied = { id: 'empty', name: 'Empty broker', kind: 'Crypto', currency: 'USD' }, gone = { id: 'gone', name: 'Old broker', kind: 'Stock', currency: 'USD', closed_on: '2026-10-07' };
 const calls = open({ data: { ...data, holdingAccounts: [broker, emptied], closed: [shut, soldOut], closedAccounts: [gone] } });
 const fold = r.find(node => node.type === 'section' && node.props.className === 'panel account-directory closed-fold');
 // Folded shut, counting what it holds: the closed investment account and the closed cash account (a closed holding belongs to Investments).
 const details = r.find(node => node.type === 'details', [fold]);
 assert.equal(details.props.open, undefined);
 assert.equal(r.find(byType('Count'), [fold]).props.value, 2);
 const rows = r.all(node => node.type === 'li' && node.props.className === 'closed-row', [fold]);
 assert.deepEqual(rows.map(text), ['Old brokerStock accountClosed on ' + formatDate('2026-10-07', 'en-US') + 'ReopenDelete', 'Old walletCashClosed on ' + formatDate('2026-10-05', 'en-US') + 'ReopenDelete']);
 assert.ok(!rowNames().includes('Old wallet'), 'a closed account is not in the directory');
 for (const row of rows) r.fire(r.find(node => node.type === ui.Button && text(node) === 'Reopen', [row]), 'onClick');
 assert.deepEqual(calls.closing, [['onReopenAccount', 'gone'], ['onReopen', 'old']]);
 // Each row's menu deletes: a record through the shared confirmation, an investment account only when nothing sits in it.
 const menus = r.all(component('RowMenu'), [fold]).map(node => node.props.items.find(Boolean));
 assert.deepEqual(menus.map(menu => [menu.label, menu.deletes]), [['Delete', true], ['Delete', true]]);
 menus[1].onSelect();
 assert.deepEqual(calls.deleted, ['old']);
 menus[0].onSelect();
 assert.deepEqual(calls.closing.at(-1), ['onDeleteAccount', 'gone']);
 // An open account with nothing in it is deleted from its own menu.
 select('Empty broker');
 r.fire(item('Delete'), 'onSelect');
 assert.deepEqual(calls.closing.at(-1), ['onDeleteAccount', 'empty']);
 // A closed holding that still sits in an account keeps that account from being deleted.
 const kept = open({ data: { ...data, holdingAccounts: [emptied], records: [wallet], closed: [{ ...soldOut, holding_account_id: 'empty' }], closedAccounts: [] } });
 select('Empty broker');
 r.fire(item('Delete'), 'onSelect');
 assert.deepEqual(kept.closing, []);
});
