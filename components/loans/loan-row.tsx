"use client";
import type { KeyboardEvent, MouseEvent } from 'react';
import { useDisplayMoney } from '@/components/display-money';
import { useLanguage } from '@/components/language-provider';
import { RecordIcon } from '@/components/presentation-foundation/record-icon';
import { RowMenu, type RowMenuItem } from '@/components/presentation-foundation/row-menu';
import { Button } from '@/components/ui/button';
import { daysBetween } from '@/lib/calendar-days';
import type { debtProgress } from '@/lib/debt-plan';
import { liabilities, type Entry } from '@/lib/finance';
import { formatDate, formatNumber, formatPercent } from '@/lib/format';
import { settled } from '@/lib/lending-groups';

/** A due date within this many days is marked, so the next thing to pay stands out. */
const dueSoonDays = 14;

type Props = {
 /** The record as stored: its dates, its rate and its monthly payment read as they were entered. */
 record: Entry; name: string;
 /** The balance in the display currency. */
 balance: string; today: string;
 progress: ReturnType<typeof debtProgress>;
 /** Opens the record's details (`LoanDetailsDialog`), read without editing. */
 onOpen: () => void;
 /** Pay, the row's one visible action, opens Record payment; `payBlocked` says why it cannot be used. */
 onPay?: () => void; payBlocked?: string;
 /** Receive, money lent's one visible action, opens its Tracker on Repayment received; `receiveBlocked` says why it cannot be used. */
 onReceive?: () => void; receiveBlocked?: string;
 menu: readonly (RowMenuItem | false | null | undefined)[];
};

/** Receive on money lent: what comes back is recorded in its Tracker as Repayment received, into a cash account. */
export function ReceiveButton({ name, blocked, onReceive, variant = 'outline' }: { name: string; blocked?: string; onReceive: () => void; variant?: 'outline' | 'default' }) {
 const { t } = useLanguage();
 return <Button size="sm" variant={variant} className="loan-row-receive" aria-label={`${t('Repayment received')}: ${name}`} title={blocked ?? t('Repayment received')} aria-disabled={blocked ? true : undefined} onClick={() => { if (!blocked) onReceive(); }}>{t('Receive')}</Button>;
}

/** The loans table's columns, in order; the row and its heading both read them. */
export const loanColumns = ['Name', 'Due date', 'Paid off', 'Monthly payment', 'Balance'] as const;

/** A cell with nothing to say shows a dash on a wide screen; on a phone card it is left out (`data-empty`). */
const Dash = () => <span className="muted" aria-hidden="true">—</span>;

/** The due date, marked when it is near (with the days left) or past, over the day it began (the start date, or the day
 * the money was lent). Money lent without a due date says so; a debt with neither date shows a dash. */
function DueCell({ record, today, label }: { record: Entry; today: string; label: string }) {
 const { t, locale } = useLanguage();
 const owed = liabilities.includes(record.kind), began = owed ? record.opened_on : record.lent_date;
 const since = began ? <small className="loan-began">{t('From {date}', { date: formatDate(began, locale) })}</small> : null;
 if (!record.date) return <td data-label={label} data-empty={owed && !began ? true : undefined} className="loan-due">{!owed ? <span className="muted">{t('No due date')}</span> : !began && <Dash/>}{since}</td>;
 const daysLeft = record.amount > 0 ? daysBetween(today, record.date) : null;
 const soon = daysLeft !== null && daysLeft >= 0 && daysLeft <= dueSoonDays;
 const overdue = daysLeft !== null && daysLeft < 0;
 const when = overdue ? t('Overdue') : !soon ? null : daysLeft === 0 ? t('Today') : daysLeft === 1 ? t('Tomorrow') : t('in {count} days', { count: formatNumber(daysLeft!, locale, 0) });
 const tone = overdue ? 'negative' : soon ? 'caution' : undefined;
 return <td data-label={label} className="loan-due"><span className={tone}>{formatDate(record.date, locale)}</span>{when && <small className={tone}>{when}</small>}{since}</td>;
}

