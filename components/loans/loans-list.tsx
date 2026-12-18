"use client";
import { Fragment, useState } from 'react';
import { ChevronDown, LayoutGrid, List, Plus, Wallet } from 'lucide-react';
import { useDisplayMoney } from '@/components/display-money';
import { useLanguage } from '@/components/language-provider';
import { LoanCards } from '@/components/loans/loan-cards';
import { LoanDetailsDialog } from '@/components/loans/loan-details';
import { LoanGroupDialog } from '@/components/loans/loan-group-details';
import { LoanRow, loanColumns } from '@/components/loans/loan-row';
import { Count } from '@/components/presentation-foundation/count';
import { EmptyState } from '@/components/presentation-foundation/empty-state';
import { InlineError } from '@/components/presentation-foundation/inline-error';
import { LoadingPlaceholder } from '@/components/presentation-foundation/loading-placeholder';
import { PanelTitle } from '@/components/presentation-foundation/panel-title';
import { RollingText } from '@/components/presentation-foundation/rolling-text';
import { Segmented } from '@/components/presentation-foundation/segmented';
import { RecordFilters, emptyRecordFilters } from '@/components/record-filters';
import { Button } from '@/components/ui/button';
import { useWorkspace } from '@/components/workspace/workspace-provider';
import { depositToday } from '@/lib/deposit-interest';
import { debtProgress } from '@/lib/debt-plan';
import { liabilities, value, type Entry } from '@/lib/finance';
import { formatMonthYear } from '@/lib/format';
import type { HistoryEvent } from '@/lib/investment-history';
import { trackedKinds } from '@/lib/investment-history';
import { lendingKinds, lendingMonths, lendingSequence, loanKindGroups, settled, type LendingItem } from '@/lib/lending-groups';
import { shownName } from '@/lib/record-names';
import type { LoanCard } from '@/lib/loan-cards';

type Grouping = 'kind' | 'month';
type Layout = 'grid' | 'list';
const total = (rows: readonly Entry[], signed = false) => rows.map(row => ({ amount: signed && liabilities.includes(row.kind) ? -value(row) : value(row), currency: row.currency }));

/** Loans & debts as one list: the open records by kind (mortgages, loans, debts, then what you are owed), or by the
 * month they began, each group with its total; what is paid off waits in a last group that opens on a press (and for a
 * search, so it is found). A press on a row opens its details: its terms, Record payment, its latest history and Edit.
 * `events` is the Tracker history the paid-off bars and the details read, still on its way while `historyLoading`. */
