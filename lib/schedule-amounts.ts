import { shiftMonth, withMonthDay } from './calendar-days';
import { scheduleIn, type AmountDraft, type DatedAmount as Dated, type EarlierAmount } from './finance';

// A recurring income or bill whose amount changed keeps what it was before (migration 187, the user's rule of 31 December
// 2026): a new amount counts from the month it was changed for, and the months before keep theirs. `amount` and `currency`
// are the newest; `earlier_amounts` lists the ones before, each in force in the months before its `until`, oldest first.
// Whole months only, so one month of a schedule never mixes two amounts.

export { scheduleIn, type AmountDraft, type EarlierAmount };

/** The amounts to keep once `next` counts from the month `from`: what each earlier month had stays, later changes give way.
 * The database trigger `keep_earlier_amounts` keeps the same list; this is the copy the screens show before they read again. */
export function earlierAmounts(schedule: Dated & { date?: string | null }, next: { amount: number; currency: string }, from: string): EarlierAmount[] {
 const month = from.slice(0, 7), start = (schedule.date || from).slice(0, 7);
 if (month <= start) return [];
 const kept = (schedule.earlier_amounts ?? []).filter(item => item.until.slice(0, 7) < month && item.until.slice(0, 7) > start);
 const before = scheduleIn(schedule, shiftMonth(month, -1));
 const same = Number(before.amount) === Number(next.amount) && before.currency === next.currency;
 return same ? kept : [...kept, { until: month + '-01', amount: Number(before.amount), currency: before.currency }];
}

/** A schedule saved over `stored` (the sample workspace's copy of the trigger): an unchanged amount keeps the list as it is. */
export const withEarlierAmounts = <T extends Dated & { date?: string | null }>(next: T, stored: Dated & { date?: string | null } | undefined, from: string | undefined, today: string): T =>
 !stored ? next : { ...next, earlier_amounts: Number(next.amount) === Number(stored.amount) && next.currency === stored.currency && !from ? stored.earlier_amounts : earlierAmounts(stored, next, from ?? today) };

/** A saved schedule as its form opens it from `month`: with the amount that month has. */
export const scheduleDraft = <T extends Dated & AmountDraft>(schedule: T, month: string): T => ({ ...scheduleIn(schedule, month), shown_month: month, amount_from: undefined });

/** Whether the form's amount or currency is a new one, against what its month had. */
export function amountChanged(draft: Dated & AmountDraft, stored: Dated): boolean {
 const shown = scheduleIn(stored, draft.shown_month);
 return Number(draft.amount) !== Number(shown.amount) || draft.currency !== shown.currency;
}
/** The month a changed amount starts: the one picked, else the month the form was opened from. */
export const amountMonth = (draft: AmountDraft) => draft.amount_from ?? draft.shown_month;

/** What the form saves: a new amount with the day it starts (`amount_from`); an untouched one leaves the schedule's newest
 * amount alone, even when the form showed an earlier month's. */
export function scheduleToSave<T extends Dated & AmountDraft & { date?: string | null }>(draft: T, stored?: Dated & { date?: string | null }): T {
 const { shown_month, amount_from, ...rest } = draft;
 if (!stored || !shown_month) return rest as T;
 if (!amountChanged(draft, stored)) return { ...rest, amount: stored.amount, currency: stored.currency } as T;
 const from = (amount_from ?? shown_month) + '-01';
 return { ...rest, amount_from: from, earlier_amounts: earlierAmounts(stored, draft, from) } as unknown as T;
}

/** The months a new amount may start in: from the schedule's first (every payment) to a year past the month shown or today's. */
export function amountMonths(start: string, shown: string, today: string): string[] {
 const first = start.slice(0, 7), last = shiftMonth([shown.slice(0, 7), today.slice(0, 7), first].sort()[2], 12);
 const months: string[] = [];
 for (let month = first; month <= last; month = shiftMonth(month, 1)) months.push(month);
 return months;
}

/** The day the amount in the form counts from: the schedule's start, or its day in the month the amount changed. */
export function amountStart(draft: Dated & AmountDraft & { date: string; frequency?: string | null }, stored?: Dated): string {
 if (!stored || !draft.shown_month) return draft.date;
 const shown = draft.shown_month.slice(0, 7);
 const since = amountChanged(draft, stored) ? amountMonth(draft) : (stored.earlier_amounts ?? []).filter(item => item.until.slice(0, 7) <= shown).at(-1)?.until;
 if (!since || since.slice(0, 7) <= draft.date.slice(0, 7)) return draft.date;
 const first = since.slice(0, 7) + '-01';
 return draft.frequency === 'Monthly' ? withMonthDay(first, Number(draft.date.slice(8))) : first;
}

/** Each record's currency by id, and by `id:YYYY-MM` for the months a schedule was in another one, for `scheduleCurrency`. */
export function scheduleCurrencies(records: readonly (Dated & { id: string; date?: string | null })[]): Map<string, string> {
 const currencies = new Map(records.map(record => [record.id, record.currency]));
 for (const record of records) {
  const other = record.earlier_amounts?.filter(item => item.currency !== record.currency).at(-1);
  if (!other || !record.date) continue;
  for (let month = record.date.slice(0, 7); month < other.until.slice(0, 7); month = shiftMonth(month, 1)) currencies.set(record.id + ':' + month, scheduleIn(record, month).currency);
 }
 return currencies;
}
/** The currency a schedule's payment due on `due` counts in. */
export const scheduleCurrency = (currencies: ReadonlyMap<string, string> | undefined, id: string, due?: string | null) => (due ? currencies?.get(id + ':' + due.slice(0, 7)) : undefined) ?? currencies?.get(id);
