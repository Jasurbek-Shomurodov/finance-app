import test from 'node:test';
import assert from 'node:assert/strict';
import { loadTS } from './helpers/load-ts.mjs';
const { leftOverParts } = loadTS('lib/left-over.ts');

const record = (id, name, kind, amount, date, extra = {}) => ({ id, name, kind, currency: 'USD', amount, quantity: 1, cost: 0, rate: 0, date, frequency: 'Once', notes: '', ...extra });
const accounts = [
 record('card', 'Card', 'Cash', 0, '2026-01-01', { frequency: 'Monthly' }), record('save', 'Savings account', 'Cash', 0, '2026-01-01', { frequency: 'Monthly' }),
 record('dep', 'Term deposit', 'Deposit', 0, '2026-01-01'), record('etf', 'ETF', 'Stock', 0, '2026-01-01'), record('lent', 'Brother', 'Money lent', 0, '2026-01-01'),
 record('loan', 'Car loan', 'Loan', 5000, '2026-01-01', { frequency: 'Monthly' }), record('eur', 'Euro cash', 'Cash', 0, '2026-01-01', { currency: 'EUR' }),
];
const context = (records, activity = [], extra = {}) => ({ data: { records: [...accounts, ...records], activity, investmentLinks: [], movements: [] }, splits: [], months: ['2026-08'], currency: 'USD', today: '2026-08-31', rates: { USD: 1, EUR: 0.5 }, t: key => key, ...extra });
const move = (id, action, account_id, target_id, amount, extra = {}) => ({ id, action, account_id, target_id, amount, received: amount, fee: 0, occurred_on: '2026-08-10', notes: '', before_balance: 0, after_balance: 0, ...extra });
const asObject = parts => Object.fromEntries(parts.map(part => [part.group, part.amount]));
const pay = record('pay', 'EPAM', 'Salary', 3000, '2026-08-05', { account_id: 'card' });
const food = record('food', 'Market', 'Living expense', 500, '2026-08-06', { account_id: 'card' });

test('the left over splits into cash, deposits, investments, money lent and debts paid down, adding up to it, largest first', () => {
 const activity = [move('t1', 'transfer', 'card', 'dep', 1000), move('t2', 'transfer', 'card', 'lent', 200), move('r1', 'repayment', 'card', 'loan', 300)];
 const movements = [{ id: 'b1', kind: 'buy', source_id: 'card', target_id: 'etf', source_value: 600, target_value: 600, occurred_on: '2026-08-12' }];
 const parts = leftOverParts(2500, context([pay, food], activity));
 const withBuy = leftOverParts(2500, { ...context([pay, food], activity), data: { ...context([pay, food], activity).data, movements } });
 assert.deepEqual(asObject(parts), { Cash: 1000, Deposits: 1000, 'Debt payments': 300, 'Money lent': 200 });
 assert.deepEqual(withBuy.map(part => [part.group, part.amount]), [['Deposits', 1000], ['Investments', 600], ['Cash', 400], ['Debt payments', 300], ['Money lent', 200]]);
 assert.equal(withBuy.reduce((sum, part) => sum + part.amount, 0), 2500, 'the parts add up to the left over');
});

test('two cash accounts net into one Cash part; spending with no account and a transfer fee keep their own names', () => {
 const taxi = record('taxi', 'Taxi', 'Living expense', 100, '2026-08-07');
 const activity = [move('t1', 'transfer', 'card', 'save', 1500, { received: 1490 })];
 const parts = leftOverParts(2400, context([pay, food, taxi], activity));
 // Card: 3000 − 500 − 1500 = 1000; Savings account +1490; the taxi −100; 10 lost to the fee.
 assert.deepEqual(asObject(parts), { Cash: 2490, 'No account': -100, 'Not traced': 10 });
 assert.equal(parts.reduce((sum, part) => sum + part.amount, 0), 2400);
});

test('a month that spent more than it earned shows what it was taken from, signed', () => {
 const rent = record('rent', 'Landlord', 'Rent expense', 3500, '2026-08-02', { account_id: 'card' });
 const activity = [move('t1', 'transfer', 'dep', 'card', 1000)];
 assert.deepEqual(asObject(leftOverParts(-500, context([pay, rent], activity))), { Deposits: -1000, Cash: 500 });
});

test('another currency counts only at its rate, and without one nothing is placed', () => {
 const euros = record('gift', 'Gift', 'Other income', 100, '2026-08-08', { account_id: 'eur', currency: 'EUR' });
 assert.deepEqual(asObject(leftOverParts(200, context([euros]))), { Cash: 200 }, 'EUR 100 at 0.5 per dollar');
 assert.equal(leftOverParts(200, context([euros], [], { rates: { USD: 1 } })), null, 'a flow without a rate is never shown under the wrong currency');
});

test('nothing moved leaves no parts, and amounts under half a unit are left out', () => {
 assert.deepEqual(leftOverParts(0, context([])), []);
 const small = record('tip', 'Tip', 'Other income', 0.3, '2026-08-08', { account_id: 'card' });
 assert.deepEqual(leftOverParts(0.3, context([small])), []);
});

