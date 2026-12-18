import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { createRenderer, stubs, text } from './helpers/component-tree.mjs';
import { loadTS } from './helpers/load-ts.mjs';
import { chartPart, chartParts, recharts } from './helpers/recharts-stub.mjs';

const h = React.createElement;
const { formatMoney } = loadTS('lib/format.ts');
const usd = amount => formatMoney(amount, 'USD', 'en-US');
const base = { quantity: 1, cost: 0, rate: 0, frequency: 'Once', notes: '', date: '' };
// The flat is stored in UZS and shown in USD; the rest are USD.
const flat = { ...base, id: 'flat', name: 'Flat', kind: 'Mortgage', currency: 'UZS', amount: 120000000, rate: 12, date: '2030-01-01', opened_on: '2025-03-10', estimated_monthly_payment: 2400000 };
const card = { ...base, id: 'card', name: 'Card', kind: 'Debt', currency: 'USD', amount: 2300, rate: 21.9, date: '2026-11-20', opened_on: '2026-02-01' };
const ali = { ...base, id: 'ali', name: 'Ali', kind: 'Money lent', currency: 'USD', amount: 700, lent_date: '2026-02-05', borrower_group: 'Family' };
const vali = { ...base, id: 'vali', name: 'Vali', kind: 'Money lent', currency: 'USD', amount: 300, lent_date: '2026-03-01', borrower_group: 'family ', date: '2026-10-01' };
const stored = new Map([flat, card, ali, vali].map(record => [record.id, record]));
const shownFlat = { ...flat, currency: 'USD', amount: 10000, estimated_monthly_payment: 200 };
const event = (record_id, balance) => ({ id: record_id, record_id, occurred_on: '2025-01-01', created_at: '2025-01-01', event_type: 'baseline', amount: 0, balance, ownership_percentage: 100, principal: 0, interest: 0, notes: '' });

function list(overrides = {}, events = [], historyLoading = false, layout = 'list') {
 const r = createRenderer(), ui = stubs(), calls = [];
 const call = name => record => calls.push([name, record.id]);
 const workspace = {
  filters: { order: 'newest' }, setFilters() {}, filtersActive: false, visible: [shownFlat, card, ali, vali], totalRecords: 4, tableLoading: false, planning: { error: '', data: {} }, demo: false, currency: 'USD',
  money: (amount, currency) => formatMoney(amount, currency, 'en-US'), storedRecord: record => stored.get(record.id), refreshRecords() {}, addRecord() {},
  editRecord: call('edit'), requestDelete: call('delete'), setTracking: call('tracker'), setViewing: call('view'), rows: [], openPayment: request => calls.push(['pay', request.record.id, request.tracked]), ...overrides,
 };
 const modules = {
  ...ui.modules,
  '@/components/workspace/workspace-provider': { useWorkspace: () => workspace },
  '@/components/display-money': { useDisplayMoney: () => ({ showSum: amounts => usd(amounts.reduce((sum, row) => sum + row.amount, 0)), entered: (amount, currency) => formatMoney(amount, currency, 'en-US') }) },
  '@/components/record-filters': { RecordFilters: () => null, emptyRecordFilters: {} },
  '@/components/presentation-foundation/rolling-text': { RollingText: ({ text: value }) => value },
  '@/components/presentation-foundation/record-icon': { RecordIcon: () => null },
  '@/components/presentation-foundation/row-menu': { RowMenu: ({ items }) => h('menu', null, items.filter(Boolean).map(item => h('button', { key: item.label, 'data-menu': item.label, onClick: item.onSelect }, item.label))) },
  '@/components/presentation-foundation/inline-error': { InlineError: ({ message, onRetry }) => h('p', { role: 'alert', 'data-retry': !!onRetry }, message) },
  '@/components/presentation-foundation/empty-state': { EmptyState: ({ title }) => h('p', { className: 'empty' }, title) },
  '@/components/presentation-foundation/segmented': { Segmented: ({ options, onChange }) => h('nav', null, options.map(option => h('button', { key: option.value, 'data-group': option.value, onClick: () => onChange(option.value) }, option.label))) },
   '@/lib/deposit-interest': { depositToday: () => '2026-11-14' },
  // A row's details are tested on their own below; here they say what they were given and hand on their buttons.
  '@/components/loans/loan-details': { LoanDetailsDialog: props => { details.push(props); return h('div', { 'data-details': props.record.id }); } },
 };
 const details = [];
 modules['@/components/loans/loan-row'] = r.load('components/loans/loan-row.tsx', modules);
 const { LoansList } = r.load('components/loans/loans-list.tsx', modules);
 r.mount(h(LoansList, { events, historyLoading }));
 // Cards open first; the table is one press away (the tests below read it).
 if (layout === 'list') { r.find(element => element.props?.['aria-label'] === 'Compact view').props.onClick(); r.update(); }
 return { r, calls, details, html: () => r.html(), words: () => text(r.tree) };
}
const order = (words, ...labels) => labels.map(label => words.indexOf(label));
const ascending = positions => positions.every((at, index) => at >= 0 && (!index || at > positions[index - 1]));

