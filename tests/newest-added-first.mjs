import test from 'node:test';
import assert from 'node:assert/strict';
import { loadTS } from './helpers/load-ts.mjs';

// One order for every list of transactions and account activity: the later day first, and within a day the one added
// last first (`created_at`), never by name, kind or a random id. Each case below adds the day's rows with ids that sort
// the other way, so an order by id or name fails.
const { newestRecordFirst, oldestRecordFirst, newestFirstBy, newestOf } = loadTS('lib/record-dates.ts');
const { accountActivityPage } = loadTS('lib/account-activity-page.ts');
const { latestActivity } = loadTS('lib/account-story.ts');
const { drillTransactions } = loadTS('lib/cash-flow-drill.ts');
const { accountOperations } = loadTS('lib/cash-flow-operations.ts');
const { untracedTransfers } = loadTS('lib/cash-flow-untraced.ts');
const { principalPayments } = loadTS('lib/cash-flow-principal.ts');
const { schedulePayments } = loadTS('lib/cash-flow-schedule.ts');
const { goalEventsIn } = loadTS('lib/cash-flow-goal.ts');
const { categoryMonth } = loadTS('lib/budget-details.ts');
const { reportLedger } = loadTS('lib/business-report.ts');
const { suggestedPaymentAccount } = loadTS('lib/payment-account.ts');
const { latestPaymentCategory } = loadTS('lib/mortgage-payment-edit.ts');
const { filterRecords, emptyRecordFilters } = loadTS('lib/record-filters.ts');
const { lastTransferTarget } = loadTS('lib/asset-movements.ts');

const base = { frequency: 'Once', notes: '', quantity: 1, cost: 0, rate: 0, currency: 'USD' };
const tx = (id, name, kind, amount, date, created_at, extra = {}) => ({ ...base, id, name, kind, amount, date, created_at, ...extra });
const at = time => `2026-12-03T${time}:00Z`;
const card = { ...base, id: 'card', name: 'Card', kind: 'Cash', amount: 1000, date: '2026-01-01' };
const save = { ...base, id: 'save', name: 'Savings', kind: 'Cash', amount: 0, date: '2026-01-01' };
// Three transactions of 3 December, added in this order; ids sort the other way round.
const day = [
 tx('c-salary', 'Salary', 'Salary', 3000, '2026-12-03', at('08:00'), { account_id: 'card' }),
 tx('b-market', 'Market', 'Living expense', 40, '2026-12-03', at('12:00'), { account_id: 'card' }),
 tx('a-wife', 'Dildora Wife', 'Living expense', 100, '2026-12-03', at('18:00'), { account_id: 'card' }),
];
const yesterday = tx('z-old', 'Yesterday', 'Living expense', 5, '2026-12-02', at('23:00'), { account_id: 'card' });
const added = ['a-wife', 'b-market', 'c-salary'];

test('the shared order: day, then latest added, then id; the oldest-first order is its exact reverse', () => {
 const rows = [yesterday, ...day];
 assert.deepEqual([...rows].sort(newestRecordFirst).map(row => row.id), [...added, 'z-old']);
 assert.deepEqual([...rows].sort(oldestRecordFirst).map(row => row.id), ['z-old', ...[...added].reverse()]);
 // Rows without a creation time (older reads, the sample workspace) still keep one order between reads.
 const bare = [{ id: 'a', date: '2026-12-03' }, { id: 'b', date: '2026-12-03' }, { id: 'c', date: null }];
 assert.deepEqual([...bare].sort(newestRecordFirst).map(row => row.id), ['b', 'a', 'c'], 'undated rows go last');
 const byOccurred = newestFirstBy(row => ({ date: row.occurred_on, created_at: row.created_at, id: row.id }));
 assert.deepEqual([{ id: 'x', occurred_on: '2026-12-03', created_at: at('01:00') }, { id: 'y', occurred_on: '2026-12-03', created_at: at('02:00') }].sort(byOccurred).map(row => row.id), ['y', 'x']);
 assert.equal(newestOf(day)?.id, 'a-wife');
 assert.equal(newestOf([]), undefined);
 assert.deepEqual(day.map(row => row.id), ['c-salary', 'b-market', 'a-wife'], 'newestOf leaves the list as it was');
});