export function LoansList({ events, historyLoading }: { events: readonly HistoryEvent[]; historyLoading: boolean }) {
 const { t, locale } = useLanguage();
 const { showSum } = useDisplayMoney();
 const [grouping, setGrouping] = useState<Grouping>('kind'), [paidOpen, setPaidOpen] = useState(false);
 const [opened, setOpened] = useState<string | null>(null);
 // Cards first, as Investments shows its holdings: one card per name, its records listed on a press. The table is one press away.
 const [layout, setLayout] = useState<Layout>('grid'), [openedCard, setOpenedCard] = useState<LoanCard<string> | null>(null);
 const { filters, setFilters, filtersActive, visible, totalRecords, tableLoading, planning, rows: tableRows, demo, currency, money, storedRecord, refreshRecords,
  addRecord, editRecord, requestDelete, setTracking, collectFrom, setViewing, openPayment, renamePerson, readOnly } = useWorkspace();
 const today = depositToday();
 const open = visible.filter(entry => !settled(entry)), paid = visible.filter(settled);
 // With nothing else to show, or while searching, the paid-off records are simply listed.
 const paidPinned = filtersActive || !open.length;
 // A mortgage payment of a loan's history opens its transaction, as it does in the Tracker.
 const openHistoryPayment = (event: { id: string; event_type: string }) => {
  const payment = event.event_type === 'mortgage_payment' ? [...planning.data.records, ...tableRows].find(row => row.id === event.id && !!row.mortgage_payment_id) : undefined;
  return payment && (() => setViewing(payment));
 };
 // What a row says and does, shared by the row and its details dialog.
 const parts = (shown: Entry) => {
  const saved = storedRecord(shown);
  return { saved, name: shownName(shown, t), progress: debtProgress(saved, events),
   // What you owe is paid in the one Record payment dialog; money lent is collected from its Tracker.
   pay: liabilities.includes(shown.kind) ? () => { openPayment({ record: saved, tracked: true }); } : undefined,
   payBlocked: demo && shown.kind !== 'Mortgage' ? t('Available after you sign in.') : undefined,
   // Money lent coming back opens its Tracker on Repayment received, into the account it is received into.
   receive: shown.kind === 'Money lent' ? () => collectFrom(saved) : undefined,
   receiveBlocked: demo ? t('Available after you sign in.') : undefined,
   tracker: !demo && trackedKinds.includes(shown.kind) ? () => setTracking(saved) : undefined };
 };
 const menu = (shown: Entry) => {
  const { tracker } = parts(shown);
  return [
   tracker && { label: t('Tracker'), onSelect: tracker },
   { label: t('Edit'), onSelect: () => editRecord(shown) },
   { label: t('Delete'), deletes: true, onSelect: () => requestDelete(shown) },
  ];
 };
 const row = (shown: Entry) => {
  const { saved, name, progress, pay, payBlocked, receive, receiveBlocked } = parts(shown);
  return <LoanRow key={shown.id} record={saved} name={name} balance={money(value(shown), shown.currency)} today={today} progress={progress}
   onOpen={() => setOpened(shown.id)} onPay={pay} payBlocked={payBlocked} onReceive={receive} receiveBlocked={receiveBlocked} menu={menu(shown)}/>;
 };
 // A card of one record opens its details straight away; a card of several lists them first.
 const openCard = (card: LoanCard<Entry>) => card.rows.length === 1 ? setOpened(card.rows[0].id) : setOpenedCard({ ...card, rows: card.rows.map(entry => entry.id) });
 const cardDetails = () => {
  // The card's records while they are still listed: a delete takes one off, a filter that hides them all closes it.
  const rows = openedCard && layout === 'grid' ? visible.filter(entry => openedCard.rows.includes(entry.id)) : [];
  if (!openedCard || !rows.length) return null;
  return <LoanGroupDialog card={{ ...openedCard, rows }} parts={parts} onOpenRecord={shown => { setOpenedCard(null); setOpened(shown.id); }} onReceive={shown => { setOpenedCard(null); parts(shown).receive?.(); }} onRename={readOnly ? undefined : async to => { await renamePerson(openedCard.kind, openedCard.name, to); setOpenedCard({ ...openedCard, name: to }); }} onClose={() => setOpenedCard(null)}/>;
 };
 // The record whose details are open, while it is still listed (a delete or a filter closes them).
 const shownDetails = opened ? visible.find(entry => entry.id === opened) : undefined;
 const details = () => {
  if (!shownDetails) return null;
  const { saved, name, progress, pay, payBlocked, receive, receiveBlocked, tracker } = parts(shownDetails);
  const close = () => setOpened(null), then = (action: () => void) => () => { close(); action(); };
  return <LoanDetailsDialog record={saved} name={name} progress={progress} events={events} loading={historyLoading} accounts={planning.data.records}
   onPay={pay && then(pay)} payBlocked={payBlocked} onReceive={receive && then(receive)} receiveBlocked={receiveBlocked} onTracker={tracker && then(tracker)} openPayment={event => { const open = openHistoryPayment(event); return open && then(open); }}
   onEdit={then(() => editRecord(shownDetails))} onDelete={then(() => requestDelete(shownDetails))} onClose={close}/>;
 };
 // A group's heading spans the columns up to Balance, where its total sits.
 const heading = (key: string, label: string, rows: readonly Entry[], level: 'group' | 'borrower', signed = false) => <tr key={key} className="table-group-row loan-group" data-level={level}>
  <th scope="colgroup" colSpan={loanColumns.length - 1}><span>{label}<Count value={rows.length}/></span></th>
  {/* One row's balance is beside it already. */}
  <th className="num">{(rows.length > 1 || level === 'borrower') && <RollingText text={showSum(total(rows, signed))}/>}</th><th/>
 </tr>;
 // Loans to the same borrower group sit under one heading with what they owe together.
 const items = (sequence: LendingItem<Entry>[]) => sequence.map(item => 'row' in item ? row(item.row) : <Fragment key={'borrower:' + item.borrower}>{heading('borrower:' + item.borrower, item.borrower, item.rows, 'borrower')}{item.rows.map(row)}</Fragment>);
 // One group per kind, so a mortgage, a loan and a debt are each found under their own heading.
 const kinds = () => lendingKinds(open, entry => entry).map(group => <Fragment key={group.kind}>{heading('kind:' + group.kind, t(group.label), group.rows, 'group')}{items(lendingSequence(group.rows, entry => entry))}</Fragment>);
 // One section per month, its total what is lent less what is owed, as Net lending position counts them. Sorted by name, months would break the order.
 const months = () => filters.order === 'name' ? items(lendingSequence(open, entry => entry)) : lendingMonths(open, entry => entry).map(section => <Fragment key={'month:' + section.month}>
  {heading('month:' + section.month, formatMonthYear(section.month, locale), section.rows, 'group', true)}{items(section.items)}
 </Fragment>);
 const paidGroup = () => paid.length > 0 && <Fragment key="paid">
  <tr className="table-group-row loan-group loan-paid-group" data-level="group"><th scope="colgroup" colSpan={loanColumns.length}>
   {paidPinned ? <span>{t('Paid off')}<Count value={paid.length}/></span> : <button type="button" className="loan-group-toggle" aria-expanded={paidOpen} onClick={() => setPaidOpen(!paidOpen)}><ChevronDown size={16} aria-hidden="true"/>{t('Paid off')}<Count value={paid.length}/></button>}
  </th><th/></tr>
  {(paidPinned || paidOpen) && items(lendingSequence(paid, entry => entry))}
 </Fragment>;
 return <section id="workspace-records" className="panel loans-list">
  <PanelTitle title={t('Loans and debts')} count={<Count value={totalRecords} loading={tableLoading}/>} hint={<p>{t("Paid off compares today's balance with the first balance recorded, plus anything borrowed since.")}</p>}>
   {/* Cards gather by kind and name; grouping by month is the table's. */}
   {layout === 'list' && <Segmented label={t('Group by')} options={[{ value: 'kind', label: t('Type') }, { value: 'month', label: t('Month') }] as const} value={grouping} onChange={setGrouping}/>}
   <div className="asset-layout-switch" role="group" aria-label={t('Loans layout')}><Button variant="ghost" size="icon" aria-label={t('Card view')} aria-pressed={layout === 'grid'} onClick={() => setLayout('grid')}><LayoutGrid size={17}/></Button><Button variant="ghost" size="icon" aria-label={t('Compact view')} aria-pressed={layout === 'list'} onClick={() => setLayout('list')}><List size={18}/></Button></div>
  </PanelTitle>
  <RecordFilters value={filters} onChange={setFilters} categories={[]} kinds={loanKindGroups.map(group => group.kind)}/>
  {planning.error && <InlineError message={t(planning.error)} onRetry={refreshRecords}/>}
  {tableLoading ? <LoadingPlaceholder label={t('Loading records…')}/> : visible.length && layout === 'grid' ? <LoanCards open={open} paid={paid} showPaid={paidPinned || paidOpen} onTogglePaid={paidPinned ? undefined : () => setPaidOpen(!paidOpen)} parts={parts} menu={menu} onOpen={openCard}/> : visible.length ? <div className="table-scroll"><table className="loans-table">
   <thead><tr>{loanColumns.map(column => <th key={column} scope="col" className={column === 'Monthly payment' || column === 'Balance' ? 'num' : undefined}>{t(column)}</th>)}<th scope="col"><span className="sr-only">{t('Actions')}</span></th></tr></thead>
   <tbody>{grouping === 'kind' ? kinds() : months()}{paidGroup()}</tbody>
  </table></div> : planning.error ? null : <EmptyState icon={<Wallet/>} title={t(filtersActive ? 'No matching records' : 'A fresh start')} description={t(filtersActive ? 'Try another search or clear the filters.' : 'Add a record in {currency} to start building your overview.', { currency })}>
   {filtersActive && <Button variant="outline" onClick={() => setFilters(emptyRecordFilters)}>{t('Clear filters')}</Button>}<Button variant="outline" onClick={addRecord}><Plus/>{t('Add your first record')}</Button>
  </EmptyState>}
  {details()}{cardDetails()}
 </section>;
}
