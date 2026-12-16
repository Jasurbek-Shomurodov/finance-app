// What was invested against what it is worth on the market, today and on every day since the first purchase: for one
// holding (its Tracker) or for every holding of an investment account. Pure.
//
// Invested is the cost of what is held: purchases add what they cost, a sale takes away the cost of the units it sold
// (average cost, as Profit & loss reckons it), so selling at a gain does not lower it by the gain. The market value of a
// quoted stock, coin or metal is the units held that day times that day's close, scaled so today meets the live price;
// the value a person typed in the Tracker does not move it. A holding with no past prices (a property, a business, or a
// feed that is down) follows its recorded values, carried by its price where it has one, as Profit & loss does.
import type { PricePoint } from './benchmark-data';
import { isHolding } from './asset-movements';
import { ownedShare, type Entry } from './finance';
import type { InvestmentPnl } from './investment-pnl';
import { closeOn } from './pnl-price-marks';

export type PerformancePoint = { date: string; invested: number; value: number };
/** `gain` is `value` less `invested`; `percent` is that gain against what was invested, null when nothing was. */
export type HoldingPerformance = { invested: number; value: number; gain: number; percent: number | null; points: PerformancePoint[] };

/** A trade that moved units in or out of a holding (`asset_movements`): `sent` leaves the source, `received` reaches
 * the target, in units for a stock, coin, metal or vested share. */
export type UnitMove = { source_id: string; target_id: string; sent: number; received: number; occurred_on: string };

export type PerformanceInput = {
 /** The holdings to add up: one for a Tracker, an account's for its view. */
 ids: readonly string[];
 records: readonly Entry[];
 pnl: Pick<InvestmentPnl, 'flows' | 'sales' | 'marks'>;
 movements?: readonly UnitMove[];
 /** Past closes by record (`pricesByRecord`). */
 prices?: ReadonlyMap<string, readonly PricePoint[]>;
 /** One unit's live price in the holding's own currency (`liveUnitPrice`), or null when it is not quoted. */
 live: (record: Entry) => number | null;
 today: string;
 /** Amounts of a holding's currency on a day in the currency the figures are shown in; null when no rate converts
  * them. Without it every figure stays in the holdings' own currency, which a single holding's Tracker uses. */
 convert?: (amount: number, currency: string, date: string) => number | null;
};

/** The units a holding held at the end of each day: today's quantity, less what trades after that day added. */
export function unitsOn(record: Pick<Entry, 'id' | 'quantity'>, movements: readonly UnitMove[] = []) {
 const moves = movements.filter(move => move.source_id === record.id || move.target_id === record.id).map(move => ({ date: move.occurred_on, change: (move.target_id === record.id ? Number(move.received) : 0) - (move.source_id === record.id ? Number(move.sent) : 0) }));
 const now = Number(record.quantity) || 0;
 return (date: string) => Math.max(0, moves.reduce((units, move) => move.date > date ? units - move.change : units, now));
}

type Valuer = (date: string) => number | null;

/** How a holding's value on a day is read, in its own currency: from its units and closes when it is quoted, else from
 * the latest recorded mark. Null for a day before it was held. Days are asked in ascending order. */
function valuer(record: Entry, input: PerformanceInput, held: string): Valuer {
 // Days are asked in ascending order, so the latest mark is found by moving on from the last one.
 const marks = input.pnl.marks.filter(mark => mark.recordId === record.id);
 let cursor = -1;
 const marked: Valuer = date => {
  while (cursor + 1 < marks.length && marks[cursor + 1].date <= date) cursor++;
  return cursor < 0 ? null : marks[cursor].value;
 };
 const points = input.prices?.get(record.id), live = input.live(record), latest = closeOn(points, input.today);
 if (!isHolding(record) || !points?.length || !live || !(live > 0) || !latest || !(latest > 0)) return date => date < held ? null : marked(date);
 const units = unitsOn(record, input.movements), share = ownedShare(record);
 return date => {
  if (date < held) return null;
  const close = closeOn(points, date);
  // Before the kept closes begin, the recorded value stands in.
  return close && close > 0 ? units(date) * share * live * close / latest : marked(date);
 };
}

/** What each holding's money in and out came to by each day, in its own currency and in the shown one. */
function costLedger(input: PerformanceInput, wanted: ReadonlySet<string>) {
 const sold = new Map(input.pnl.sales.map(sale => [sale.id, sale]));
 return input.pnl.flows.filter(flow => wanted.has(flow.recordId) && (flow.type === 'buy' || flow.type === 'sell')).map(flow => {
  const sale = flow.type === 'sell' ? sold.get(flow.id) : undefined;
  // A sale takes away the cost of what it sold, not its proceeds.
  const local = flow.type === 'buy' ? flow.local : -(sale?.cost ?? flow.local);
  const shown = flow.type === 'buy' ? flow.shown : -(sale ? flow.shown - sale.shownGain : flow.shown);
  return { date: flow.date, recordId: flow.recordId, local, shown };
 });
}

