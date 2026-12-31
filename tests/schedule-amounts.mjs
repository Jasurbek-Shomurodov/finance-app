import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { loadTS } from './helpers/load-ts.mjs';
import { createRenderer, hostModule, language } from './helpers/component-tree.mjs';
const { amountMonths, amountStart, earlierAmounts, scheduleCurrencies, scheduleDraft, scheduleIn, scheduleToSave, withEarlierAmounts } = loadTS('lib/schedule-amounts.ts');
const { assetMonthlyIncome, estimatedCashFlow, monthly, scheduledByKey } = loadTS('lib/finance.ts');
const { marketEntry } = loadTS('lib/market.ts');
const { monthlyIncomeCards } = loadTS('lib/monthly-income-cards.ts');
const { upcomingPayments, withExtraPayments } = loadTS('lib/planning.ts');
const { monthOccurrences, recurringSummary } = loadTS('lib/recurring.ts');
const { scheduleTrack } = loadTS('lib/recurring-history.ts');
const { inScheduleCurrency } = loadTS('lib/schedule-currency.ts');

// A recurring amount changed for January leaves December and every month before it as they were (31 December 2026).
const club = { id: 'club', name: 'Game club', kind: 'Other income', currency: 'USD', amount: 1500, quantity: 1, cost: 0, rate: 0, date: '2026-10-01', frequency: 'Monthly', notes: '' };
const change = (stored, month, patch) => { const saved = scheduleToSave({ ...scheduleDraft(stored, month), ...patch }, stored); delete saved.amount_from; return saved; };
const changed = change(club, '2027-01', { amount: 1200 });
const amounts = (record, months = ['2026-10', '2026-11', '2026-12', '2027-01', '2027-02']) => months.map(month => scheduleIn(record, month).amount);

test('a new amount counts from the month it was changed for, and earlier months keep theirs', () => {
 assert.deepEqual(changed.earlier_amounts, [{ until: '2027-01-01', amount: 1500, currency: 'USD' }]);
 assert.deepEqual(amounts(changed), [1500, 1500, 1500, 1200, 1200]);
 assert.equal(scheduleIn(changed).amount, 1200, 'with no month asked for, the newest');
 assert.equal(scheduleIn(club, '2026-10'), club);
 const twice = change(changed, '2027-03', { amount: 1300.55 });
 assert.deepEqual(amounts(twice, ['2026-12', '2027-01', '2027-02', '2027-03']), [1500, 1200, 1200, 1300.55]);
 assert.deepEqual(amounts(change(twice, '2026-11', { amount: 900 })), [1500, 900, 900, 900, 900], 'a change gives way to a later one made from an earlier month');
 assert.deepEqual(change(changed, '2026-10', { amount: 1000 }).earlier_amounts, [], 'from the first month, every month changes');
 assert.deepEqual(change(changed, '2027-01', { amount: 1500 }).earlier_amounts, [], 'changed back, nothing is left to keep');
 assert.deepEqual(change(changed, '2026-12', { amount: 1200 }).earlier_amounts, [{ until: '2026-12-01', amount: 1500, currency: 'USD' }], 'the newest amount may start earlier');
});

test('a form opened on an earlier month changes no amount unless one is typed', () => {
 const draft = scheduleDraft(changed, '2026-12');
 assert.equal(draft.amount, 1500);
 const saved = scheduleToSave({ ...draft, name: 'Club' }, changed);
 assert.deepEqual([saved.name, saved.amount, saved.amount_from, saved.shown_month], ['Club', 1200, undefined, undefined]);
 assert.deepEqual(saved.earlier_amounts, changed.earlier_amounts);
 assert.equal(scheduleToSave({ ...draft, amount: 1600 }, changed).amount_from, '2026-12-01');
 assert.equal(scheduleToSave({ ...draft, amount: 1600, amount_from: '2026-11' }, changed).amount_from, '2026-11-01');
 assert.equal(scheduleToSave(club).amount, 1500, 'a new schedule has nothing earlier');
 const months = amountMonths('2026-10-01', '2027-01', '2026-12-31');
 assert.deepEqual([months[0], months.at(-1)], ['2026-10', '2028-01']);
 assert.equal(amountStart({ ...scheduleDraft(club, '2027-01'), amount: 1200 }, club), '2027-01-01');
 assert.equal(amountStart(scheduleDraft(changed, '2026-12'), changed), '2026-10-01');
});

