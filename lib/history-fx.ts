// Server only: the official rates of each past day for the net worth history, from the kept day tables
// (`exchange_rate_days`) and nowhere else: a request never asks a rate service. Only the currencies the history is kept
// or shown in are read (`rates->CODE`), since a whole table per day is megabytes over a few years.
import type { FxPoint } from './benchmark-data';
import { shiftDay } from './calendar-days';
import { pageSize } from './owner-rows';
import { serviceDatabase, type ServiceDatabase } from './service-role';

/** A day before the first recorded balance this many days back may stand for it (a rate stays in force until the next). */
const leadDays = 7;
/** The latest days are kept one by one; older ones one a week, which a rate in force for days answers closely. */
const dailyDays = 400;
const weekMs = 7 * 86400000;
const code = /^[A-Z]{3}$/;
const validDay = (day: string) => /^\d{4}-\d{2}-\d{2}$/.test(day);

/** The currencies a history needs rates for: every one named, without the dollar the tables are quoted in. */
export function historyCurrencies(...lists: ReadonlyArray<Iterable<string | null | undefined>>): string[] {
 const found = new Set<string>();
 for (const list of lists) for (const currency of list) if (currency && currency !== 'USD' && code.test(currency)) found.add(currency);
 return [...found].sort();
}

/** `rows` (sorted by day) without the days that repeat the point before them (a weekend repeats Friday's rates), and
 * with one day a week for days older than `dailyDays` before `today`. The weeks are counted from a fixed day, so every
 * read keeps the same days. */
export function thinRates(rows: readonly FxPoint[], today: string): FxPoint[] {
 const recent = shiftDay(today, -dailyDays), points: FxPoint[] = [];
 let kept = '', week = -1;
 for (const row of rows) {
  const bucket = row.date < recent ? Math.floor(Date.parse(row.date + 'T00:00:00Z') / weekMs) : -1;
  if (bucket !== -1 && bucket === week) continue;
  week = bucket;
  const signature = JSON.stringify(Object.entries(row.rates).sort(([a], [b]) => a.localeCompare(b)));
  if (signature === kept) continue;
  kept = signature;
  points.push(row);
 }
 return points;
}

/** The first day of the week after `day`'s. */
const nextWeek = (day: string) => new Date((Math.floor(Date.parse(day + 'T00:00:00Z') / weekMs) + 1) * weekMs).toISOString().slice(0, 10);
type QuotedDay = { day: string } & Record<string, unknown>;
/** The first kept day of each week from `start` through `end`, oldest first, the weeks counted as `thinRates` counts them. */
async function weekly(start: string, end: string, named: (days: string[]) => Promise<QuotedDay[]>, between: (start: string, end: string) => Promise<QuotedDay[]>): Promise<QuotedDay[]> {
 if (start > end) return [];
 const firsts: string[] = [];
 for (let day = start; day <= end; day = nextWeek(day)) firsts.push(day);
 const parts: string[][] = [];
 for (let index = 0; index < firsts.length; index += 150) parts.push(firsts.slice(index, index + 150));
 const rows = (await Promise.all(parts.map(named))).flat(), kept = new Set(rows.map(row => row.day));
 const missing = firsts.filter(day => !kept.has(day));
 if (!missing.length) return rows;
 // Missing weeks next to each other are one span: a history older than the tables misses years of them.
 const spans: Array<{ from: string; to: string }> = [];
 firsts.forEach((day, index) => {
  if (kept.has(day)) return;
  const last = index + 1 < firsts.length ? shiftDay(firsts[index + 1], -1) : end, open = spans.at(-1);
  if (open && shiftDay(open.to, 1) === day) open.to = last; else spans.push({ from: day, to: last });
 });
 const filled = (await Promise.all(spans.map(span => between(span.from, span.to)))).flat();
 return [...rows, ...filled].sort((a, b) => a.day.localeCompare(b.day));
}

/** The kept rates of `currencies` from a few days before `from` through `to`, oldest first. The latest
 * `dailyDays` are read whole and older weeks by one day each, together. Nothing kept, no server key or a failed read answers with no points: the history then
 * converts at today's rates, as it did before day rates were kept. */
export async function keptHistoryRates(from: string, to: string, currencies: readonly string[], db: ServiceDatabase | null = serviceDatabase()): Promise<FxPoint[]> {
 const wanted = currencies.filter(currency => code.test(currency) && currency !== 'USD');
 if (!db || !wanted.length || !validDay(from) || !validDay(to) || from > to) return [];
 const select = ['day', ...wanted.map(currency => `${currency}:rates->${currency}`)].join(',');
 const read = (filter: string) => db.read<QuotedDay[]>(`/rest/v1/exchange_rate_days?select=${select}&${filter}&order=day.asc&limit=${pageSize}`);
 const between = (start: string, end: string) => {
  const pages: Array<Promise<QuotedDay[]>> = [];
  for (let day = start; day <= end; day = shiftDay(day, pageSize)) { const last = shiftDay(day, pageSize - 1); pages.push(read(`day=gte.${day}&day=lte.${last < end ? last : end}`)); }
  return Promise.all(pages).then(list => list.flat());
 };
 const start = shiftDay(from, -leadDays), recent = shiftDay(to, -dailyDays);
 try {
  // Older than `dailyDays` only one day a week is kept (`thinRates`), so only that day is asked for; a week whose first
  // day is not kept is read whole, for the first of its days that is.
  const [older, latest] = await Promise.all([weekly(start, shiftDay(recent, -1), days => read(`day=in.(${days.join(',')})`), between), between(start > recent ? start : recent, to)]);
  const pages = [older, latest];
  const rows = pages.flat().map(({ day, ...quoted }) => {
   const rates: Record<string, number> = { USD: 1 };
   for (const currency of wanted) {
    const rate = Number(quoted[currency]);
    if (quoted[currency] != null && Number.isFinite(rate) && rate > 0) rates[currency] = rate;
   }
   return { date: day, rates };
  });
  return thinRates(rows, to);
 } catch { return []; }
}
