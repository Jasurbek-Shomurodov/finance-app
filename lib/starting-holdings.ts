// What the investments held at the end of a chosen start date were worth: the comparison's starting value
// (lib/investment-benchmarks.ts seeds every benchmark with it) holding by holding, for the period summary.
import type { PricePoint } from './benchmark-data';
import { benchmarkInvestment } from './investment-benchmarks';
import { priceScale } from './holding-prices';
import type { HistoryEvent } from './investment-history';
import type { Entry } from './finance';

export type StartingHolding = { recordId: string; name: string; currency: string; amount: number };

/** `events` in date order. A holding bought but not yet valued is carried at the money put in, as the chart carries it. */
export function startingHoldings(records: readonly Entry[], events: readonly HistoryEvent[], day: string, prices: ReadonlyMap<string, readonly PricePoint[]> = new Map()): StartingHolding[] {
 const scale = priceScale(prices), held = new Map(records.filter(benchmarkInvestment).map(record => [record.id, record]));
 const balances = new Map<string, number>(), cost = new Map<string, number>();
 for (const event of events) {
  if (event.occurred_on > day || !held.has(event.record_id)) continue;
  if (event.balance !== null) {
   balances.set(event.record_id, Number(event.balance) * Number(event.ownership_percentage) / 100);
   scale.anchor(event.record_id, event.occurred_on);
  } else if (!balances.has(event.record_id) && ['contribution', 'withdrawal'].includes(event.event_type)) {
   cost.set(event.record_id, Math.max(0, (cost.get(event.record_id) ?? 0) + (event.event_type === 'contribution' ? 1 : -1) * Number(event.amount)));
  }
 }
 return [...held.values()].flatMap(record => {
  const balance = balances.get(record.id), amount = balance === undefined ? cost.get(record.id) : balance * scale.factor(record.id, day);
  return amount ? [{ recordId: record.id, name: record.name, currency: record.currency, amount }] : [];
 });
}
