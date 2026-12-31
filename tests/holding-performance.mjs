import test from 'node:test';
import assert from 'node:assert/strict';
import { loadTS } from './helpers/load-ts.mjs';

// A holding's Tracker and an investment account's view show what was invested against what it is worth on the
// market, today and on each day since the first purchase (lib/holding-performance.ts).
const { holdingPerformance, unitsOn, quotedFigures, endingAt } = loadTS('lib/holding-performance.ts');
const { investmentPnl } = loadTS('lib/investment-pnl.ts');

const today = '2026-12-16';
const btc = { id: 'btc', name: 'Bitcoin', kind: 'Crypto', currency: 'USD', amount: 44000, quantity: 0.2, cost: 50000, ownership_percentage: 100 };
const flow = (id, recordId, date, type, local, shown = local) => ({ id, recordId, date, type, local, shown, name: '', linked: false });

test('the units held on a day are today\'s, less what later trades added', () => {
 const units = unitsOn({ id: 'btc', quantity: 0.2 }, [
  { source_id: 'cash', target_id: 'btc', sent: 5000, received: 0.1, occurred_on: '2026-12-05' },
  { source_id: 'btc', target_id: 'cash', sent: 0.05, received: 2500, occurred_on: '2026-12-10' },
 ]);
 assert.equal(units('2026-12-16'), 0.2);
 assert.equal(units('2026-12-09'), 0.25);
 assert.equal(Math.round(units('2026-12-04') * 1e8) / 1e8, 0.15);
});

test('a quoted coin is worth its units times each day\'s close, scaled to the live price; a sale takes its cost off invested', () => {
 const pnl = {
  flows: [flow('b1', 'btc', '2026-12-01', 'buy', 7500), flow('b2', 'btc', '2026-12-05', 'buy', 5000), flow('s1', 'btc', '2026-12-10', 'sell', 2500)],
  // The sale fetched 2,500 for units that cost 2,083.33: invested falls by the cost, not by the proceeds.
  sales: [{ id: 's1', date: '2026-12-10', recordId: 'btc', name: '', kind: 'Crypto', currency: 'USD', proceeds: 2500, cost: 2083.33, gain: 416.67, shownGain: 416.67 }],
  // A value typed in the Tracker at a stale price: the market line does not follow it.
  marks: [{ date: '2026-12-12', recordId: 'btc', currency: 'USD', value: 9097 }],
 };
 const prices = new Map([['btc', [{ date: '2026-12-01', close: 50000 }, { date: '2026-12-05', close: 48000 }, { date: '2026-12-10', close: 46000 }, { date: '2026-12-15', close: 44000 }]]]);
 const movements = [
  { source_id: 'cash', target_id: 'btc', sent: 5000, received: 0.1, occurred_on: '2026-12-05' },
  { source_id: 'btc', target_id: 'cash', sent: 0.05, received: 2500, occurred_on: '2026-12-10' },
 ];
 const result = holdingPerformance({ ids: ['btc'], records: [btc], pnl, prices, movements, live: () => 44000, today });
 const on = date => result.points.find(point => point.date === date);
 assert.deepEqual(on('2026-12-01'), { date: '2026-12-01', invested: 7500, value: 0.15 * 50000 });
 assert.deepEqual(on('2026-12-05'), { date: '2026-12-05', invested: 12500, value: 0.25 * 48000 });
 assert.deepEqual(on('2026-12-10'), { date: '2026-12-10', invested: 10416.67, value: 0.2 * 46000 });
 // The typed 9,097 is not the market value on its day: the units at that day's close are.
 assert.equal(on('2026-12-12').value, 0.2 * 46000);
 assert.equal(result.value, 0.2 * 44000);
 assert.equal(result.invested, 10416.67);
 assert.equal(Math.round(result.gain * 100) / 100, 8800 - 10416.67);
 assert.ok(result.percent < 0);
 assert.deepEqual(result.points.map(point => point.date), [...result.points.map(point => point.date)].sort());
});

