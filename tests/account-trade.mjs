import test from 'node:test';
import assert from 'node:assert/strict';
import { loadTS } from './helpers/load-ts.mjs';

const { tradeModes, newTradeDraft, withMode, accountHoldings, tradeCash, tradeSources, heldSymbols, heldCoin, newCoin, tradeSides, tradeFigures, tradeMovement, realizedGain, available, tradeBlocker, demoTrade, workedOut, afterCoinSave, untouchedCoin, recordOnFileMessage } = loadTS('lib/account-trade.ts');

const today = '2026-12-15';
let seq = 0;
const ids = () => `00000000-0000-4000-8000-${String(++seq).padStart(12, '0')}`;
const wallet = { id: 'wallet', name: 'Crypto wallet', kind: 'Crypto', currency: 'USD', member_id: 'sam' };
const brokerage = { id: 'brokerage', name: 'Brokerage', kind: 'Stock', currency: 'USD' };
const record = (id, patch) => ({ id, name: id, kind: 'Cash', currency: 'USD', amount: 0, quantity: 1, cost: 0, rate: 0, date: '2026-01-01', frequency: 'Once', notes: '', ...patch });
const usd = record('usd', { name: 'Available cash', amount: 2500, holding_account_id: 'wallet' });
const checking = record('checking', { name: 'Everyday checking', amount: 9000 });
const btc = record('btc', { name: 'Bitcoin', kind: 'Crypto', amount: 60000, quantity: 0.5, cost: 40000, holding_account_id: 'wallet' });
const sol = record('sol', { name: 'Solana', kind: 'Crypto', amount: 150, quantity: 100, cost: 90, holding_account_id: 'wallet' });
const empty = record('eth', { name: 'Ethereum', kind: 'Crypto', amount: 3000, quantity: 0, cost: 0, holding_account_id: 'wallet' });
const aapl = record('aapl', { name: 'AAPL', kind: 'Stock', amount: 230, quantity: 10, cost: 150, holding_account_id: 'brokerage' });
const closedCash = record('old', { amount: 100, closed_on: '2026-06-01' });
const records = [checking, usd, btc, sol, empty, aapl, closedCash];
const draft = (mode, patch = {}) => ({ ...newTradeDraft(mode, today, ids), ...patch });
const figuresOf = (d, prices = {}) => { const sides = tradeSides(d, wallet, records); return { sides, figures: tradeFigures(d, sides, prices) }; };

test('a crypto account buys, sells and swaps; a stock account only buys and sells', () => {
 assert.deepEqual(tradeModes(wallet), ['buy', 'sell', 'swap']);
 assert.deepEqual(tradeModes(brokerage), ['buy', 'sell']);
});

test('the account’s own cash pays first, then every other open cash account; closed ones never', () => {
 assert.deepEqual(tradeCash(wallet, records).map(item => item.id), ['usd', 'checking']);
 assert.deepEqual(tradeSources('buy', wallet, records).map(item => item.id), ['usd', 'checking']);
});

test('only the account’s own holdings of its kind with units can be sold or swapped', () => {
 assert.deepEqual(accountHoldings(wallet, records).map(item => item.id), ['btc', 'sol', 'eth']);
 assert.deepEqual(tradeSources('swap', wallet, records).map(item => item.id), ['btc', 'sol']);
 assert.deepEqual(tradeSources('sell', brokerage, records).map(item => item.id), ['aapl']);
 assert.deepEqual(heldSymbols(wallet, records), ['BTC', 'SOL', 'ETH']);
});

test('a coin is matched to the account’s holding by its symbol, whatever name it was picked by', () => {
 assert.equal(heldCoin(wallet, records, 'Bitcoin (BTC)')?.id, 'btc');
 assert.equal(heldCoin(wallet, records, 'BTC')?.id, 'btc');
 assert.equal(heldCoin(wallet, records, 'Cardano (ADA)'), undefined);
 assert.equal(heldCoin(brokerage, records, 'BTC'), undefined);
});