test('the left over row lists where it went under it, signed, each opening the savings drill-down', async () => {
 const React = (await import('react')).default;
 const { createRenderer, hostModule, language, text } = await import('./helpers/component-tree.mjs');
 const r = createRenderer();
 const { FlowBars } = r.load('components/cash-flow/flow-bars.tsx', { '@/components/language-provider': language('en-US'), '@/components/presentation-foundation/drawer-link': hostModule() });
 const opened = [];
 const props = { income: [{ key: 'Salary', amount: 3000, share: 1 }], expense: [{ key: 'Food', amount: 500, share: 1 }], label: key => key, currency: 'USD', onOpen: (side, key) => opened.push([side, key]) };
 r.mount(React.createElement(FlowBars, { ...props, left: 2500, parts: [{ group: 'Deposits', amount: 3000 }, { group: 'Cash', amount: -500.4 }] }));
 const parts = r.all(item => item.type === 'li' && item.props['data-side'] === 'part');
 assert.deepEqual(parts.map(item => text(item)), ['Deposits+$3,000', 'Cash−$500'], 'whole amounts, signed, in the order given');
 assert.equal(parts[1].props['data-short'], true, 'money taken from a place reads as short');
 r.fire(r.find(item => item.type === 'button' && item.props['aria-label'] === 'Open Deposits'), 'onClick');
 assert.deepEqual(opened, [['left', '']]);
 r.mount(React.createElement(FlowBars, { ...props, left: null, parts: [{ group: 'Cash', amount: 10 }] }));
 assert.equal(r.all(item => item.type === 'li' && item.props['data-side'] === 'part').length, 0, 'an unconverted left over places nothing');
 r.mount(React.createElement(FlowBars, { ...props, left: -100, parts: [{ group: 'Cash', amount: -100 }] }));
 assert.equal(r.all(item => item.type === 'button').length, 2, 'a shortfall opens no drill-down; Salary and Food still do');
});

test('Cash carries what its accounts hold beside its change in the running month, and its change alone in a past one', () => {
 const { withCashBalances, cashBalances } = loadTS('lib/cash-flow-balance.ts'), { drillFlows } = loadTS('lib/cash-flow-drill.ts');
 const held = (amounts, rows) => rows.map(row => row.id in amounts ? { ...row, amount: amounts[row.id] } : row);
 const at = (ctx, amounts) => ({ ...ctx, data: { ...ctx.data, records: held(amounts, ctx.data.records) } });
 const cash = ctx => leftOverParts(2500, ctx).find(part => part.group === 'Cash');
 // The running month: today's balances, whatever the month added.
 const now = at(context([pay, food], [move('t1', 'transfer', 'card', 'dep', 2326)]), { card: 2772, save: 100, eur: 50 });
 assert.deepEqual(cash(now), { group: 'Cash', amount: 174, balance: 2972 }, 'the change, and every cash account together, EUR 50 at 0.5 per dollar');
 const sankey = withCashBalances(drillFlows({ side: 'savings' }, 'Savings', 2500, now), now);
 assert.deepEqual(sankey.nodes.filter(node => node.change !== undefined).map(node => [node.name, node.change, node.balance]), [['Card', 174, 2772]], 'only cash accounts carry them');
 // Drawn down: the account feeds the savings, so its change reads as taken out.
 const drawn = at(context([food]), { card: 300 });
 const spent = withCashBalances(drillFlows({ side: 'savings' }, 'Savings', 0, drawn), drawn).nodes.find(node => node.name === 'Card');
 assert.deepEqual([spent.change, spent.balance], [-500, 300]);
 // A past month's balance cannot be told (an account added or a balance typed over since leaves no flow): only its change shows.
 const past = { ...now, today: '2026-09-20' };
 assert.deepEqual(cash(past), { group: 'Cash', amount: 174 });
 assert.deepEqual(withCashBalances(drillFlows({ side: 'savings' }, 'Savings', 2500, past), past).nodes.filter(node => node.change !== undefined).map(node => [node.name, node.change, node.balance]), [['Card', 174, undefined]]);
 assert.equal(cashBalances({ ...now, scope: { keep: () => true } }), null, 'narrowed to a business or person');
 assert.equal(cashBalances({ ...now, rates: { USD: 1 } }), null, 'an account without a rate is never left out of the sum silently');
});

test('the Cash row shows its balance under its name', async () => {
 const React = (await import('react')).default;
 const { createRenderer, hostModule, language, text } = await import('./helpers/component-tree.mjs');
 const r = createRenderer();
 const { FlowBars } = r.load('components/cash-flow/flow-bars.tsx', { '@/components/language-provider': language('en-US'), '@/components/presentation-foundation/drawer-link': hostModule() });
 r.mount(React.createElement(FlowBars, { income: [{ key: 'Salary', amount: 3000, share: 1 }], expense: [], label: key => key, currency: 'USD', left: 3000, parts: [{ group: 'Investments', amount: 2826 }, { group: 'Cash', amount: 173.6, balance: 2771.59 }] }));
 assert.deepEqual(r.all(item => item.type === 'li' && item.props['data-side'] === 'part').map(item => text(item)), ['Investments+$2,826', 'CashBalance $2,772+$174']);
});