test('by type, mortgages, loans, debts and what you are owed are each a group of their own with its total; a borrower group keeps its own heading', () => {
 // Type opens first (the owner's choice of 15 December 2026: loans and debts apart); Month is one press away.
 const words = list().words();
 assert.ok(ascending(order(words, 'Mortgages', 'Flat', 'Debts', 'Card', 'Owed to you', 'Family', 'Ali', 'Vali')), words);
 assert.ok(words.includes('Mortgages1Flat') && words.includes('Debts1Card'), 'a group of one does not repeat its balance');
 assert.ok(!words.includes('Loans1') && !words.includes('You owe'), 'a kind with nothing is left out');
 assert.ok(words.includes(`Owed to you2${usd(1000)}`), words);
 assert.ok(words.includes(`Family2${usd(1000)}`), words);
 // A table of five columns, so the balance is in view on a laptop: the kind and rate under the name, the day it began
 // under its due date, then each figure in its column.
 assert.ok(ascending(order(words, 'Name', 'Due date', 'Paid off', 'Monthly payment', 'Balance')) && !words.includes('Category') && !words.includes('Start date') && !words.includes('Rate'), words);
 assert.ok(words.includes('FlatMortgage · 12%1 January 2030From 10 March 2025'), words);
 assert.ok(words.includes('AliMoney lentNo due dateFrom 5 February 2026'), words);
});

test('a row keeps its balance in the display currency and its monthly payment as entered', () => {
 const words = list().words();
 assert.ok(words.includes(usd(10000)) && words.includes(`—${formatMoney(2400000, 'UZS', 'en-US')}${usd(10000)}`), words);
 assert.ok(!words.includes(usd(200)), words);
});

test('a due date within two weeks is marked with the days left, and a past one as overdue', () => {
 const { html } = list();
 assert.match(html(), /<td data-label="Due date" class="loan-due"><span class="caution">20 November 2026<\/span><small class="caution">in 6 days<\/small><small class="loan-began">From 1 February 2026<\/small><\/td>/);
 assert.match(html(), /<span class="negative">1 October 2026<\/span><small class="negative">Overdue<\/small>/);
 assert.match(html(), /<span>1 January 2030<\/span><small class="loan-began">From 10 March 2025<\/small><\/td>/, 'a far due date carries no countdown');
 // A figure a record does not have is a dash in the table and left out of its phone card.
 assert.match(html(), /<td data-label="Monthly payment" data-empty="true" class="num"><span class="muted" aria-hidden="true">—<\/span><\/td>/);
 // A debt with neither date has nothing to say there; with only a start date it says when it began.
 const undated = { ...card, id: 'undated', name: 'Old debt', date: '', opened_on: null }, begun = { ...undated, id: 'begun', name: 'Begun debt', opened_on: '2026-01-05' };
 stored.set('undated', undated); stored.set('begun', begun);
 const dates = list({ visible: [undated, begun] }).html();
 assert.match(dates, /<td data-label="Due date" data-empty="true" class="loan-due"><span class="muted" aria-hidden="true">—<\/span><\/td>/);
 assert.match(dates, /<td data-label="Due date" class="loan-due"><small class="loan-began">From 5 January 2026<\/small><\/td>/);
 stored.delete('undated'); stored.delete('begun');
});