test('a coin the account does not hold is a new, empty holding in it, owned like the account', () => {
 const d = draft('buy', { from: 'usd', coin: 'Cardano (ADA)' });
 const { created, to } = tradeSides(d, wallet, records, { member_id: 'sam', shared: false });
 assert.equal(to, created);
 assert.equal(created.id, d.newId);
 assert.deepEqual([created.kind, created.name, created.currency, created.quantity, created.cost, created.amount, created.holding_account_id, created.opened_on, created.member_id], ['Crypto', 'Cardano (ADA)', 'USD', 0, 0, 0, 'wallet', today, 'sam']);
 assert.equal(newCoin(brokerage, { name: 'NVDA', currency: 'USD', id: 'x', date: today }).kind, 'Stock');
});

test('buying with the account’s dollars: the units follow the live price until they are typed', () => {
 const d = draft('buy', { from: 'usd', coin: 'Bitcoin (BTC)', sent: 1000 });
 const { sides, figures } = figuresOf(d, { to: 62500 });
 assert.equal(figures.received, 0.016);
 const movement = tradeMovement(d, sides, figures);
 assert.deepEqual(movement, { id: d.id, kind: 'buy', source_id: 'usd', target_id: 'btc', sent: 1000, received: 0.016, source_value: 1000, target_value: 1000, fee: 0, date: today, notes: '' });
 // What the person typed wins over the price, and keeps every decimal.
 const typed = { ...d, received: 0.01601234 };
 assert.equal(tradeMovement(typed, sides, tradeFigures(typed, sides, { to: 62500 })).received, 0.01601234);
 // Without a price, nothing is guessed.
 assert.equal(figuresOf(d).figures.received, 0);
});

test('swapping SOL for BTC: one movement, its value from the SOL price, and the gain against SOL’s cost', () => {
 const d = draft('swap', { from: 'sol', coin: 'Bitcoin (BTC)', sent: 40 });
 const { sides, figures } = figuresOf(d, { from: 145, to: 58000 });
 assert.equal(figures.value, 5800);
 assert.equal(figures.received, 0.1);
 const movement = tradeMovement(d, sides, figures);
 assert.deepEqual([movement.kind, movement.source_id, movement.target_id, movement.sent, movement.received, movement.source_value, movement.target_value], ['sell', 'sol', 'btc', 40, 0.1, 5800, 5800]);
 // 40 SOL cost 3,600 (90 each); traded for 5,800.
 assert.equal(realizedGain(sol, 40, movement.source_value), 2200);
 assert.equal(realizedGain(sol, 40, 3000), -600);
});

test('a swap into a coin in another currency needs its cost in that currency', () => {
 const euroCoin = record('xrp', { name: 'XRP', kind: 'Crypto', currency: 'EUR', amount: 2, quantity: 10, cost: 1, holding_account_id: 'wallet' });
 const all = [...records, euroCoin];
 const d = draft('swap', { from: 'sol', coin: 'XRP', sent: 10, value: 1450, received: 700, cost: 0 });
 const sides = tradeSides(d, wallet, all);
 const figures = tradeFigures(d, sides, {});
 assert.equal(figures.same, false);
 const movement = tradeMovement(d, sides, figures);
 assert.equal(tradeBlocker(d, sides, movement, today), 'Enter an amount greater than zero.');
 const priced = { ...d, cost: 1330 };
 assert.equal(tradeMovement(priced, sides, figures).target_value, 1330);
});

test('selling back to the account’s cash: in one currency the cash received is the sale’s value', () => {
 const d = draft('sell', { from: 'btc', to: 'usd', sent: 0.1 });
 const { sides, figures } = figuresOf(d, { from: 61000 });
 assert.equal(figures.received, 6100);
 const movement = tradeMovement(d, sides, figures);
 assert.deepEqual([movement.kind, movement.source_value, movement.target_value, movement.received], ['sell', 6100, 6100, 6100]);
 // What actually arrived, after fees, is both sides' value.
 const arrived = { ...d, received: 6050 };
 const after = tradeMovement(arrived, sides, tradeFigures(arrived, sides, { from: 61000 }));
 assert.deepEqual([after.source_value, after.target_value], [6050, 6050]);
});

