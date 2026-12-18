import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { createRenderer, stubs, text } from './helpers/component-tree.mjs';
import { loadTS } from './helpers/load-ts.mjs';

const h = React.createElement;
const { formatMoney } = loadTS('lib/format.ts');
const { lentPlan, lentPlanFacts } = loadTS('lib/lent-plan.ts');
const { recordSchema } = loadTS('lib/record-schema.ts');
const { changeRecordKind } = loadTS('lib/record-kind.ts');
const { loanCards, loanCardFacts, loanCardRows, loanNameKey, renameLoanPerson } = loadTS('lib/loan-cards.ts');
const usd = amount => formatMoney(amount, 'USD', 'en-US');
const base = { quantity: 1, cost: 0, rate: 0, frequency: 'Once', notes: '', date: '' };
// Uncle Sherzod borrowed three times (one typed with other spaces and case, one paid back); a mortgage of the same name
// is another card, since it is owed rather than owed to you.
const lent = (id, amount, lent_date, date = '', name = 'Uncle Sherzod') => ({ ...base, id, name, kind: 'Money lent', currency: 'USD', amount, lent_date, date });
const first = { ...lent('s1', 1000, '2026-02-05', '2027-03-01'), notes: '  For the car ' }, second = lent('s2', 500, '2026-09-10', '2027-01-15', ' uncle  sherzod'), repaid = lent('s3', 0, '2026-01-01', '2026-06-01');
const ali = lent('ali', 300, '2026-04-01', '', 'Ali');
const flat = { ...base, id: 'flat', name: 'Uncle Sherzod', kind: 'Mortgage', currency: 'USD', amount: 9000, rate: 12, date: '2030-01-01', opened_on: '2025-03-10' };
const card = { ...base, id: 'card', name: 'Card', kind: 'Debt', currency: 'USD', amount: 2300, date: '2026-11-20', opened_on: '2026-02-01' };

test('records of one kind under one name gather on one card, spaces and case ignored, in the list\'s order', () => {
 const cards = loanCards([first, flat, second, ali], entry => entry);
 assert.deepEqual(cards.map(group => [group.name, group.kind, group.rows.map(row => row.id)]), [['Uncle Sherzod', 'Money lent', ['s1', 's2']], ['Uncle Sherzod', 'Mortgage', ['flat']], ['Ali', 'Money lent', ['ali']]]);
 assert.equal(loanNameKey('  Uncle   SHERZOD '), 'uncle sherzod');
 // The nearest due date of what is still open, the first day one began and how many are paid off.
 assert.deepEqual(loanCardFacts([first, second, repaid]), { due: '2027-01-15', began: '2026-01-01', paid: 1 });
 assert.deepEqual(loanCardFacts([flat]), { due: '2030-01-01', began: '2025-03-10', paid: 0 });
 assert.deepEqual(loanCardFacts([{ ...card, date: '', opened_on: null }]), { due: null, began: null, paid: 0 });
 // Its details list the newest first.
 assert.deepEqual(loanCardRows([first, repaid, second], entry => entry).map(row => row.id), ['s2', 's1', 's3']);
});