const round = (amount: number) => Math.round(amount * 1e8) / 1e8;

/** One day's invested and value across the holdings; null when one of them has no rate that day. */
function dayTotals(held: readonly Entry[], date: string, valuers: ReadonlyMap<string, Valuer>, paid: ReadonlyMap<string, number>, convert: PerformanceInput['convert']): PerformancePoint | null {
 let invested = 0, value = 0;
 for (const record of held) {
  const worth = valuers.get(record.id)!(date);
  const shown = worth === null ? 0 : convert ? convert(worth, record.currency, date) : worth;
  if (shown === null) return null;
  invested += paid.get(record.id) ?? 0; value += shown;
 }
 return { date, invested: round(invested), value: round(value) };
}

/** Invested and market value today and on each day since the first purchase. Null when none of the holdings has a
 * purchase or a value yet, or when one of them cannot be converted today. */
export function holdingPerformance(input: PerformanceInput): HoldingPerformance | null {
 const wanted = new Set(input.ids), records = input.records.filter(record => wanted.has(record.id));
 const costs = costLedger(input, wanted);
 const marks = input.pnl.marks.filter(mark => wanted.has(mark.recordId));
 const firstHeld = new Map<string, string>();
 for (const item of [...costs, ...marks]) if (!(firstHeld.get(item.recordId)! <= item.date)) firstHeld.set(item.recordId, item.date);
 const held = records.filter(record => firstHeld.has(record.id));
 if (!held.length) return null;
 const start = [...firstHeld.values()].sort()[0];
 const valuers = new Map(held.map(record => [record.id, valuer(record, input, firstHeld.get(record.id)!)]));
 const dates = new Set<string>([input.today, ...costs.map(item => item.date), ...marks.map(mark => mark.date)]);
 for (const record of held) for (const point of input.prices?.get(record.id) ?? []) if (point.date >= firstHeld.get(record.id)!) dates.add(point.date);
 const points: PerformancePoint[] = [], ordered = [...costs].sort((a, b) => a.date.localeCompare(b.date)), paid = new Map<string, number>();
 let next = 0;
 for (const date of [...dates].filter(date => date >= start && date <= input.today).sort()) {
  for (; next < ordered.length && ordered[next].date <= date; next++) { const item = ordered[next]; paid.set(item.recordId, (paid.get(item.recordId) ?? 0) + (input.convert ? item.shown : item.local)); }
  const day = dayTotals(held, date, valuers, paid, input.convert);
  // A day no rate converts is left out rather than drawn under the wrong currency; today must convert.
  if (!day) { if (date === input.today) return null; continue; }
  points.push(day);
 }
 const last = points.at(-1);
 if (!last) return null;
 const gain = last.value - last.invested;
 return { invested: last.invested, value: last.value, gain, percent: last.invested > 0 ? gain / last.invested * 100 : null, points };
}

/** A unit-priced holding's figures at today's price, from its saved units and average cost: what it is worth, what
 * its units cost and the difference. `invested` is null without a saved cost; `value` null without a price. */
export function quotedFigures(record: Pick<Entry, 'kind' | 'quantity' | 'cost' | 'ownership_percentage'>, price: number | null) {
 const units = Number(record.quantity) * ownedShare(record), cost = Number(record.cost);
 const value = price !== null && price > 0 && units >= 0 ? units * price : null;
 const invested = cost > 0 && units > 0 ? units * cost : null;
 const gain = value !== null && invested !== null ? value - invested : null;
 return { value, invested, gain, percent: gain !== null && invested ? gain / invested * 100 : null };
}

/** The line ends where the figures above it say: today's point takes the tiles' invested and value. */
export function endingAt(performance: HoldingPerformance | null, today: { invested: number | null; value: number | null }): HoldingPerformance | null {
 if (!performance) return null;
 const last = performance.points.at(-1)!;
 const ended = { ...last, invested: today.invested ?? last.invested, value: today.value ?? last.value };
 const gain = ended.value - ended.invested;
 return { invested: ended.invested, value: ended.value, gain, percent: ended.invested > 0 ? gain / ended.invested * 100 : null, points: [...performance.points.slice(0, -1), ended] };
}
