"use client";
import Link from 'next/link';
import { useState } from 'react';
import { ResourceState } from '@/components/presentation-foundation/resource-state';
import { Skeleton } from '@/components/ui/skeleton';
import { PanelTitle } from '@/components/presentation-foundation/panel-title';
import { useLanguage } from '@/components/language-provider';
import { Pagination } from '@/components/presentation-foundation/pagination';
import { CategoryIcon } from '@/components/presentation-foundation/category-icon';
import { accountActivityPage } from '@/lib/account-activity-page';
import { activityRows, type ActivityRow } from '@/lib/account-activity-rows';
import { formatDate, formatMoney, formatNumber, formatSignedMoney } from '@/lib/format';
import type { Entry } from '@/lib/finance';
import { holdingQuantity } from '@/lib/asset-movements';
import type { PlanningData } from '@/lib/planning';
import { shownName } from '@/lib/record-names';
import { depositToday } from '@/lib/deposit-interest';
import { shiftDay } from '@/lib/calendar-days';
import { openProps } from '@/lib/row-open';

type Labels = { t: ReturnType<typeof useLanguage>['t']; locale: string };

/** The columns of Recent activity: what happened with its category, the account it went through, and by how much. */
function ActivityHead({ t }: Pick<Labels, 't'>) {
 return <thead><tr><th scope="col">{t('Activity')}</th><th scope="col">{t('Account')}</th><th scope="col" className="amount">{t('Amount')}</th></tr></thead>;
}

/** A row's amount as it was entered, signed for its account (money out with a minus, money in green with a plus), or a
 * holding's units; the account's balance right after under it, where the records keep it. */
function RowAmount({ row, t, locale }: Labels & { row: ActivityRow }) {
 const shown = row.amount === null ? '—' : row.units ? holdingQuantity(t, row.units, Math.abs(row.amount), locale) : formatSignedMoney(row.amount, row.currency, locale);
 return <td className={row.amount !== null && row.amount > 0 && !row.units ? 'amount positive' : 'amount'}>
  <strong>{shown}</strong>
  {row.balance && <small>{t('Balance after')} {formatMoney(row.balance.amount, row.balance.currency, locale)}</small>}
 </td>;
}

/** One line: the category's icon, what it was, and its category (with any note) beneath, as a transaction reads. */
function Row({ row, labels, onOpen }: { row: ActivityRow; labels: Labels; onOpen?: (record: Entry) => void }) {
 const { t } = labels, record = row.record;
 const name = record ? shownName(record, t, row.category.named ? row.category.label : undefined) : row.name || t(row.nameKey ?? row.category.label);
 const category = row.category.named ? row.category.label : t(row.category.label);
 // A transaction opens its details: what was entered, its account, category and notes.
 const open = record && onOpen ? { className: 'clickable-row', ...openProps(() => onOpen(record), t('View details for {name}', { name })) } : {};
 return <tr {...open}>
  <td><span className="activity-merchant"><CategoryIcon kind={row.category.icon} size="sm"/><span><strong>{name}</strong><small>{[category, row.notes].filter(Boolean).join(' · ')}</small></span></span></td>
  <td className="activity-account">{row.account || '—'}</td>
  <RowAmount row={row} {...labels}/>
 </tr>;
}

/** The page's rows under one header, newest first, a heading row for each day. */
function ActivityTable({ rows, onOpen }: { rows: ActivityRow[]; onOpen?: (record: Entry) => void }) {
 const { t, locale } = useLanguage();
 if (!rows.length) return null;
 const today = depositToday(), yesterday = shiftDay(today, -1);
 const days = rows.reduce<Array<{ date: string; rows: ActivityRow[] }>>((list, row) => {
  const last = list.at(-1);
  if (last?.date === row.date) last.rows.push(row); else list.push({ date: row.date, rows: [row] });
  return list;
 }, []);
 return <div className="table-scroll"><table className="account-activity-table"><ActivityHead t={t}/>
  {days.map(day => { const label = day.date === today ? t('Today') : day.date === yesterday ? t('Yesterday') : formatDate(day.date, locale);
   return <tbody key={day.date} aria-label={label}><tr className="activity-day"><th scope="rowgroup" colSpan={3}>{label}</th></tr>
    {day.rows.map(row => <Row key={row.id} row={row} labels={{ t, locale }} onOpen={onOpen}/>)}</tbody>; })}
 </table></div>;
}

/** The loading Recent activity: the same header, a day heading and rows shaped like the loaded ones. */
export function ActivityTableSkeleton({ label }: { label: string }) {
 const { t } = useLanguage();
 return <div role="status" aria-busy="true" className="table-scroll"><span className="sr-only">{label}</span><table aria-hidden="true" className="account-activity-table"><ActivityHead t={t}/>
  {[3,3].map((count,day)=><tbody key={day}><tr className="activity-day"><th colSpan={3}><Skeleton className="h-4 w-32"/></th></tr>
   {Array.from({length:count},(_,row)=><tr key={row}><td><span className="activity-merchant"><Skeleton className="size-7 shrink-0 rounded-lg"/><span><Skeleton className="h-4 w-36 max-w-full"/><Skeleton className="mt-1 h-3 w-24"/></span></span></td><td className="activity-account"><Skeleton className="h-4 w-24 max-w-full"/></td><td className="amount"><Skeleton className="ms-auto h-4 w-20"/></td></tr>)}</tbody>)}
 </table></div>;
}

/** Every record booked to an account, the loaded ones first: the Accounts read leaves income and spending out. */
export function withBookedRecords(records: Entry[], booked: Entry[]): Entry[] {
 const loaded = new Set(records.map(record => record.id));
 return [...records, ...booked.filter(record => !loaded.has(record.id))];
}

/** The Recent activity view of Accounts, a page at a time; switching workspace starts again at page one. `data` carries
 * the income and spending booked to the accounts, which a signed-in workspace reads after the page (`booked`). */
export function AccountActivity({ data, owner, booked, currency, onOpen }: { data: PlanningData; owner: string|null; /** How the read of what is booked to the accounts stands. */ booked: { loading: boolean; error: string|null; retry: () => void }; /** For rows whose account is gone. */ currency: string; /** Opens a transaction's details. */ onOpen?: (record: Entry) => void }) {
 const { t, locale } = useLanguage();
 const [activityPage,setActivityPage]=useState({owner,page:1});
 const activity=accountActivityPage(data,activityPage.owner===owner?activityPage.page:1);
 return <section className="panel account-activity"><PanelTitle title={t('Recent activity')} hint={t('Account totals use current quotes where available and saved prices otherwise. Holdings are counted once in your assets.')}><Link className="panel-link" href="/assets">{t('View all assets')}</Link></PanelTitle>
  {booked.loading?<ActivityTableSkeleton label={t('Loading records…')}/>:<ResourceState loading={false} error={booked.error} onRetry={booked.retry}>
  <ActivityTable rows={activityRows(activity,data,currency)} onOpen={onOpen}/>{!activity.total&&<p className="muted">{t('No account operations yet.')}</p>}
  <Pagination label={t('Account activity')} summary={t('Page {page} of {pages} · {count} records',{page:formatNumber(activity.page,locale,0),pages:formatNumber(activity.pages,locale,0),count:formatNumber(activity.total,locale,0)})} page={activity.page} pageCount={activity.pages} hasNext={activity.page<activity.pages} onPage={page=>setActivityPage({owner,page})}/>
  </ResourceState>}
 </section>;
}
