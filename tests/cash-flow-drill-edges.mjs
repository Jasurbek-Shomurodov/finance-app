import test from 'node:test';
import assert from 'node:assert/strict';
import { loadTS } from './helpers/load-ts.mjs';
const { mainTarget, mainFlows } = loadTS('lib/cash-flow-main.ts');
const { goalFlows, goalEventsIn } = loadTS('lib/cash-flow-goal.ts');
const { drillFlows } = loadTS('lib/cash-flow-drill.ts');
const { scheduleFlows, schedulePayments } = loadTS('lib/cash-flow-schedule.ts');

const record = (id, name, kind, amount, date, extra = {}) => ({ id, name, kind, currency: 'USD', amount, quantity: 1, cost: 0, rate: 0, date, frequency: 'Once', notes: '', ...extra });
const card = record('card', 'Card', 'Cash', 0, '2026-01-01', { frequency: 'Monthly' });
// The smallest context the drill-downs accept: no activity, links, categories, goals or goal history.
const context = (records, extra = {}) => ({ data: { records: [card, ...records] }, splits: [], months: ['2026-08'], currency: 'USD', today: '2026-08-31', rates: { USD: 1, EUR: 0.5 }, t: key => key, ...extra });
const shape = flows => flows.links.map(link => [flows.nodes[link.source].name, flows.nodes[link.target].name, link.value]);

test('a node of the main Cash flow Sankey opens its category, Savings, a merged Other or every income source', () => {
 assert.equal(mainTarget(undefined), null);
 assert.deepEqual(mainTarget({ kind: 'savings', name: 'Savings' }), { side: 'savings' });
 assert.deepEqual(mainTarget({ kind: 'total', name: 'Income', keys: ['Salary'] }), { side: 'group', income: true, keys: ['Salary'], by: 'merchant' });
 assert.equal(mainTarget({ kind: 'total', name: 'Income' }), null, 'an income total without sources opens nothing');
 assert.deepEqual(mainTarget({ kind: 'income', name: 'Salary', key: 'Salary' }), { side: 'income', key: 'Salary' });
 assert.deepEqual(mainTarget({ kind: 'expense', name: 'Food', key: 'Living expense' }), { side: 'expense', key: 'Living expense' });
 assert.deepEqual(mainTarget({ kind: 'expense', name: 'Other', keys: ['Charity', 'Rent expense'] }), { side: 'group', income: false, keys: ['Charity', 'Rent expense'], by: 'category' });
 assert.deepEqual(mainTarget({ kind: 'income', name: 'Other', keys: ['Gift'] }), { side: 'group', income: true, keys: ['Gift'], by: 'category' });
 assert.equal(mainTarget({ kind: 'expense', name: 'Other' }), null);
});

test('the main flows read a context without activity, links or categories, naming categories through t', () => {
 const flows = mainFlows(context([record('e', 'EPAM', 'Salary', 2000, '2026-08-05'), record('m', 'Market', 'Living expense', 500, '2026-08-06')]));
 assert.ok(flows.nodes.some(node => node.kind === 'savings' && node.open?.side === 'savings'));
 assert.ok(flows.nodes.some(node => node.kind === 'expense' && node.open?.side === 'expense'));
 assert.equal(flows.missing, 0);
});

const goal = (extra = {}) => ({ id: 'g', name: 'Holiday', allocated: 500, ...extra });
const event = (id, delta, occurred_on, extra = {}) => ({ id, goal_id: 'g', delta, occurred_on, event_type: 'contribution', ...extra });

