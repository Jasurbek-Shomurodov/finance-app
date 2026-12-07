// Past closes inside the investment profit and loss. A stock, coin or gold holding is saved with the value it had when
// it was last bought, sold or edited; between those days its value follows its price (`lib/holding-prices.ts`), as in
// the net worth history. So a period opens at what the holding was really worth on its first day, and the days in
// between carry their own gain or loss instead of all of it landing on today. Pure.
import type { PricePoint } from './benchmark-data';
import type { ValueMark } from './investment-pnl';

/** The last close on or before a day; null before the first one. `points` are in date order. */
export function closeOn(points: readonly PricePoint[] | undefined, date: string): number | null {
 if (!points?.length || points[0].date > date) return null;
 let low = 0, high = points.length - 1;
 while (low < high) { const middle = (low + high + 1) >> 1; if (points[middle].date <= date) low = middle; else high = middle - 1; }
 return points[low].close;
}

/** How far the price moved from one day to a later one, as a factor; 1 when either day has no usable close. */
export function priceMove(points: readonly PricePoint[] | undefined, from: string | null, to: string): number {
 if (!from || to <= from) return 1;
 const before = closeOn(points, from), after = closeOn(points, to);
 return before && after && before > 0 && after > 0 ? after / before : 1;
}

/** A value known on a day (`date` is the day whose close it stands at). */
export type Snapshot = ValueMark;

/** A mark for every close between a holding's snapshots, before `today` (whose value is the live one): the snapshot
 * carried by the price. Snapshots are in date order for each holding. */
export function priceMarks(snapshots: readonly Snapshot[], prices: ReadonlyMap<string, readonly PricePoint[]>, today: string): ValueMark[] {
 const marks: ValueMark[] = [], byRecord = new Map<string, Snapshot[]>();
 for (const snapshot of snapshots) byRecord.set(snapshot.recordId, [...(byRecord.get(snapshot.recordId) ?? []), snapshot]);
 for (const [recordId, taken] of byRecord) {
  const points = prices.get(recordId);
  if (!points?.length) continue;
  taken.forEach((snapshot, index) => {
   const anchor = closeOn(points, snapshot.date), until = taken[index + 1]?.date ?? today;
   if (!anchor || !(anchor > 0)) return;
   for (const point of points) {
    if (point.date <= snapshot.date) continue;
    if (point.date >= until) break;
    if (point.close > 0) marks.push({ date: point.date, recordId, currency: snapshot.currency, value: snapshot.value * point.close / anchor });
   }
  });
 }
 return marks;
}
