import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { loadTS } from './helpers/load-ts.mjs';
import { createRenderer, hostModule, stubs, text, walk } from './helpers/component-tree.mjs';

const { formatSignedMoney } = loadTS('lib/format.ts');
const r = createRenderer();
const ui = stubs();
const { TradeDialog } = r.load('components/planning/accounts/trade-dialog.tsx', {
 ...ui.modules,
 '@/components/discard-changes': { useDiscardChanges: (dirty, onClose) => ({ close: onClose, confirmation: null }) },
 '@/components/presentation-foundation/field-row': hostModule(),
 '@/components/presentation-foundation/segmented': hostModule(),
 '@/components/instrument-picker': hostModule(),
 '@/components/ui/textarea': hostModule(),
});

const wallet = { id: 'wallet', name: 'Crypto wallet', kind: 'Crypto', currency: 'USD' };
const cash = { id: 'cash', name: 'Available cash', kind: 'Cash', currency: 'USD', amount: 2500, holding_account_id: 'wallet' };
const sol = { id: 'sol', name: 'Solana', kind: 'Crypto', currency: 'USD', amount: 150, quantity: 150, cost: 100, holding_account_id: 'wallet' };
const btc = { id: 'btc', name: 'Bitcoin', kind: 'Crypto', currency: 'USD', amount: 60000, quantity: 1, cost: 40000, holding_account_id: 'wallet' };
const records = [cash, sol, btc];

function open(start, { quote = async () => 0.5, failTrade } = {}) {
 const calls = { records: [], trades: [], closed: 0 };
 const props = {
  start: { account: wallet, ...start }, records, accounts: [wallet], market: null, onClose: () => calls.closed++, quote,
  saveRecord: async record => { calls.records.push(record); },
  saveTrade: async (movement, created) => { if (failTrade) { const error = failTrade(); if (error) throw error; } calls.trades.push({ movement, created }); },
 };
 r.mount(React.createElement(TradeDialog, props));
 const amount = label => r.find(node => node.type === 'Field' && String(node.props.label).startsWith(label)).children.find(child => child.type === ui.FormattedNumberInput);
 const enter = (label, value) => { amount(label).props.onValueChange(value); r.update(); };
 const picker = () => r.find(node => node.type === 'InstrumentPicker');
 const submit = async () => { r.find(node => node.type === 'form').props.onSubmit({ preventDefault() {} }); await r.flush(); };
 const footer = () => r.find(node => node.type === ui.FormFooter);
 return { calls, amount, enter, picker, submit, footer };
}

test('a buy pays with the account’s own dollars and fills a coin the account did not hold, saved first', async () => {
 const view = open({ mode: 'buy' });
 const html = r.html();
 assert.match(html, /Trade in Crypto wallet/);
 const pay = r.find(node => node.type === ui.NativeSelect);
 assert.equal(pay.props.value, 'cash');
 assert.ok([...walk(pay)].some(node => node.type === 'option' && text(node).startsWith('Crypto wallet · Available cash')));
 assert.deepEqual(view.picker().props.firstSymbols, ['SOL', 'BTC']);
 assert.equal(view.footer().props.blocked, 'Choose a coin or a share to buy.');
 view.picker().props.onChange('Cardano');
 await r.flush();
 // The fetched price fills the price field; the note under it would only repeat it.
 assert.equal(view.amount('Price of 1 ADA in USD').props.value, 0.5);
 assert.doesNotMatch(r.html(), /Current price/);
 view.enter('Amount spent', 500);
 assert.equal(view.amount('Quantity received').props.value, 1000);
 // A price typed over it buys fewer, and the note keeps the market's beside it.
 view.enter('Price of 1 ADA in USD', 0.625);
 assert.equal(view.amount('Quantity received').props.value, 800);
 assert.match(r.html(), /Current price: \$0\.5/);
 view.enter('Price of 1 ADA in USD', 0.5);
 assert.equal(view.footer().props.blocked, undefined);
 assert.match(r.html(), /Balances after this transaction/);
 await view.submit();
 assert.equal(view.calls.records.length, 1);
 assert.equal(view.calls.records[0].name, 'Cardano');
 assert.equal(view.calls.records[0].holding_account_id, 'wallet');
 const [{ movement, created }] = view.calls.trades;
 assert.equal(movement.source_id, 'cash');
 assert.equal(movement.target_id, view.calls.records[0].id);
 assert.equal(movement.sent, 500);
 assert.equal(movement.received, 1000);
 assert.equal(created.id, view.calls.records[0].id);
 assert.equal(view.calls.closed, 1);
});

test('a coin whose price cannot be read asks for the quantity instead', async () => {
 const view = open({ mode: 'buy' }, { quote: async () => { throw Error('offline'); } });
 view.picker().props.onChange('Cardano');
 await r.flush();
 assert.match(r.html(), /Price unavailable\. Enter the quantity received\./);
 view.enter('Amount spent', 100);
 assert.equal(view.footer().props.blocked, 'Enter an amount greater than zero.');
 view.enter('Quantity received', 800);
 assert.equal(view.footer().props.blocked, undefined);
});

