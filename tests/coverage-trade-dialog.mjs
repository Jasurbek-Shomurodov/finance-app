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

function open(start, { quote = async () => 0.5, failTrade, failRecord, discard } = {}) {
 const calls = { records: [], trades: [], discarded: [], closed: 0 };
 const props = {
  start: { account: wallet, ...start }, records, accounts: [wallet], market: null, onClose: () => calls.closed++, quote,
  saveRecord: async record => { calls.records.push(record); const error = failRecord?.(calls.records.length); if (error) throw error; },
  saveTrade: async (movement, created) => { if (failTrade) { const error = failTrade(); if (error) throw error; } calls.trades.push({ movement, created }); },
  discardRecord: async record => { calls.discarded.push(record); if (discard) await discard(record); },
 };
 r.mount(React.createElement(TradeDialog, props));
 const amount = label => r.find(node => node.type === 'Field' && String(node.props.label).startsWith(label)).children.find(child => child.type === ui.FormattedNumberInput);
 const enter = (label, value) => { amount(label).props.onValueChange(value); r.update(); };
 const picker = () => r.find(node => node.type === 'InstrumentPicker');
 const submit = async () => { r.find(node => node.type === 'form').props.onSubmit({ preventDefault() {} }); await r.flush(); };
 const footer = () => r.find(node => node.type === ui.FormFooter);
 const cancel = () => { r.find(node => node.type === ui.FormFooter).props.onCancel(); r.update(); };
 return { calls, amount, enter, picker, submit, footer, cancel };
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
 const warning = () => r.all(node => node.type === 'p' && node.props.role === 'alert').map(text);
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
 // The note sits under the row, never inside a field of it, so the row's three controls share one top.
 const inField = r.all(node => node.type === 'Field').some(field => [...walk(field)].some(node => node.props?.role === 'alert'));
 assert.equal(inField, false);
});

// Review of 31 December 2026: a coin the account does not hold is one request and the trade another.
const refused = message => Object.assign(Error(message), { confirmedFailure: true });
async function buyNewCoin(options) {
 const view = open({ mode: 'buy' }, options);
 view.picker().props.onChange('Cardano');
 await r.flush();
 view.enter('Amount spent', 500);
 return view;
}

test('a coin whose save was never answered is sent again exactly as it was, and the trade follows once', async () => {
 const view = await buyNewCoin({ failRecord: attempt => attempt === 1 ? Error('Connection unavailable. Your changes have not been saved.') : null });
 await view.submit();
 assert.match(r.html(), /Connection unavailable/);
 assert.equal(view.calls.trades.length, 0, 'no trade into a coin that may not be there');
 // The coin may be on file: it cannot be changed any more, and Retry sends the same record under the same id.
 assert.equal(view.picker().props.disabled, true);
 assert.equal(text(r.find(node => node.type === ui.Button && node.props.disabled !== undefined && /Retry|Save/.test(text(node)))), 'Retry');
 await view.submit();
 assert.equal(view.calls.records.length, 2);
 assert.equal(view.calls.records[1], view.calls.records[0], 'the very record first sent, so the database answers it as saved');
 assert.equal(view.calls.trades.length, 1);
 assert.equal(view.calls.trades[0].movement.target_id, view.calls.records[0].id);
 assert.equal(view.calls.closed, 1);
 assert.equal(view.calls.discarded.length, 0, 'a recorded trade keeps its coin');
});

test('the database saying the coin is on file already counts as saved; the date may change, the coin sent may not', async () => {
 // Attempt 1 is never answered (it saved); attempt 2 is turned away before the database (too many requests), which
 // unlocks the amounts; attempt 3 is answered that the record is there.
 const view = await buyNewCoin({ failRecord: attempt => attempt === 1 ? Error('Connection unavailable. Your changes have not been saved.') : attempt === 2 ? refused('Too many attempts. Try again shortly.') : refused('This record changed since you opened it. Reload it before saving.') });
 await view.submit();
 await view.submit();
 assert.match(r.html(), /Too many attempts/);
 assert.equal(view.picker().props.disabled, true, 'a coin that may be on file stays the coin of this trade');
 r.fire(r.find(node => node.type === ui.DatePicker), 'onChange', '2026-12-01');
 await view.submit();
 assert.equal(view.calls.records.length, 3);
 assert.ok(view.calls.records.every(record => record === view.calls.records[0]), 'never a second version of the coin under the same id');
 assert.equal(view.calls.trades.length, 1, 'the trade goes on into the coin that is there');
 assert.equal(view.calls.trades[0].movement.date, '2026-12-01');
 assert.equal(view.calls.closed, 1);
});