test('Save waits for both sides, an amount within what is held and a date not in the future', () => {
 const blocker = d => { const sides = tradeSides(d, wallet, records); const figures = tradeFigures(d, sides, { to: 60000, from: 150 }); return tradeBlocker(d, sides, sides.from && sides.to ? tradeMovement(d, sides, figures) : null, today); };
 assert.equal(blocker(draft('buy')), 'Choose what to pay with.');
 assert.equal(blocker(draft('swap')), 'Choose what to give.');
 assert.equal(blocker(draft('buy', { from: 'usd' })), 'Choose a coin or a share to buy.');
 assert.equal(blocker(draft('swap', { from: 'sol' })), 'Choose what to receive.');
 assert.equal(blocker(draft('sell', { from: 'sol' })), 'Choose where the money goes.');
 assert.equal(blocker(draft('buy', { from: 'usd', coin: 'BTC', sent: 2500.01 })), 'Only {amount} available');
 assert.equal(blocker(draft('swap', { from: 'sol', coin: 'BTC', sent: 101 })), 'Only {amount} available');
 assert.equal(blocker(draft('buy', { from: 'usd', coin: 'BTC' })), 'Enter an amount greater than zero.');
 assert.equal(blocker(draft('buy', { from: 'usd', coin: 'BTC', sent: 100, date: '2026-12-16' })), 'Choose a date that is not in the future.');
 assert.equal(blocker(draft('buy', { from: 'usd', coin: 'BTC', sent: 100, fee: 101 })), 'The purchase fee cannot exceed its total cost.');
 assert.equal(blocker(draft('buy', { from: 'usd', coin: 'BTC', sent: 2500 })), undefined);
 assert.equal(blocker(draft('swap', { from: 'sol', coin: 'BTC', sent: 100 })), undefined);
});

test('another mode starts the amounts again and keeps only a paying side that can still pay', () => {
 const d = draft('buy', { from: 'usd', coin: 'BTC', sent: 500, received: 0.01, fee: 2 });
 const swap = withMode(d, 'swap', tradeSources('swap', wallet, records));
 assert.deepEqual([swap.mode, swap.from, swap.sent, swap.received, swap.fee, swap.coin], ['swap', '', 0, null, 0, 'BTC']);
 const sell = withMode(draft('swap', { from: 'sol', sent: 3 }), 'sell', tradeSources('sell', wallet, records));
 assert.deepEqual([sell.from, sell.sent], ['sol', 0]);
 assert.equal(withMode(d, 'buy', []), d);
});

test('what each side holds: units of a holding, the balance of cash', () => {
 assert.equal(available(sol), 100);
 assert.equal(available(usd), 2500);
});