test('Accounts › Recent activity lists a day’s rows newest added first, whatever their kind', () => {
 const transfer = { id: 'a-op', action: 'transfer', account_id: 'card', target_id: 'save', occurred_on: '2026-12-03', created_at: at('10:00') };
 const movement = { id: 'a-move', kind: 'transfer', source_id: 'card', target_id: 'save', occurred_on: '2026-12-03', created_at: at('19:00') };
 const link = { id: 'a-link', account_id: 'card', amount: 10, created_at: at('15:00'), investment_history: { occurred_on: '2026-12-03', record_id: 'x', event_type: 'contribution' } };
 const page = accountActivityPage({ activity: [transfer], movements: [movement], records: [card, yesterday, ...day], investmentLinks: [link] }, 1);
 assert.deepEqual(page.cashFlow.map(item => item.row.id), ['a-wife', 'a-link', 'b-market', 'c-salary', 'z-old'], 'Dildora Wife, added last, leads its day');
 // The page is cut in this order too: eleven rows of one day keep the ten added last on page one.
 const many = Array.from({ length: 11 }, (_, index) => tx(`r${index}`, 'Row', 'Living expense', 1, '2026-12-03', at(`0${index % 10}:${String(index).padStart(2, '0')}`), { account_id: 'card' }));
 const first = accountActivityPage({ activity: [], records: many }, 1), second = accountActivityPage({ activity: [], records: many }, 2);
 assert.deepEqual(second.records.map(row => row.id), ['r0'], 'the first one added is the one left for page two');
 assert.equal(first.records[0].id, 'r9');
});

test('an account’s latest activity leads with the transaction added last (the dashboard card: tests/coverage-dashboard-cards.mjs)', () => {
 const operation = { id: 'a-op', action: 'transfer', account_id: 'card', target_id: 'save', amount: 5, received: 5, occurred_on: '2026-12-03', created_at: at('09:00') };
 assert.deepEqual(latestActivity('card', { records: [card, save, yesterday, ...day], activity: [operation], movements: [] }, 5).map(row => row.id), ['a-wife', 'b-market', 'a-op', 'c-salary', 'z-old']);
});

test('Cash flow drill-downs list a day’s transactions and operations newest added first', () => {
 const context = (records, activity = [], extra = {}) => ({ data: { records: [card, save, ...records], activity, movements: [], investmentLinks: [] }, splits: [], months: ['2026-12'], currency: 'USD', today: '2026-12-31', rates: { USD: 1 }, t: key => key, ...extra });
 assert.deepEqual(drillTransactions({ side: 'account', key: 'card' }, context(day)).map(row => row.id), added, 'an account');
 assert.deepEqual(drillTransactions({ side: 'expense', key: 'Living expense' }, context(day)).map(row => row.id), ['a-wife', 'b-market'], 'a category');
 assert.deepEqual(drillTransactions({ side: 'merchant', key: 'Market', income: false }, context([...day, tx('d-market', 'Market', 'Living expense', 9, '2026-12-03', at('20:00'))])).map(row => row.id), ['d-market', 'b-market'], 'a merchant');
 const ops = [
  { id: 'z-first', action: 'transfer', account_id: 'card', target_id: 'save', amount: 10, received: 9, fee: 0, occurred_on: '2026-12-03', created_at: at('08:00') },
  { id: 'a-second', action: 'transfer', account_id: 'card', target_id: 'save', amount: 20, received: 18, fee: 0, occurred_on: '2026-12-03', created_at: at('09:00') },
 ];
 assert.deepEqual(accountOperations('card', context([], ops)).map(row => row.id), ['a-second', 'z-first'], 'an account’s transfers');
 assert.deepEqual(untracedTransfers('card', context([], ops)).map(row => row.operation.id), ['a-second', 'z-first'], 'Not traced');
 const repayments = [
  { id: 'z-paid', action: 'repayment', account_id: 'card', target_id: 'loan', amount: 50, received: 50, fee: 0, occurred_on: '2026-12-03', created_at: at('07:00') },
  { id: 'a-paid', action: 'repayment', account_id: 'card', target_id: 'loan', amount: 60, received: 60, fee: 0, occurred_on: '2026-12-03', created_at: at('11:00') },
 ];
 assert.deepEqual(principalPayments('loan', context([{ ...base, id: 'loan', name: 'Loan', kind: 'Loan', amount: 900, date: '2027-01-01' }], repayments)).map(row => row.id), ['a-paid', 'z-paid'], 'a debt’s principal');
 const paid = day.map(row => ({ ...row, occurrence_record_id: 'rent', occurrence_due_on: '2026-12-01' }));
 assert.deepEqual(schedulePayments({ side: 'schedule', key: 'rent', date: '2026-12-01' }, context(paid)).map(row => row.id), added, 'a schedule’s payments');
 const goalEvents = [
  { id: 'z-add', goal_id: 'trip', event_type: 'contribution', occurred_on: '2026-12-03', created_at: at('08:00'), delta: 1, balance: 1, notes: '', source_name: null, operation_id: null },
  { id: 'a-add', goal_id: 'trip', event_type: 'contribution', occurred_on: '2026-12-03', created_at: at('09:00'), delta: 1, balance: 2, notes: '', source_name: null, operation_id: null },
 ];
 assert.deepEqual(goalEventsIn('trip', context([], [], { goalEvents, data: { records: [card], activity: [], goals: [{ id: 'trip', currency: 'USD' }] } })).map(row => row.event.id), ['a-add', 'z-add'], 'a goal’s additions');
});