test('a paid-off bar appears only for a record with a recorded starting balance, in the record\'s own currency', () => {
 const none = list();
 assert.doesNotMatch(none.html(), /progress-track/);
 const { html, words } = list({}, [event('flat', 160000000), event('ali', 1000)]);
 assert.equal(html().match(/progress-track/g).length, 2);
 assert.match(html(), /data-tone="debt" role="img" aria-label="Paid off: 25%"><span style="width:25%">/);
 assert.ok(words().includes(`${formatMoney(40000000, 'UZS', 'en-US')} · 25% of ${formatMoney(160000000, 'UZS', 'en-US')}`), words());
 assert.ok(words().includes('30% repaid'), words());
});

test('Pay is the row\'s one button and the rest sits in the menu; the sample workspace blocks loan payments', () => {
 const { r, calls } = list();
 const pay = r.all(element => element.props?.className === 'loan-row-pay');
 assert.deepEqual(pay.map(button => button.props['aria-label']), ['Record payment: Flat', 'Record payment: Card'], 'money lent has no payment button');
 assert.deepEqual(pay.map(button => text(button)), ['Pay', 'Pay'], 'it says what it does, in view without a hover');
 pay[0].props.onClick(); pay[1].props.onClick();
 r.find(element => element.props?.['data-menu'] === 'Tracker').props.onClick();
 r.all(element => element.props?.['data-menu'] === 'Delete')[1].props.onClick();
 assert.deepEqual(calls, [['pay', 'flat', true], ['pay', 'card', true], ['tracker', 'flat'], ['delete', 'card']]);
 const sample = list({ demo: true });
 const blocked = sample.r.all(element => element.props?.className === 'loan-row-pay');
 blocked[0].props.onClick(); blocked[1].props.onClick();
 assert.deepEqual(sample.calls, [['pay', 'flat', true]]);
 assert.equal(blocked[1].props['aria-disabled'], true);
 assert.ok(!sample.words().includes('Tracker'));
});

test('paid-off records wait in a last group that opens on a press; a search, or nothing else to show, lists them', () => {
 const paid = { ...card, id: 'paid', name: 'Car debt', amount: 0 };
 stored.set('paid', paid);
 const { r, html, words } = list({ visible: [paid, shownFlat, card, ali, vali] }, [event('paid', 5000)]);
 const toggle = () => r.find(element => element.props?.className === 'loan-group-toggle');
 r.find(element => element.props?.['data-group'] === 'month').props.onClick(); r.update();
 assert.ok(ascending(order(words(), 'March 2025', 'February 2026', 'Card', 'Ali', 'Paid off1')), words());
 assert.ok(!words().includes('Car debt'), 'closed until asked for');
 assert.equal(toggle().props['aria-expanded'], false);
 assert.ok(words().includes(`February 20262${usd(700 - 2300)}`), 'a paid-off record is not counted in its month');
 toggle().props.onClick(); r.update();
 assert.equal(toggle().props['aria-expanded'], true);
 assert.ok(ascending(order(words(), 'March 2026', 'Paid off1', 'Car debt')), words());
 assert.match(html(), /<tr class="loan-row" data-settled="true"[^>]*aria-label="Open Car debt"/);
 assert.match(html(), /<small>Debt · 21\.9%<span class="status-badge is-paid">Paid off<\/span><\/small>/);
 assert.equal((html().match(/status-badge is-paid/g) ?? []).length, 1, 'only the settled record is marked');
 assert.match(html(), /<span class="progress-track" role="img" aria-label="Paid off: 100%">/, 'its full bar takes the positive tone');
 assert.ok(!r.all(element => element.props?.className === 'loan-row-pay').some(button => button.props['aria-label'].includes('Car debt')));
 // By type the group stays last, after every kind.
 r.find(element => element.props?.['data-group'] === 'kind').props.onClick(); r.update();
 assert.ok(ascending(order(words(), 'Mortgages', 'Debts', 'Owed to you', 'Paid off1', 'Car debt')), words());
 // A search finds paid-off records too, and a list of nothing else simply shows them: no toggle to press.
 for (const pinned of [list({ visible: [paid, card], filtersActive: true }), list({ visible: [paid] })]) {
  assert.ok(pinned.words().includes('Car debt'), pinned.words());
  assert.equal(pinned.r.all(element => element.props?.className === 'loan-group-toggle').length, 0);
 }
 assert.doesNotMatch(list().html(), /loan-paid-group/, 'no group without a paid-off record');
 stored.delete('paid');
});

