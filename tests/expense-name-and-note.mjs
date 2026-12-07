import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { loadTS } from './helpers/load-ts.mjs';

const save = loadTS('lib/record-save.ts');

test('a blank expense is named by its category, never by its note', () => {
  assert.equal(save.expenseName({ kind: 'Living expense', name: ' ', notes: 'Gas & Diesel.' }, 'Living expense', 'Living expense'), 'Living expense');
  assert.equal(save.expenseName({ kind: 'Living expense', name: '', notes: 'Javoxirga' }, undefined, 'Living expense'), 'Living expense');
  assert.equal(save.expenseName({ kind: 'Living expense', name: '', notes: 'Javoxirga' }, 'Pottery', 'Living expense'), 'Pottery');
});

test('a typed name is kept as typed, whatever the note says', () => {
  assert.equal(save.expenseName({ kind: 'Living expense', name: 'Fuel', notes: 'Gas & Diesel.' }, 'Living expense', 'Living expense'), 'Fuel');
});

test('a blank income is named by its category too, never by its note', () => {
  assert.equal(save.expenseName({ kind: 'Other income', name: '', notes: 'EPAM payslip' }, undefined, 'Other income'), 'Other income');
  assert.equal(save.expenseName({ kind: 'Other income', name: ' ', notes: '' }, 'Tutoring', 'Other income'), 'Tutoring');
  assert.equal(save.expenseName({ kind: 'Other income', name: 'Refund', notes: '' }, 'Tutoring', 'Other income'), 'Refund');
  assert.equal(save.expenseName({ kind: 'Cash', name: '', notes: '' }, undefined, 'Cash'), '', 'an account is never named for the person');
});

const names = loadTS('lib/record-names.ts');
const ru = key => ({ 'Living expense': 'Расходы на жизнь' }[key] ?? key);

test('a transaction named only by its category takes its note as its title', () => {
  assert.equal(names.shownName({ name: 'Living expense', kind: 'Living expense', notes: 'Gas & Diesel.' }, ru), 'Gas & Diesel.');
  assert.equal(names.shownName({ name: 'Pottery', kind: 'Living expense', notes: 'Clay' }, ru, 'Pottery'), 'Clay', 'a custom category stands in too');
  assert.equal(names.shownName({ name: '', kind: 'Living expense', notes: 'First line\nsecond line' }, ru), 'First line', 'one line, never the whole note');
  assert.equal(names.shownName({ name: 'Living expense', kind: 'Living expense', notes: '  ' }, ru), 'Расходы на жизнь', 'no note: the category, translated');
});

test('a typed name stays the title, whatever the note says', () => {
  assert.equal(names.shownName({ name: 'Javoxirga', kind: 'Other expense', notes: 'Javoxirga' }, ru), 'Javoxirga');
  assert.equal(names.shownName({ name: 'Solar Panel', kind: 'Business income', notes: 'Kechikib pul tushdi' }, ru), 'Solar Panel');
});

test('a note is context under a typed name, never a repeat of the title', () => {
  assert.equal(names.noteLine({ name: 'Solar Panel', kind: 'Business income', notes: 'Kechikib pul tushdi' }), 'Kechikib pul tushdi');
  assert.equal(names.noteLine({ name: 'Living expense', kind: 'Living expense', notes: 'Gas & Diesel.' }), null, 'already the title');
  assert.equal(names.noteLine({ name: 'Javoxirga', notes: 'Javoxirga' }), null);
});

test('transaction rows read name then account, with the category stand-in recognised', () => {
  const screen = fs.readFileSync('components/workspace/screens/transactions-screen.tsx', 'utf8');
  assert.doesNotMatch(screen, /noteLine/, 'no third line on the Transactions page');
  assert.doesNotMatch(screen, /shownName\(record, t\)/, 'every title knows the custom category');
  const table = fs.readFileSync('components/workspace/records-table.tsx', 'utf8');
  assert.match(table, /: noteLine\(r, categoryOf\(r\)\);/, 'the table keeps one line of context');
  assert.doesNotMatch(table, /shownName\(r, t\)/);
});

test('a one-time expense can be named, and a category stand-in reads as no name yet', () => {
  assert.equal(names.isStandInName({ name: 'Living expense', kind: 'Living expense' }), true);
  assert.equal(names.isStandInName({ name: 'pottery', kind: 'Living expense' }, 'Pottery'), true, 'a custom category stands in too');
  assert.equal(names.isStandInName({ name: '', kind: 'Living expense' }), true);
  assert.equal(names.isStandInName({ name: 'Fuel', kind: 'Living expense' }), false);
  const form = fs.readFileSync('components/record-dialog/expense-form.tsx', 'utf8');
  assert.match(form, /mode==='expense'&&<RecordNameInput optional label=\{t\('Name \(optional\)'\)\} blankStandIn categoryName=\{categoryName\} entry=\{editing\}/);
  assert.match(fs.readFileSync('components/record-name-input.tsx', 'utf8'), /required=\{!optional\}/, 'only a schedule must be named');
});

test('the name field keeps what is typed in it, even a word that spells the category', () => {
  // Opened: a stand-in nobody typed reads as empty, whatever its case, under a built-in or an added category.
  assert.equal(names.nameFieldValue({ name: 'Charity', kind: 'Charity' }, false), '');
  assert.equal(names.nameFieldValue({ name: 'pottery', kind: 'Other expense' }, false, 'Pottery'), '');
  assert.equal(names.nameFieldValue({ name: 'Fuel', kind: 'Charity' }, false), 'Fuel');
  // Typed: every keystroke of "charity" under Charity stays in the field, the last one included.
  let typed = '';
  for (const letter of 'charity') {
    typed += letter;
    assert.equal(names.nameFieldValue({ name: typed, kind: 'Charity' }, true), typed);
  }
  assert.equal(names.nameFieldValue({ name: 'Charity', kind: 'Charity' }, true), 'Charity');
  assert.equal(names.nameFieldValue({ name: 'Salary', kind: 'Living expense' }, true), 'Salary', 'another category\'s word too');
  assert.equal(names.nameFieldValue({ name: 'Pottery', kind: 'Other expense' }, true, 'Pottery'), 'Pottery');
  assert.equal(names.nameFieldValue({ name: '', kind: 'Charity' }, true), '');
  // Both forms hand the field the record as it is; neither empties the name on its own.
  for (const file of ['components/record-dialog/expense-form.tsx', 'components/income-record-form.tsx']) {
    const source = fs.readFileSync(file, 'utf8');
    assert.doesNotMatch(source, /name:''\}:editing/, file);
    assert.match(source, /blankStandIn categoryName=\{categoryName\} entry=\{editing\}/, file);
  }
  const input = fs.readFileSync('components/record-name-input.tsx', 'utf8');
  assert.match(input, /nameFieldValue\(record, typedIn === record\.id, categoryName\)/);
  assert.match(input, /onChange=\{e => \{ setTypedIn\(entry\.id\);/);
});
