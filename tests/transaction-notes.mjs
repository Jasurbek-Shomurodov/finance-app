import test from 'node:test';
import assert from 'node:assert/strict';
import { loadTS } from './helpers/load-ts.mjs';

const { canComment, cleanNote, withNote } = loadTS('lib/transaction-notes.ts');
const { transactionRuleSchemas } = loadTS('lib/transaction-rule-schemas.ts');

const id = n => `17600000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const row = (n, kind, extra = {}) => ({ id: id(n), name: kind, kind, currency: 'USD', amount: 42.5, quantity: 1, cost: 0, rate: 0, date: '2026-12-03', frequency: 'Once', notes: '', ...extra });

test('a recorded transaction takes a comment; a schedule, an account and a mortgage payment do not', () => {
 assert.equal(canComment(row(1, 'Living expense')), true);
 assert.equal(canComment(row(2, 'Salary')), true);
 assert.equal(canComment(row(3, 'Other expense', { operation_id: id(9) })), true, 'a transfer fee');
 assert.equal(canComment(row(4, 'Living expense', { frequency: 'Monthly' })), false, 'a recurring bill');
 assert.equal(canComment(row(5, 'Cash')), false, 'an account');
 assert.equal(canComment(row(6, 'Other expense', { mortgage_payment_id: id(8) })), false, 'a mortgage payment');
});

test('the sample workspace writes one comment, trimmed, and changes nothing else', () => {
 const records = [row(1, 'Living expense'), row(2, 'Living expense', { notes: 'Kept' }), row(5, 'Cash', { amount: 900 })];
 const added = withNote(records, id(1), '  Weekly shop \n');
 assert.equal(added.changed, 1);
 assert.deepEqual(added.records[0], { ...records[0], notes: 'Weekly shop' });
 assert.equal(added.records[1], records[1]);
 assert.equal(added.records[2], records[2]);
 assert.equal(records[0].notes, '', 'the old rows stay as they were');
 // The same text again, an account or an unknown id change nothing.
 assert.equal(withNote(added.records, id(1), 'Weekly shop').changed, 0);
 assert.equal(withNote(records, id(5), 'Main').changed, 0);
 assert.equal(withNote(records, id(7), 'Lost').changed, 0);
 // Cleared with an empty comment.
 const cleared = withNote(added.records, id(1), '   ');
 assert.equal(cleared.changed, 1);
 assert.equal(cleared.records[0].notes, '');
 assert.equal(cleanNote('  a\nb  '), 'a\nb');
});

test('the comment request carries one transaction and at most 2000 characters', () => {
 const note = transactionRuleSchemas.note;
 assert.equal(note.safeParse({ id: id(1), notes: 'x'.repeat(2000) }).success, true);
 assert.equal(note.safeParse({ id: id(1), notes: '' }).success, true);
 assert.equal(note.safeParse({ id: id(1), notes: 'x'.repeat(2001) }).success, false);
 assert.equal(note.safeParse({ id: 'nope', notes: 'x' }).success, false);
 assert.equal(note.safeParse({ ids: [id(1)], notes: 'x' }).success, false);
});
