import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyFailures, failureText, mentionKey, relatedTests } from '../scripts/hook-tests.mjs';

const texts = {
 'tests/format.mjs': "import { formatMoney } from '../lib/format.ts';",
 'tests/cash-flow-drill.mjs': "fs.readFileSync('components/planning/accounts-page.tsx', 'utf8')",
 'tests/telegram-api.mjs': "import { botDb } from './helpers/bot-db.mjs';",
 'tests/loans.mjs': "import { payoff } from '../lib/loans.ts';",
};
const tests = Object.keys(texts), read = test => texts[test];

test('a changed file is named by its path without the extension; browser tests and the integration test are left to CI', () => {
 assert.equal(mentionKey('lib/format.ts'), 'lib/format');
 assert.equal(mentionKey('components/planning/accounts-page.tsx'), 'components/planning/accounts-page');
 assert.equal(mentionKey('app/styles/tables.css'), 'app/styles/tables');
 assert.equal(mentionKey('tests/helpers/bot-db.mjs'), 'helpers/bot-db');
 assert.equal(mentionKey('tests/format.mjs'), null);
 assert.equal(mentionKey('e2e/p0.spec.mjs'), null);
 assert.equal(mentionKey('tests/google-auth.mjs'), null);
});

test('the tests to run are the changed test files and every test that imports or reads a changed file', () => {
 assert.deepEqual(relatedTests(['lib/format.ts'], tests, read), ['tests/format.mjs']);
 // A markup test reads the component it asserts on: a redesign of that component runs it (3 December 2026).
 assert.deepEqual(relatedTests(['components/planning/accounts-page.tsx', 'app/styles/assets.css'], tests, read), ['tests/cash-flow-drill.mjs']);
 assert.deepEqual(relatedTests(['tests/helpers/bot-db.mjs'], tests, read), ['tests/telegram-api.mjs']);
 assert.deepEqual(relatedTests(['tests/loans.mjs', 'lib/format.ts'], tests, read), ['tests/format.mjs', 'tests/loans.mjs']);
 assert.deepEqual(relatedTests(['e2e/p0.spec.mjs', 'README.md'], tests, read), []);
 assert.deepEqual(relatedTests([], tests, read), []);
});

test('a failure on a file with uncommitted changes is a warning; a failure on what is pushed blocks', () => {
 const failed = ['tests/format.mjs', 'tests/cash-flow-drill.mjs', 'tests/loans.mjs'];
 assert.deepEqual(classifyFailures(failed, new Set(), read), { blocking: failed, warnings: [] });
 // Another session is still editing lib/format.ts and tests/loans.mjs in this folder.
 assert.deepEqual(classifyFailures(failed, new Set(['lib/format.ts', 'tests/loans.mjs']), read),
  { blocking: ['tests/cash-flow-drill.mjs'], warnings: ['tests/format.mjs', 'tests/loans.mjs'] });
});

test('only the failing tests of a file are printed', () => {
 const output = '✔ one passes (1ms)\n✖ two fails (2ms)\nℹ tests 2\nℹ fail 1\n\n✖ failing tests:\n\ntest at tests/x.mjs:3:1\n✖ two fails (2ms)\n  AssertionError: no\n';
 assert.equal(failureText(output), 'test at tests/x.mjs:3:1\n✖ two fails (2ms)\n  AssertionError: no');
 assert.equal(failureText('SyntaxError: bad token'), 'SyntaxError: bad token');
});
