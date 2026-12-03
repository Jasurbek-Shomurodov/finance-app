import test from 'node:test';
import assert from 'node:assert/strict';
import { loadTS } from './helpers/load-ts.mjs';
const { amortizedPayment, suggestedPayment, loanSchedule, monthsBetweenDays, loanTermsOf, changeLoanTerms, paymentTooSmall } = loadTS('lib/loan-terms.ts');

const near = (actual, expected, digits = 2) => assert.ok(Math.abs(actual - expected) < 10 ** -digits, `${actual} ≠ ${expected}`);

test('the level payment follows the annuity formula, and splits evenly without interest', () => {
 near(amortizedPayment(200000, 6, 360), 1199.10);
 near(amortizedPayment(18500, 5.4, 36), 557.79);
 assert.equal(amortizedPayment(12000, 0, 24), 500);
});

test('the filled-in payment is a whole amount rounded up, so the term still repays the loan', () => {
 assert.equal(suggestedPayment(200000, 6, 360), 1200);
 assert.equal(suggestedPayment(12000, 0, 24), 500);
 const schedule = loanSchedule(18500, 5.4, suggestedPayment(18500, 5.4, 36));
 assert.ok(schedule.months <= 36);
});

test('impossible inputs give no payment rather than a wrong one', () => {
 for (const args of [[1000, 5, 0], [1000, 5, 1.5], [1000, 5, 1201], [-1, 5, 12], [1000, -1, 12], [NaN, 5, 12], [1000, 5, Infinity]]) assert.equal(amortizedPayment(...args), null);
 assert.equal(suggestedPayment(1000, 5, 0), null);
});

test('a schedule counts the payments, the smaller last one and the interest', () => {
 const schedule = loanSchedule(1000, 12, 100);
 assert.equal(schedule.months, 11);
 near(schedule.interest, 58.98);
 near(schedule.total, 1058.98);
 assert.deepEqual(loanSchedule(1200, 0, 100), { months: 12, interest: 0, total: 1200 });
});

test('a payment that does not cover the interest never repays the loan', () => {
 assert.equal(loanSchedule(100000, 12, 1000), null);
 assert.equal(loanSchedule(100000, 12, 999), null);
 assert.equal(loanSchedule(0, 12, 100), null);
 assert.equal(paymentTooSmall({ amount: 100000, rate: 12, payment: 900 }), true);
 assert.equal(paymentTooSmall({ amount: 100000, rate: 12, payment: 1100 }), false);
 assert.equal(paymentTooSmall({ amount: 100000, rate: 12, payment: 0 }), false);
});

test('months between days count a part month as a whole one', () => {
 assert.equal(monthsBetweenDays('2026-01-15', '2027-01-15'), 12);
 assert.equal(monthsBetweenDays('2026-01-15', '2027-01-16'), 13);
 assert.equal(monthsBetweenDays('2026-01-31', '2026-02-28'), 1);
 assert.equal(monthsBetweenDays('2026-03-01', '2026-03-01'), 0);
 assert.equal(monthsBetweenDays('2026-03-01', '2026-02-01'), 0);
 assert.equal(monthsBetweenDays('', '2026-02-01'), 0);
});

const blank = { amount: 0, rate: 0, opened_on: '2026-12-03', date: '', estimated_monthly_payment: 0 };

test('a new loan opens with no term, and a saved one reads its term and keeps its payment', () => {
 assert.deepEqual(loanTermsOf(blank, '2026-12-03'), { amount: 0, rate: 0, start: '2026-12-03', end: '', months: null, payment: 0, driver: 'term' });
 const saved = loanTermsOf({ amount: 18500, rate: 5.4, opened_on: '2025-06-10', date: '2028-06-10', estimated_monthly_payment: 520 }, '2026-12-03');
 assert.equal(saved.months, 36);
 assert.equal(saved.payment, 520);
 assert.equal(saved.driver, 'payment');
 assert.equal(loanTermsOf({ ...blank, opened_on: null }, '2026-12-03').start, '2026-12-03');
});

test('a term sets the final payment day and fills in the payment', () => {
 let terms = loanTermsOf(blank, '2026-12-03');
 terms = changeLoanTerms(terms, { field: 'amount', value: 200000 });
 terms = changeLoanTerms(terms, { field: 'rate', value: 6 });
 assert.equal(terms.payment, 0);
 terms = changeLoanTerms(terms, { field: 'months', value: 360 });
 assert.deepEqual([terms.months, terms.end, terms.payment, terms.driver], [360, '2056-12-03', 1200, 'term']);
 // A new rate works the payment out again for the same term.
 terms = changeLoanTerms(terms, { field: 'rate', value: 0 });
 assert.equal(terms.payment, 556);
 assert.equal(terms.end, '2056-12-03');
});

