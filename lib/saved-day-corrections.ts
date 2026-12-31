// Server only: keeps the saved daily net worth totals (`portfolio_snapshots`) equal to the net worth chart. A saved day
// is what was known that evening; a value, payment or balance corrected afterwards changes the day itself, so every
// report that reads a saved day (monthly review, goals, PDF report, Telegram) must follow. The days are replayed with
// the chart's own rules (lib/portfolio-history.ts) and the ones that differ are saved again.
import type { FxPoint } from './benchmark-data';
import { forEachLimited } from './bounded-concurrency';
import { netWorthBalances } from './cash-ledger';
import { depositToday } from './deposit-interest';
import { assets as assetKinds, liabilities, type Entry } from './finance';
import { keptSeries } from './holding-price-reader';
import { pricesByRecord } from './holding-prices';
import { hasNoPriceHistory } from './price-feeds';
import type { HistoryEvent } from './investment-history';
import { portfolioHistory, type HistoryView } from './portfolio-history';
import { readPortfolioHistory } from './portfolio-history-read';
import type { PortfolioSnapshot } from './portfolio-snapshots';
import { pagePath, readPagesTogether } from './owner-rows';
import type { ServiceDatabase } from './service-role';

export type SavedDay = PortfolioSnapshot & { parts?: Record<string, number> | null };
type History = Pick<Awaited<ReturnType<typeof readPortfolioHistory>>, 'records' | 'events' | 'cashflows' | 'movements' | 'operations' | 'prices'>;

/** Totals closer than this are the same day: a cent, in the US dollars days are saved in. */
const tolerance = .01;

/** One record's replayed value on the days asked for (ascending), in US dollars: null before it was held. A record with
 * an earlier opening day counts from it at its first recorded balance, as on the chart. */
function recordDays(record: Entry, events: readonly HistoryEvent[], days: readonly SavedDay[], view: HistoryView): Array<number | null> {
 const dated = events.filter(event => event.balance !== null), first = dated[0], opened = record.opened_on;
 const early = first && opened && opened < first.occurred_on && !view.prices?.has(record.id) ? [{ ...first, id: first.id + ':opening', occurred_on: opened }] : [];
 const { points } = portfolioHistory([record], [...early, ...dated], view);
 let next = 0;
 return days.map(day => {
  while (next < points.length && points[next].date <= day.occurred_on) next++;
  return next ? points[next - 1].assets + points[next - 1].debt : null;
 });
}

/** The saved days whose totals no longer match the records, with the totals and `parts` they should have. Each day
 * converts at the rates it was saved with, so only the records move it. Left as saved: today (the live capture's), a day
 * before the first recorded balance, a day whose own rates lack a held currency, and a day later than the last kept
 * close of a quoted holding, whose evening price is still the better one. */
export function correctedDays(saved: readonly SavedDay[], history: History, today: string): SavedDay[] {
 const past = saved.filter(day => day.occurred_on < today).sort((a, b) => a.occurred_on.localeCompare(b.occurred_on));
 if (!past.length) return [];
 const prices = pricesByRecord(history.records, history.prices), { events, moves } = netWorthBalances(history, today);
 const fx: FxPoint[] = past.map(day => ({ date: day.occurred_on, rates: day.rates }));
 const view = { currency: 'USD', rates: Object.assign({}, ...past.map(day => day.rates)) as Record<string, number>, today, includePartial: true, moves, prices, fx };
 const byRecord = new Map<string, HistoryEvent[]>();
 for (const event of [...events].sort((a, b) => a.occurred_on.localeCompare(b.occurred_on) || a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id))) {
  const list = byRecord.get(event.record_id);
  if (list) list.push(event); else byRecord.set(event.record_id, [event]);
 }
 const totals = past.map(() => ({ assets: 0, debt: 0, held: false, known: true, parts: {} as Record<string, number> }));
 for (const record of history.records) {
  const owed = liabilities.includes(record.kind), lastClose = prices.get(record.id)?.at(-1)?.date;
  if (!owed && !assetKinds.includes(record.kind)) continue;
  recordDays(record, byRecord.get(record.id) ?? [], past, view).forEach((value, index) => {
   const day = past[index], total = totals[index];
   if (value === null) {
    // No rate on any saved day leaves the record out of its own replay.
    if (record.currency !== 'USD' && !view.rates[record.currency]) total.known = false;
    return;
   }
   if ((record.currency !== 'USD' && !(Number(day.rates[record.currency]) > 0)) || (value && lastClose && day.occurred_on > lastClose)) total.known = false;
   total.held = true;
   total[owed ? 'debt' : 'assets'] += value;
   if (value > 0) total.parts[record.id] = value;
  });
 }
 return past.flatMap((day, index) => {
  const { assets, debt, held, known, parts } = totals[index];
  if (!held || !known || !(assets >= 0) || !(debt >= 0)) return [];
  if (Math.abs(assets - Number(day.assets)) < tolerance && Math.abs(debt - Number(day.debt)) < tolerance) return [];
  return [{ ...day, assets, debt, parts }];
 });
}