function grid(visible = [flat, card, first, second, ali, repaid], overrides = {}) {
 const r = createRenderer(), ui = stubs(), calls = [], details = [];
 const stored = new Map(visible.map(record => [record.id, record]));
 const workspace = {
  filters: { order: 'newest' }, setFilters() {}, filtersActive: false, visible, totalRecords: visible.length, tableLoading: false, planning: { error: '', data: { records: [] } }, demo: false, currency: 'USD',
  money: (amount, currency) => formatMoney(amount, currency, 'en-US'), storedRecord: record => stored.get(record.id), refreshRecords() {}, addRecord() {},
  editRecord: record => calls.push(['edit', record.id]), requestDelete: record => calls.push(['delete', record.id]), setTracking: record => calls.push(['tracker', record.id]), collectFrom: record => calls.push(['receive', record.id]), setViewing() {}, rows: [],
  openPayment: request => calls.push(['pay', request.record.id]), ...overrides,
 };
 const modules = {
  ...ui.modules,
  '@/components/workspace/workspace-provider': { useWorkspace: () => workspace },
  '@/components/display-money': { useDisplayMoney: () => ({ showSum: amounts => usd(amounts.reduce((sum, row) => sum + row.amount, 0)), entered: (amount, currency) => formatMoney(amount, currency, 'en-US') }) },
  '@/components/record-filters': { RecordFilters: () => null, emptyRecordFilters: {} },
  '@/components/presentation-foundation/rolling-text': { RollingText: ({ text: value }) => value },
  '@/components/presentation-foundation/record-icon': { RecordIcon: () => null },
  '@/components/presentation-foundation/category-badge': { CategoryBadge: ({ label }) => h('span', { className: 'category-badge' }, label) },
  '@/components/presentation-foundation/row-menu': { RowMenu: ({ items }) => h('menu', null, items.filter(Boolean).map(item => h('button', { key: item.label, 'data-menu': item.label, onClick: item.onSelect }, item.label))) },
  '@/components/presentation-foundation/segmented': { Segmented: ({ options }) => h('nav', null, options.map(option => h('button', { key: option.value, 'data-group': option.value }, option.label))) },
  '@/lib/deposit-interest': { depositToday: () => '2026-11-14' },
  '@/components/loans/loan-details': { LoanDetailsDialog: props => { details.push(props); return h('div', { 'data-details': props.record.id }); } },
 };
 modules['@/components/loans/lent-plan-text'] = r.load('components/loans/lent-plan-text.tsx', modules);
 modules['@/components/loans/loan-cards'] = r.load('components/loans/loan-cards.tsx', modules);
 modules['@/components/loans/loan-group-details'] = r.load('components/loans/loan-group-details.tsx', modules);
 const { LoansList } = r.load('components/loans/loans-list.tsx', modules);
 r.mount(h(LoansList, { events: [], historyLoading: false }));
 const cardOf = name => r.find(element => element.type === 'article' && element.props['aria-label'] === 'Open ' + name);
 return { r, calls, details, cardOf, html: () => r.html(), words: () => text(r.tree) };
}
const press = node => node.props.onClick({ currentTarget: { contains: () => true }, target: { closest: () => null } });

test('cards open first in two sections, what you owe and what is owed to you, one card per name and kind; Group by is the table\'s', () => {
 const { r, words, html } = grid();
 const shown = words();
 assert.deepEqual(r.all(element => element.props?.className === 'asset-layout-switch')[0].children.map(button => [button.props['aria-label'], button.props['aria-pressed']]), [['Card view', true], ['Compact view', false]]);
 assert.ok(!html().includes('loans-table') && !html().includes('data-group'), 'no table and no Month grouping');
 // Uncle Sherzod's two open loans are one card with what he owes in all and how many there are; his mortgage is apart.
 assert.ok(shown.includes(`Uncle SherzodMoney lentBalance${usd(1500)}2 recordsDue date15 January 2027Start date5 February 2026`), shown);
 assert.ok(shown.includes(`Uncle SherzodMortgageTrackerEditDeleteBalance${usd(9000)}Due date1 January 2030Start date10 March 2025`), shown);
 assert.ok(shown.indexOf('Mortgage') < shown.indexOf('CardDebt') && shown.indexOf('CardDebt') < shown.indexOf('Money lent'), shown);
 assert.equal(r.all(element => element.props?.className === 'asset-card-grid loan-card-grid').length, 2, 'two grids while paid-off cards are folded');
 // Each section has its heading, how many cards and what they come to in the display currency.
 assert.ok(shown.includes(`What you owe2${usd(11300)}`), shown);
 assert.ok(shown.includes(`Owed to you2${usd(1800)}`), shown);
 assert.ok(shown.indexOf('What you owe') < shown.indexOf('CardDebt') && shown.indexOf('CardDebt') < shown.indexOf('Owed to you') && shown.indexOf('Owed to you') < shown.indexOf('Money lent'), shown);
 // A lone record keeps Pay and its menu on its card; a card of several has neither.
 const pays = r.all(element => element.props?.className === 'loan-row-pay').map(button => button.props['aria-label']);
 assert.deepEqual(pays, ['Record payment: Uncle Sherzod', 'Record payment: Card']);
 assert.equal(r.all(element => element.type === 'menu').length, 3, 'the mortgage, the card debt and Ali');
 // The paid-off card waits folded under the open ones.
 assert.ok(shown.includes('Paid off1') && shown.split('Uncle Sherzod').length === 3, shown);
 r.find(element => element.props?.className === 'loan-group-toggle').props.onClick(); r.update();
 assert.ok(words().split('Uncle Sherzod').length === 4 && words().includes('Due datePaid off'), words());
 // The table is one press away, grouped as before.
 r.find(element => element.props?.['aria-label'] === 'Compact view').props.onClick(); r.update();
 assert.match(html(), /loans-table/);
 assert.match(html(), /data-group="month"/);
});