test('a group of one row does not repeat its balance, and money lent with nothing repaid has no empty bar', () => {
 const { r, html, words } = list({}, [event('ali', 700), event('vali', 1000)]);
 r.find(element => element.props?.['data-group'] === 'month').props.onClick(); r.update();
 assert.ok(words().includes('March 20251Flat'), 'the flat is alone in its month: no total beside the heading');
 assert.ok(words().includes(`February 20262${usd(700 - 2300)}`), words());
 assert.equal(html().match(/progress-track/g).length, 1, 'only the loan with a repayment draws a bar');
 assert.match(html(), /<td data-label="Paid off" class="loan-progress"><small>0% repaid<\/small><\/td>/);
 assert.ok(words().includes('70% repaid'), words());
});

test('grouped by month, each month nets what is lent against what is owed, newest list order kept', () => {
 const { r, words } = list();
 r.find(element => element.props?.['data-group'] === 'month').props.onClick();
 r.update();
 const shown = words();
 assert.ok(ascending(order(shown, 'March 2025', 'Flat', 'February 2026', 'Card', 'Ali', 'March 2026', 'Vali')), shown);
 assert.ok(shown.includes(`February 20262${usd(700 - 2300)}`), shown);
 assert.ok(!shown.includes('Mortgages') && !shown.includes('Owed to you'), shown);
});

test('a failed planning read offers a retry instead of a fresh start', () => {
 const failed = list({ visible: [], planning: { error: 'Could not load planning data.', data: {} } }).html();
 assert.match(failed, /role="alert" data-retry="true"/);
 assert.doesNotMatch(failed, /class="empty"/);
 assert.match(list({ visible: [] }).html(), /class="empty"/);
});

