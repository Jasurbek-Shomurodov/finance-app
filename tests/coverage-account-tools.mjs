import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import React from 'react';
import { loadTS } from './helpers/load-ts.mjs';
import { byType, createRenderer, hostModule, stubs, text } from './helpers/component-tree.mjs';

const { formatMoney, formatDate } = loadTS('lib/format.ts');
const { demoHousehold } = loadTS('lib/household.ts');
const directory = loadTS('lib/account-directory.ts');
const usd = (value, currency = 'USD') => formatMoney(value, currency, 'en-US');
// The tools read the address for the bar's Add → Transfer (#transfer).
const address = { hash: '', pathname: '/assets', search: '' }, replaced = [];
globalThis.window = { location: address, history: { replaceState: (...args) => { replaced.push(args[2]); address.hash = ''; } }, addEventListener() {}, removeEventListener() {} };

const r = createRenderer();
const pnlReads = [];
const pnlHolding = (id, invested, total) => ({ id, value: invested + total, invested, realized: 0, unrealized: total, income: 0, costs: 0, linked: 0, currencyEffect: 0, total, returnPercent: total / invested * 100 });
const earned = { holdings: [pnlHolding('aapl', 1500, 500), pnlHolding('btc', 31000, -1000)], missing: 0 };
const ui = stubs();
const errors = [], resources = [];
const booked = { data: { records: [] }, loading: false, error: '' };
const tools = r.load('components/planning/accounts/account-tools.tsx', {
 ...ui.modules,
 '@/components/ui/dialog': { ...ui.modules['@/components/ui/dialog'], DialogTrigger: 'DialogTrigger' },
 '@/components/ui/dropdown-menu': hostModule(), '@/components/ui/input': hostModule(), 'lucide-react': hostModule(),
 'next/link': { __esModule: true, default: 'a' },
 // Recent activity rows open their Sankey in Cash flow.
 'next/navigation': { useRouter: () => ({ push() {} }) },
 ...Object.fromEntries(['row-menu', 'empty-state', 'panel-title', 'stat-tile', 'animated-money', 'business-mark', 'person-avatar', 'category-icon', 'count', 'pagination', 'rolling-text', 'info-hint']
  .map(name => ['@/components/presentation-foundation/' + name, hostModule()])),
 './accounts/accounts-lazy': hostModule(), './accounts-lazy': hostModule(),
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

const { AccountToolsProvider, AccountSectionActions, UnassignedHoldings, AccountActivityView, useAccountTools } = tools;
// What a card does with the tools: the test holds them, as a card calls `manage`, `manageAccount` or `transfer`.
const held = { api: null };
const Probe = ({ onTools }) => { onTools(useAccountTools()); return null; };

function open(props = {}) {
 const calls = { added: [], edited: [], deleted: [], assigned: [], saved: [], closing: [], activity: 0 };
 const closing = Object.fromEntries(['onClose', 'onCloseAccount', 'onDeleteAccount'].map(name => [name, item => calls.closing.push([name, item.id])]));
 const shown = props.data ?? data;
 r.mount(React.createElement(AccountToolsProvider, {
  owner: 'me', onSaved() {}, revision: 0, data: shown, save: async (action, payload) => { calls.saved.push([action, payload]); },
  onAdd: (...args) => calls.added.push(args), onEdit: record => calls.edited.push(record.id), onTrack() {}, onDelete: record => calls.deleted.push(record.id),
  demo: true, market: null, currencies: ['USD', 'EUR'], currency: 'USD', saveAccount: async () => {},
  assignHolding: async (record, account) => { calls.assigned.push([record.id, account]); if (account === 'fail') throw Error('Could not move it.'); },
  businesses: [{ id: 'b1', name: 'Bakery' }], onAccountBusiness: async () => 0, household: null, onAccountOwner: async () => 0, onShowActivity: () => { calls.activity += 1; }, closing, ...props,
 }, React.createElement(Probe, { key: 'probe', onTools: api => { held.api = api; } }), React.createElement(AccountSectionActions, { key: 'actions' }), React.createElement(UnassignedHoldings, { key: 'loose', records: shown.records }), props.activity && React.createElement(AccountActivityView, { key: 'activity' })));
 return calls;
}
const html = () => r.html();
const card = () => r.find(node => node.type === 'article');
// The details dialogs, after Add account's: a cash account's, then an investment account's.
const details = index => r.all(node => node.type === ui.Dialog)[index + 1];
const button = label => r.find(node => node.type === ui.Button && text(node).includes(label));
const item = label => r.find(node => node.type === 'DropdownMenuItem' && text(node) === label, r.all(node => node.type === 'article').length ? [card()] : r.tree);
const labelled = label => r.find(node => node.type === ui.Button && node.props['aria-label'] === label);
const component = name => node => node.type?.name === name;
const act = run => { run(held.api); r.update(); };

test('the account lists keep what Investments shows: balances, loose holdings and what goals hold', () => {
 assert.deepEqual(directory.balanceAccounts(data.records).map(record => record.id), ['wallet', 'euro', 'dep']);
 assert.equal(directory.allocatedToGoals(data.goals, 'wallet'), 300, 'archived goals hold nothing');
 assert.deepEqual(directory.unassignedHoldings(data.records).map(record => record.id), ['btc']);
});

test('a cash account’s details tell its balance, goals, month and activity, with Reconcile statement and Adjust balance', () => {
 const calls = open();
 assert.equal(r.all(node => node.type === 'article').length, 0, 'nothing open until a card asks');
 act(tools => tools.manage(wallet));
 assert.ok(text(card()).includes('Wallet') && text(card()).includes('Allocated to goals') && text(card()).includes('Available'));
 // The balance, its goals' share and what is left are display-currency figures through `show` (MONEY-008).
 assert.deepEqual(r.all(node => node.type === 'RollingText', [card()]).map(node => node.props.text), [usd(1000), usd(300), usd(700)]);
 const chart = r.find(byType('AccountBalanceChart'), [card()]).props;
 assert.equal(chart.points.length, 6);assert.equal(chart.points.at(-1).balance, 1000);assert.equal(chart.currency, 'USD');
 assert.ok(text(card()).includes('In this month') && text(card()).includes('Out this month'));
 const latest = r.all(node => node.type === 'li' && node.props.className === 'account-activity-row', [card()]);
 assert.ok(latest.some(row => text(row).includes('Lunch') && text(row).includes(usd(-25))), 'a transaction booked to the account, as it was entered');
 r.fire(r.find(node => node.type === 'button' && text(node) === 'View all', [card()]), 'onClick');
 assert.equal(calls.activity, 1, 'View all opens the Recent activity view');
 assert.equal(r.all(node => node.type === 'article').length, 0, 'and closes the details');
 act(tools => tools.manage(wallet));
 r.fire(button('Adjust balance'), 'onClick');
 assert.deepEqual(r.find(byType('AccountOperation')).props.operation, { action: 'reconcile', account_id: 'wallet', amount: 1000 });
 assert.equal(r.all(node => node.type === 'article').length, 0, 'a dialog it opens closes the details, so the two never stack');
 r.fire(r.find(byType('AccountOperation')), 'onClose');
 act(tools => tools.manage(wallet));
 r.fire(button('Reconcile statement'), 'onClick');
 assert.equal(r.find(byType('StatementReconciliation')).props.account.id, 'wallet');
 r.fire(r.find(byType('StatementReconciliation')), 'onClose');
 act(tools => tools.manage(wallet));
 r.fire(labelled('Edit Wallet'), 'onClick');
 assert.deepEqual(calls.edited, ['wallet']);
 act(tools => tools.manage(wallet));
 r.fire(item('Delete'), 'onSelect');
 assert.deepEqual(calls.deleted, ['wallet']);assert.equal(errors.length, 0);
 act(tools => tools.manage(wallet));
 r.fire(item('Close Wallet'), 'onSelect');
 assert.deepEqual(calls.closing, [['onClose', 'wallet']]);
 // Closing the dialog from its own shell clears it.
 act(tools => tools.manage(wallet));
 r.fire(details(0), 'onOpenChange', false);
 assert.equal(r.all(node => node.type === 'article').length, 0);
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
 act(tools => tools.manage(wallet));
 const reconcile = button('Reconcile statement');
 assert.equal(reconcile.props['aria-disabled'], true);assert.equal(reconcile.props.title, 'Available after you sign in.');
 r.fire(reconcile, 'onClick');
 assert.equal(r.all(byType('StatementReconciliation')).length, 0);
});

test('a deposit tops up, withdraws, records interest and shows its details', () => {
 open();
 const again = () => act(tools => tools.manage(deposit));
 again();
 assert.ok(text(card()).includes('Annual interest4.5%'));
 const details = html();
 assert.ok(details.includes(usd(7.5)) && details.includes(formatDate('2027-03-01', 'en-US')));
 r.fire(button('Top-up'), 'onClick');
 assert.deepEqual(r.find(byType('AssetMovementDialog')).props.initial, { kind: 'transfer', target_id: 'dep' });
 again();
 r.fire(button('Withdraw'), 'onClick');
 assert.deepEqual(r.find(byType('AssetMovementDialog')).props.initial, { kind: 'transfer', source_id: 'dep' });
 again();
 r.fire(item('Record capitalized interest'), 'onSelect');
 assert.deepEqual(r.find(byType('AssetMovementDialog')).props.initial, { kind: 'interest', source_id: 'dep' });
 r.fire(r.find(byType('AssetMovementDialog')), 'onClose');
 assert.equal(r.all(byType('AssetMovementDialog')).length, 0);
});

test('an investment account’s details list its holdings, which move, sell and change account from their rows', async () => {
 const calls = open();
 act(tools => tools.manageAccount(broker));
 const shown = text(card());
 assert.ok(shown.includes('1 holdings · USD') && shown.includes('Stock account'));
 assert.ok(shown.includes('Profit & loss+$500 · +33.3%'), shown);
 assert.deepEqual(pnlReads.map(({ currency, demo }) => [currency, demo]).at(-1), ['USD', true]);
 assert.equal(r.all(byType('AccountBalanceChart')).length, 0, 'no stored value history: no line for an investment account');
 r.fire(button('Add holding'), 'onClick');
 act(tools => tools.manageAccount(broker));
 r.fire(item('Add cash balance'), 'onSelect');
 assert.deepEqual(calls.added, [['Stock', 'broker'], ['Cash', 'broker']]);
 // Its menu closes it with its holdings; one that still names a holding is not deleted, and says why at once.
 act(tools => tools.manageAccount(broker));
 r.fire(item('Close Broker'), 'onSelect');
 act(tools => tools.manageAccount(broker));
 const before = errors.length;
 r.fire(item('Delete'), 'onSelect');
 assert.deepEqual(calls.closing, [['onCloseAccount', 'broker']]);
 assert.equal(errors.at(-1), 'This account still has holdings. Move or delete them first, or close the account instead.');assert.equal(errors.length, before + 1);
 act(tools => tools.manageAccount(broker));
 r.fire(labelled('Edit Broker'), 'onClick');
 assert.equal(r.find(byType('HoldingAccountDialog')).props.existing, true);
 r.fire(r.find(byType('HoldingAccountDialog')), 'onClose');
 act(tools => tools.manageAccount(broker));
 // A holding in its stock account trades through Trade: Buy more, Sell (no Swap outside crypto), opened over nothing else.
 assert.deepEqual(r.all(node => node.type === 'DropdownMenuItem' && ['Buy more', 'Sell', 'Swap', 'Sell / convert'].includes(text(node)), [card()]).map(text), ['Buy more', 'Sell']);
 r.fire(r.all(node => node.type === 'DropdownMenuItem' && text(node) === 'Sell', [card()])[0], 'onSelect');
 const trading = r.find(byType('TradeDialog')).props;
 assert.deepEqual([trading.start.account.id, trading.start.mode, trading.start.from], ['broker', 'sell', 'aapl']);
 assert.equal(r.all(node => node.type === 'article').length, 0, 'the account details close under Trade');
 r.fire(r.find(byType('TradeDialog')), 'onClose');
 assert.equal(r.all(byType('TradeDialog')).length, 0);
 act(tools => tools.manageAccount(broker));
 r.fire(r.all(node => node.type === 'DropdownMenuItem' && text(node) === 'Buy more', [card()])[0], 'onSelect');
 assert.deepEqual([r.find(byType('TradeDialog')).props.start.mode, r.find(byType('TradeDialog')).props.start.coin], ['buy', 'AAPL']);
 r.fire(r.find(byType('TradeDialog')), 'onClose');
 // The account's own Trade button opens on Buy.
 act(tools => tools.manageAccount(broker));
 r.fire(button('Trade'), 'onClick');
 assert.equal(r.find(byType('TradeDialog')).props.start.mode, 'buy');
 r.fire(r.find(byType('TradeDialog')), 'onClose');
 act(tools => tools.manageAccount(broker));
 r.fire(r.all(node => node.type === 'DropdownMenuItem' && text(node) === 'Investment events', [card()])[0], 'onSelect');
 assert.equal(r.find(byType('CorporateEventDialog')).props.record.id, 'aapl');
 r.fire(r.find(byType('CorporateEventDialog')), 'onClose');
 r.fire(details(1), 'onOpenChange', false);
 assert.equal(r.all(node => node.type === 'article').length, 0);
 // An empty investment account is deleted from its own menu.
 const emptied = { id: 'empty', name: 'Empty broker', kind: 'Crypto', currency: 'USD' };
 const more = open({ data: { ...data, holdingAccounts: [broker, emptied] } });
 act(tools => tools.manageAccount(emptied));
 r.fire(item('Delete'), 'onSelect');
 assert.deepEqual(more.closing.at(-1), ['onDeleteAccount', 'empty']);
 // The holding without an account sits in its own panel; moving it into one goes through assignHolding.
 open();
 const unassigned = r.find(node => node.type === 'section' && node.props.className === 'panel account-unassigned');
 assert.ok(text(unassigned).includes('Profit & loss: −$1,000 · −3.2%'), 'each holding row shows its own result');
 const choose = r.all(node => node.type === ui.NativeSelect, [unassigned])[0];
 await choose.props.onChange({ target: { value: 'fail' } });r.update();
 assert.deepEqual(calls.assigned.concat(more.assigned), []);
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

test('owners and businesses sit behind ⋯ beside Transfer money and Add account; a viewer gets none of them', () => {
 open({ household: demoHousehold });
 assert.ok(r.find((node => node.type === 'RowMenu')) && button('Transfer money') && button('Add account'));
 const items = r.find((node => node.type === 'RowMenu')).props.items.filter(Boolean);
 assert.deepEqual(items.map(entry => entry.label), ['Edit owners', 'Edit businesses']);
 items[0].onSelect();r.update();
 assert.ok(r.find(byType('AccountOwnersDialog')));
 r.fire(r.find(byType('AccountOwnersDialog')), 'onClose');
 items[1].onSelect();r.update();
 assert.ok(r.find(byType('AccountBusinessesDialog')));
 r.fire(r.find(byType('AccountBusinessesDialog')), 'onClose');
 open({ readOnly: true });
 assert.equal(r.all(node => node.type === ui.Button && text(node).includes('Transfer money')).length, 0);
});

test('Transfer money starts from the account it is given, when money can leave it, to where it last sent money', () => {
 open();
 r.fire(button('Transfer money'), 'onClick');
 assert.equal(r.find(byType('AssetMovementDialog')).props.initial.kind, 'transfer');
 assert.equal(r.find(byType('AssetMovementDialog')).props.initial.source_id, undefined);
 act(tools => tools.transfer('wallet'));
 assert.equal(r.find(byType('AssetMovementDialog')).props.initial.source_id, 'wallet');
 act(tools => tools.transfer('aapl'));
 assert.equal(r.find(byType('AssetMovementDialog')).props.initial.source_id, undefined, 'a holding is sold, not transferred');
 // Outside the provider a card has no tools, and the section shows no actions.
 r.mount(React.createElement(AccountSectionActions));
 assert.equal(html(), '');
});

test('Recent activity lists operations, movements and income and expenses a page at a time', () => {
 open({ activity: true });
 const page = html();
 assert.ok(page.includes('Reconcile balance') && page.includes('Balance correction · Counted') && page.includes(usd(40)));
 assert.ok(page.includes('Buy') && page.includes('AAPL') && page.includes(usd(-2000)), 'a purchase is money out of the wallet');
 assert.ok(!page.includes('Income &amp; expenses') && page.includes(usd(-25)), 'spending is money out, in the same list');
 const pages = r.find(byType('Pagination')).props;
 assert.deepEqual([pages.summary, pages.page, pages.pageCount, pages.hasNext], ['Page 1 of 1 · 3 records', 1, 1, false]);
 open({ activity: true, data: { ...data, activity: [], movements: [], records: [wallet] } });
 assert.ok(html().includes('No account operations yet.'));
});

test('signed in, Recent activity reads the income and spending booked to accounts, which the planning read leaves out', () => {
 const lunchless = { ...data, records: data.records.filter(record => record.id !== 'lunch') };
 booked.loading = true; resources.length = 0;
 open({ demo: false, data: lunchless, revision: 4, activity: true });
 assert.deepEqual(resources.at(-1), { url: '/api/planning?scope=account-activity', owner: 'me', enabled: true, revision: 4 });
 assert.ok(html().includes('Loading records…') && !html().includes('Page 1 of'), 'the view waits for the booked records');
 act(tools => tools.manage(wallet));
 assert.ok(r.all(byType('AccountBalanceChart')).length === 0 && !text(card()).includes('this month'), 'the details wait rather than draw half a story');
 booked.loading = false; booked.data = { records: [lunch, wallet] };
 open({ demo: false, data: lunchless, revision: 4, activity: true });
 const page = html();
 assert.ok(page.includes('Lunch') && page.includes(usd(-25)), 'booked spending is listed');
 assert.ok(page.includes('Page 1 of 1 · 3 records'), 'a record already loaded is listed once');
 booked.data = { records: [] }; resources.length = 0;
 open({ demo: true, data: lunchless });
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
 assert.deepEqual(replaced.at(-1), '/assets', 'the address is cleared, so it opens once');
 assert.equal(address.hash, '');
 // A viewer cannot move money: the address stays as it came.
 address.hash = '#transfer';
 open({ readOnly: true });
 assert.equal(r.all(byType('AssetMovementDialog')).length, 0);
 address.hash = '';
});

test('the closed dialogs are not in the tools’ first code (PERF-018)', () => {
 const source = fs.readFileSync('components/planning/accounts/account-tools.tsx', 'utf8');
 assert.doesNotMatch(source, /^import \{[^}]*\} from '\.\.\/(statement-reconciliation|corporate-event-dialog|holding-account-dialog)'|^import \{ (AssetMovementDialog|AccountOperation)\b/m);
 for (const file of ['account-businesses-dialog', 'account-owners-dialog', 'account-operation', 'asset-movement-dialog', 'corporate-event-dialog', 'holding-account-dialog', 'statement-reconciliation'])
  assert.match(fs.readFileSync('components/planning/accounts/accounts-lazy.tsx', 'utf8'), new RegExp(`import\\('[^']*${file}'\\)`));
});

test('a card’s View all opens the account’s holdings straight away, and closing it leaves no dialog behind', () => {
 open();
 assert.ok(!html().includes('account-holdings-dialog'), 'nothing listed before View all');
 act(tools => tools.viewHoldings(broker));
 const listed = r.find(node => node.type === ui.Dialog && node.props.open === true && r.all(child => child.type === ui.DialogContent && child.props.className === 'account-holdings-dialog', [node]).length > 0);
 assert.ok(listed, 'the holdings dialog is open with no trigger to press');
 assert.equal(r.all(child => child.type === ui.DialogTrigger, [listed]).length, 0);
 r.fire(listed, 'onOpenChange', false);
 assert.ok(!html().includes('account-holdings-dialog'));
});
