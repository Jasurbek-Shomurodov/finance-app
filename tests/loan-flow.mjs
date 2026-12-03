import test from 'node:test';
import assert from 'node:assert/strict';
import { loadTS } from './helpers/load-ts.mjs';

const { loanSteps, loanProblem, loanStepLabels, asksLoanAccount } = loadTS('lib/loan-flow.ts');
const entry = (extra = {}) => ({ id: 'n', name: 'Car loan', kind: 'Loan', amount: 18500, currency: 'USD', date: '2029-09-30', opened_on: '2026-09-30', lent_date: '', lent_from: null, ...extra });

test('two steps, the kind and the details; a loan, debt or money lent is asked where its money went, a mortgage is not', () => {
 assert.deepEqual(loanSteps.map(step => loanStepLabels[step]), ['Kind', 'Details']);
 for (const kind of ['Loan', 'Debt', 'Money lent']) assert.equal(asksLoanAccount(kind), true, kind);
 assert.equal(asksLoanAccount('Mortgage'), false, 'its money went to the seller');
});

test('the details name what is missing in the page\'s order: the name, the amount, its dates, then the account', () => {
 assert.equal(loanProblem(entry({ name: '  ', amount: 0 }), null), 'Enter a name.');
 assert.equal(loanProblem(entry({ amount: 0, date: '' }), null), 'Enter an amount greater than zero.');
 assert.equal(loanProblem(entry({ amount: Number.NaN }), 'existing'), 'Enter an amount greater than zero.');
 assert.equal(loanProblem(entry({ date: '' }), 'existing'), 'Enter the term or the final payment date.', 'no final day is assumed');
 assert.equal(loanProblem(entry({ date: '2026-01-01' }), 'existing'), 'The final payment date cannot be before the start date.');
 assert.equal(loanProblem(entry({ opened_on: null, date: '2026-01-01' }), 'existing'), '', 'without a start date any final day stands');
 // Where the money moved: a choice first, then an account when it moved through one.
 assert.equal(loanProblem(entry(), null), 'Choose whether the money moved through an account.');
 assert.equal(loanProblem(entry(), 'account'), 'Choose an account.');
 assert.equal(loanProblem(entry({ lent_from: 'wallet' }), 'account'), '');
 assert.equal(loanProblem(entry(), 'existing'), '');
 // A mortgage is not asked.
 assert.equal(loanProblem(entry({ kind: 'Mortgage' }), null), '');
 assert.equal(loanProblem(entry({ kind: 'Mortgage', date: '' }), null), 'Enter the term or the final payment date.');
 // Money lent takes the day it was lent and an optional due date after it.
 const lent = extra => entry({ kind: 'Money lent', date: '', lent_date: '2026-09-01', ...extra });
 assert.equal(loanProblem(lent({ lent_date: '' }), 'existing'), 'Date lent is required.');
 assert.equal(loanProblem(lent({ date: '2026-08-01' }), 'existing'), 'Due date must not precede lending date.');
 assert.equal(loanProblem(lent({ date: '2027-01-01' }), 'existing'), '');
 assert.equal(loanProblem(lent(), null), 'Choose whether the money moved through an account.');
});