test('a goal’s Sankey names each addition by its account, its source name or its kind, in the goal’s currency', () => {
 const events = [
  event('a', 200, '2026-08-02', { source_id: 'card' }), event('b', 50, '2026-08-03', { source_id: 'gone', source_name: '  Bonus  ' }),
  event('c', 30, '2026-08-04', { source_name: '   ' }), event('d', -80, '2026-08-05', { event_type: 'withdrawal' }),
  event('e', 100, '2026-09-02'), event('f', 999, '2026-08-01', { event_type: 'opening' }), event('x', 5, '2026-08-02', { goal_id: 'other' }),
 ];
 const flows = goalFlows('g', context([], { data: { records: [card], goals: [goal({ currency: 'EUR' })] }, goalEvents: events }));
 assert.deepEqual(shape(flows), [['Opening balance', 'Holiday', 400], ['Card', 'Holiday', 400], ['Bonus', 'Holiday', 100], ['contribution', 'Holiday', 60], ['Holiday', 'withdrawal', 160], ['Holiday', 'Saved', 800]],
  'EUR at 0.5 per dollar; a later addition is taken back from today’s balance, an opening event and another goal’s are left out');
 assert.deepEqual(flows.nodes.map(node => node.open?.side), ['link', 'account', 'link', 'link', 'link', 'link', 'link']);
});

test('a goal without its own currency counts in its account’s, else the display currency; an unknown goal draws nothing', () => {
 const eur = record('eur', 'Euro savings', 'Cash', 0, '2026-01-01', { currency: 'EUR' });
 const onAccount = goalFlows('g', context([eur], { data: { records: [card, eur], goals: [goal({ account_id: 'eur' })] } }));
 assert.deepEqual(shape(onAccount), [['Opening balance', 'Holiday', 1000], ['Holiday', 'Saved', 1000]], 'no history: it held the same all along');
 assert.deepEqual(shape(goalFlows('g', context([], { data: { records: [card], goals: [goal()] } }))), [['Opening balance', 'Holiday', 500], ['Holiday', 'Saved', 500]]);
 assert.deepEqual(goalFlows('g', context([])), { nodes: [], links: [], missing: 0 }, 'no goals at all');
 assert.equal(goalFlows('g', context([], { data: { records: [card], goals: [goal({ currency: 'GBP' })] } })).missing, 1);
});

test('a goal’s events in the period list newest first, each with its account’s name, its source name or nothing', () => {
 const events = [event('b', 10, '2026-08-03', { source_name: ' Gift ', created_at: '2026-08-03T09:00:00Z' }), event('a', 20, '2026-08-03', { source_id: 'card', created_at: '2026-08-03T10:00:00Z' }), event('c', 5, '2026-08-01'), event('d', 7, '2026-07-31')];
 const rows = goalEventsIn('g', context([], { data: { records: [card], goals: [goal()] }, goalEvents: events }));
 assert.deepEqual(rows.map(row => [row.event.id, row.source, row.currency]), [['a', 'Card', 'USD'], ['b', 'Gift', 'USD'], ['c', '', 'USD']]);
 assert.deepEqual(goalEventsIn('missing', context([])), [], 'an unknown goal without history lists nothing');
 assert.equal(rows[0].open.href, '/goals?view=history&goal=g');
});

test('a schedule’s Sankey counts a payment it cannot convert as missing, names an unnamed schedule by its kind, and an unknown one draws nothing', () => {
 const gym = record('gym', ' ', 'Living expense', 40, '2026-01-10', { frequency: 'Monthly' });
 const paid = (id, amount, currency, date, created_at) => record(id, 'Gym', 'Living expense', amount, date, { currency, created_at, account_id: 'card', occurrence_record_id: 'gym', occurrence_due_on: '2026-08-10' });
 const target = { side: 'schedule', key: 'gym', date: '2026-08-10', due: { amount: 40, currency: 'USD' }, direction: 'expense', open: true };
 const ctx = context([gym, paid('p1', 10, 'USD', '2026-08-10', '2026-08-10T08:00:00Z'), paid('p0', 5, 'USD', '2026-08-10', '2026-08-10T09:00:00Z'), paid('p2', 9, 'GBP', '2026-08-11')]);
 assert.deepEqual(schedulePayments(target, ctx).map(item => item.id), ['p2', 'p0', 'p1'], 'newest first, a day’s latest added first');
 const flows = scheduleFlows(target, ctx);
 assert.deepEqual(shape(flows), [['Card', 'Living expense', 15], ['Remaining', 'Living expense', 25], ['Living expense', 'Living expense', 40]]);
 assert.equal(flows.missing, 1, 'the GBP payment has no rate');
 assert.deepEqual(scheduleFlows({ ...target, key: 'none' }, ctx), { nodes: [], links: [], missing: 0 });
});