test('the sample workspace keeps the list as the database does', () => {
 assert.deepEqual(withEarlierAmounts({ ...club, name: 'New name', amount: 1200 }, changed, undefined, '2027-02-01').earlier_amounts, changed.earlier_amounts);
 assert.deepEqual(withEarlierAmounts({ ...club, amount: 1000 }, club, undefined, '2026-12-31').earlier_amounts, [{ until: '2026-12-01', amount: 1500, currency: 'USD' }]);
 assert.deepEqual(earlierAmounts(club, { amount: 1, currency: 'USD' }, '2026-01-01'), []);
});

test('Recurring, reminders, details and totals read each month at its own amount, for incomes and bills', () => {
 for (const kind of ['Other income', 'Living expense']) {
  const record = { ...changed, kind }, paid = [{ id: 'o', record_id: 'club', due_on: '2026-12-01', status: 'paid', transaction: { amount: 0, date: '2026-12-01', currency: 'USD' } }];
  const [december] = monthOccurrences([record], paid, '2026-12', '2026-12-31'), [january] = monthOccurrences([record], paid, '2027-01', '2026-12-31');
  assert.deepEqual([december.amount, december.recorded, december.record.amount, january.amount], [1500, 0, 1500, 1200]);
  assert.equal(recurringSummary([january], amount => amount)[kind === 'Other income' ? 'income' : 'expense'].remaining, 1200);
  assert.deepEqual(upcomingPayments([record], paid, '2026-12-31', '2027-01-31').map(item => [item.date, item.amount]), [['2026-10-01', 1500], ['2026-11-01', 1500], ['2027-01-01', 1200]]);
  const track = scheduleTrack(january, { records: [record], occurrences: paid }, '2026-12-31', 6);
  assert.deepEqual(track.points.slice(0, 4).map(point => point.scheduled), [1500, 1500, 1500, 1200]);
  assert.equal(track.scheduled, 4500);
 }
});

test('estimates, budgets and income cards count the month asked for, also in the display currency', () => {
 assert.deepEqual([monthly(changed, '2026-12'), monthly(changed, '2027-01'), monthly(changed)], [1500, 1200, 1200]);
 assert.deepEqual([monthly({ ...changed, frequency: 'Yearly' }, '2026-12'), monthly({ ...changed, frequency: 'Weekly' }, '2026-12')], [125, 7500]);
 assert.equal(scheduledByKey([changed], '2026-12', () => true, amount => amount).get('Other income'), 1500);
 assert.equal(monthlyIncomeCards([changed], '2026-12', [], '2026-12-31')[0].amount, 1500);
 const business = { ...club, id: 'b', kind: 'Business', frequency: 'Once', estimated_monthly_income: 1500 }, plan = { ...changed, kind: 'Business income', business_id: 'b' };
 assert.deepEqual(['2026-12', '2027-01'].map(month => assetMonthlyIncome([business, plan], business, month)), [1500, 1200]);
 const market = { quotes: {}, rates: { USD: 1, UZS: 12000 } };
 const inUzs = marketEntry(changed, 'UZS', market);
 assert.deepEqual(['2026-12', '2027-01'].map(month => estimatedCashFlow([inUzs], month).otherIncome), [18000000, 14400000]);
});

test('a schedule that changed currency keeps each month in its own, and its payments count there', async () => {
 const record = change(club, '2027-01', { amount: 15000000, currency: 'UZS' });
 const currencies = scheduleCurrencies([record]);
 const paid = [{ id: 'o', record_id: 'club', due_on: '2026-12-01', status: 'paid', transaction: { amount: 12000000, date: '2026-12-01', currency: 'UZS' } }];
 const counted = await inScheduleCurrency(paid, [{ id: 'x', occurrence_record_id: 'club', occurrence_due_on: '2026-12-01', amount: 100, currency: 'USD', date: '2026-12-02' }], currencies, async () => 1 / 12000);
 const [item] = monthOccurrences([record], withExtraPayments(counted.occurrences, counted.payments, currencies), '2026-12', '2026-12-31');
 assert.deepEqual([item.amount, item.record.currency, item.recorded], [1500, 'USD', 1100]);
 assert.equal(marketEntry(record, 'EUR', { quotes: {}, rates: { USD: 1 } }), null, 'no rate, no figure');
 assert.equal(scheduledByKey([record], '2026-12', () => true, (amount, from) => from + amount).get('Other income'), '0USD1500');
});

