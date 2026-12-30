import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { loadTS } from './helpers/load-ts.mjs';
import { language } from './helpers/component-tree.mjs';

const id = n => `54000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const wallet = id(1), bill = id(2), payment = id(3);

// The records route against a database that knows one USD cash account and records each save it is sent.
function recordsRoute() {
 const saves = [];
 const { POST } = loadTS('app/api/records/route.ts', { '@/lib/supabase': { session: async () => ({ token: 'owner', user: { id: 'owner' } }), sameOrigin: () => true, supa: async (path, init = {}) => {
  if (path.includes('/rpc/save_finance_record')) { saves.push(JSON.parse(init.body)); return Response.json([]); }
  if (path.includes('finance_records?select=id,kind,currency')) return Response.json([{ id: wallet, kind: 'Cash', currency: 'USD', account_id: null, date: '2026-01-01' }]);
  return Response.json([]);
 } } });
 const save = body => POST(new Request('https://local/api/records', { method: 'POST', body: JSON.stringify(body) }));
 return { save, saves };
}
const paid = { id: payment, name: 'QA Edit bill', kind: 'Other expense', currency: 'USD', amount: 100, quantity: 1, cost: 0, rate: 0, date: '2026-10-01', frequency: 'Once', notes: '', account_id: wallet, occurrence_record_id: bill };

test('a new payment names its schedule, and editing a saved one never sends a link change (TX-053)', async () => {
 const { save, saves } = recordsRoute();
 assert.equal((await save(paid)).status, 200);
 assert.equal(saves[0].p_record.occurrence_record_id, bill, 'Record payment names the schedule');
 // An update sends the link it has: an empty one is left out, so the stored link stays as it is (migration 119 refuses
 // a change with "A scheduled payment keeps its schedule."); a set one reaches the database, which links a payment that
 // named none and refuses to move a named one (migration 140).
 for (const occurrence_record_id of [null, bill, id(9)]) {
  assert.equal((await save({ ...paid, amount: 120, notes: 'QA note', revision: 1, occurrence_record_id })).status, 200);
  const sent = saves.at(-1);
  assert.equal(sent.p_expected_revision, 1);
  assert.equal(sent.p_record.amount, 120);
  if (occurrence_record_id === null) assert.ok(!('occurrence_record_id' in sent.p_record), 'an update leaves an empty schedule link out');
  else assert.equal(sent.p_record.occurrence_record_id, occurrence_record_id, 'a set link is sent for the database to check');
 }
});

test('an edit sends the due date a saved payment was moved to; a new payment leaves it to the database', async () => {
 const { save, saves } = recordsRoute();
 assert.equal((await save({ ...paid, revision: 1, occurrence_due_on: '2026-11-01' })).status, 200);
 assert.equal(saves.at(-1).p_record.occurrence_due_on, '2026-11-01');
 for (const body of [{ ...paid, occurrence_due_on: '2026-11-01' }, { ...paid, revision: 1, occurrence_due_on: null }, { ...paid, revision: 1, occurrence_record_id: null, occurrence_due_on: '2026-11-01' }]) {
  assert.equal((await save(body)).status, 200);
  assert.ok(!('occurrence_due_on' in saves.at(-1).p_record));
 }
 assert.equal((await save({ ...paid, revision: 1, occurrence_due_on: '1 November' })).status, 400);
});

test('a saved payment may count for the open dates near it, its own date always among them (CF-052)', () => {
 const { savedDueDates, savedSchedule, keepSavedDue } = loadTS('lib/earning-sources.ts');
 const plan = { id: bill, name: 'Salary', kind: 'Salary', currency: 'USD', amount: 100, date: '2026-08-05', frequency: 'Monthly', end_date: null };
 const saved = { ...paid, kind: 'Salary', date: '2026-12-30', earning_source_id: bill, earning_due_on: '2026-12-05', occurrence_due_on: '2026-12-05', payment_type: 'regular' };
 const settled = (due_on, transaction_id, status = 'paid') => ({ record_id: bill, due_on, status, transaction_id });
 const earlier = ['2026-10-05', '2026-11-05'].map(day => settled(day, id(8)));
 assert.deepEqual(savedDueDates(plan, saved, [...earlier, settled('2026-12-05', payment)]), { choices: ['2026-12-05', '2027-01-05'], recorded: [] });
 // Moved to January, December is on offer again.
 assert.deepEqual(savedDueDates(plan, { ...saved, occurrence_due_on: '2027-01-05' }, [...earlier, settled('2027-01-05', payment)]).choices, ['2026-12-05', '2027-01-05']);
 // Another payment settled December: marked as paid. A skipped January is passed over.
 assert.deepEqual(savedDueDates(plan, saved, [...earlier, settled('2026-12-05', id(9)), settled('2027-01-05', null, 'dismissed')]), { choices: ['2026-12-05', '2027-02-05'], recorded: ['2026-12-05'] });
 // A date far from the day it was paid still shows.
 assert.equal(savedDueDates(plan, { ...saved, occurrence_due_on: '2026-08-05' }, earlier).choices[0], '2026-08-05');
 // Only while the form names the source it was saved with.
 assert.equal(savedSchedule(saved, saved, [plan]), plan);
 assert.equal(savedSchedule({ ...saved, earning_source_id: id(7) }, saved, [plan]), null);
 assert.equal(savedSchedule({ ...saved, payment_type: 'bonus' }, saved, [plan]), null);
 assert.equal(savedSchedule(saved, undefined, [plan]), null);
 // Its own source chosen again brings the saved date back; another source keeps its own.
 const january = { ...saved, earning_due_on: '2027-01-05', occurrence_due_on: '2027-01-05' };
 assert.deepEqual(keepSavedDue({ earning_source_id: bill, earning_due_on: '2026-12-05' }, january), { earning_source_id: bill, earning_due_on: '2027-01-05', occurrence_due_on: '2027-01-05' });
 assert.deepEqual(keepSavedDue({ earning_source_id: id(7), earning_due_on: '2026-12-05' }, january), { earning_source_id: id(7), earning_due_on: '2026-12-05' });
});

test('a saved payment keeps its schedule in the form: no field, no reset, no phantom unsaved change (TX-053, TX-055)', () => {
 let effect = null;
 const changes = [];
 const { ScheduledPaymentField } = loadTS('components/presentation-foundation/scheduled-payment-field.tsx', {
  react: { ...React, useEffect: run => { effect = run; } },
  '@/components/language-provider': language('en'),
 });
 const schedule = { id: bill, name: 'QA Edit bill', kind: 'Other expense', currency: 'USD', amount: 100, frequency: 'Monthly', date: '2026-09-01' };
 // Saved: nothing offered (the expense form offers none once saved) and nothing cleared.
 assert.equal(ScheduledPaymentField({ schedules: [], value: bill, saved: true, onChange: value => changes.push(value) }), null);
 effect();
 assert.deepEqual(changes, []);
 // New: a choice that no longer fits is still cleared, and a fitting one is offered.
 assert.equal(ScheduledPaymentField({ schedules: [], value: bill, onChange: value => changes.push(value) }), null);
 effect();
 assert.deepEqual(changes, [null]);
 assert.notEqual(ScheduledPaymentField({ schedules: [schedule], value: bill, onChange: value => changes.push(value) }), null);
});

test('a receipt may be recorded against an earlier open date or the next one, for a salary paid early', () => {
 const { scheduleDueChoices } = loadTS('lib/earning-sources.ts');
 const monthly = { date: '2026-08-01', frequency: 'Monthly', recurrence_days: null, end_date: null };
 // Paid on 24 October with 1 October already recorded: 1 November, the salary that came early, is on offer.
 assert.deepEqual(scheduleDueChoices(monthly, '2026-10-24', new Set(['2026-08-01', '2026-10-01'])), ['2026-09-01', '2026-11-01']);
 // Only the next open date: a recorded 1 November is passed over for 1 December.
 assert.deepEqual(scheduleDueChoices(monthly, '2026-10-24', new Set(['2026-08-01', '2026-09-01', '2026-10-01', '2026-11-01'])), ['2026-12-01']);
 // Never before the schedule starts or after it ends.
 assert.deepEqual(scheduleDueChoices({ ...monthly, end_date: '2026-10-31' }, '2026-10-24', new Set()), ['2026-08-01', '2026-09-01', '2026-10-01']);
 const yearly = { date: '2025-03-15', frequency: 'Yearly', recurrence_days: null, end_date: null };
 assert.deepEqual(scheduleDueChoices(yearly, '2026-02-20', new Set(['2025-03-15'])), ['2026-03-15']);
});

test('a receipt starts on its month\'s open due date, else the closest open one (CF-043, CF-050)', () => {
 const { openEarningDue, recordedDueChoices, earningPlan } = loadTS('lib/earning-sources.ts');
 const weekly = { id: id(4), name: 'QA Salary Weekly', kind: 'Salary', currency: 'USD', mode: 'fixed', archived: false, amount: 500, frequency: 'Weekly', recurrence_days: null, start_date: '2026-10-02', end_date: null, linked_record_id: null };
 const monthly = { ...weekly, frequency: 'Monthly', start_date: '2026-08-05' };
 // December recorded: a receipt on 30 December starts on 5 January; with December open, on 5 December.
 const recorded = new Set(['2026-08-05', '2026-09-05', '2026-10-05', '2026-11-05', '2026-12-05']);
 assert.equal(openEarningDue(monthly, '2026-12-30', recorded), '2027-01-05');
 assert.equal(openEarningDue(monthly, '2026-12-30', new Set([...recorded].slice(0, 4))), '2026-12-05');
 // This month's date is suggested before it is due, also while last month's is open.
 assert.equal(openEarningDue(monthly, '2026-12-02', new Set([...recorded].slice(0, 3))), '2026-12-05');
 // This month recorded and last month's open: the closer of the two neighbours.
 const gap = new Set(['2026-10-05', '2026-12-05']);
 assert.equal(openEarningDue(monthly, '2026-12-30', gap), '2027-01-05');
 assert.equal(openEarningDue(monthly, '2026-12-06', gap), '2027-01-05');
 // A yearly payment that came a little late pays the date just missed, not next year's.
 const yearly = { ...weekly, frequency: 'Yearly', start_date: '2025-03-15' };
 assert.equal(openEarningDue(yearly, '2026-04-03', new Set(['2025-03-15'])), '2026-03-15');
 // Weekly: the month's earliest open week first, so no week is left open beside a paid one.
 assert.equal(openEarningDue(weekly, '2026-10-09', new Set(['2026-10-09'])), '2026-10-02');
 assert.equal(openEarningDue(weekly, '2026-10-09', new Set()), '2026-10-02');
 assert.equal(openEarningDue(weekly, '2026-10-09', new Set(['2026-10-02', '2026-10-09'])), '2026-10-16');
 // A day late across a month's end: still the week it was late for, not next week's.
 assert.equal(openEarningDue({ ...weekly, start_date: '2026-11-16' }, '2026-12-01', new Set(['2026-11-16', '2026-11-23'])), '2026-11-30');
 // A plan that ended with every date recorded: the period it was received in.
 assert.equal(openEarningDue({ ...monthly, end_date: '2026-12-31' }, '2026-12-30', recorded), '2026-12-05');
 // A further part of a recorded payment may still name its date; an open or skipped one is not offered as recorded.
 const further = (settled, paid = settled) => recordedDueChoices(earningPlan(monthly), '2026-12-31', settled, paid);
 assert.deepEqual(further(recorded), ['2026-12-05']);
 // January's first part came on 30 December: its second part may name January too.
 assert.deepEqual(further(new Set([...recorded, '2027-01-05'])), ['2026-12-05', '2027-01-05']);
 assert.deepEqual(further(recorded, new Set()), []);
 assert.deepEqual(further(new Set()), []);
 // Variable income has no due date.
 assert.equal(openEarningDue({ ...weekly, mode: 'variable' }, '2026-10-09', new Set()), null);
});
