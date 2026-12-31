import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { createRenderer } from './helpers/component-tree.mjs';

const goals = ['car', 'home', 'btc'].map(id => ({ id, name: id }));

/** The carousel over a fake row `width` wide holding `content` pixels of cards; `rtl` scrolls to negative offsets. */
function open(t, { width, content, rtl = false }) {
 const moves = [], picked = [], observers = [], listeners = {};
 const card = { offsetLeft: 700, offsetWidth: 300 };
 const row = { scrollLeft: 0, clientWidth: width, scrollWidth: content, addEventListener: (type, heard) => { listeners[type] = heard; }, removeEventListener: type => { delete listeners[type]; }, querySelector: () => ({ parentElement: card }), scrollTo: options => moves.push(['to', options.left]), scrollBy: options => moves.push(['by', options.left]) };
 const saved = { ResizeObserver: globalThis.ResizeObserver, getComputedStyle: globalThis.getComputedStyle };
 globalThis.ResizeObserver = class { constructor(measure) { this.measure = measure; observers.push(this); } observe() { this.measure(); } disconnect() { this.stopped = true; } };
 globalThis.getComputedStyle = () => ({ direction: rtl ? 'rtl' : 'ltr' });
 t.after(() => Object.assign(globalThis, saved));
 const renderer = createRenderer({ attach: node => node.type === 'ul' ? row : null });
 const { GoalCarousel } = renderer.load('components/planning/goal-carousel.tsx', { '@/components/language-provider': { useLanguage: () => ({ t: key => key, locale: 'en-US' }) }, '@/components/ui/button': { Button: props => React.createElement('button', props) }, '@/hooks/scroll-behavior': { scrollBehavior: () => 'auto' } });
 const show = selected => renderer.render(React.createElement(GoalCarousel, { goals, selected, onSelect: id => picked.push(id), summary: goal => goal.name }));
 const buttons = tree => { const found = []; const walk = nodes => nodes.forEach(node => { if (typeof node !== 'object') return; if (node.type === 'button') found.push(node); walk(node.children ?? []); }); walk(tree); return found; };
 const cards = tree => buttons(tree).filter(button => button.props.className === 'goal-carousel-card');
 const arrow = (tree, label) => buttons(tree).find(button => button.props['aria-label'] === label);
 return { show, cards, arrow, moves, picked, row, observers, scroll: left => { row.scrollLeft = left; listeners.scroll(); return renderer.update(); } };
}

test('cards that fit show no arrows; pressing one picks its goal, and only another goal leaves the plan being edited', t => {
 const view = open(t, { width: 1000, content: 1000 }), tree = view.show('home');
 assert.equal(view.arrow(tree, 'Previous'), undefined); assert.equal(view.arrow(tree, 'Next'), undefined);
 const cards = view.cards(tree);
 assert.deepEqual(cards.map(card => [card.children[0], card.props['aria-current'], card.props['data-leaves-form']]), [['car', undefined, ''], ['home', true, undefined], ['btc', undefined, '']]);
 cards[2].props.onClick(); assert.deepEqual(view.picked, ['btc']);
});

test('a row wider than the page scrolls by its arrows, each off at its own end, and brings the chosen card to the middle', t => {
 const view = open(t, { width: 500, content: 1000 });
 let tree = view.show('home');
 assert.deepEqual(view.moves, [['to', 600]], '700 less half the room beside a 300 card');
 assert.equal(view.arrow(tree, 'Previous').props.disabled, true); assert.equal(view.arrow(tree, 'Next').props.disabled, false);
 view.arrow(tree, 'Next').props.onClick(); assert.deepEqual(view.moves.at(-1), ['by', 400]);
 tree = view.scroll(500);
 assert.equal(view.arrow(tree, 'Previous').props.disabled, false); assert.equal(view.arrow(tree, 'Next').props.disabled, true);
 view.arrow(tree, 'Previous').props.onClick(); assert.deepEqual(view.moves.at(-1), ['by', -400]);
 view.show('btc'); assert.equal(view.moves.at(-1)[0], 'to', 'a new choice is brought into view');
});

test('right to left, Next moves to negative offsets and the ends are still told apart', t => {
 const view = open(t, { width: 500, content: 1000, rtl: true }), tree = view.show('home');
 view.arrow(tree, 'Next').props.onClick(); assert.deepEqual(view.moves.at(-1), ['by', -400]);
 const end = view.scroll(-500);
 assert.equal(view.arrow(end, 'Previous').props.disabled, false); assert.equal(view.arrow(end, 'Next').props.disabled, true);
});
