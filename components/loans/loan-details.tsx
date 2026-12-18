"use client";
import type { ReactNode } from 'react';
import { Check, History, Pencil } from 'lucide-react';
import { useDisplayMoney } from '@/components/display-money';
import { TrackerHistory } from '@/components/investment-tracker-history';
import { useLanguage } from '@/components/language-provider';
import { useLentPlan } from '@/components/loans/lent-plan-text';
import { Count } from '@/components/presentation-foundation/count';
import { DeleteButton } from '@/components/presentation-foundation/delete-button';
import { LoadingPlaceholder } from '@/components/presentation-foundation/loading-placeholder';
import { RecordIcon } from '@/components/presentation-foundation/record-icon';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { loanHistory, type debtProgress } from '@/lib/debt-plan';
import { liabilities, type Entry } from '@/lib/finance';
import { formatDate, formatPercent } from '@/lib/format';
import { historyValueLabel, type HistoryEvent } from '@/lib/investment-history';
import { settled } from '@/lib/lending-groups';

type Props = {
 /** The record as stored: its amounts read in its own currency, as it was entered. */
 record: Entry; name: string;
 progress: ReturnType<typeof debtProgress>;
 /** The Tracker history of every record; the loan's own latest entries are shown. */
 events: readonly HistoryEvent[]; loading: boolean;
 /** The cash accounts a payment named, so an entry reads "from Main account". */
 accounts: Entry[];
 /** Record payment, opened for this loan; `payBlocked` says why it cannot be used yet. */
 onPay?: () => void; payBlocked?: string;
 /** Money lent coming back: its Tracker on Repayment received; `receiveBlocked` says why it cannot be used yet. */
 onReceive?: () => void; receiveBlocked?: string;
 onEdit: () => void; onDelete: () => void;
 /** The loan's Tracker, with its whole history; absent where there is none (the sample workspace). */
 onTracker?: () => void;
 /** What a mortgage payment of the history opens: its transaction, when it is at hand. */
 openPayment: (event: Pick<HistoryEvent, 'id' | 'event_type'>) => (() => void) | undefined;
 onClose: () => void;
};

/** What the details say, as [label, value, wide?]: short facts pair up in two columns, what is left and how far it is
 * paid off take the whole row. A figure the record does not have is left out. */
function useLoanFacts(record: Entry, progress: Props['progress']) {
 const { t, locale } = useLanguage();
 const { entered } = useDisplayMoney();
 const plan = useLentPlan();
 const owed = liabilities.includes(record.kind), done = settled(record);
 const began = owed ? record.opened_on : record.lent_date;
 const rows: [string, ReactNode, boolean?][] = [[t(historyValueLabel(record.kind)), <strong key="b" className="transaction-details-amount">{entered(record.amount, record.currency)}</strong>, true]];
 rows.push([t('Type'), t(record.kind)]);
 if (record.rate > 0) rows.push([t('Interest rate'), formatPercent(record.rate, locale, 2)]);
 if (owed && (record.estimated_monthly_payment ?? 0) > 0) rows.push([t('Monthly payment'), entered(record.estimated_monthly_payment!, record.currency)]);
 rows.push([t('Due date'), record.date ? formatDate(record.date, locale) : t('No due date')]);
 if (began) rows.push([t('Start date'), formatDate(began, locale)]);
 const planned = !done && plan.line(record);
 if (planned) rows.push([t('Repayment plan'), planned, true]);
 if (record.notes?.trim()) rows.push([t('Notes'), record.notes.trim(), true]);
 if (progress) {
  const percent = formatPercent(progress.share, locale, 0);
  rows.push([t('Paid off'), <span key="p" className="loan-details-progress">
   <span className="progress-track" data-tone={owed && !done ? 'debt' : undefined} role="img" aria-label={`${t('Paid off')}: ${percent}`}><span style={{ width: `${progress.share}%` }}/></span>
   <small>{owed ? <><b>{entered(progress.paid, record.currency)}</b>{' · '}{t('{percent} of {amount}', { percent, amount: entered(progress.total, record.currency) })}</> : t('{percent} repaid', { percent })}</small>
  </span>, true]);
 }
 return rows;
}

/** A loan, debt, mortgage or money lent, read without editing, as a transaction's details are: what is left, its terms
 * and how far it is paid off, Record payment so a payment of any size is one press away, its latest history as the
 * Tracker lists it, and Edit (with Delete) at the foot. */
export function LoanDetailsDialog({ record, name, progress, events, loading, accounts, onPay, payBlocked, onReceive, receiveBlocked, onEdit, onDelete, onTracker, openPayment, onClose }: Props) {
 const { t } = useLanguage();
 const done = settled(record);
 const { latest, total } = loanHistory(record.id, events);
 const rows = useLoanFacts(record, progress);
 return <Dialog open onOpenChange={open => { if (!open) onClose(); }}><DialogContent className="transaction-details loan-details" onOpenAutoFocus={event => { /* Reading comes first: focus the dialog, not its first button. */ event.preventDefault(); (event.currentTarget as HTMLElement).focus(); }}>
  <div className="transaction-details-head"><RecordIcon record={record}/><DialogTitle>{name}</DialogTitle></div>
  <DialogDescription className="sr-only">{t('Details')}</DialogDescription>
  <dl className="transaction-details-fields">{rows.map(([label, value, wide]) => <div key={label} data-wide={wide || undefined}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
  {((onPay || onReceive) && !done || onTracker) && <div className="loan-details-actions">
   {onReceive && !done && <Button aria-label={`${t('Repayment received')}: ${name}`} title={receiveBlocked} aria-disabled={receiveBlocked ? true : undefined} onClick={() => { if (!receiveBlocked) onReceive(); }}><Check size={16} aria-hidden="true"/>{t('Receive')}</Button>}
   {onPay && !done && <Button aria-label={`${t('Record payment')}: ${name}`} title={payBlocked} aria-disabled={payBlocked ? true : undefined} onClick={() => { if (!payBlocked) onPay(); }}><Check size={16} aria-hidden="true"/>{t('Record payment')}</Button>}
   {onTracker && <Button variant="outline" onClick={onTracker}><History size={16} aria-hidden="true"/>{t('Tracker')}</Button>}
  </div>}
  <section className="loan-details-history" aria-label={`${t('History')}: ${name}`}>
   <h3>{t('History')}{total > 0 && <Count value={total}/>}</h3>
   {loading ? <LoadingPlaceholder label={t('Loading history…')}/> : <TrackerHistory events={latest} record={record} accounts={accounts} valueLabel={historyValueLabel(record.kind)} open={openPayment} deletable={() => false} deleteDisabled onDelete={() => undefined}/>}
  </section>
  <div className="transaction-details-actions"><DeleteButton label={t('Delete {name}', { name })} onClick={onDelete}/><Button type="button" aria-label={t('Edit {name}', { name })} onClick={onEdit}><Pencil size={16} aria-hidden="true"/>{t('Edit')}</Button></div>
 </DialogContent></Dialog>;
}
