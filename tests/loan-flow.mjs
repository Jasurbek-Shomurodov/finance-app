import test from 'node:test';
import assert from 'node:assert/strict';
import { loadTS } from './helpers/load-ts.mjs';

const { loanSteps, loanStepProblem, loanStepLabels } = loadTS('lib/loan-flow.ts');
const entry = (extra = {}) => ({ id: 'n', name: 'Car loan', kind: 'Loan', amount: 18500, currency: 'USD', date: '2029-09-30', opened_on: '2026-09-30', lent_date: '', lent_from: null, ...extra });

test('a loan, debt or money lent asks where its money went; a mortgage, whose money went to the seller, does not', () => {
 for (const kind of ['Loan', 'Debt', 'Money lent']) assert.deepEqual(loanSteps(kind), ['kind', 'what', 'amount', 'money'], kind);
 assert.deepEqual(loanSteps('Mortgage'), ['kind', 'what', 'amount']);
 assert.deepEqual(loanSteps('Mortgage').map(step => loanStepLabels[step]), ['Kind', 'What', 'How much']);
});

test('each step names what is missing before it moves on', () => {
 assert.equal(loanStepProblem(entry({ name: '  ' }), 'what', null), 'Enter a name.');
 assert.equal(loanStepProblem(entry(), 'what', null), '');
 assert.equal(loanStepProblem(entry({ amount: 0 }), 'amount', null), 'Enter an amount greater than zero.');
 assert.equal(loanStepProblem(entry({ amount: Number.NaN }), 'amount', null), 'Enter an amount greater than zero.');
 assert.equal(loanStepProblem(entry({ date: '' }), 'amount', null), 'Enter the term or the final payment date.', 'no final day is assumed');
 assert.equal(loanStepProblem(entry({ date: '2026-01-01' }), 'amount', null), 'The final payment date cannot be before the start date.');
 assert.equal(loanStepProblem(entry({ opened_on: null, date: '2026-01-01' }), 'amount', null), '', 'without a start date any final day stands');
 assert.equal(loanStepProblem(entry(), 'amount', null), '');
 // Money lent takes the day it was lent and an optional due date after it.
 const lent = extra => entry({ kind: 'Money lent', date: '', lent_date: '2026-09-01', ...extra });
 assert.equal(loanStepProblem(lent({ lent_date: '' }), 'amount', null), 'Date lent is required.');
 assert.equal(loanStepProblem(lent({ date: '2026-08-01' }), 'amount', null), 'Due date must not precede lending date.');
 assert.equal(loanStepProblem(lent(), 'amount', null), '');
 assert.equal(loanStepProblem(lent({ date: '2027-01-01' }), 'amount', null), '');
 // The account step: a choice first, then an account when the money moved through one.
 assert.equal(loanStepProblem(entry(), 'money', null), 'Choose whether the money moved through an account.');
 assert.equal(loanStepProblem(entry(), 'money', 'account'), 'Choose an account.');
 assert.equal(loanStepProblem(entry({ lent_from: 'wallet' }), 'money', 'account'), '');
 assert.equal(loanStepProblem(entry(), 'money', 'existing'), '');
 assert.equal(loanStepProblem(entry({ name: '' }), 'kind', null), '', 'the kind step is moved on by its tiles');
});