test('a press on a row opens its details to read, not its edit form; their buttons close them and act', () => {
 const events = [event('flat', 160000000)];
 const { r, calls, details, html } = list({}, events, true);
 const row = name => r.find(element => element.props?.className === 'loan-row' && element.props['aria-label'] === 'Open ' + name);
 assert.doesNotMatch(html(), /data-details/, 'closed at first');
 assert.equal(row('Flat').props['aria-haspopup'], 'dialog');
 row('Flat').props.onClick({ currentTarget: { contains: () => true }, target: { closest: () => null } }); r.update();
 assert.match(html(), /<div data-details="flat"><\/div>/);
 assert.deepEqual(calls, [], 'reading first: nothing is edited');
 const shown = () => details.at(-1);
 assert.equal(shown().record, stored.get('flat'), 'the record as stored: its figures in its own currency');
 assert.deepEqual([shown().name, shown().events, shown().loading, shown().progress.total], ['Flat', events, true, 160000000]);
 for (const press of ['onPay', 'onEdit', 'onTracker', 'onDelete']) {
  row('Flat').props.onKeyDown({ target: 1, currentTarget: 1, key: 'Enter', preventDefault() {} }); r.update();
  shown()[press](); r.update();
  assert.doesNotMatch(html(), /data-details/, press + ' closes the details first');
 }
 assert.deepEqual(calls, [['pay', 'flat', true], ['edit', 'flat'], ['tracker', 'flat'], ['delete', 'flat']]);
 row('Card').props.onKeyDown({ target: 1, currentTarget: 1, key: ' ', preventDefault() {} }); r.update();
 assert.match(html(), /data-details="card"/);
 shown().onClose(); r.update();
 assert.doesNotMatch(html(), /data-details/);
 row('Card').props.onClick({ currentTarget: { contains: () => true }, target: { closest: selector => selector.includes('button') } }); r.update();
 assert.doesNotMatch(html(), /data-details/, 'a press on a button inside the row is the button\'s own');
 // Money lent has no payment of its own; a mortgage payment of the history opens its transaction.
 const lent = list({ rows: [{ id: 'mp1', mortgage_payment_id: 'mp1' }], planning: { error: '', data: { records: [] } } });
 lent.r.find(element => element.props?.['aria-label'] === 'Open Ali').props.onKeyDown({ target: 1, currentTarget: 1, key: 'Enter', preventDefault() {} }); lent.r.update();
 const own = lent.details.at(-1);
 assert.equal(own.onPay, undefined);
 assert.equal(own.openPayment({ id: 'mp1', event_type: 'withdrawal' }), undefined);
 assert.equal(own.openPayment({ id: 'gone', event_type: 'mortgage_payment' }), undefined);
 own.openPayment({ id: 'mp1', event_type: 'mortgage_payment' })(); lent.r.update();
 assert.deepEqual(lent.calls, [['view', 'mp1']]);
 assert.doesNotMatch(lent.html(), /data-details/);
});

test('a loan\'s details: what is left and its terms, Record payment, its latest history, and Edit with Delete at the foot', () => {
 const r = createRenderer(), ui = stubs(), given = [];
 const modules = { ...ui.modules,
  '@/components/investment-tracker-history': { TrackerHistory: props => { given.push(props); return h('ul', null, props.events.map(item => h('li', { key: item.id }, item.occurred_on))); } },
  '@/components/display-money': { useDisplayMoney: () => ({ entered: (amount, currency) => formatMoney(amount, currency, 'en-US') }) },
  '@/components/presentation-foundation/record-icon': { RecordIcon: () => null },
  '@/components/presentation-foundation/delete-button': { DeleteButton: ({ label, onClick }) => h('button', { 'data-delete': label, onClick }, label) },
  '@/components/presentation-foundation/loading-placeholder': { LoadingPlaceholder: ({ label }) => h('p', { className: 'loading' }, label) } };
 const { LoanDetailsDialog } = r.load('components/loans/loan-details.tsx', modules);
 const pressed = [];
 const dated = day => ({ ...event('card', 2000), id: 'card' + day, occurred_on: day, created_at: day });
 const history = ['2026-01-05', '2026-06-05', '2026-02-05', '2026-03-05', '2026-05-05', '2026-04-05'].map(dated);
 const props = { record: { ...card, estimated_monthly_payment: 120 }, name: 'Card', progress: { paid: 500, total: 2800, share: 500 / 28 }, events: [...history, event('flat', 9)], loading: false, accounts: [],
  onEdit: () => pressed.push('edit'), onDelete: () => pressed.push('delete'), onTracker: () => pressed.push('tracker'), openPayment: () => undefined, onClose: () => pressed.push('close') };
 r.mount(h(LoanDetailsDialog, { ...props, onPay: () => pressed.push('pay') }));
 const words = text(r.tree);
 assert.ok(ascending(order(words, 'Card', `Outstanding balance${usd(2300)}`, 'TypeDebt', 'Interest rate21.9%', `Monthly payment${usd(120)}`, 'Due date20 November 2026', 'Start date1 February 2026',
  `Paid off${usd(500)} · 18% of ${usd(2800)}`, 'Record payment', 'Tracker', 'History6', 'Delete Card', 'Edit')), words);
 assert.deepEqual(given.at(-1).events.map(item => item.occurred_on), ['2026-02-05', '2026-03-05', '2026-04-05', '2026-05-05', '2026-06-05'], 'the latest five, in date order: the list shows them newest first');
 assert.equal(given.at(-1).deletable(), false, 'nothing is deleted here: that stays in the Tracker');
 for (const button of r.all(element => element.type?.displayName === 'Button' || element.props?.['data-delete'])) button.props.onClick();
 assert.deepEqual(pressed, ['pay', 'tracker', 'delete', 'edit']);
 // Blocked in the sample workspace: it says why and does nothing.
 r.mount(h(LoanDetailsDialog, { ...props, onPay: () => pressed.push('blocked'), payBlocked: 'Available after you sign in.' }));
 const blocked = r.all(element => element.type?.displayName === 'Button')[0];
 assert.deepEqual([blocked.props['aria-disabled'], blocked.props.title], [true, 'Available after you sign in.']);
 blocked.props.onClick();
 assert.ok(!pressed.includes('blocked'));
 // Paid off, or money lent, or still loading: nothing to pay, and the history waits.
 r.mount(h(LoanDetailsDialog, { ...props, record: { ...card, amount: 0 }, onPay: () => undefined, loading: true, onTracker: undefined, progress: null }));
 assert.ok(!text(r.tree).includes('Record payment') && !text(r.tree).includes('Tracker') && !text(r.tree).includes('Paid off'), text(r.tree));
 assert.match(r.html(), /class="loading">Loading history…/);
 r.mount(h(LoanDetailsDialog, { ...props, record: ali, name: 'Ali', progress: { paid: 300, total: 1000, share: 30 } }));
 assert.ok(text(r.tree).includes(`Amount owed to you${usd(700)}`) && text(r.tree).includes('No due date') && text(r.tree).includes('Start date5 February 2026') && text(r.tree).includes('30% repaid'), text(r.tree));
});