// The forms: Recurring's Edit on January, then on December.
const words = language('en-US');
const uiStubs = { '@/components/language-provider': words, '@/components/ui/native-select': hostModule(), '@/components/ui/button': hostModule(), '@/components/ui/input': hostModule(), '@/components/ui/dialog': hostModule(),
 '@/components/presentation-foundation/date-picker': hostModule(), '@/components/presentation-foundation/formatted-number-input': hostModule(), '@/components/presentation-foundation/currency-select': hostModule(), '@/components/presentation-foundation/info-hint': hostModule(),
 '@/components/presentation-foundation/schedule-fields': hostModule(), '@/components/presentation-foundation/month-day-field': hostModule(), '@/components/presentation-foundation/form-footer': hostModule(), '@/components/presentation-foundation/error-popup': hostModule(),
 '@/components/discard-changes': { useDiscardChanges: () => ({ close() {}, confirmation: null }) }, '@/components/display-money': { useDisplayMoney: () => ({}) } };
async function editSource(schedule, month, act) {
 const saves = [], r = createRenderer();
 const { IncomeSourceEditor } = r.load('components/income-sources-panel.tsx', uiStubs);
 const source = { id: 'club', schedule_id: 'club', name: 'Game club', kind: 'Other income', currency: 'USD', mode: 'fixed', archived: false, amount: schedule.amount, frequency: 'Monthly', recurrence_days: null, start_date: '2026-10-01', end_date: null, linked_record_id: null, shown_month: month };
 r.mount(React.createElement(IncomeSourceEditor, { initial: source, currencies: ['USD'], records: [schedule], save: async value => { saves.push(value); }, close() {} }));
 const amount = () => r.find(node => node.type === 'FormattedNumberInput').props;
 const from = () => r.all(node => node.type === 'NativeSelect').find(node => /^\d{4}-\d{2}$/.test(node.props.value))?.props;
 const shown = amount().value;
 act({ from, type: value => { amount().onValueChange(value); r.update(); }, pick: value => { from().onChange({ target: { value } }); r.update(); } });
 r.find(node => node.type === 'form').props.onSubmit({ preventDefault() {} });
 await r.flush();
 return { shown, saved: saves[0] };
}

test('the income source editor opens on the month shown and starts a new amount there, or in the month picked', async () => {
 const january = await editSource(club, '2027-01', ({ from, type }) => { assert.equal(from(), undefined); type(1200); assert.equal(from().value, '2027-01'); });
 assert.deepEqual([january.shown, january.saved.amount, january.saved.amount_from], [1500, 1200, '2027-01-01']);
 const picked = await editSource(club, '2027-01', ({ type, pick }) => { type(1200); pick('2026-12'); });
 assert.equal(picked.saved.amount_from, '2026-12-01');
 const december = await editSource(changed, '2026-12', () => {});
 assert.deepEqual([december.shown, december.saved.amount, december.saved.amount_from], [1500, 1200, undefined], 'saved untouched, the newest amount stays');
});