test('Budget and the business ledger list a day’s payments newest added first', () => {
 const month = categoryMonth({ records: day, investmentLinks: [] }, 'Living expense', '2026-12', { splits: [], today: '2026-12-31', currency: 'USD', rates: { USD: 1 } });
 assert.deepEqual(month.payments.map(row => row.id), ['a-wife', 'b-market']);
 const owned = day.map(row => ({ ...row, business_id: 'shop' }));
 const ledger = reportLedger({ records: owned, investmentLinks: [] }, [], { from: '2026-12-01', to: '2026-12-31' }, 'USD', '2026-12-31', { USD: 1 });
 assert.deepEqual(ledger.lines.map(row => row.id), added);
});

test('what was used last is the one added last on a day: payment account, mortgage category, transfer target', () => {
 const loan = { ...base, id: 'loan', name: 'Loan', kind: 'Loan', amount: 900, date: '2027-01-01' };
 const activity = [
  { id: 'a', account_id: 'card', target_id: 'loan', occurred_on: '2026-12-03', created_at: at('08:00') },
  { id: 'b', account_id: 'save', target_id: 'loan', occurred_on: '2026-12-03', created_at: at('09:00') },
 ];
 assert.equal(suggestedPaymentAccount([card, save], loan, [], activity), 'save');
 assert.equal(suggestedPaymentAccount([card, save], loan, [], [...activity].reverse()), 'save', 'whatever order the rows came in');
 const home = { name: 'Home', currency: 'USD' };
 const payments = [
  tx('b-pay', 'Home', 'Living expense', 500, '2026-12-03', at('08:00'), { mortgage_payment_id: 'm1' }),
  tx('a-pay', 'Home', 'Charity', 500, '2026-12-03', at('09:00'), { mortgage_payment_id: 'm2' }),
 ];
 assert.equal(latestPaymentCategory(payments, home).kind, 'Charity');
 const movements = [
  { id: 'b', kind: 'transfer', source_id: 'card', target_id: 'save', occurred_on: '2026-12-03', created_at: at('09:00') },
  { id: 'a', kind: 'transfer', source_id: 'card', target_id: 'other', occurred_on: '2026-12-03', created_at: at('08:00') },
 ];
 const other = { ...save, id: 'other', name: 'Other' };
 assert.equal(lastTransferTarget(movements, 'card', [card, save, other]), 'save');
});

test('the records table filter keeps the order in both directions', () => {
 const newest = filterRecords([yesterday, ...day], emptyRecordFilters, 'en').map(row => row.id);
 assert.deepEqual(newest, [...added, 'z-old']);
 const oldest = filterRecords([yesterday, ...day], { ...emptyRecordFilters, order: 'oldest' }, 'en').map(row => row.id);
 assert.deepEqual(oldest, ['z-old', ...[...added].reverse()]);
});