// The chart library is stubbed (helpers/recharts-stub.mjs): a test reads what each chart part was given.
const debtPlan = loadTS('lib/debt-plan.ts');

function charts(r) {
 return r.load('components/loans/payoff-charts.tsx', { recharts, ...stubs().modules });
}

test('the owed donut names each debt\'s share in its label and tooltip, one slice per debt', () => {
 const r = createRenderer();
 const { OwedDonut } = charts(r);
 r.mount(h(OwedDonut, { currency: 'USD', slices: [{ id: 'a', name: 'Card', amount: 750, color: 'red' }, { id: 'b', name: 'Car', amount: 250, color: 'blue' }] }));
 assert.match(r.html(), /role="img" aria-label="What you owe: Card 75%, Car 25%"/);
 assert.deepEqual(chartParts(r, 'Cell').map(cell => cell.props.fill), ['red', 'blue']);
 assert.deepEqual(chartPart(r, 'Tooltip').props.formatter(750, 'Card'), [`${usd(750)} · 75%`, 'Card']);
 r.mount(h(OwedDonut, { currency: 'USD', slices: [] }));
 assert.match(r.html(), /aria-label="What you owe: "/, 'nothing owed divides nothing');
});

test('the payoff chart draws the plan against minimums only; the compact card hides its axes', () => {
 const r = createRenderer();
 const { PayoffChart } = charts(r);
 const points = [{ month: '2026-11', plan: 1200, minimums: 1200 }, { month: '2026-12', plan: 600, minimums: 1100 }, { month: '2027-01', plan: 0, minimums: null }];
 r.mount(h(PayoffChart, { points, currency: 'USD' }));
 const box = () => r.find(element => element.props?.className === 'payoff-chart').props;
 assert.deepEqual([box().style.height, box().role, box()['aria-label'], box()['data-compact']], [260, 'img', 'Balance owed', undefined]);
 const axis = chartPart(r, 'YAxis').props;
 assert.equal(axis.hide, false);
 assert.equal(axis.domain[0], 0);
 assert.ok(axis.domain[1] >= 1200 && axis.ticks.every(tick => tick >= 0), axis.ticks);
 assert.equal(chartPart(r, 'XAxis').props.tickFormatter('2026-12'), 'December 2026');
 const tooltip = chartPart(r, 'Tooltip').props;
 assert.deepEqual(tooltip.formatter(600, 'plan'), [usd(600), 'Your plan']);
 assert.deepEqual(tooltip.formatter(1100, 'minimums'), [usd(1100), 'Minimums only']);
 r.mount(h(PayoffChart, { points, currency: 'USD', compact: true }));
 assert.deepEqual([box().style.height, box()['data-compact']], [110, true]);
 assert.equal(chartPart(r, 'XAxis').props.hide, true);
});