test('a holding with no past prices follows its recorded values, and nothing is drawn before it was held', () => {
 const house = { id: 'house', name: 'Flat', kind: 'Property', currency: 'USD', amount: 120000, quantity: 1, cost: 0, ownership_percentage: 100 };
 const pnl = { flows: [flow('o', 'house', '2026-06-01', 'buy', 100000)], sales: [], marks: [{ date: '2026-06-01', recordId: 'house', currency: 'USD', value: 100000 }, { date: '2026-09-01', recordId: 'house', currency: 'USD', value: 110000 }, { date: today, recordId: 'house', currency: 'USD', value: 120000 }] };
 const result = holdingPerformance({ ids: ['house'], records: [house], pnl, live: () => null, today });
 assert.deepEqual(result.points, [{ date: '2026-06-01', invested: 100000, value: 100000 }, { date: '2026-09-01', invested: 100000, value: 110000 }, { date: today, invested: 100000, value: 120000 }]);
 assert.equal(result.gain, 20000);
 assert.equal(result.percent, 20);
});

test('an account adds its holdings up in the display currency; a day no rate converts is left out, and today must convert', () => {
 const eth = { id: 'eth', name: 'Ethereum', kind: 'Crypto', currency: 'EUR', amount: 3000, quantity: 1, cost: 2000, ownership_percentage: 100 };
 const pnl = { flows: [flow('a', 'btc', '2026-12-01', 'buy', 100, 100), flow('b', 'eth', '2026-12-02', 'buy', 2000, 2200)], sales: [], marks: [{ date: '2026-12-01', recordId: 'btc', currency: 'USD', value: 100 }, { date: '2026-12-02', recordId: 'eth', currency: 'EUR', value: 2000 }, { date: '2026-12-03', recordId: 'eth', currency: 'EUR', value: 2500 }, { date: today, recordId: 'btc', currency: 'USD', value: 120 }, { date: today, recordId: 'eth', currency: 'EUR', value: 3000 }] };
 const rate = { '2026-12-02': 1.1, [today]: 1.2 };
 const convert = (amount, currency, date) => currency === 'USD' ? amount : rate[date] ? amount * rate[date] : null;
 const result = holdingPerformance({ ids: ['btc', 'eth'], records: [btc, eth], pnl, live: () => null, today, convert });
 // 3 December has no EUR rate: no point rather than euros counted as dollars.
 assert.deepEqual(result.points.map(point => point.date), ['2026-12-01', '2026-12-02', today]);
 assert.deepEqual(result.points.at(-1), { date: today, invested: 2300, value: 120 + 3600 });
 assert.equal(holdingPerformance({ ids: ['btc', 'eth'], records: [btc, eth], pnl, live: () => null, today, convert: (amount, currency) => currency === 'USD' ? amount : null }), null);
 // Another account's holdings are not counted.
 assert.equal(holdingPerformance({ ids: ['btc'], records: [btc, eth], pnl, live: () => null, today, convert }).invested, 100);
 assert.equal(holdingPerformance({ ids: ['nothing'], records: [btc, eth], pnl, live: () => null, today }), null);
});

test('the tiles read the units, the average buy price and today\'s price (a coin is held whole)', () => {
 // A share applies to valued assets only (ownedShare): a coin's 50 is ignored, as on every other surface.
 const figures = quotedFigures({ ...btc, quantity: 0.17812, cost: 51069.91, ownership_percentage: 50 }, 44289.96);
 assert.equal(figures.value, 0.17812 * 44289.96);
 assert.equal(figures.invested, 0.17812 * 51069.91);
 assert.ok(figures.gain < 0);
 assert.equal(Math.round(figures.percent * 100) / 100, Math.round((44289.96 / 51069.91 - 1) * 10000) / 100);
 assert.deepEqual(quotedFigures({ ...btc, cost: 0 }, 44000), { value: 8800, invested: null, gain: null, percent: null });
 assert.deepEqual(quotedFigures(btc, null), { value: null, invested: 10000, gain: null, percent: null });
});

test('the line ends where the tiles say', () => {
 const ended = endingAt({ invested: 10, value: 12, gain: 2, percent: 20, points: [{ date: '2026-12-01', invested: 10, value: 10 }, { date: today, invested: 10, value: 12 }] }, { invested: 9097, value: 7889 });
 assert.deepEqual(ended.points.at(-1), { date: today, invested: 9097, value: 7889 });
 assert.equal(ended.gain, 7889 - 9097);
 assert.deepEqual(ended.points[0], { date: '2026-12-01', invested: 10, value: 10 });
 assert.equal(endingAt(null, { invested: 1, value: 1 }), null);
});