test('a card of several lists each record with its dates and amount; a line opens that record\'s details', () => {
 const { r, cardOf, details, words, html, calls } = grid();
 assert.equal(r.all(element => element.type === 'article' && element.props['aria-label'] === 'Open Uncle Sherzod').length, 2);
 press(r.all(element => element.type === 'article' && element.props['aria-label'] === 'Open Uncle Sherzod')[1]); r.update();
 assert.match(html(), /loan-group-details/);
 const list = words().slice(words().indexOf('Details'));
 assert.ok(list.startsWith(`DetailsBalance${usd(1500)}TypeMoney lent10 September 2026Due date: 15 January 2027${usd(500)}Receive5 February 2026Due date: 1 March 2027For the car${usd(1000)}Receive`), list);
 assert.deepEqual(calls, []);
 // Each line is named as its record is, spelling and all.
 const lines = r.all(element => element.type === 'li' && element.props['data-clickable']);
 assert.deepEqual(lines.map(item => item.props['aria-label']), ['Open  uncle  sherzod', 'Open Uncle Sherzod']);
 assert.deepEqual(lines.map(item => item.key), ['s2', 's1']);
 const line = lines[0];
 press(line); r.update();
 assert.doesNotMatch(html(), /loan-group-details/, 'the list gives way to the record');
 assert.match(html(), /data-details="s2"/);
 details.at(-1).onClose(); r.update();
 // A card of one opens its details straight away.
 press(cardOf('Card')); r.update();
 assert.match(html(), /data-details="card"/);
 assert.doesNotMatch(html(), /loan-group-details/);
});

test('a deleted record leaves the open card\'s list, and a card with none left closes it', () => {
 const visible = [first, second];
 const view = grid(visible);
 press(view.cardOf('Uncle Sherzod')); view.r.update();
 assert.match(view.html(), /loan-group-details/);
 visible.splice(0, 2); view.r.update();
 assert.doesNotMatch(view.html(), /loan-group-details/);
});

test('money lent has Receive: a lone card, the table row and the details open its Tracker on Repayment received; a card of several opens its list, each line with its own', () => {
 const { r, calls, cardOf, details, html } = grid();
 const receives = () => r.all(element => element.props?.className === 'loan-row-receive');
 // Ali's lone card and Uncle Sherzod's card of two; the paid-off loan and what you owe have none.
 assert.deepEqual(receives().map(button => [button.props['aria-label'], text(button)]), [['Repayment received: Uncle Sherzod', 'Receive'], ['Repayment received: Ali', 'Receive']]);
 receives()[1].props.onClick();
 assert.deepEqual(calls, [['receive', 'ali']]);
 receives()[0].props.onClick(); r.update();
 assert.match(html(), /loan-group-details/, 'the card of several lists its loans first');
 const lines = receives().filter(button => button.props['aria-label'] !== 'Repayment received: Ali' && button.props['aria-label'] !== 'Repayment received: Uncle Sherzod');
 assert.deepEqual(lines.map(button => button.props['aria-label']), ['Repayment received:  uncle  sherzod']);
 const own = receives().filter(button => button.props['aria-label'] === 'Repayment received: Uncle Sherzod');
 assert.equal(own.length, 2, 'the card and the first loan of the list');
 own[1].props.onClick(); r.update();
 assert.deepEqual(calls, [['receive', 'ali'], ['receive', 's1']]);
 assert.doesNotMatch(html(), /loan-group-details/, 'the list gives way to the Tracker');
 // The details of a lone loan carry Receive too, closing them first.
 press(cardOf('Ali')); r.update();
 details.at(-1).onReceive(); r.update();
 assert.deepEqual(calls.at(-1), ['receive', 'ali']);
 assert.doesNotMatch(html(), /data-details/);
 assert.equal(details.at(-1).onPay, undefined, 'money lent is not paid');
 // The sample workspace says why it cannot be used.
 const sample = grid(undefined, { demo: true });
 const blocked = sample.r.all(element => element.props?.className === 'loan-row-receive')[1];
 blocked.props.onClick();
 assert.equal(blocked.props['aria-disabled'], true);
 assert.deepEqual(sample.calls, []);
});