const gifts = [{ id: 'gifts', name: 'Gifts', direction: 'expense' }, { id: 'tips', name: 'Tips', direction: 'income' }];
const withCategories = (records, extra = {}) => { const base = context(records, extra); return { ...base, data: { ...base.data, categories: gifts }, label: key => gifts.find(item => item.id === key)?.name ?? key }; };

test('an unnamed schedule in an added category is titled by it in its Sankey; its own name comes first, its kind when the category is gone', () => {
 const title = extra => { const bill = record('bill', ' ', 'Other expense', 40, '2026-01-10', { frequency: 'Monthly', custom_category_id: 'gifts', ...extra });
  return scheduleFlows({ side: 'schedule', key: 'bill', date: '2026-08-10', due: { amount: 40, currency: 'USD' }, direction: 'expense', open: true }, withCategories([bill])).nodes[1].name; };
 assert.equal(title(), 'Gifts');
 assert.equal(title({ name: 'Flowers' }), 'Flowers');
 assert.equal(title({ custom_category_id: null }), 'Other expense');
 assert.equal(title({ custom_category_id: 'gone' }), 'Other expense');
});

test('unnamed transactions are titled by their added category when they all share it; groups, amounts and what they open stay', () => {
 const a = record('a', '', 'Other expense', 50, '2026-08-02', { custom_category_id: 'gifts' }), b = record('b', ' ', 'Other expense', 30, '2026-08-03', { custom_category_id: 'gifts' });
 const plain = record('c', '', 'Other expense', 20, '2026-08-04'), named = record('d', 'Florist', 'Other expense', 10, '2026-08-05', { custom_category_id: 'gifts' });
 const nodes = (records, key = 'gifts') => drillFlows({ side: 'expense', key }, 'Category', 0, withCategories(records)).nodes.slice(1).map(node => [node.name, node.open.key]);
 assert.deepEqual(nodes([a, b, named]), [['Gifts', 'Other expense'], ['Florist', 'Florist']]);
 assert.deepEqual(shape(drillFlows({ side: 'expense', key: 'gifts' }, 'Category', 0, withCategories([a, b, named]))).map(link => link[2]), [80, 10]);
 assert.deepEqual(nodes([plain], 'Other expense'), [['Other expense', 'Other expense']], 'no added category');
 assert.deepEqual(nodes([{ ...a, custom_category_id: 'gone' }], 'gone'), [['Other expense', 'Other expense']], 'its name cannot be found');
 for (const order of [[a, plain, b], [plain, a, b], [a, b, plain]]) assert.deepEqual(nodes(order), [['Other expense', 'Other expense']], 'the group it opens also holds another category, so it is not named Gifts');
});

test('an unnamed transaction split over several categories is not titled by the one it is filed under', () => {
 const spent = record('a', '', 'Other expense', 100, '2026-08-02', { custom_category_id: 'gifts' });
 const splits = [{ record_id: 'a', category_id: 'gifts', amount: 40 }, { record_id: 'a', category_id: 'food', amount: 60 }];
 for (const [key, amount] of [['food', 60], ['gifts', 40]]) assert.deepEqual(shape(drillFlows({ side: 'expense', key }, 'Category', 0, withCategories([spent], { splits }))), [['Category', 'Other expense', amount]]);
});

test('an account names an unnamed payer by its added category', () => {
 const payer = extra => drillFlows({ side: 'account', key: 'card' }, 'Card', 0, withCategories([record('t', '', 'Other income', 50, '2026-08-02', { account_id: 'card', custom_category_id: 'tips', ...extra })])).nodes[0];
 assert.deepEqual([payer().name, payer().open], ['Tips', { side: 'merchant', key: 'Other income', income: true }]);
 assert.equal(payer({ name: 'Cafe' }).name, 'Cafe');
 assert.equal(payer({ custom_category_id: null }).name, 'Other income');
 assert.equal(payer({ custom_category_id: 'gone' }).name, 'Other income');
});