test('it reads the profit and loss engine\'s own ledger: a coin bought twice, then priced by its closes', () => {
 const events = [
  { id: 'e1', record_id: 'btc', event_type: 'contribution', occurred_on: '2026-12-01', created_at: '2026-12-01T10:00:00Z', amount: 5000, balance: 5000, ownership_percentage: 100, principal: 0, interest: 0, notes: '' },
  { id: 'e2', record_id: 'btc', event_type: 'contribution', occurred_on: '2026-12-08', created_at: '2026-12-08T10:00:00Z', amount: 5000, balance: 9600, ownership_percentage: 100, principal: 0, interest: 0, notes: '' },
 ];
 const record = { ...btc, quantity: 0.2, cost: 50000 };
 const prices = new Map([['btc', [{ date: '2026-12-01', close: 50000 }, { date: '2026-12-08', close: 46000 }, { date: '2026-12-15', close: 44000 }]]]);
 const pnl = investmentPnl({ records: [record], events, market: { quotes: { 'Crypto:BTC': { price: 44000 } }, rates: {} }, currency: 'USD', today, prices });
 const movements = [{ source_id: 'cash', target_id: 'btc', sent: 5000, received: 0.1, occurred_on: '2026-12-08' }];
 const result = holdingPerformance({ ids: ['btc'], records: [record], pnl, prices, movements, live: () => 44000, today });
 assert.equal(result.points[0].invested, 5000);
 assert.equal(result.points[0].value, 0.1 * 50000);
 assert.equal(result.invested, 10000);
 assert.equal(result.value, 8800);
 assert.equal(result.gain, -1200);
 assert.equal(result.percent, -12);
});

// A holding's Tracker reads its performance from the shared history in its own currency; a row that is not a traded
// holding gets none, and a record not yet in the workspace's rows is still read (16 December 2026).
test('TrackedHolding hands the Tracker a traded holding\'s performance, and null for anything else', () => {
 const calls = [];
 const reader = ids => ({ ids });
 const workspace = { user: { id: 'u1' }, demo: false, reload: 3, rows: [{ id: 'cash', kind: 'Cash', currency: 'USD' }], market: null };
 const { TrackedHolding } = loadTS('components/workspace/tracked-holding.tsx', {
  react: { useMemo: factory => factory() },
  'react/jsx-runtime': { jsx: (type, props) => ({ type, props }), jsxs: (type, props) => ({ type, props }) },
  '@/components/investment-tracker-lazy': { InvestmentTracker: 'InvestmentTracker' },
  '@/components/workspace/workspace-provider': { useWorkspace: () => workspace },
  '@/hooks/use-investment-pnl': { useInvestmentPnl: options => { calls.push(['pnl', options]); return { pnl: null }; } },
  '@/hooks/use-holding-performance': { usePerformanceReader: (earned, options) => { calls.push(['read', options]); return reader; } },
 });
 const coin = { id: 'btc', kind: 'Crypto', currency: 'EUR' };
 const tracked = TrackedHolding({ record: coin, open: true });
 assert.deepEqual(tracked.props.performance, { ids: ['btc'] });
 assert.equal(tracked.props.record, coin);
 assert.equal(calls[0][1].currency, 'EUR');
 assert.equal(calls[0][1].owner, workspace.user);
 assert.deepEqual(calls[1][1].records.map(row => row.id), ['cash', 'btc'], 'the holding is read even before the rows hold it');
 assert.equal(calls[1][1].local, true);
 assert.equal(TrackedHolding({ record: workspace.rows[0] }).props.performance, null, 'cash has no invested against market value');
 workspace.demo = true;
 TrackedHolding({ record: coin });
 assert.equal(calls.at(-2)[1].owner, null, 'the sample workspace reads no account');
});

