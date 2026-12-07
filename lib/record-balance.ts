import { income, expenses, ownAmount, type Entry } from './finance';

/** An amount in its cash account's currency: the record's amount divided by the dated rate it was saved with
 * (`account_exchange_rate`, record units per account unit), 1 when none. A rate that is not a positive number is refused. */
export function accountAmount(amount: number, rate: number | null | undefined): number {
 const divisor = rate ?? 1;
 if (!Number.isFinite(divisor) || divisor <= 0) throw Error('Check the dated exchange rate.');
 return amount / divisor;
}

/** The dated rate a saved transaction keeps while an edit leaves its account, currency and day alone: a rename or a new
 * amount moves the account at the rate it was saved with, as `/api/records` does, never at a later version of that
 * day's rate (the day's own table can arrive after a transaction saved at the rate then in force). Null once one of
 * the three changes, when the day's rate is looked up again. */
export function savedAccountRate(entry: Pick<Entry, 'id' | 'currency' | 'date'>, account: Pick<Entry, 'id' | 'currency'>, saved?: Pick<Entry, 'id' | 'currency' | 'date' | 'account_id' | 'account_currency' | 'account_exchange_rate'> | null): number | null {
 if (!saved || saved.id !== entry.id || saved.account_id !== account.id || saved.currency !== entry.currency || saved.date !== entry.date || saved.account_currency !== account.currency) return null;
 const rate = Number(saved.account_exchange_rate);
 return Number.isFinite(rate) && rate > 0 ? rate : null;
}

// A transaction's account delta is independent of its display currency/rounding. A "Whole business" figure moves the
// account by the owner's share (`ownAmount`), as `apply_account_cashflow` does (migration 174).
function recordCashEffect(record: Entry): number {
 if (!record.account_id || record.frequency !== 'Once') return 0;
 if (![...income, ...expenses].includes(record.kind)) return 0;
 return (income.includes(record.kind) ? 1 : -1) * accountAmount(ownAmount(record), record.account_exchange_rate);
}

export function applyRecordChange(rows: Entry[], previous?: Entry, next?: Entry): Entry[] {
 const effects = new Map<string, number>();
 for (const [record, sign] of [[previous, -1], [next, 1]] as const) {
  if (!record?.account_id) continue;
  const account=rows.find(row => row.id === record.account_id && row.kind === 'Cash');
  if (!account) throw Error('Choose a cash account.');
  if (record.currency!==account.currency && record.account_exchange_rate==null) throw Error('Check the dated exchange rate.');
  effects.set(record.account_id, (effects.get(record.account_id) ?? 0) + sign * recordCashEffect(record));
 }
 if (previous?.kind === 'Cash' && !next && rows.some(row => row.account_id === previous.id)) throw Error('This account has linked records.');
 const result = rows.filter(row => row.id !== previous?.id && row.id !== next?.id).map(row => {
  const delta = effects.get(row.id);
  if (delta === undefined) return row;
  const amount = row.amount + delta;
  if (!Number.isFinite(amount) || amount < 0 || amount > 1e15) throw Error('Not enough money in the selected cash account.');
  return { ...row, amount };
 });
 return next ? [next, ...result] : result;
}

/** The list as the server will return it after `saved` was stored: the record in its place (a new one first) and its
 * cash account moved by the change. When the account is not in the list, only the record changes. */
export function withSavedRecord(rows: Entry[], saved: Entry): Entry[] {
 const previous = rows.find(row => row.id === saved.id);
 const next: Entry = { ...previous, ...saved };
 let changed: Entry[];
 try { changed = applyRecordChange(rows, previous, next); }
 catch { return previous ? rows.map(row => row.id === saved.id ? next : row) : [next, ...rows]; }
 if (!previous) return changed;
 const byId = new Map(changed.map(row => [row.id, row]));
 return rows.map(row => byId.get(row.id) ?? row);
}

/** The cash accounts a loan's money can move through (money lent paid from, a loan or debt received into): every one, its own currency first (another converts at the dated rate). */
export const lendingAccounts = (rows: readonly Entry[], currency: string) => rows.filter(row => row.kind === 'Cash').sort((a, b) => Number(b.currency === currency) - Number(a.currency === currency));

/** Money lent paid from a cash account, or a loan or debt received into one (`lent_from`): the account loses or gains the
 * opening amount, converted at `lent_exchange_rate` when it is in another currency, as `save_loan_with_account` does in
 * the database (migrations 121, 170 and 177). The sample workspace keeps no history, so the record's amount is its
 * opening. The saved loan keeps neither the account nor the rate. */
export function lendFromAccount(rows: Entry[], loan: Entry): { rows: Entry[]; loan: Entry } {
 const { lent_from, lent_exchange_rate, ...saved } = loan;
 if (!lent_from) return { rows, loan: saved };
 const account = lendingAccounts(rows, loan.currency).find(row => row.id === lent_from);
 if (!['Money lent', 'Loan', 'Debt'].includes(loan.kind) || !account) throw Error('Choose one of your cash accounts.');
 if (account.currency !== loan.currency && !lent_exchange_rate) throw Error('Historical exchange rates are unavailable.');
 const moved = accountAmount(loan.amount, account.currency === loan.currency ? 1 : lent_exchange_rate);
 const amount = Number(account.amount) + (loan.kind === 'Money lent' ? -moved : moved);
 if (!(loan.amount > 0) || amount < 0) throw Error('Not enough money in the selected cash account.');
 return { rows: rows.map(row => row.id === account.id ? { ...row, amount } : row), loan: saved };
}