test('the sample workspace applies a trade as the database does', () => {
 const buy = { id: 'm1', kind: 'buy', source_id: 'usd', target_id: 'btc', sent: 1000, received: 0.02, source_value: 1000, target_value: 1000, fee: 0, date: today, notes: '' };
 const afterBuy = demoTrade(records, buy);
 assert.equal(afterBuy.find(row => row.id === 'usd').amount, 1500);
 const bought = afterBuy.find(row => row.id === 'btc');
 assert.equal(bought.quantity, 0.52);
 assert.equal(bought.amount, 60000);
 assert.equal(bought.cost, (0.5 * 40000 + 1000) / 0.52);
 const swap = { ...buy, id: 'm2', kind: 'sell', source_id: 'sol', target_id: 'ada', sent: 40, received: 10000, source_value: 5800, target_value: 5800 };
 const ada = newCoin(wallet, { name: 'Cardano (ADA)', currency: 'USD', id: 'ada', date: today });
 const afterSwap = demoTrade(records, swap, ada);
 assert.equal(afterSwap.find(row => row.id === 'sol').quantity, 60);
 const received = afterSwap.find(row => row.id === 'ada');
 assert.deepEqual([received.quantity, received.amount, received.cost], [10000, 0.58, 0.58]);
 const sale = { ...buy, id: 'm3', kind: 'sell', source_id: 'btc', target_id: 'usd', sent: 0.1, received: 6000, source_value: 6000, target_value: 6000 };
 const afterSale = demoTrade(records, sale);
 assert.equal(afterSale.find(row => row.id === 'btc').quantity, 0.4);
 assert.equal(afterSale.find(row => row.id === 'usd').amount, 8500);
 // A coin already in the rows is not added twice.
 assert.equal(demoTrade([...records, ada], swap, ada).filter(row => row.id === 'ada').length, 1);
});

test('the prices are set by hand: the price given sets the value, the price received sets the units received', () => {
 const usdt = record('usdt', { name: 'Tether', kind: 'Crypto', amount: 1, quantity: 1500, cost: 1, holding_account_id: 'wallet' });
 const base = { ...newTradeDraft('swap', today, ids, { from: 'usdt', coin: 'Bitcoin' }), sent: 1500 };
 const sides = { from: usdt, to: btc };
 // The market's prices until one is typed.
 let figures = tradeFigures(base, sides, { from: 0.9987, to: 45084.13 });
 assert.deepEqual([figures.value, figures.fromPrice, figures.toPrice], [1498.05, 0.9987, 45084.13]);
 assert.equal(figures.received, Math.round(1498.05 / 45084.13 * 1e8) / 1e8);
 // BTC bought at 44,000 and USDT given at exactly 1: the units received follow.
 figures = tradeFigures({ ...base, fromPrice: 1, toPrice: 44000 }, sides, { from: 0.9987, to: 45084.13 });
 assert.deepEqual([figures.value, figures.received, figures.fromPrice, figures.toPrice], [1500, 0.03409091, 1, 44000]);
 // Typing the units received instead makes the BTC price what they come to.
 figures = tradeFigures({ ...base, fromPrice: 1, received: 0.03 }, sides, { to: 45084.13 });
 assert.equal(figures.received, 0.03);
 assert.equal(figures.toPrice, 1500 / 0.03);
 // Without any price nothing is guessed.
 assert.deepEqual([tradeFigures(base, sides, {}).value, tradeFigures(base, sides, {}).toPrice], [0, null]);
});

test('a buy’s price sets the units bought; a sale’s price sets the money received, and the money typed sets the price', () => {
 const buy = draft('buy', { from: 'usd', coin: 'Bitcoin (BTC)', sent: 1000, toPrice: 50000 });
 const bought = figuresOf(buy, { to: 62500 }).figures;
 assert.deepEqual([bought.received, bought.toPrice, bought.fromPrice], [0.02, 50000, null]);
 const sell = draft('sell', { from: 'btc', to: 'usd', sent: 0.1, fromPrice: 60500 });
 const sold = figuresOf(sell, { from: 61000 }).figures;
 assert.deepEqual([sold.value, sold.received, sold.fromPrice], [6050, 6050, 60500]);
 const netted = figuresOf({ ...sell, received: 6000 }, { from: 61000 }).figures;
 assert.deepEqual([netted.received, netted.fromPrice], [6000, 60000]);
});

