"use client";
import { useMemo, useState } from 'react';
import { CategoryIcon } from '@/components/presentation-foundation/category-icon';
import { EmptyState } from '@/components/presentation-foundation/empty-state';
import { Segmented } from '@/components/presentation-foundation/segmented';
import { HistoryChart } from '@/components/presentation-foundation/history-chart';
import { StatTile, StatTiles } from '@/components/presentation-foundation/stat-tile';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { useLanguage } from '@/components/language-provider';
import { frequencyLabels } from '@/lib/finance';
import { useDisplayMoney } from '@/components/display-money';
import { formatDate, formatMoney, formatNumber, formatPercent } from '@/lib/format';
import type { PlanningData } from '@/lib/planning';
import type { RecurringItem } from '@/lib/recurring';
import { nextOccurrence, scheduleTrack, settlingTransactions } from '@/lib/recurring-history';
import { categoryName, customCategory } from '@/lib/transaction-categories';
import { useDueLabel } from './recurring-rows';
import { BarChart3, Pencil } from 'lucide-react';
import { Button } from '@/components/ui/button';

type Props = { item: RecurringItem; data: PlanningData; today: string; onClose: () => void; /** Opens the transaction a payment was recorded as, for its details and Edit. */ onOpenPayment?: (transaction: { id: string; date: string }) => void; /** Opens the schedule's own form (name, amount, category, day), closing the details. */ onEdit?: (record: RecurringItem['record'], date?: string) => void };

type PaymentRows = { items: RecurringItem[]; money: (value: number, currency: string) => string; today: string; done: string; income: boolean; transactions: ReadonlyMap<string, string>; onOpen?: (transaction: { id: string; date: string }) => void };

/** Each occurrence in the period, newest first: the day it was paid (its due date beside it when they differ) or its due date, whether it was settled, and what came against what was scheduled.
 * A payment reads as it was entered, in its own currency; with `onOpen`, a paid row opens the transaction it was recorded as. */
function PaymentList({ items, money, today, done, income, transactions, onOpen }: PaymentRows) {
 const { t, locale } = useLanguage();
 const dueLabel = useDueLabel();
 const label = (entry: RecurringItem) => entry.status === 'paid' ? done : entry.status === 'skipped' ? t('Skipped') : dueLabel(today, entry.date);
 if (!items.length) return null;
 const body = (entry: RecurringItem) => <>
  <span>{formatDate(entry.paidOn ?? entry.date, locale)}<span className={entry.status === 'overdue' ? 'status-badge is-overdue' : 'status-badge'}>{label(entry)}</span>{entry.paidOn && entry.paidOn !== entry.date && <small>{t('Due: {date}', { date: formatDate(entry.date, locale) })}</small>}</span>
  <strong className={entry.status === 'paid' && income ? 'positive' : undefined}>{entry.status === 'paid' && (entry.entered || entry.recorded !== null) ? entry.entered ? formatMoney(entry.entered.amount, entry.entered.currency, locale) : money(entry.recorded ?? entry.amount, entry.record.currency) : '—'}<small>{t('of {amount}', { amount: money(entry.amount, entry.record.currency) })}</small></strong>
 </>;
 return <section className="recurring-details-history" aria-label={t('Payments')}>
  <h3>{t('Payments')}</h3>
  <ul>{items.slice(0, 12).map(entry => {
   const id = entry.status === 'paid' && !entry.installment ? transactions.get(entry.key) : undefined;
   return <li key={entry.key} data-status={entry.status}>{id && onOpen
    ? <button type="button" onClick={() => onOpen({ id, date: entry.paidOn ?? entry.date })} aria-label={t('View details for {name}', { name: entry.record.name + ', ' + formatDate(entry.paidOn ?? entry.date, locale) })}>{body(entry)}</button>
    : body(entry)}</li>;
  })}</ul>
 </section>;
}