function side() {
 const r = createRenderer(), ui = stubs();
 const payoff = charts(r);
 const modules = { ...ui.modules, recharts, '@/components/loans/loans-lazy': { OwedDonut: payoff.OwedDonut, PayoffChartCompact: payoff.PayoffChart },
  '@/components/display-money': { useDisplayMoney: () => ({ currency: 'USD', convert: (amount, currency) => currency === 'USD' ? amount : currency === 'UZS' ? amount / 12000 : null,
   show: (amount, currency) => formatMoney(amount, currency, 'en-US') + ' shown', sum: amounts => amounts.reduce((sum, row) => sum + (row.currency === 'UZS' ? row.amount / 12000 : row.amount), 0) }) } };
 return { r, ...r.load('components/loans/loans-side.tsx', modules) };
}

test('what you owe: a slice per convertible debt, this month\'s interest in the display currency and each rate beside its balance', () => {
 const { r, OwedBreakdown } = side();
 const euro = { ...card, id: 'euro', name: 'Euro loan', currency: 'EUR', amount: 100, rate: 0 };
 r.mount(h(OwedBreakdown, { debts: [flat, card, euro] }));
 const words = text(r.tree);
 // 120M UZS at 12% is 100 USD a month, the card's 2,300 at 21.9% is 41.98; the payments are the flat's 2.4M UZS.
 assert.ok(words.includes(`Interest this month${usd(100 + 2300 * 21.9 / 1200)}of ${usd(200)} in payments`), words);
 assert.deepEqual(chartPart(r, 'Pie').props.data.map(slice => [slice.name, slice.amount]), [['Flat', 10000], ['Card', 2300]], 'a debt no rate converts has no slice');
 assert.ok(words.includes(`Card21.9%${usd(2300)} shown`) && words.includes(`Euro loan${formatMoney(100, 'EUR', 'en-US')} shown`), words);
});

test('the payoff plan card shows the extra payment, the interest it saves and opens the planner', () => {
 const { r, PayoffPlanCard } = side();
 const plan = { currency: 'USD', extra: 200, method: 'avalanche', payments: { card: 100 } };
 const worked = debtPlan.payoffPlan([card], plan);
 let opened = 0;
 r.mount(h(PayoffPlanCard, { plan, worked, today: '2026-11-14', onOpen: () => opened++ }));
 const words = text(r.tree);
 assert.ok(words.includes('Payoff plan') && words.includes('Highest interest first'), words);
 assert.ok(words.includes(`Extra monthly payment${usd(200)}`), words);
 assert.ok(words.includes(`Interest saved by extra payments${usd(worked.minimums.interest - worked.result.interest)}`), words);
 assert.ok(words.startsWith('Payoff planHighest interest firstNovember 2026'), words);
 assert.equal(r.all(element => element.type === 'dd')[1].props.className, 'positive');
 assert.deepEqual(chartPart(r, 'ComposedChart').props.data, debtPlan.payoffSeries('2026-11-14', worked.result, worked.minimums), 'the extra is drawn against minimums only');
 r.fire(r.find(element => element.type?.displayName === 'Button'), 'onClick');
 assert.equal(opened, 1);
 r.mount(h(PayoffPlanCard, { plan, worked: { ...worked, debts: [] }, today: '2026-11-14', onOpen() {} }));
 assert.equal(r.html(), '', 'no debt in the plan\'s currency, no card');
});

