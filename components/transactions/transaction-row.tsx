"use client";
import type { ReactNode } from 'react';
import { Repeat } from 'lucide-react';
import { useLanguage } from '@/components/language-provider';
import { useDisplayMoney } from '@/components/display-money';
import { RollingText } from '@/components/presentation-foundation/rolling-text';
import { shiftDay } from '@/lib/calendar-days';
import { income, type Entry } from '@/lib/finance';
import { formatDate, formatMoney, formatSignedMoney } from '@/lib/format';
import { isMortgagePayment, spendingAmount, transferAmount } from '@/lib/spending';
import { signedAmount } from '@/lib/transaction-list';

/** What a screen reader hears for a row: the action, then its amount (`shown`, the display-currency figure the row shows) and category. */
export const transactionRowLabel = (action: string, record: Entry, category: string, locale: string, shown?: string) => [action, shown ?? formatSignedMoney(signedAmount(record), record.currency, locale), category].join(' · ');

/** The ledger's columns, in order. Selecting puts each row's checkbox inside the Payee cell, so Payee stays first; the
 * account a row was paid from stands under its payee (`TransactionAccount`) rather than in a column of its own. */
export const transactionColumns = ['Payee', 'Category', 'Amount'] as const;

/** The ledger table's heading row, kept for screen readers only: the day bands and the rows say what each column is. */
export function TransactionColumns() {
 const { t } = useLanguage();
 return <thead><tr>{transactionColumns.map(column => <th key={column} scope="col" className={column === 'Amount' ? 'num' : undefined}>{t(column)}</th>)}</tr></thead>;
}

/** One day: its date in the heading, its transactions below. The day's net total shows only when the day has two or more
 * rows (`count`, the whole day's, also across pages); with one row the total would repeat that row's amount. A day with
 * mortgage payments says how much went to principal, which the total leaves out while the rows show whole payments. */
export function DayGroup({ date, total, principal, count, currency, today, children }: { date: string; total: number | null; /** Mortgage principal paid that day, in the display currency. */ principal?: number | null; count: number; currency: string; today: string; children: ReactNode }) {
 const { t, locale } = useLanguage();
 const yesterday = shiftDay(today, -1);
 const label = date === today ? t('Today') : date === yesterday ? t('Yesterday') : formatDate(date, locale);
 // The day is its own row group: a band with the date over the columns before Amount and the day's total under Amount.
 return <tbody className="transaction-day" aria-label={label}>
  <tr className="table-group-row transaction-day-row"><th scope="rowgroup" colSpan={transactionColumns.length - 1}>{label}</th>
   <th className={total !== null && total > 0 ? 'num positive' : 'num'}>{count > 1 && <>{total === null ? '—' : <RollingText text={formatSignedMoney(total, currency, locale)}/>}{!!principal && <small>{t('{amount} to principal', { amount: formatMoney(principal, currency, locale) })}</small>}</>}</th></tr>
  {children}
 </tbody>;
}

/** The line under a row's payee: the account it was paid from or into, named for screen readers as the column it replaced. */
export function TransactionAccount({ name }: { name?: string }) {
 const { t } = useLanguage();
 if (!name) return null;
 return <small className="transaction-account"><span className="sr-only">{t('Account')}: </span>{name}</small>;
}

/** Marks a row that paid a schedule (its `occurrence_record_id`, the one link of every scheduled payment). */
export function RecurringChip({ record }: { record: Pick<Entry, 'occurrence_record_id'> }) {
 const { t } = useLanguage();
 if (!record.occurrence_record_id) return null;
 return <span className="transaction-chip"><Repeat size={12} aria-hidden="true"/>{t('Recurring')}</span>;
}

/** A mortgage payment's split: the principal is a transfer to the debt, the interest is spending. */
export function MortgageSplit({ record }: { record: Entry }) {
 const { t } = useLanguage();
 const { entered } = useDisplayMoney();
 if (!isMortgagePayment(record)) return null;
 return <small>{t('Mortgage payment · Principal: {principal} · Interest: {interest}', { principal: entered(transferAmount(record), record.currency), interest: entered(spendingAmount(record), record.currency) })}</small>;
}

/** The row's signed amount as it was entered: income with a plus, spending with a minus. A mortgage payment shows the whole
 * payment; `MortgageSplit` under it says how much was interest (spending) and principal (a transfer, `lib/spending.ts`). */
export function TransactionAmount({ record }: { record: Entry }) {
 const { enteredSigned } = useDisplayMoney();
 const incoming = income.includes(record.kind);
 return <strong className={incoming ? 'transaction-amount positive' : 'transaction-amount'}>{enteredSigned(signedAmount(record), record.currency)}</strong>;
}