// Review of 31 December 2026: a worked-out value was rounded to cents before it was saved.
test('a worked-out value keeps eight decimals: a tiny-price swap can be saved and a small sale loses nothing', () => {
 const shib = record('shib', { name: 'Shiba Inu', kind: 'Crypto', amount: 0.00001, quantity: 1000000, cost: 0.000008, holding_account_id: 'wallet' });
 const swap = { ...newTradeDraft('swap', today, ids, { from: 'shib', coin: 'Bitcoin' }), sent: 100 };
 const sides = { from: shib, to: btc };
 const figures = tradeFigures(swap, sides, { from: 0.00001, to: 50000 });
 // 100 × 0.00001 is 0.001, which cents rounded to nothing ("Enter an amount greater than zero").
 assert.deepEqual([figures.value, figures.received], [0.001, 0.00000002]);
 const movement = tradeMovement(swap, sides, figures);
 assert.deepEqual([movement.sent, movement.received, movement.source_value, movement.target_value], [100, 0.00000002, 0.001, 0.001]);
 assert.equal(tradeBlocker(swap, sides, movement, today), undefined);
 // Money a sale pays into cash is saved as its field shows it: 0.0001234 BTC at 91,234.56 credits 11.26, and both
 // sides of the trade carry that one amount, so no cent appears or vanishes between them.
 const sale = draft('sell', { from: 'btc', to: 'usd', sent: 0.0001234, fromPrice: 91234.56 });
 const { sides: saleSides, figures: sold } = figuresOf(sale);
 assert.deepEqual([sold.value, sold.received], [11.26, 11.26]);
 const saleMovement = tradeMovement(sale, saleSides, sold);
 assert.deepEqual([saleMovement.received, saleMovement.source_value, saleMovement.target_value], [11.26, 11.26, 11.26]);
 assert.equal(realizedGain(btc, sale.sent, saleMovement.source_value), 11.26 - 0.0001234 * 40000);
 // The cash balance keeps no tail, so Use all on the next buy fills in 2,511.26.
 assert.equal(available(demoTrade(records, saleMovement).find(row => row.id === 'usd')), 2511.26);
 // Below one, a sale keeps eight decimals: 100 units at 0.00001 fetch 0.001 rather than nothing.
 assert.equal(tradeFigures({ ...newTradeDraft('sell', today, ids, { from: 'shib' }), to: 'usd', sent: 100 }, { from: shib, to: usd }, { from: 0.00001 }).received, 0.001);
 // No floating-point tail is kept: 0.1 × 3 is 0.3.
 assert.equal(figuresOf(draft('sell', { from: 'btc', to: 'usd', sent: 0.1, fromPrice: 3 })).figures.value, 0.3);
 // What a person typed is never rounded, to cents or to eight decimals.
 const typed = figuresOf({ ...sale, received: 11.2583447047 }).figures;
 assert.deepEqual([typed.value, typed.received], [11.2583447047, 11.2583447047]);
 assert.equal(workedOut(sale, 'received'), true);
 assert.equal(workedOut({ ...sale, received: 11.26 }, 'received'), false);
 assert.equal(workedOut({ ...sale, value: 11 }, 'value'), false);
});

// Review of 31 December 2026: the new coin is one request and its trade another.
test('where a new coin’s own save stands after each attempt', () => {
 const lost = Error('Connection unavailable. Your changes have not been saved.');
 const refusal = Object.assign(Error('Check the record fields.'), { confirmedFailure: true });
 const onFile = Object.assign(Error(recordOnFileMessage), { confirmedFailure: true });
 assert.equal(afterCoinSave('none'), 'saved');
 assert.equal(afterCoinSave('none', lost), 'unknown', 'an answer that never came may have saved');
 assert.equal(afterCoinSave('none', refusal), 'none', 'a refusal saved nothing');
 assert.equal(afterCoinSave('unknown', refusal), 'unknown', 'a later refusal does not undo an earlier save');
 assert.equal(afterCoinSave('unknown', lost), 'unknown');
 assert.equal(afterCoinSave('unknown'), 'saved');
 // Only the dialog knows the id, so a record on file under it is its own.
 assert.equal(afterCoinSave('none', onFile), 'saved');
 assert.equal(afterCoinSave('unknown', onFile), 'saved');
 assert.equal(afterCoinSave('saved', lost), 'saved');
});