function overview({ demo = false, records = [card], preferences = [], loading = false } = {}) {
 const r = createRenderer(), seen = {};
 const keep = name => props => { seen[name] = props; return h('i', { 'data-part': name }); };
 const workspace = { user: { id: 'me' }, demo, rows: ['row'], current: ['current'], currency: 'USD', reload: 3,
  planning: { loading, error: '', data: { records } }, workspacePreferences: { loading: false, data: { preferences } } };
 const { LoansOverview } = r.load('components/loans/loans-overview.tsx', {
  '@/components/workspace/workspace-provider': { useWorkspace: () => workspace },
  '@/components/debt-summary': { DebtSummary: keep('summary') }, '@/components/loans/loans-list': { LoansList: keep('list') },
  '@/components/loans/loans-side': { OwedBreakdown: keep('owed'), PayoffPlanCard: keep('plan') },
  '@/components/presentation-foundation/screen-skeletons': { PayoffPlanCardSkeleton: keep('planSkeleton') },
  '@/components/language-provider': { useLanguage: () => ({ t: text => text, locale: 'en-US' }) },
  '@/hooks/use-portfolio-history': { usePortfolioHistory: (user, isDemo, reload) => ({ history: { events: [{ saved: [user.id, isDemo, reload] }] } }) },
  '@/lib/demo-finance': { demoHistory: (rows, today) => ({ events: [{ sample: [rows, today] }] }) },
  '@/lib/deposit-interest': { depositToday: () => '2026-11-14' },
 });
 let planner = 0;
 r.mount(h(LoansOverview, { onOpenPlanner: () => planner++ }));
 return { r, seen, opened: () => planner };
}

test('the loans overview reads the saved history, or the sample one, and plans with the saved plan in this currency', () => {
 const plan = { currency: 'USD', extra: 150, method: 'snowball', payments: {} };
 const { seen, opened } = overview({ preferences: [{ key: 'debt_plan', data: plan }] });
 assert.deepEqual(seen.list.events, [{ saved: ['me', false, 3] }]);
 assert.equal(seen.list.historyLoading, false, 'the history has arrived: the details show it');
 assert.deepEqual(seen.owed.debts, [card]);
 assert.equal(seen.plan.plan, plan);
 const worked = debtPlan.payoffPlan([card], plan);
 assert.equal(seen.summary.debtFree.ready, true);
 assert.equal(seen.summary.debtFree.day, debtPlan.payoffDay('2026-11-14', worked.result.months));
 assert.equal(seen.summary.debtFree.minimumsDay, debtPlan.payoffDay('2026-11-14', worked.minimums.months));
 seen.summary.debtFree.onOpen(); seen.plan.onOpen();
 assert.equal(opened(), 2);
 assert.deepEqual(overview({ demo: true }).seen.list.events, [{ sample: [['row'], '2026-11-14'] }]);
 assert.equal(overview({ demo: true }).seen.list.historyLoading, false, 'the sample history is never on its way');
 // A plan saved for another currency is replaced by an empty one in this currency.
 assert.equal(overview({ preferences: [{ key: 'debt_plan', data: { ...plan, currency: 'EUR' } }] }).seen.plan.plan.extra, 0);
});

test('the loans overview leaves out the side panel without debts, and holds the plan card\'s place while planning loads', () => {
 const none = overview({ records: [ali] });
 assert.ok(!none.seen.owed && !none.seen.plan && !none.seen.planSkeleton);
 assert.equal(none.seen.summary.debtFree.ready, false);
 assert.doesNotMatch(none.r.html(), /loans-side/);
 const loading = overview({ loading: true });
 assert.ok(loading.seen.owed && !loading.seen.plan);
 assert.deepEqual(loading.seen.planSkeleton, { label: 'Loading records…' }, 'its shimmer stands where the plan will, so it never drops in');
 assert.ok(!overview().seen.planSkeleton, 'gone once the plan is drawn');
});