test('a coin the server refused outright is not on file: it can be changed, and nothing is taken back on Cancel', async () => {
 const view = await buyNewCoin({ failRecord: attempt => attempt === 1 ? refused('Check the record fields.') : null });
 await view.submit();
 assert.match(r.html(), /Check the record fields/);
 assert.equal(view.picker().props.disabled, false);
 view.cancel();
 assert.equal(view.calls.closed, 1);
 assert.equal(view.calls.discarded.length, 0);
 assert.equal(view.calls.trades.length, 0);
});

test('a coin saved for a trade that is then refused and given up is taken back; a removal that fails is left quietly', async () => {
 for (const discard of [undefined, async () => { throw Error('This record still has linked items. Delete or move them first, or close it instead.'); }]) {
  const view = await buyNewCoin({ failTrade: () => refused('Insufficient funds are available.'), discard });
  await view.submit();
  assert.match(r.html(), /Insufficient funds are available/);
  assert.equal(view.calls.records.length, 1);
  assert.equal(view.calls.discarded.length, 0, 'nothing is taken back while the dialog is open: the trade can still be saved');
  // Saving again does not save the coin a second time.
  await view.submit();
  assert.equal(view.calls.records.length, 1);
  view.cancel();
  await r.flush();
  assert.deepEqual(view.calls.discarded, [view.calls.records[0]], 'only the coin this dialog saved');
  assert.equal(view.calls.closed, 1);
  assert.match(String(view.calls.discarded[0].quantity), /^0$/);
 }
});

test('giving up a trade into a coin the account already held takes nothing back', async () => {
 const view = open({ mode: 'buy', coin: 'Bitcoin' }, { failTrade: () => refused('Insufficient funds are available.') });
 view.enter('Amount spent', 500);
 view.enter('Quantity received', 0.01);
 await view.submit();
 view.cancel();
 assert.equal(view.calls.records.length, 0);
 assert.equal(view.calls.discarded.length, 0);
 assert.equal(view.calls.closed, 1);
});

test('money a sale pays into cash is saved as its field shows it, with no calculation tail', async () => {
 const view = open({ mode: 'sell', from: 'btc' });
 view.enter('Quantity sold', 0.0001234);
 view.enter('Price of 1 BTC in USD', 91234.56);
 const field = view.amount('Net amount received');
 assert.equal(field.props.value, 11.26, 'what the field shows is what is saved');
 assert.equal(field.props.displayFractionDigits, 2, 'shown to the cent');
 assert.match(r.html(), /Trade value: <strong>\$11<\/strong>/);
 await view.submit();
 const [{ movement }] = view.calls.trades;
 assert.deepEqual([movement.received, movement.source_value, movement.target_value], [11.26, 11.26, 11.26]);
 // An amount the person typed is shown and saved exactly as typed.
 const typed = open({ mode: 'sell', from: 'btc' });
 typed.enter('Quantity sold', 0.0001234);
 typed.enter('Net amount received', 11.258);
 assert.equal(typed.amount('Net amount received').props.displayFractionDigits, undefined);
 await typed.submit();
 assert.equal(typed.calls.trades[0].movement.received, 11.258);
});

test('Use all after such a sale fills in a balance without a tail', () => {
 // The cash as the sale above left it: 2,500 + 11.26.
 const view = open({ mode: 'buy' });
 assert.equal(cash.amount + 11.26, 2511.26);
 const before = records[0];
 records[0] = { ...cash, amount: 2511.26 };
 try {
  const again = open({ mode: 'buy' });
  r.fire(r.find(node => node.type === ui.Button && text(node) === 'Use all'), 'onClick');
  assert.equal(again.amount('Amount spent').props.value, 2511.26);
 } finally { records[0] = before; }
 assert.ok(view);
});

// QA, 31 December 2026: an account with no cash of its own, the coin picked before what pays for it.
test('a new coin picked before the paying account gets its price once the account is chosen', async () => {
 const asked = [];
 const view = open({ mode: 'buy' }, { quote: async record => { asked.push([record.name, record.currency]); return 0.5; } });
 const pay = () => r.find(node => node.type === ui.NativeSelect);
 pay().props.onChange({ target: { value: '' } });
 r.update();
 view.picker().props.onChange('Cardano');
 await r.flush();
 assert.equal(asked.length, 0, 'no currency to price it in yet');
 pay().props.onChange({ target: { value: 'cash' } });
 await r.flush();
 assert.deepEqual(asked, [['Cardano', 'USD']]);
 assert.equal(view.amount('Price of 1 ADA in USD').props.value, 0.5);
 view.enter('Amount spent', 500);
 assert.equal(view.amount('Quantity received').props.value, 1000);
 assert.equal(view.footer().props.blocked, undefined);
 // Choosing the same account again does not ask twice; a coin the account holds is never asked for.
 pay().props.onChange({ target: { value: 'cash' } });
 await r.flush();
 assert.equal(asked.length, 1);
});