/** A scheduled income or bill at a glance: what came in or went out month by month against what was scheduled, the totals, and each past payment. */
export function RecurringDetails({ item, data, today, onClose, onOpenPayment, onEdit }: Props) {
 const { t, locale } = useLanguage();
 const dueLabel = useDueLabel();
 const [months, setMonths] = useState(12);
 const { record, direction } = item;
 const next = useMemo(() => nextOccurrence(item, data, today), [item, data, today]);
 const transactions = useMemo(() => settlingTransactions(data.occurrences), [data.occurrences]);
 // The schedule and each payment read as they were entered; the totals and the chart add payments up, so they are in the
 // top-bar display currency (AGENTS.md), shown as — when no rate converts the schedule's currency.
 const money = (value: number, unit = record.currency) => formatMoney(value, unit, locale);
 const display = useDisplayMoney();
 const total = (value: number) => display.show(value, record.currency);
 const rate = display.convert(1, record.currency), chartCurrency = rate === null ? record.currency : display.currency ?? record.currency;
 // A month from before the schedule changed currency adds up in the one it has here.
 const track = scheduleTrack(item, data, today, months, (amount, from) => { const value = display.convert(amount, from); return value === null || !rate || !display.currency ? null : value / rate; });
 const points = rate === null ? track.points : track.points.map(point => ({ ...point, scheduled: point.scheduled * rate, recorded: point.recorded * rate }));
 const income = direction === 'income';
 const done = t(income ? 'Received' : 'Paid'), fill = income ? 'var(--positive)' : 'var(--foreground)';
 return <Dialog open onOpenChange={open => { if (!open) onClose(); }}><DialogContent className="recurring-details" size="lg">
  <header className="recurring-details-head"><CategoryIcon kind={customCategory(record, data.categories) ?? record.kind}/><div><DialogTitle>{record.name}</DialogTitle><DialogDescription>{[t(frequencyLabels[item.installment ? 'Monthly' : record.frequency]), categoryName(record, data.categories, t), money(item.amount)].join(' · ')}</DialogDescription></div>{onEdit && <Button type="button" variant="outline" size="sm" aria-label={t('Edit {name}', { name: record.name })} onClick={() => { onClose(); onEdit(record, item.date); }}><Pencil aria-hidden="true"/>{t('Edit')}</Button>}</header>
  <StatTiles columns={3} label={t('Summary')}>
   <StatTile label={t(income ? 'Received in this period' : 'Paid in this period')} value={total(track.recorded)} tone={income && track.recorded > 0 ? 'positive' : undefined}>{track.percent !== null && <p>{t('{percent} of {amount}', { percent: formatPercent(track.percent, locale, 0), amount: total(track.scheduled) })}</p>}</StatTile>
   <StatTile label={t('Average a month')} value={total(track.average)}/>
   <StatTile label={t('Next payment')} rolling={false} value={next ? formatDate(next.date, locale) : '—'}>{next && <p className={next.status === 'overdue' ? 'negative' : undefined}>{dueLabel(today, next.date)}</p>}</StatTile>
  </StatTiles>
  <section className="recurring-details-chart" aria-label={t('History')}>
   <div className="recurring-details-bar"><h3>{t('History')}</h3><Segmented label={t('History period')} options={[6, 12, 24].map(value => ({ value, label: t('{count} months', { count: formatNumber(value, locale, 0) }) }))} value={months} onChange={setMonths}/></div>
   {track.scheduled <= 0 ? <EmptyState icon={<BarChart3 aria-hidden="true"/>} description={t('Nothing recorded in this period.')}/> : <HistoryChart points={points} currency={chartCurrency} fill={fill} done={done}/>}
  </section>
  <PaymentList items={track.history} money={money} today={today} done={done} income={income} transactions={transactions} onOpen={onOpenPayment}/>
  {(track.missing > 0 || rate === null) && <p role="status" className="muted">{t('Exchange rate unavailable.')}</p>}
 </DialogContent></Dialog>;
}
