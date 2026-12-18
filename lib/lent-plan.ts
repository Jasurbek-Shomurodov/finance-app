import { scheduleDates, type Entry, type Frequency, type RepayEvery } from './finance';
import { shiftDay } from './calendar-days';

/** The choices a repayment plan offers, in the order the form shows them. */
export const repayEveryOptions: readonly RepayEvery[] = ['day', 'week', 'month'];

/** Money lent repaid in parts (migration 179): the amount expected each day, week or month, or null without a plan. */
export function lentPlan(entry: Pick<Entry, 'kind' | 'repay_amount' | 'repay_every'>): { amount: number; every: RepayEvery } | null {
 const amount = Number(entry.repay_amount);
 if (entry.kind !== 'Money lent' || !entry.repay_every || !(amount > 0)) return null;
 return { amount, every: entry.repay_every };
}

const schedules: Record<RepayEvery, { frequency: Frequency; recurrence_days?: number }> = { day: { frequency: 'Custom', recurrence_days: 1 }, week: { frequency: 'Weekly' }, month: { frequency: 'Monthly' } };

/** What a plan says today for money still owed `left` (in the loan's own currency): the next day a part is expected (the
 * first one after the day it was lent, then every period, today included) and how many parts remain, the last one
 * smaller where it does not divide evenly. Null without a plan, without a start date or once nothing is left. */
export function lentPlanFacts(entry: Pick<Entry, 'kind' | 'repay_amount' | 'repay_every' | 'lent_date'>, left: number, today: string) {
 const plan = lentPlan(entry), start = entry.lent_date;
 if (!plan || !start || !(left > 0)) return null;
 const from = today > start ? today : shiftDay(start, 1);
 const next = scheduleDates({ date: start, ...schedules[plan.every] }, from, shiftDay(from, 31)).find(day => day > start) ?? null;
 return { ...plan, next, payments: Math.ceil(left / plan.amount - 1e-9) };
}
