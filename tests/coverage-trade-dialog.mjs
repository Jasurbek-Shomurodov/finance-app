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
 const calls = { trades: [], attempts: [], closed: 0 };
 const props = {
  start: { account: wallet, ...start }, records, accounts: [wallet], market: null, onClose: () => calls.closed++, quote,
  saveTrade: async (movement, created) => { calls.attempts.push({ movement, created }); const error = failTrade?.(calls.attempts.length); if (error) throw error; calls.trades.push({ movement, created }); },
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

test('a buy pays with the account’s own dollars and fills a coin the account did not hold, saved with it', async () => {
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
 assert.equal(view.calls.attempts.length, 1, 'one request: the coin travels with its trade');
 const [{ movement, created }] = view.calls.trades;
 assert.deepEqual([created.name, created.holding_account_id, created.quantity, created.amount, created.cost], ['Cardano', 'wallet', 0, 0, 0]);
 assert.equal(movement.source_id, 'cash');
 assert.equal(movement.target_id, created.id);
 assert.equal(movement.sent, 500);
 assert.equal(movement.received, 1000);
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

// Migration 189: a coin the account does not hold travels with its trade, and the database saves both or neither.
const refused = message => Object.assign(Error(message), { confirmedFailure: true });
const lost = () => Error('Connection unavailable. Your changes have not been saved.');
async function buyNewCoin(options) {
 const view = open({ mode: 'buy' }, options);
 view.picker().props.onChange('Cardano');
 await r.flush();
 view.enter('Amount spent', 500);
 return view;
}
const saveButton = () => text(r.find(node => node.type === ui.Button && node.props.disabled !== undefined && /Retry|Save/.test(text(node))));
const fields = () => r.find(node => node.type === 'fieldset');

test('a trade into a new coin whose answer never came is sent again exactly as it was, coin and all', async () => {
 const view = await buyNewCoin({ failTrade: attempt => attempt === 1 ? lost() : null });
 await view.submit();
 assert.match(r.html(), /Connection unavailable/);
 // The trade may be on file: nothing can be changed, and Retry sends the same trade and the same coin.
 assert.equal(fields().props.disabled, true);
 assert.equal(saveButton(), 'Retry');
 await view.submit();
 assert.equal(view.calls.attempts.length, 2);
 assert.equal(view.calls.attempts[1].movement, view.calls.attempts[0].movement, 'the very trade first sent, so the database answers it as saved');
 assert.equal(view.calls.attempts[1].created, view.calls.attempts[0].created);
 assert.equal(view.calls.attempts[0].movement.target_id, view.calls.attempts[0].created.id);
 assert.equal(view.calls.trades.length, 1);
 assert.equal(view.calls.closed, 1);
});

test('a refused trade into a new coin saved nothing: it can be changed and saved again, or given up with nothing to take back', async () => {
 const view = await buyNewCoin({ failTrade: attempt => attempt === 1 ? refused('Insufficient balance or holding quantity.') : null });
 await view.submit();
 assert.match(r.html(), /Insufficient balance or holding quantity/);
 assert.equal(fields().props.disabled, false);
 assert.equal(view.picker().props.disabled, undefined, 'the coin can still be changed: none was saved');
 assert.equal(saveButton(), 'Save');
 view.enter('Amount spent', 400);
 await view.submit();
 const [first, second] = view.calls.attempts;
 assert.deepEqual([first.movement.sent, second.movement.sent, second.movement.received], [500, 400, 800]);
 assert.deepEqual([second.movement.id, second.created.id], [first.movement.id, first.created.id], 'the same ids, so a retry is never a second trade or a second coin');
 assert.equal(view.calls.closed, 1);
 // Given up after a refusal: the dialog closes and sends nothing more.
 const other = await buyNewCoin({ failTrade: () => refused('Insufficient balance or holding quantity.') });
 await other.submit();
 other.cancel();
 await r.flush();
 assert.deepEqual([other.calls.closed, other.calls.attempts.length, other.calls.trades.length], [1, 1, 0]);
});

test('a lost answer followed by a refusal lets the trade be changed again', async () => {
 const view = await buyNewCoin({ failTrade: attempt => attempt === 1 ? lost() : attempt === 2 ? refused('Too many attempts. Try again shortly.') : null });
 await view.submit();
 await view.submit();
 assert.match(r.html(), /Too many attempts/);
 assert.equal(fields().props.disabled, false);
 r.fire(r.find(node => node.type === ui.DatePicker), 'onChange', '2026-12-01');
 await view.submit();
 assert.equal(view.calls.attempts.length, 3);
 assert.equal(view.calls.attempts[2].movement.date, '2026-12-01');
 assert.equal(view.calls.attempts[2].created.id, view.calls.attempts[0].created.id);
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