test('a person is renamed on every record of the card at once; the sample workspace renames its own rows', () => {
 const records = [first, second, repaid, ali, flat];
 const { changed, records: renamed } = renameLoanPerson(records, 'Money lent', 'UNCLE sherzod', '  Uncle   Sherzod Aka ');
 assert.equal(changed, 3);
 assert.deepEqual(renamed.map(record => record.name), ['Uncle Sherzod Aka', 'Uncle Sherzod Aka', 'Uncle Sherzod Aka', 'Ali', 'Uncle Sherzod'], 'another name and the mortgage keep theirs');
 assert.equal(renamed[0].amount, 1000);
 assert.equal(renameLoanPerson(renamed, 'Money lent', 'Uncle Sherzod Aka', 'Uncle Sherzod Aka').changed, 0);
});

test('Rename in a card of several renames them together and the list keeps the new name; a viewer has no Rename', async () => {
 const renames = [];
 const { r, html } = grid(undefined, { renamePerson: async (...args) => { renames.push(args); return 2; } });
 press(r.all(element => element.type === 'article' && element.props['aria-label'] === 'Open Uncle Sherzod')[1]); r.update();
 const rename = r.find(element => element.props?.className === 'loan-group-rename');
 assert.equal(rename.props['aria-label'], 'Rename Uncle Sherzod');
 rename.props.onClick(); r.update();
 const input = r.find(element => element.type === 'input' || element.props?.['aria-label'] === 'Name');
 input.props.onChange({ target: { value: '  Uncle   Sherzod Aka ' } }); r.update();
 await r.find(element => element.type === 'form').props.onSubmit({ preventDefault() {} }); await r.flush();
 assert.deepEqual(renames, [['Money lent', 'Uncle Sherzod', 'Uncle Sherzod Aka']]);
 assert.match(html(), /<h2>Uncle Sherzod Aka<\/h2>/);
 // Saving the same name, or nothing, asks the database for nothing.
 r.find(element => element.props?.className === 'loan-group-rename').props.onClick(); r.update();
 await r.find(element => element.type === 'form').props.onSubmit({ preventDefault() {} }); await r.flush();
 assert.equal(renames.length, 1);
 const viewer = grid(undefined, { readOnly: true });
 press(viewer.r.all(element => element.type === 'article' && element.props['aria-label'] === 'Open Uncle Sherzod')[1]); viewer.r.update();
 assert.equal(viewer.r.all(element => element.props?.className === 'loan-group-rename').length, 0);
});

