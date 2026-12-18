"use client";
import type { CSSProperties } from 'react';
import { ChevronDown } from 'lucide-react';
import { useDisplayMoney } from '@/components/display-money';
import { useLanguage } from '@/components/language-provider';
import { CategoryBadge } from '@/components/presentation-foundation/category-badge';
import { Count } from '@/components/presentation-foundation/count';
import { RecordIcon } from '@/components/presentation-foundation/record-icon';
import { RowMenu, type RowMenuItem } from '@/components/presentation-foundation/row-menu';
import { ReceiveButton } from '@/components/loans/loan-row';
import { useLentPlan } from '@/components/loans/lent-plan-text';
import { Button } from '@/components/ui/button';
import { categoryColor } from '@/lib/category-colors';
import { liabilities, value, type Entry } from '@/lib/finance';
import { formatDate, formatNumber } from '@/lib/format';
import { loanCardFacts, loanCards, type LoanCard } from '@/lib/loan-cards';
import { lendingKinds, settled } from '@/lib/lending-groups';
import { openProps } from '@/lib/row-open';

/** What the list knows of one record: the record as stored, the name it shows and its one payment action. */
export type LoanParts = { saved: Entry; name: string; pay?: () => void; payBlocked?: string; receive?: () => void; receiveBlocked?: string };

type Props = {
 open: readonly Entry[]; paid: readonly Entry[];
 /** The paid-off cards are listed (`showPaid`); `onTogglePaid` folds them away, absent when they cannot be folded. */
 showPaid: boolean; onTogglePaid?: () => void;
 parts: (shown: Entry) => LoanParts;
 /** A lone record's ⋯ menu: the Tracker, Edit and Delete, as its row has. */
 menu: (shown: Entry) => readonly (RowMenuItem | false | null | undefined)[];
 /** A card is pressed: one record opens its details, several open the card's list of them. */
 onOpen: (card: LoanCard<Entry>) => void;
};

/** What a card's records come to together, in the display currency ("—" without a rate). */
export const cardTotal = (rows: readonly Entry[]) => rows.map(row => ({ amount: value(row), currency: row.currency }));

/** What Receive on a card does: a lone loan still owed opens its Tracker; a card of several opens its list, where each
 * loan that is still owed has its own. Undefined when nothing on the card can be received. */
function cardReceive(card: LoanCard<Entry>, parts: Props['parts'], onOpen: () => void) {
 const open = card.rows.map(parts).filter(part => part.receive && !settled(part.saved));
 if (card.rows.length === 1) return open[0]?.receive;
 return open.length ? onOpen : undefined;
}

/** One name's records of one kind as a card, the way Investments shows a holding: what they come to together, how many
 * there are, the nearest due date and the day the first began. A lone record keeps Pay (or Receive, for money lent) and
 * its ⋯ menu on the card; Receive on a card of several opens its list. */
function LoanGroupCard({ card, parts, menu, onOpen }: Pick<Props, 'parts' | 'menu'> & { card: LoanCard<Entry>; onOpen: () => void }) {
 const { t, locale } = useLanguage();
 const { showSum } = useDisplayMoney();
 const lone = card.rows.length === 1 ? card.rows[0] : null, part = lone && parts(lone);
 const saved = card.rows.map(row => parts(row).saved), facts = loanCardFacts(saved), done = facts.paid === card.rows.length;
 const count = formatNumber(card.rows.length, locale, 0), next = useLentPlan().next(saved.filter(entry => !settled(entry)));
 const receive = cardReceive(card, parts, onOpen);
 return <article className="asset-card loan-card" data-settled={done || undefined} style={{ '--asset-color': categoryColor(card.kind) } as CSSProperties} {...openProps(onOpen, t('Open {name}', { name: card.name }))}>
  <header className="asset-card-header"><RecordIcon record={saved[0]}/><div><h3>{card.name}</h3><CategoryBadge kind={card.kind} label={t(card.kind)}/></div>{lone && <RowMenu label={t('Actions for {name}', { name: card.name })} items={menu(lone)}/>}</header>
  <div className="asset-card-worth"><span className="sr-only">{t('Balance')}</span><strong>{showSum(cardTotal(card.rows))}</strong>{!lone && <small>{t('{count} records', { count })}</small>}</div>
  <dl className="asset-card-facts">
   <div><dt>{t('Due date')}</dt><dd>{facts.due ? formatDate(facts.due, locale) : t(done ? 'Paid off' : 'No due date')}</dd></div>
   {facts.began && <div><dt>{t('Start date')}</dt><dd>{formatDate(facts.began, locale)}</dd></div>}
   {next && <div><dt>{t('Next repayment')}</dt><dd>{formatDate(next, locale)}</dd></div>}
  </dl>
  {receive && <footer className="asset-card-actions"><ReceiveButton name={card.name} blocked={lone ? part!.receiveBlocked : undefined} onReceive={receive}/></footer>}
  {part?.pay && !settled(part.saved) && <footer className="asset-card-actions"><Button size="sm" variant="outline" className="loan-row-pay" aria-label={`${t('Record payment')}: ${card.name}`} title={part.payBlocked ?? t('Record payment')} aria-disabled={part.payBlocked ? true : undefined} onClick={() => { if (!part.payBlocked) part.pay!(); }}>{t('Pay')}</Button></footer>}
 </article>;
}

/** Loans & debts as cards in one grid, by kind (mortgages, loans, debts, then what you are owed, each card naming its
 * kind), each name's records gathered on one card, and the paid-off cards in a last section that opens on a press. */
export function LoanCards({ open, paid, showPaid, onTogglePaid, parts, menu, onOpen }: Props) {
 const { t } = useLanguage();
 const nameOf = (row: Entry) => parts(row).name;
 const grid = (rows: readonly Entry[]) => <div className="asset-card-grid loan-card-grid">{loanCards(rows, row => row, nameOf).map(card => <LoanGroupCard key={card.key} card={card} parts={parts} menu={menu} onOpen={() => onOpen(card)}/>)}</div>;
 const { showSum } = useDisplayMoney();
 const ordered = lendingKinds(open, row => row).flatMap(group => group.rows);
 // What you owe and what is owed to you are two sections, each with its own total, as two columns of a ledger.
 const sides = [
  { label: t('What you owe'), rows: ordered.filter(row => liabilities.includes(row.kind)) },
  { label: t('Owed to you'), rows: ordered.filter(row => !liabilities.includes(row.kind)) },
 ].filter(side => side.rows.length > 0);
 return <div className="loan-cards">
  {sides.map(side => <section key={side.label} className="loan-card-section" aria-label={side.label}>
   <h3 className="loan-card-heading"><span>{side.label}<Count value={loanCards(side.rows, row => row, nameOf).length}/></span><strong>{showSum(cardTotal(side.rows))}</strong></h3>
   {grid(side.rows)}
  </section>)}
  {paid.length > 0 && <section className="loan-card-section loan-paid-group" aria-label={t('Paid off')}>
   <h3 className="loan-card-heading">{onTogglePaid ? <button type="button" className="loan-group-toggle" aria-expanded={showPaid} onClick={onTogglePaid}><ChevronDown size={16} aria-hidden="true"/>{t('Paid off')}<Count value={paid.length}/></button> : <span>{t('Paid off')}<Count value={paid.length}/></span>}</h3>
   {showPaid && grid(paid)}
  </section>}
 </div>;
}
