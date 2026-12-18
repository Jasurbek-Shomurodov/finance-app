"use client";
import { useState, type FormEvent } from 'react';
import { Pencil } from 'lucide-react';
import { useDisplayMoney } from '@/components/display-money';
import { useLanguage } from '@/components/language-provider';
import { cardTotal, type LoanParts } from '@/components/loans/loan-cards';
import { ReceiveButton } from '@/components/loans/loan-row';
import { useLentPlan } from '@/components/loans/lent-plan-text';
import { Count } from '@/components/presentation-foundation/count';
import { Field, FieldRow } from '@/components/presentation-foundation/field-row';
import { RecordIcon } from '@/components/presentation-foundation/record-icon';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { showError } from '@/lib/feedback';
import { value, type Entry } from '@/lib/finance';
import { formatDate, formatPercent } from '@/lib/format';
import { cleanPersonName, loanBegan, loanCardRows, type LoanCard } from '@/lib/loan-cards';
import { settled } from '@/lib/lending-groups';
import { openProps } from '@/lib/row-open';

type Props = {
 card: LoanCard<Entry>;
 parts: (shown: Entry) => LoanParts;
 /** A record of the list is pressed: its own details open in place of this list. */
 onOpenRecord: (shown: Entry) => void;
 /** Receive on a line: that loan's Tracker on Repayment received, in place of this list. */
 onReceive: (shown: Entry) => void;
 /** Renames every record of the card at once; absent where nothing can be changed (a viewer). */
 onRename?: (to: string) => Promise<unknown>;
 onClose: () => void;
};

/** The card's name, with a Rename that changes it on every record together, so a typo or a nickname becomes one person. */
function PersonName({ name, onRename }: { name: string; onRename?: Props['onRename'] }) {
 const { t } = useLanguage();
 const [draft, setDraft] = useState<string | null>(null), [busy, setBusy] = useState(false);
 if (draft === null) return <><DialogTitle>{name}</DialogTitle>{onRename && <Button type="button" variant="ghost" size="icon-sm" className="loan-group-rename" aria-label={t('Rename {name}', { name })} onClick={() => setDraft(name)}><Pencil size={16} aria-hidden="true"/></Button>}</>;
 const next = cleanPersonName(draft);
 const submit = async (event: FormEvent) => {
  event.preventDefault();
  if (!next || next === name || !onRename) { setDraft(null); return; }
  setBusy(true);
  try { await onRename(next); setDraft(null); } catch (error) { showError(error instanceof Error ? error.message : 'Could not save changes.'); } finally { setBusy(false); }
 };
 return <form className="loan-group-rename-form" onSubmit={submit}><DialogTitle className="sr-only">{name}</DialogTitle><FieldRow>
  <Field><Input autoFocus aria-label={t('Name')} value={draft} maxLength={120} disabled={busy} onChange={event => setDraft(event.target.value)}/></Field>
  <Field fit><Button type="submit" disabled={busy || !next}>{t('Save')}</Button></Field>
  <Field fit><Button type="button" variant="outline" disabled={busy} onClick={() => setDraft(null)}>{t('Cancel')}</Button></Field>
 </FieldRow></form>;
}

/** A grid card of several records under one name, opened: what they come to together, then each record on a line of
 * its own (the day it began, its due date, its rate and what is left of it as entered), newest first. A line opens that
 * record's details, where it is paid, edited or deleted. */
export function LoanGroupDialog({ card, parts, onOpenRecord, onReceive, onRename, onClose }: Props) {
 const { t, locale } = useLanguage();
 const { showSum, entered } = useDisplayMoney();
 const rows = loanCardRows(card.rows, row => parts(row).saved), plan = useLentPlan();
 const first = parts(rows[0]).saved;
 return <Dialog open onOpenChange={open => { if (!open) onClose(); }}><DialogContent className="transaction-details loan-details loan-group-details" onOpenAutoFocus={event => { event.preventDefault(); (event.currentTarget as HTMLElement).focus(); }}>
  <div className="transaction-details-head"><RecordIcon record={first}/><PersonName name={card.name} onRename={onRename}/><Count value={rows.length}/></div>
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
     {!done && plan.line(saved) && <small className="loan-group-record-plan">{plan.line(saved)}</small>}
     {saved.notes?.trim() && <small className="loan-group-record-notes">{saved.notes.trim()}</small>}
    </span>
    <strong className="loan-group-record-amount">{entered(value(saved), saved.currency)}</strong>
    {receive && !done && <ReceiveButton name={name} blocked={receiveBlocked} onReceive={() => onReceive(row)}/>}
   </li>;
  })}</ul>
 </DialogContent></Dialog>;
}
