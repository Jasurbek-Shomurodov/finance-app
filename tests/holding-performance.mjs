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
