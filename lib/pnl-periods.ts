// The periods Investments › Profit & loss can be read over, and the bars its result is split into. Pure.
import { addMonths, dayTime, daysBetween, shiftDay } from './calendar-days';
import { monthlyResults, type ReturnDay } from './investment-returns';

export type PnlPeriod = 'month' | 'quarter' | 'half' | 'year' | 'months' | 'all' | 'custom';
/** Shortest first, as the switch lists them; `custom` counts from a day the person picks. */
export const pnlPeriods: readonly PnlPeriod[] = ['month', 'quarter', 'half', 'year', 'months', 'all', 'custom'];

const isDay = (value: string | null | undefined): value is string => !!value && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(dayTime(value));

/** The first day a period counts; null counts every recorded day. A custom period without a day, or with one that
 * has not come yet, counts everything. */
export function pnlPeriodStart(period: PnlPeriod, today: string, custom?: string | null): string | null {
 if (period === 'month') return today.slice(0, 8) + '01';
 if (period === 'quarter') return addMonths(today, -3);
 if (period === 'half') return addMonths(today, -6);
 if (period === 'year') return today.slice(0, 4) + '-01-01';
 if (period === 'months') return shiftDay(today, -365);
 return period === 'custom' && isDay(custom) && custom <= today ? custom : null;
}

/** What one bar of the result chart covers: short periods are read day by day, long ones year by year. */
export type ResultBucket = 'day' | 'week' | 'month' | 'year';
/** `key` is the bar's first day (`day`, `week`), its month (`2026-07`) or its year (`2026`). */
export type PeriodResult = { key: string; pnl: number };

export function resultBucket(start: string | null, today: string): ResultBucket {
 if (!start) return 'month';
 const span = daysBetween(start, today) + 1;
 return span <= 31 ? 'day' : span <= 186 ? 'week' : span <= 750 ? 'month' : 'year';
}

/** The Monday of a day's week. */
const weekStart = (day: string) => shiftDay(day, -((new Date(dayTime(day)).getUTCDay() + 6) % 7));

/** What the investments earned in each day, week, month or year from `start` through `today`; a quiet one is 0, so
 * the bars cover the whole period. Without a start it is the last twelve months. The bars add up to the period's result. */
export function periodResults(days: readonly ReturnDay[], start: string | null, today: string): { bucket: ResultBucket; results: PeriodResult[] } {
 const bucket = resultBucket(start, today);
 if (!start) return { bucket, results: monthlyResults(days, today).map(({ month, pnl }) => ({ key: month, pnl })) };
 const keyOf = (day: string) => {
  if (bucket === 'day') return day;
  if (bucket === 'month') return day.slice(0, 7);
  if (bucket === 'year') return day.slice(0, 4);
  const monday = weekStart(day);
  return monday < start ? start : monday;
 };
 const totals = new Map<string, number>();
 for (let day = start; day <= today; day = shiftDay(day, 1)) totals.set(keyOf(day), 0);
 for (const day of days) { const key = keyOf(day.date); if (totals.has(key)) totals.set(key, totals.get(key)! + day.pnl); }
 return { bucket, results: [...totals].map(([key, pnl]) => ({ key, pnl })) };
}