test('only the empty holding the dialog saved is taken back', () => {
 const created = newCoin(wallet, { name: 'Cardano (ADA)', currency: 'USD', id: 'ada', date: today });
 assert.equal(untouchedCoin({ ...created, revision: 1 }, created), true);
 assert.equal(untouchedCoin({ ...created, quantity: '0', cost: '0', amount: '0.00' }, created), true, 'as the database writes numbers');
 assert.equal(untouchedCoin(undefined, created), false, 'never saved');
 assert.equal(untouchedCoin({ ...created, quantity: 10000 }, created), false, 'the trade reached it');
 assert.equal(untouchedCoin({ ...created, cost: 0.5 }, created), false);
 assert.equal(untouchedCoin({ ...created, amount: 0.58 }, created), false, 'a price was saved');
 assert.equal(untouchedCoin({ ...created, name: 'Something else' }, created), false);
 assert.equal(untouchedCoin({ ...created, holding_account_id: 'brokerage' }, created), false, 'moved to another account');
 assert.equal(untouchedCoin({ ...created, closed_on: today }, created), false);
 assert.equal(untouchedCoin({ ...created, id: 'btc' }, created), false);
});

test('taking a coin back reads it first, removes it only while it is empty, and never hides a refusal', async () => {
 const created = newCoin(wallet, { name: 'Cardano (ADA)', currency: 'USD', id: 'ada', date: today });
 let held = [], refuse = null, requests = [], listed = [btc, created], refreshed = 0, rows = [btc, created];
 const { useAddAsset: addAsset } = loadTS('components/workspace/state/use-add-asset.ts', {
  react: { useState: value => [value, () => {}] },
  '@/hooks/use-market': { fetchMarket: async () => null },
  '@/lib/feedback': { showSaved: () => {} },
  '@/lib/api-client': { requestJson: async (url, options = {}) => {
   requests.push([options.method ?? 'POST', url, options.body]);
   if (options.method === 'GET') return { records: held };
   if (refuse) throw refuse;
   return {};
  } },
 });
 const flow = demo => addAsset({ demo, editable: () => true, setRows: change => { rows = change(rows); }, planning: { updateRecords: change => { listed = change(listed); } }, refreshRecords: () => refreshed++ });
 const discard = flow(false).assetSavers.discardRecord;
 // Never saved (the first request did not reach the server): nothing to remove.
 await discard(created);
 assert.deepEqual(requests, [['GET', '/api/records?section=assets', undefined]]);
 // On file and empty: removed the way any holding is deleted, and dropped from the lists.
 held = [btc, { ...created, revision: 1 }]; requests = [];
 await discard(created);
 assert.deepEqual(requests.at(-1), ['DELETE', '/api/records', { id: 'ada' }]);
 assert.deepEqual(listed.map(row => row.id), ['btc']);
 assert.equal(refreshed, 1);
 // The trade did reach it (its answer was lost): it holds units, so it stays.
 held = [btc, { ...created, quantity: 10000, cost: 0.58, amount: 0.58 }]; requests = []; listed = [btc, created];
 await discard(created);
 assert.equal(requests.length, 1, 'read only');
 assert.equal(listed.length, 2);
 // The database's own refusal (something is linked to it) is passed on and nothing is dropped from the lists.
 held = [btc, created]; refuse = Error('This record still has linked items. Delete or move them first, or close it instead.');
 await assert.rejects(discard(created), /still has linked items/);
 assert.equal(listed.length, 2);
 assert.equal(refreshed, 1);
 // The sample workspace takes the empty coin out of its own rows, and nothing else.
 requests = [];
 await flow(true).assetSavers.discardRecord(created);
 assert.deepEqual(rows.map(row => row.id), ['btc']);
 rows = [btc, { ...created, quantity: 5 }];
 await flow(true).assetSavers.discardRecord(created);
 assert.equal(rows.length, 2);
 assert.equal(requests.length, 0);
});
