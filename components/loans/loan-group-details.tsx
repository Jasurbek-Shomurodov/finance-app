"use client";
import { useDisplayMoney } from '@/components/display-money';
import { useLanguage } from '@/components/language-provider';
import { cardTotal, type LoanParts } from '@/components/loans/loan-cards';
import { ReceiveButton } from '@/components/loans/loan-row';
import { Count } from '@/components/presentation-foundation/count';
import { RecordIcon } from '@/components/presentation-foundation/record-icon';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { value, type Entry } from '@/lib/finance';
import { formatDate, formatPercent } from '@/lib/format';
import { loanBegan, loanCardRows, type LoanCard } from '@/lib/loan-cards';
import { settled } from '@/lib/lending-groups';
import { openProps } from '@/lib/row-open';

type Props = {
 card: LoanCard<Entry>;
 parts: (shown: Entry) => LoanParts;
 /** A record of the list is pressed: its own details open in place of this list. */
 onOpenRecord: (shown: Entry) => void;
 /** Receive on a line: that loan's Tracker on Repayment received, in place of this list. */
 onReceive: (shown: Entry) => void;
 onClose: () => void;
};

/** A grid card of several records under one name, opened: what they come to together, then each record on a line of
 * its own (the day it began, its due date, its rate and what is left of it as entered), newest first. A line opens that
 * record's details, where it is paid, edited or deleted. */
export function LoanGroupDialog({ card, parts, onOpenRecord, onReceive, onClose }: Props) {
 const { t, locale } = useLanguage();
 const { showSum, entered } = useDisplayMoney();
 const rows = loanCardRows(card.rows, row => parts(row).saved);
 const first = parts(rows[0]).saved;
 return <Dialog open onOpenChange={open => { if (!open) onClose(); }}><DialogContent className="transaction-details loan-details loan-group-details" onOpenAutoFocus={event => { event.preventDefault(); (event.currentTarget as HTMLElement).focus(); }}>
  <div className="transaction-details-head"><RecordIcon record={first}/><DialogTitle>{card.name}</DialogTitle><Count value={rows.length}/></div>
  <DialogDescription className="sr-only">{t('Details')}</DialogDescription>
  <dl className="transaction-details-fields">
   <div data-wide><dt>{t('Balance')}</dt><dd><strong className="transaction-details-amount">{showSum(cardTotal(card.rows))}</strong></dd></div>
   <div><dt>{t('Type')}</dt><dd>{t(card.kind)}</dd></div>
  </dl>
  <ul className="loan-group-records" aria-label={card.name}>{rows.map(row => {
   const { saved, name, receive, receiveBlocked } = parts(row), began = loanBegan(saved), done = settled(saved);
   return <li key={row.id} className="loan-group-record" data-settled={done || undefined} {...openProps(() => onOpenRecord(row), t('Open {name}', { name }))}>
    <span className="loan-group-record-dates">
     <strong>{began ? formatDate(began, locale) : name}</strong>
     <small>{t('Due date')}: {saved.date ? formatDate(saved.date, locale) : t('No due date')}{saved.rate > 0 && <>{' · '}{formatPercent(saved.rate, locale, 2)}</>}{done && <span className="status-badge is-paid">{t('Paid off')}</span>}</small>
    </span>
    <strong className="loan-group-record-amount">{entered(value(saved), saved.currency)}</strong>
    {receive && !done && <ReceiveButton name={name} blocked={receiveBlocked} onReceive={() => onReceive(row)}/>}
   </li>;
  })}</ul>
 </DialogContent></Dialog>;
}