test('a swap gives SOL for BTC at their prices and shows the gain on what was given', async () => {
 const view = open({ mode: 'swap', from: 'sol', coin: 'Bitcoin' });
 assert.deepEqual(view.picker().props.excludedSymbols, ['SOL']);
 assert.deepEqual(view.picker().props.firstSymbols, ['BTC']);
 view.enter('Quantity given', 40);
 // Both prices start at the market's and can be typed over.
 assert.equal(view.amount('Price of 1 SOL in USD').props.value, 150);
 assert.equal(view.amount('Price of 1 BTC in USD').props.value, 60000);
 assert.equal(view.amount('Quantity received').props.value, 0.1);
 assert.match(r.html(), /Trade value: <strong>\$6,000<\/strong>/);
 view.enter('Price of 1 BTC in USD', 50000);
 assert.equal(view.amount('Quantity received').props.value, 0.12);
 view.enter('Quantity received', 0.1);
 assert.equal(view.amount('Price of 1 BTC in USD').props.value, 60000);
 assert.match(r.html(), new RegExp(`Gain/loss on Solana: <strong[^>]*>${formatSignedMoney(2000, 'USD', 'en-US').replace(/[+$]/g, '\\$&')}`));
 view.enter('Quantity given', 200);
 assert.match(view.footer().props.blocked, /^Only .* available$/);
 // Use all gives every unit, and then the Available line has nothing left to add.
 view.enter('Quantity given', 40);
 const useAll = r.find(node => node.type === ui.Button && text(node) === 'Use all');
 r.fire(useAll, 'onClick');
 assert.equal(view.amount('Quantity given').props.value, 150);
 assert.equal(r.all(node => node.type === ui.Button && text(node) === 'Use all').length, 0);
 view.enter('Quantity given', 40);
 view.enter('Quantity received', 0.1);
 await view.submit();
 const [{ movement, created }] = view.calls.trades;
 assert.deepEqual([movement.source_id, movement.target_id, movement.sent, movement.received, movement.source_value, movement.target_value], ['sol', 'btc', 40, 0.1, 6000, 6000]);
 assert.equal(created, null);
 assert.equal(view.calls.records.length, 0);
});

test('a sell sends the money back to the account’s cash; a refused save can be changed and saved again', async () => {
 let refuse = true;
 const view = open({ mode: 'sell', from: 'btc' }, { failTrade: () => refuse ? Object.assign(Error('Server said no'), { confirmedFailure: true }) : null });
 const selects = r.all(node => node.type === ui.NativeSelect);
 assert.equal(selects[1].props.value, 'cash');
 view.enter('Quantity sold', 0.5);
 assert.equal(view.amount('Net amount received').props.value, 30000);
 await view.submit();
 assert.match(r.html(), /Server said no/);
 assert.equal(view.calls.closed, 0);
 refuse = false;
 await view.submit();
 assert.equal(view.calls.trades[0].movement.received, 30000);
 assert.equal(view.calls.closed, 1);
});

test('switching modes keeps the sides the new mode allows and asks for the rest', () => {
 const view = open({ mode: 'buy' });
 r.fire(r.find(node => node.type === 'Segmented'), 'onChange', 'sell');
 assert.equal(view.footer().props.blocked, 'Choose what to give.');
 assert.equal(r.all(node => node.type === ui.NativeSelect)[1].props.value, 'cash');
 r.fire(r.find(node => node.type === 'Segmented'), 'onChange', 'swap');
 assert.equal(view.footer().props.blocked, 'Choose what to give.');
});

test('a total typed as the price of one unit is flagged, never silently taken for a fair price', () => {
 // 15 December 2026: 1,500 typed as the price of one SOL (the market's 150) read as 1,500 × 1,500.
 const view = open({ mode: 'swap', from: 'sol', coin: 'Bitcoin' });
 view.enter('Quantity given', 10);
 const warning = () => r.all(node => node.type === 'small' && node.props.role === 'alert').map(text);
 assert.deepEqual(warning(), []);
 view.enter('Price of 1 SOL in USD', 1500);
 assert.deepEqual(warning(), ['Market price: $150']);
 assert.match(r.html(), /Trade value: <strong>\$15,000<\/strong>/);
 // Under half the market's is flagged too; anything closer is a real trade price.
 view.enter('Price of 1 SOL in USD', 70);
 assert.equal(warning().length, 1);
 view.enter('Price of 1 SOL in USD', 140);
 assert.deepEqual(warning(), []);
 view.enter('Price of 1 BTC in USD', 200000);
 assert.deepEqual(warning(), ['Market price: $60,000']);
});