test('a typed payment sets the term and the final day, and a later amount moves the term, not the payment', () => {
 let terms = { ...loanTermsOf(blank, '2026-12-03'), amount: 1000, rate: 12 };
 terms = changeLoanTerms(terms, { field: 'payment', value: 100 });
 assert.deepEqual([terms.months, terms.end, terms.payment, terms.driver], [11, '2027-11-03', 100, 'payment']);
 terms = changeLoanTerms(terms, { field: 'amount', value: 2000 });
 assert.equal(terms.payment, 100);
 assert.equal(terms.months, 23);
 assert.equal(terms.end, '2028-11-03');
});

test('picking the final day sets the term from it and keeps that very day', () => {
 let terms = { ...loanTermsOf(blank, '2026-12-03'), amount: 12000, rate: 0 };
 terms = changeLoanTerms(terms, { field: 'end', value: '2028-12-20' });
 assert.deepEqual([terms.months, terms.end, terms.payment], [25, '2028-12-20', 480]);
 // A day before the start leaves no term and no payment change.
 const before = changeLoanTerms(terms, { field: 'end', value: '2026-01-01' });
 assert.deepEqual([before.months, before.end, before.payment], [null, '2026-01-01', 480]);
});

test('moving the start moves the final day with the term', () => {
 let terms = changeLoanTerms({ ...loanTermsOf(blank, '2026-12-03'), amount: 12000 }, { field: 'months', value: 12 });
 terms = changeLoanTerms(terms, { field: 'start', value: '2026-01-31' });
 assert.equal(terms.end, '2027-01-31');
 assert.equal(terms.months, 12);
});

test('a payment too small leaves the term and the day as they were', () => {
 let terms = changeLoanTerms({ ...loanTermsOf(blank, '2026-12-03'), amount: 100000, rate: 12 }, { field: 'months', value: 120 });
 const end = terms.end;
 terms = changeLoanTerms(terms, { field: 'payment', value: 500 });
 assert.deepEqual([terms.months, terms.end, terms.payment], [120, end, 500]);
 assert.equal(paymentTooSmall(terms), true);
});

test('a term is whole months within the limit, and clearing it keeps the day', () => {
 let terms = { ...loanTermsOf(blank, '2026-12-03'), amount: 1000 };
 assert.equal(changeLoanTerms(terms, { field: 'months', value: 5000 }).months, 1200);
 assert.equal(changeLoanTerms(terms, { field: 'months', value: 2.5 * 12 }).months, 30);
 terms = changeLoanTerms(terms, { field: 'months', value: 12 });
 const cleared = changeLoanTerms(terms, { field: 'months', value: null });
 assert.deepEqual([cleared.months, cleared.end, cleared.payment], [null, terms.end, terms.payment]);
});

test('a zero amount fills in no payment', () => {
 const terms = changeLoanTerms(loanTermsOf(blank, '2026-12-03'), { field: 'months', value: 24 });
 assert.equal(terms.payment, 0);
 assert.equal(terms.end, '2028-12-03');
});

test('a loan, debt or mortgage is saved only with a final payment day on or after its start', () => {
 const { recordSaveProblem } = loadTS('lib/record-save.ts');
 const loan = { id: '1', name: 'Car loan', kind: 'Loan', currency: 'USD', amount: 18500, quantity: 1, cost: 0, rate: 5.4, date: '2029-12-03', opened_on: '2026-12-03', lent_date: '', frequency: 'Once', notes: '', ownership_percentage: 100, estimated_monthly_income: 0, estimated_monthly_payment: 557 };
 assert.equal(recordSaveProblem(loan), '');
 assert.equal(recordSaveProblem({ ...loan, date: '2026-12-03' }), '');
 for (const kind of ['Loan', 'Debt', 'Mortgage']) assert.equal(recordSaveProblem({ ...loan, kind, date: '' }), 'Enter the term or the final payment date.');
 assert.equal(recordSaveProblem({ ...loan, date: '2026-12-02' }), 'The final payment date cannot be before the start date.');
 // Money lent keeps its optional due date.
 assert.equal(recordSaveProblem({ ...loan, kind: 'Money lent', date: '', lent_date: '2026-12-03' }), '');
});

test('a final day before the payments repay the loan leaves a balance due on it', () => {
 const { balanceAfter } = loadTS('lib/loan-terms.ts');
 near(balanceAfter(1000, 12, 100, 1), 910);
 near(balanceAfter(1200, 0, 100, 3), 900);
 assert.equal(balanceAfter(1000, 12, 100, 11), 0);
 assert.equal(balanceAfter(1000, 12, 100, 0), 1000);
 assert.equal(balanceAfter(1000, 12, 100, 1.5), null);
 assert.equal(balanceAfter(-5, 12, 100, 1), null);
});