test('Edit opens a schedule on the month on screen, and the records route passes the month a new amount starts', async () => {
 const { recordForms } = loadTS('components/workspace/state/record-forms.ts'), opened = [];
 const forms = recordForms({ editable: () => true, setError() {}, setRecordKinds() {}, setEditing: entry => opened.push(entry), setEditingIncomeSource: source => opened.push(source), sources: [{ id: 'src', schedule_id: 'fixed' }], storedRecord: record => record, categories: [], removedKinds: [] });
 forms.editRecord(changed, '2026-12');forms.editRecord({ ...changed, id: 'fixed' }, '2027-01');forms.editRecord({ ...club, frequency: 'Once' });
 assert.deepEqual([opened[0].amount, opened[0].shown_month, opened[1].shown_month, opened[2].shown_month], [1500, '2026-12', '2027-01', undefined]);
 const sent = [], id = '87000000-0000-4000-8000-000000000001';
 const { POST } = loadTS('app/api/records/route.ts', { '@/lib/supabase': { session: async () => ({ token: 'owner', user: { id: 'owner' } }), sameOrigin: () => true, supa: async (path, init = {}) => { if (path.includes('/rpc/save_finance_record')) sent.push(JSON.parse(init.body).p_record); return Response.json([]); } } });
 const save = async body => (await POST(new Request('https://local/api/records', { method: 'POST', body: JSON.stringify(body) }))).status;
 const body = { ...scheduleToSave({ ...scheduleDraft(club, '2027-01'), amount: 1200 }, club), id, revision: 1 };
 assert.equal(await save(body), 200);
 assert.deepEqual([sent[0].amount, sent[0].amount_from, 'earlier_amounts' in sent[0]], [1200, '2027-01-01', false]);
 assert.equal(await save({ ...body, amount_from: '2027-01-15' }), 400);
});

test('a payment for a month before a currency change is saved in the currency that month had', async () => {
 const uuid = n => `87000000-0000-4000-8000-00000000000${n}`, rent = { ...change({ ...club, kind: 'Rent expense' }, '2027-01', { amount: 20000000, currency: 'UZS' }), id: uuid(1) };
 const { paymentDraft, paymentSave, planPayment } = loadTS('lib/payment-plan.ts');
 const plan = planPayment({ recordId: rent.id, date: '2026-12-01' }, { records: [rent], occurrences: [] }, '2027-01-02');
 assert.deepEqual([plan.amount, plan.target.currency], [1500, 'USD']);
 const draft = paymentDraft(plan, uuid(2), uuid(3), '2027-01-02');
 const sent = [], rates = [];
 const pay = async (accountCurrency, data) => {
  const { POST } = loadTS('app/api/planning/route.ts', { '@/lib/official-rate': { loadOfficialRate: async (...pair) => { rates.push(pair.slice(0, 2)); return { rate: 0.0001, effective_date: '2027-01-02' }; } }, '@/lib/notify-action': { queueMilestoneCheck() {} }, '@/lib/supabase': { session: async () => ({ token: 'owner', user: { id: 'owner' } }), sameOrigin: () => true, supa: async (path, init = {}) => {
   if (path.includes('/rpc/')) { if (init.body) { const body = JSON.parse(init.body); if (body.p_data) sent.push(body.p_data); } return Response.json({ ok: true }); }
   return Response.json(path.includes('id=in.(') ? [rent, { id: uuid(3), kind: 'Cash', currency: accountCurrency, amount: 1 }] : []);
  } } });
  return (await POST(new Request('https://local/api/planning', { method: 'POST', body: JSON.stringify({ action: 'occurrence', data }) }))).status;
 };
 const body = paymentSave(plan, draft, null).data;
 assert.ok(!('currency' in body));
 assert.equal(await pay('USD', body), 200);
 assert.deepEqual([sent.at(-1).currency, sent.at(-1).amount, rates.length], ['USD', 1500, 0]);
 assert.equal(await pay('UZS', body), 409, 'a UZS account needs the day\'s rate, never 1,500 UZS');
 assert.equal(await pay('UZS', { ...body, exchange_rate: 0.0001 }), 200);
 assert.deepEqual([sent.at(-1).currency, sent.at(-1).account_exchange_rate, rates.at(-1)], ['USD', 0.0001, ['UZS', 'USD']]);
 assert.equal(await pay('UZS', { ...body, date: '2027-01-01', amount: 20000000 }), 200);
 assert.equal(sent.at(-1).currency, undefined);
 assert.equal(paymentSave(plan, { ...draft, due: '2027-01-01' }, null).data.currency, 'USD', 'another due date keeps the currency the form showed');
});

test('a report counts a schedule in the currency it has that month', () => {
 const { expectedMonthlyIncome } = loadTS('lib/report-figures.ts'), record = change(club, '2027-01', { amount: 20000000, currency: 'UZS' });
 const span = { start: '2026-12-01', end: '2026-12-31' };
 assert.deepEqual(['USD', 'UZS'].map(currency => expectedMonthlyIncome([], [record], currency, '2026-12', span)), [1500, 0]);
});