test('money lent repaid in parts: the plan, its next day and how many parts are left', () => {
 const planned = { ...ali, repay_amount: 100, repay_every: 'month', lent_date: '2026-10-31' };
 assert.deepEqual(lentPlan(planned), { amount: 100, every: 'month' });
 assert.equal(lentPlan({ ...planned, kind: 'Debt' }), null, 'only money lent has a plan');
 assert.equal(lentPlan({ ...planned, repay_amount: 0 }), null);
 // Lent on the last day of October: the next part is due on the last day of the next month, then the same day after.
 assert.deepEqual(lentPlanFacts(planned, 2075, '2026-11-14'), { amount: 100, every: 'month', next: '2026-11-30', payments: 21 }, 'the last part is the smaller 75');
 assert.deepEqual(lentPlanFacts(planned, 2075, '2026-12-18'), { amount: 100, every: 'month', next: '2026-12-31', payments: 21 });
 assert.equal(lentPlanFacts(planned, 300, '2026-12-31').next, '2026-12-31', 'a part due today is the next');
 assert.equal(lentPlanFacts(planned, 300, '2026-12-31').payments, 3, 'a whole number of parts gives no extra one');
 assert.equal(lentPlanFacts({ ...planned, repay_every: 'day' }, 50, '2026-10-20').next, '2026-11-01', 'before the loan began, the first part is the day after');
 assert.equal(lentPlanFacts({ ...planned, repay_every: 'week' }, 50, '2026-11-14').next, '2026-11-14');
 assert.equal(lentPlanFacts({ ...planned, repay_every: 'day' }, 50, '2026-12-18').next, '2026-12-18');
 assert.equal(lentPlanFacts(planned, 0, '2026-11-14'), null, 'nothing left, nothing expected');
 // The form sends both fields or neither, only on money lent; changing the kind clears the plan.
 const record = { ...planned, id: '17900000-0000-4000-8000-000000000001' };
 assert.equal(recordSchema.safeParse(record).success, true);
 assert.equal(recordSchema.safeParse({ ...record, repay_every: null }).success, false);
 assert.equal(recordSchema.safeParse({ ...record, kind: 'Debt', opened_on: '2026-01-01', lent_date: null, date: '2027-01-01' }).success, false);
 assert.equal(recordSchema.safeParse({ ...record, repay_amount: null, repay_every: null }).success, true);
 const moved = changeRecordKind(planned, 'Debt', '2026-11-14');
 assert.deepEqual([moved.repay_amount, moved.repay_every], [null, null]);
 const kept = changeRecordKind(ali, 'Debt', '2026-11-14');
 assert.ok(!('repay_amount' in kept) || kept.repay_amount === undefined, 'a record without a plan sends no plan, so older databases accept it');
});

test('a plan shows on the card as the next repayment, and on the person\'s list as what is expected', () => {
 const planned = { ...first, repay_amount: 100.5, repay_every: 'month' };
 const { r, words } = grid([flat, planned, second, ali]);
 assert.ok(words().includes('Next repayment5 December 2026'), words());
 press(r.all(element => element.type === 'article' && element.props['aria-label'] === 'Open Uncle Sherzod')[1]); r.update();
 assert.ok(words().includes(`${formatMoney(100.5, 'USD', 'en-US')} every month · Next: 5 December 2026 · Payments left: 10For the car`), words());
});

test('the form sets a plan from an amount and how often, and an empty amount clears it', () => {
 const r = createRenderer(), ui = stubs(), changes = [];
 let entry = { ...ali, repay_amount: null, repay_every: null };
 const { RepaymentPlanField } = r.load('components/record-dialog/repayment-plan-field.tsx', { ...ui.modules, '@/components/presentation-foundation/segmented': { Segmented: ({ options, onChange }) => h('nav', null, options.map(option => h('button', { key: option.value, 'data-every': option.value, onClick: () => onChange(option.value) }, option.label))) } });
 const view = () => h(RepaymentPlanField, { entry, onChange: plan => { changes.push(plan); entry = { ...entry, ...plan }; } });
 r.mount(view());
 assert.ok(text(r.tree).includes('Repaid in parts (optional)How oftenEvery dayEvery weekEvery month'), text(r.tree));
 r.find(element => element.props?.['data-number'] !== undefined || element.type?.displayName === 'FormattedNumberInput').props.onValueChange(100, false); r.render(view());
 r.find(element => element.props?.['data-every'] === 'week').props.onClick(); r.render(view());
 r.find(element => element.type?.displayName === 'FormattedNumberInput').props.onValueChange(0, true);
 assert.deepEqual(changes, [{ repay_amount: 100, repay_every: 'month' }, { repay_amount: 100, repay_every: 'week' }, { repay_amount: null, repay_every: null }]);
});
