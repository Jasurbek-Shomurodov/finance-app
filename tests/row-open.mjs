import test from 'node:test';
import assert from 'node:assert/strict';
import { loadTS } from './helpers/load-ts.mjs';

// An investment account's card opens its performance; a holding listed on the card opens its own Tracker. A tap on
// the holding must open the holding alone, not the account behind it too (lib/row-open.ts).
const { openProps } = loadTS('lib/row-open.ts');

const ancestors = node => node ? [node, ...ancestors(node.parent)] : [];
const element = (selectors, parent = null) => {
 const node = { parent, matches: selector => selector.split(',').some(part => selectors.includes(part.trim())) };
 node.closest = selector => ancestors(node).find(at => at.matches(selector)) ?? null;
 node.contains = other => ancestors(other).includes(node);
 return node;
};

test('a tap on a row inside a clickable card opens the row only', () => {
 const card = element(['[data-clickable]']), row = element(['[data-clickable]'], card), text = element([], row), header = element([], card), button = element(['button'], card);
 const opened = [];
 const props = openProps(() => opened.push('card'), 'Open');
 props.onClick({ target: text, currentTarget: card });
 assert.deepEqual(opened, []);
 props.onClick({ target: button, currentTarget: card });
 assert.deepEqual(opened, []);
 props.onClick({ target: header, currentTarget: card });
 assert.deepEqual(opened, ['card']);
 props.onClick({ target: card, currentTarget: card });
 assert.deepEqual(opened, ['card', 'card']);
});