/** How far it is paid off: the bar (full and in the positive tone once settled), what is paid of the total as entered,
 * or for money lent the share repaid; money lent with nothing repaid yet says so quietly, without an empty bar.
 * Without a recorded starting balance there is nothing to measure. */
function ProgressCell({ record, progress, label }: { record: Entry; progress: Props['progress']; label: string }) {
 const { t, locale } = useLanguage();
 const { entered } = useDisplayMoney();
 if (!progress) return <td data-label={label} data-empty className="loan-progress"><Dash/></td>;
 const owed = liabilities.includes(record.kind), percent = formatPercent(progress.share, locale, 0);
 return <td data-label={label} className="loan-progress">
  {(owed || progress.share > 0) && <span className="progress-track" data-tone={owed && !settled(record) ? 'debt' : undefined} role="img" aria-label={`${t('Paid off')}: ${percent}`}><span style={{ width: `${progress.share}%` }}/></span>}
  <small>{owed ? <><b>{entered(progress.paid, record.currency)}</b>{' · '}{t('{percent} of {amount}', { percent, amount: entered(progress.total, record.currency) })}</> : progress.share > 0 ? <b>{t('{percent} repaid', { percent })}</b> : t('{percent} repaid', { percent })}</small>
 </td>;
}

/** One loan, debt, mortgage or loan to someone as a table row: name, kind and rate, the due date over the day it began,
 * how far it is paid off, the monthly payment as entered, and what is left in the display currency. Five columns, so
 * the balance is in view without scrolling sideways on a laptop. Pay stays in view on what you owe; a press on the row
 * opens its details (its terms, history, Record payment, then Edit), as a transaction's do. A settled record (nothing left) is marked Paid off,
 * sits on a muted background and has nothing to pay. */
export function LoanRow({ record, name, balance, today, progress, onOpen, onPay, payBlocked, onReceive, receiveBlocked, menu }: Props) {
 const { t, locale } = useLanguage();
 const { entered } = useDisplayMoney();
 const owed = liabilities.includes(record.kind), done = settled(record);
 const monthly = owed && (record.estimated_monthly_payment ?? 0) > 0 ? entered(record.estimated_monthly_payment!, record.currency) : null;
 const label = (column: typeof loanColumns[number]) => t(column);
 const open = (event: MouseEvent<HTMLTableRowElement>) => { const target = event.target as HTMLElement; /* Menu items are portaled out of the row, but React still bubbles their clicks here. */ if (event.currentTarget.contains(target) && !target.closest('button,a,input')) onOpen(); };
 const openWithKey = (event: KeyboardEvent<HTMLTableRowElement>) => { if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); onOpen(); } };
 return <tr className="loan-row" data-settled={done || undefined} tabIndex={0} aria-label={t('Open {name}', { name })} aria-haspopup="dialog" onClick={open} onKeyDown={openWithKey}>
  <td><div className="record-name"><RecordIcon record={record}/><div><strong>{name}</strong><small>{t(record.kind)}{record.rate > 0 && <>{' · '}{formatPercent(record.rate, locale, 2)}</>}{done && <span className="status-badge is-paid">{t('Paid off')}</span>}</small></div></div></td>
  <DueCell record={record} today={today} label={label('Due date')}/>
  <ProgressCell record={record} progress={progress} label={label('Paid off')}/>
  <td data-label={label('Monthly payment')} data-empty={monthly ? undefined : true} className="num">{monthly ?? <Dash/>}</td>
  <td className="num loan-balance"><strong>{balance}</strong></td>
  <td><div className="row-actions">
   {onPay && !done && <Button size="sm" variant="outline" className="loan-row-pay" aria-label={`${t('Record payment')}: ${name}`} title={payBlocked ?? t('Record payment')} aria-disabled={payBlocked ? true : undefined} onClick={() => { if (!payBlocked) onPay(); }}>{t('Pay')}</Button>}
   {onReceive && !done && <ReceiveButton name={name} blocked={receiveBlocked} onReceive={onReceive}/>}
   <RowMenu label={t('Actions for {name}', { name })} items={menu}/>
  </div></td>
 </tr>;
}
