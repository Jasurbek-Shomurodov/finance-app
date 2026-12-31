import { budgetKey, income, expenses, type Entry } from './finance';
import { scheduleIn } from './schedule-amounts';
import { chooseSchedule, type Category } from './planning';
import type { NameMatch } from './record-names';
import { newestRecordFirst } from './record-dates';
import { selectTransactionCategory } from './transaction-categories';

/** What the income and expense forms fill in for someone from what they recorded before. Suggestions only fill blanks:
 * they never change a value the person chose, and never a saved record. */
type Direction = 'income' | 'expense';

/** One-time income or expenses, newest first; a schedule or a holding is not a transaction. */
function recentTransactions(records: readonly Entry[], direction: Direction) {
 const kinds: readonly string[] = direction === 'income' ? income : expenses;
 return records.filter(record => record.frequency === 'Once' && kinds.includes(record.kind)).sort(newestRecordFirst);
}

/** The cash account a new transaction starts in: the one last used for this direction among the accounts in its
 * currency, else the only account in that currency. A business's account would tag the transaction to that business,
 * so personal accounts come first. Null when there is no clear choice. */
export function suggestedCashAccount(records: readonly Entry[], currency: string, direction: Direction): string | null {
 const all = records.filter(record => record.kind === 'Cash' && record.currency === currency);
 const personal = all.filter(account => !account.business_id);
 const accounts = personal.length ? personal : all;
 const ids = new Set(accounts.map(account => account.id));
 const last = recentTransactions(records, direction).find(record => record.account_id && ids.has(record.account_id));
 return last?.account_id ?? (accounts.length === 1 ? accounts[0].id : null);
}

/** The categories someone used most recently for this direction, newest first, as budget keys (a built-in kind or an
 * added category's id). `offered` leaves out deleted ones. */
export function recentCategories(records: readonly Entry[], direction: Direction, offered: (key: string) => boolean, limit = 4): string[] {
 const keys: string[] = [];
 for (const record of recentTransactions(records, direction)) {
  const key = budgetKey(record);
  if (!keys.includes(key) && offered(key)) keys.push(key);
  if (keys.length === limit) break;
 }
 return keys;
}

/** Choosing the schedule a blank payment settles fills its amount in the schedule's own currency when that is one of
 * the person's currencies; an amount already typed, or a currency the person picked (`keepCurrency`), keeps its
 * currency (it counts at the day's rate). */
export function scheduleChoice(payment: Entry, chosen: Entry | null, currencies: readonly string[], keepCurrency = false): Partial<Entry> {
 // What the schedule comes to in the payment's own month.
 const schedule = chosen && scheduleIn(chosen, payment.occurrence_due_on ?? payment.date);
 const switchCurrency = !!schedule && !keepCurrency && !(payment.amount > 0) && payment.currency !== schedule.currency && currencies.includes(schedule.currency);
 const base = switchCurrency ? { ...payment, currency: schedule.currency } : payment;
 return { ...(switchCurrency ? { currency: schedule.currency, account_exchange_rate: null, account_rate_date: null, account_currency: null } : {}), ...chooseSchedule(base, schedule) };
}

/** Choosing a name used before fills in what that record had: its category (one still on offer: a built-in kind in
 * `kinds`, or an added category) and, while the amount is still empty and the currency is the same, its last amount.
 * An amount already typed is never replaced, and an amount in another currency is never shown under this one. */
export function nameSuggestion(entry: Entry, match: NameMatch, categories: Category[], direction: Direction, kinds: readonly string[]): Entry {
 const last = match.last;
 if (!last) return { ...entry, name: match.name };
 const key = last.custom_category_id ?? (kinds.includes(last.kind) ? last.kind : null);
 const moved = key ? selectTransactionCategory(entry, key, categories, direction) : entry;
 return { ...moved, name: match.name, amount: !(entry.amount > 0) && last.amount > 0 && last.currency === entry.currency ? last.amount : entry.amount };
}

/** The fields `after` changed from `before`: what a suggestion adds to the draft. */
export function changedFields(before: Entry, after: Entry): Partial<Entry> {
 return Object.fromEntries(Object.entries(after).filter(([key, value]) => before[key as keyof Entry] !== value)) as Partial<Entry>;
}

/** A normal month's mortgage payment, for Record mortgage payment to start from: interest on the balance at the annual
 * rate, and the rest of the estimated monthly payment as principal. Whole amounts; null without an estimate. */
export function typicalMortgagePayment(mortgage: Pick<Entry, 'amount' | 'rate' | 'estimated_monthly_payment'>): { principal: number; interest: number } | null {
 const payment = Math.round(Number(mortgage.estimated_monthly_payment) || 0);
 if (!(payment > 0) || !(mortgage.amount > 0)) return null;
 const interest = Math.min(payment, Math.round(mortgage.amount * Math.max(0, Number(mortgage.rate) || 0) / 1200));
 return { principal: Math.min(payment - interest, Math.floor(mortgage.amount)), interest };
}