/** A saved day with its totals as the database writes them, digit for digit, to recognise the row it was read from. */
type StoredDay = SavedDay & { was_assets: string; was_debt: string };

/** One pass: reads the saved days, then the records (in that order, so a change in between is in the records), and saves
 * the days that differ. A day someone else saved meanwhile is not overwritten: `missed` says so. */
async function correctOnce(db: ServiceDatabase, owner: string, today: string): Promise<{ days: PortfolioSnapshot[]; missed: boolean }> {
 const read = <T,>(path: string) => readPagesTogether<T>(range => db.read<T[]>(pagePath(`${path}&user_id=eq.${owner}`, range)));
 const saved = await read<StoredDay>('/rest/v1/portfolio_snapshots?select=occurred_on,assets,debt,rates,parts,updated_at,was_assets:assets::text,was_debt:debt::text&order=occurred_on.asc');
 // A price read that failed or was too slow looks like a holding without prices, so the run stops and the next one
 // tries again. A holding the feed has no history for keeps its recorded value, as on the chart.
 const asked = new Set<string>(), answered = new Map<string, number>();
 const closes: typeof keptSeries = async (series, start, end) => { asked.add(series); const points = await keptSeries(series, start, end).catch(error => { if (hasNoPriceHistory(error)) return []; throw error; }); answered.set(series, points.length); return points; };
 // The replay needs neither the chart's day rates (a saved day has its own) nor the transactions' rates.
 const history = await readPortfolioHistory({ read, preferred: async () => [], closes, rates: async () => [], dated: async (rows: Entry[]) => rows, today });
 if ([...asked].some(series => answered.get(series) !== 0 && !history.prices[series])) throw Error('Past prices could not be read.');
 const updated_at = new Date().toISOString(), was = new Map(saved.map(day => [day.occurred_on, day])), days: PortfolioSnapshot[] = [];
 let missed = false;
 await forEachLimited(correctedDays(saved, history, today), 4, async ({ occurred_on, assets, debt, rates, parts }) => {
  const row = was.get(occurred_on)!;
  const same = `&updated_at=eq.${encodeURIComponent(row.updated_at)}&assets=eq.${row.was_assets}&debt=eq.${row.was_debt}`;
  const response = await db.write(`/rest/v1/portfolio_snapshots?user_id=eq.${owner}&occurred_on=eq.${occurred_on}${same}&select=occurred_on`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ assets, debt, parts, updated_at }) });
  if (!response.ok) throw Error('Could not correct a saved day.');
  if ((await response.json() as unknown[]).length) days.push({ occurred_on, assets, debt, rates, updated_at }); else missed = true;
 });
 return { days, missed };
}

/** Brings an owner's saved days in line with their records and answers with the days it changed. The service role
 * passes row security, so every read and write here names the owner; the caller has checked who that is. */
export async function correctSavedDays(db: ServiceDatabase, owner: string, today = depositToday()): Promise<PortfolioSnapshot[]> {
 const changed = new Map<string, PortfolioSnapshot>();
 for (let attempt = 0; attempt < 3; attempt++) {
  const { days, missed } = await correctOnce(db, owner, today);
  for (const day of days) changed.set(day.occurred_on, day);
  if (!missed) break;
 }
 return [...changed.values()].sort((a, b) => a.occurred_on.localeCompare(b.occurred_on));
}
