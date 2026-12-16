import assert from 'node:assert/strict';
import test from 'node:test';
import { loadTS } from './helpers/load-ts.mjs';

const { editsInPlace, holdingOpener } = loadTS('lib/holding-open.ts');

// A traded holding changes only through Buy, Sell or Swap: a tap opens its Tracker and it offers no Edit, which would
// break its trades and profit and loss (the user's rule, 16 December 2026).
test('a stock, coin, metal or grant opens its Tracker and never its Edit form; cash and other rows still edit', () => {
 const opened = [];
 const actions = { onTrack: record => opened.push(['track', record.kind]), onEdit: record => opened.push(['edit', record.kind]) };
 for (const kind of ['Stock', 'Crypto', 'Precious metals']) { assert.equal(editsInPlace({ kind }), false, kind); holdingOpener({ kind }, actions)(); }
 for (const kind of ['Cash', 'Deposit', 'Property']) { assert.equal(editsInPlace({ kind }), true, kind); holdingOpener({ kind }, actions)(); }
 assert.deepEqual(opened, [['track', 'Stock'], ['track', 'Crypto'], ['track', 'Precious metals'], ['edit', 'Cash'], ['edit', 'Deposit'], ['edit', 'Property']]);
});

test('without a Tracker (the sample workspace) a traded holding opens nothing rather than falling back to Edit', () => {
 let edited = 0;
 assert.equal(holdingOpener({ kind: 'Crypto' }, { onEdit: () => { edited += 1; } }), undefined);
 assert.equal(edited, 0);
});