// Review of 31 December 2026: a security transfer or a split changes units without a trade, so past days read today's.
const transfer = (record_id, target_id, quantity, occurred_on, created_at) => ({ kind: 'security_transfer', record_id, target_id, quantity, numerator: 0, denominator: 0, occurred_on, created_at });
const split = (record_id, numerator, denominator, occurred_on, created_at) => ({ kind: 'split', record_id, target_id: null, quantity: 0, numerator, denominator, occurred_on, created_at });

test('a transfer in is not held before its day, and the holding it left held it until then', () => {
 // 5 AAPL, plus 5 transferred in from another holding on 1 December: 10 today.
 const events = [transfer('old', 'aapl', 5, '2026-12-01')];
 const here = unitsOn({ id: 'aapl', quantity: 10 }, [], events), there = unitsOn({ id: 'old', quantity: 0 }, [], events);
 assert.deepEqual([here('2026-11-01'), here('2026-11-30'), here('2026-12-01'), here('2026-12-16')], [5, 5, 10, 10]);
 assert.deepEqual([there('2026-11-01'), there('2026-11-30'), there('2026-12-01')], [5, 5, 0]);
 // Another holding's transfer changes nothing here, and without events the units are today's, as before.
 assert.equal(unitsOn({ id: 'msft', quantity: 3 }, [], events)('2026-11-01'), 3);
 assert.equal(unitsOn({ id: 'aapl', quantity: 10 })('2026-11-01'), 10);
});

test('a split multiplies what was held before it; in today’s shares the same holding reads the same', () => {
 // 10 shares, split 2 for 1 on 1 December: 20 today.
 const events = [split('aapl', 2, 1, '2026-12-01')];
 const held = unitsOn({ id: 'aapl', quantity: 20 }, [], events), adjusted = unitsOn({ id: 'aapl', quantity: 20 }, [], events, 'today');
 assert.deepEqual([held('2026-11-30'), held('2026-12-01')], [10, 20]);
 assert.deepEqual([adjusted('2026-11-30'), adjusted('2026-12-01')], [20, 20]);
 // A reverse split, 1 for 4: 100 shares became 25.
 assert.equal(unitsOn({ id: 'aapl', quantity: 25 }, [], [split('aapl', 1, 4, '2026-12-01')])('2026-11-30'), 100);
 // A ratio that cannot be read is skipped rather than guessed.
 assert.equal(unitsOn({ id: 'aapl', quantity: 25 }, [], [split('aapl', 0, 0, '2026-12-01')])('2026-11-30'), 25);
});

test('trades, a split and transfers are undone newest first, in the order they were saved within a day', () => {
 // 1 Nov buy 5 → 5; 10 Nov buy 5 → 10; 1 Dec split 2:1 → 20; 5 Dec transfer out 4 → 16; 8 Dec sell 6 → 10;
 // 10 Dec transfer in 2 → 12.
 const movements = [
  { source_id: 'cash', target_id: 'aapl', sent: 500, received: 5, occurred_on: '2026-11-01', created_at: '2026-11-01T09:00:00+00:00' },
  { source_id: 'cash', target_id: 'aapl', sent: 600, received: 5, occurred_on: '2026-11-10', created_at: '2026-11-10T09:00:00+00:00' },
  { source_id: 'aapl', target_id: 'cash', sent: 6, received: 400, occurred_on: '2026-12-08', created_at: '2026-12-08T09:00:00+00:00' },
 ];
 const events = [transfer('old', 'aapl', 2, '2026-12-10', '2026-12-10T09:00:00+00:00'), split('aapl', 2, 1, '2026-12-01', '2026-12-01T09:00:00+00:00'), transfer('aapl', 'ira', 4, '2026-12-05', '2026-12-05T09:00:00+00:00')];
 const held = unitsOn({ id: 'aapl', quantity: 12 }, movements, events), adjusted = unitsOn({ id: 'aapl', quantity: 12 }, movements, events, 'today');
 const days = ['2026-10-31', '2026-11-01', '2026-11-10', '2026-12-01', '2026-12-05', '2026-12-08', '2026-12-10'];
 assert.deepEqual(days.map(held), [0, 5, 10, 20, 16, 10, 12]);
 assert.deepEqual(days.map(adjusted), [0, 10, 20, 20, 16, 10, 12]);
 // A buy and a split on one day: 10 held, 5 bought at 09:00, split 2:1 at 10:00 → 30. Undone in the wrong order the
 // day before would read 12.5.
 const sameDay = [{ source_id: 'cash', target_id: 'x', sent: 500, received: 5, occurred_on: '2026-12-01', created_at: '2026-12-01T09:00:00+00:00' }];
 assert.equal(unitsOn({ id: 'x', quantity: 30 }, sameDay, [split('x', 2, 1, '2026-12-01', '2026-12-01T10:00:00+00:00')])('2026-11-30'), 10);
 // The split first, then 5 bought after it → 25.
 assert.equal(unitsOn({ id: 'x', quantity: 25 }, sameDay, [split('x', 2, 1, '2026-12-01', '2026-12-01T08:00:00+00:00')])('2026-11-30'), 10);
 // An event whose time was not kept counts as the day's last.
 assert.equal(unitsOn({ id: 'x', quantity: 30 }, sameDay, [split('x', 2, 1, '2026-12-01', null)])('2026-11-30'), 10);
});

test('the market value line counts a past day’s units: shares transferred in later are not valued before they arrived', () => {
 const aapl = { id: 'aapl', name: 'AAPL', kind: 'Stock', currency: 'USD', amount: 200, quantity: 10, cost: 150, ownership_percentage: 100 };
 const pnl = { flows: [flow('b1', 'aapl', '2026-11-01', 'buy', 750), flow('t1', 'aapl', '2026-12-01', 'buy', 750)], sales: [], marks: [] };
 const prices = new Map([['aapl', [{ date: '2026-11-01', close: 150 }, { date: '2026-12-01', close: 180 }, { date: '2026-12-15', close: 200 }]]]);
 const input = { ids: ['aapl'], records: [aapl], pnl, prices, live: () => 200, today };
 const on = (result, date) => result.points.find(point => point.date === date).value;
 const fixed = holdingPerformance({ ...input, unitEvents: [transfer('old', 'aapl', 5, '2026-12-01')] });
 assert.deepEqual([on(fixed, '2026-11-01'), on(fixed, '2026-12-01'), fixed.value], [5 * 150, 10 * 180, 10 * 200]);
 // Without the event the first day read all ten.
 assert.equal(on(holdingPerformance(input), '2026-11-01'), 10 * 150);
 // A split: the kept closes of a share are adjusted for splits, so 10 shares at 300 before a 2-for-1 split are 20 of
 // today's shares at an adjusted 150, and the day's value is the 3,000 it was.
 const after = { ...aapl, quantity: 20 };
 const splitPrices = new Map([['aapl', [{ date: '2026-11-01', close: 150 }, { date: '2026-12-01', close: 180 }, { date: '2026-12-15', close: 200 }]]]);
 const halved = holdingPerformance({ ids: ['aapl'], records: [after], pnl: { flows: [flow('b1', 'aapl', '2026-11-01', 'buy', 3000)], sales: [], marks: [] }, prices: splitPrices, live: () => 200, today, unitEvents: [split('aapl', 2, 1, '2026-12-01')] });
 assert.deepEqual([on(halved, '2026-11-01'), halved.value], [20 * 150, 20 * 200]);
 // A purchase before the split is counted in today's shares as well: 5 bought on 10 November are 10 of them.
 const movements = [{ source_id: 'cash', target_id: 'aapl', sent: 1600, received: 5, occurred_on: '2026-11-10' }];
 const mixed = holdingPerformance({ ids: ['aapl'], records: [after], pnl: { flows: [flow('b1', 'aapl', '2026-11-01', 'buy', 1500), flow('b2', 'aapl', '2026-11-10', 'buy', 1600)], sales: [], marks: [] }, prices: new Map([['aapl', [{ date: '2026-11-01', close: 150 }, { date: '2026-11-10', close: 160 }, { date: '2026-12-15', close: 200 }]]]), movements, live: () => 200, today, unitEvents: [split('aapl', 2, 1, '2026-12-01')] });
 assert.deepEqual([on(mixed, '2026-11-01'), on(mixed, '2026-11-10')], [10 * 150, 20 * 160]);
});
