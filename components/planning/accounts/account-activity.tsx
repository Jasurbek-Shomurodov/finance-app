"use client";
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { useState } from 'react';
import { ResourceState } from '@/components/presentation-foundation/resource-state';
import { Skeleton } from '@/components/ui/skeleton';
import { PanelTitle } from '@/components/presentation-foundation/panel-title';
import { useLanguage } from '@/components/language-provider';
import { Pagination } from '@/components/presentation-foundation/pagination';
import { accountActivityPage, enteredCashMove } from '@/lib/account-activity-page';
import { formatDate, formatMoney, formatNumber, formatSignedMoney } from '@/lib/format';
import type { Entry } from '@/lib/finance';
import { signedAmount } from '@/lib/transaction-list';
import { decimalSum } from '@/lib/decimal-amounts';
import { holdingQuantity, isHolding } from '@/lib/asset-movements';
import type { PlanningData } from '@/lib/planning';
import { movementLabels, operationLabels } from '@/lib/account-story';
import { openProps } from '@/lib/row-open';

type Activity = ReturnType<typeof accountActivityPage>;
type Labels = { t: ReturnType<typeof useLanguage>['t']; locale: string };
/** What every row needs: the page's records, its cash accounts, the currency for rows whose account is gone, and the labels. */
type RowContext = Labels & { data: PlanningData; cash: Entry[]; fallback: string; onOpen?: (record: Entry) => void };

/** The one column grid every section of Recent activity shares, so each figure sits under its heading. */
function ActivityHead({ t }: Pick<Labels, 't'>) {
 return <thead><tr><th scope="col">{t('Date')}</th><th scope="col">{t('Account')}</th><th scope="col">{t('Activity')}</th><th scope="col" className="amount">{t('Amount')}</th><th scope="col" className="amount">{t('Balance after')}</th></tr></thead>;
}

/** Balance operations: transfers, reconciliations, repayments and mortgage payments, with the balance after each. */
function operationRows(activity: Activity, { data, cash, fallback, t, locale }: RowContext) {
 return activity.activity.map(item=>{const account=cash.find(a=>a.id===item.account_id);return <tr key={item.id}><td>{formatDate(item.occurred_on,locale)}</td><td>{account?.name??'—'}</td><td>{t(operationLabels[item.action]??item.action)}{item.target_id&&<small className="block">{data.records.find(record=>record.id===item.target_id)?.name}</small>}{item.notes&&<small className="block">{item.notes}</small>}</td><td className="amount">{formatMoney(item.action==='mortgage'?decimalSum([item.amount,item.fee]):item.amount,account?.currency??fallback,locale)}</td><td className="amount">{formatMoney(item.after_balance,account?.currency??fallback,locale)}</td></tr>;});
}

/** Money and holdings moved between accounts: from one account to the other, what arrived, and what left when it differs. */
function movementRows(activity: Activity, { data, fallback, t, locale }: RowContext) {
 const amount=(record:Entry|undefined,n:number)=>record&&isHolding(record)?holdingQuantity(t,record,n,locale):formatMoney(n,record?.currency??fallback,locale);
 return activity.movements.map(item=>{const source=item.kind==='interest'?undefined:data.records.find(record=>record.id===item.source_id),target=data.records.find(record=>record.id===item.target_id);const sent=source&&amount(source,item.sent),received=amount(target,item.received);
  return <tr key={item.id}><td>{formatDate(item.occurred_on,locale)}</td><td>{source&&<>{source.name}<ArrowRight className="activity-arrow" size={14} aria-label={t('To')}/></>}{target?.name}</td><td>{t(movementLabels[item.kind])}{item.notes&&<small className="block">{item.notes}</small>}</td><td className="amount">{received}{sent&&sent!==received&&<small className="block">{sent}</small>}</td><td className="amount muted">—</td></tr>;});
}

/** Income and expenses booked to the cash accounts, spending as money out, and cash moved for investments, newest first. */
function cashFlowRows(activity: Activity, { data, cash, fallback, t, locale, onOpen }: RowContext) {
 // A transaction opens its details: what was entered, its account, category and notes.
 const open = (record: Entry) => onOpen ? { className: 'clickable-row', ...openProps(() => onOpen(record), t('View details for {name}', { name: record.name.trim() || t(record.kind) })) } : {};
 if(!activity.cashFlow.length)return null;
 return <><tr className="activity-group"><th scope="colgroup" colSpan={5}>{t('Income & expenses')}</th></tr>
  {activity.cashFlow.map(item=>{
   if(item.kind==='records'){const record=item.row;return <tr key={record.id} {...open(record)}><td>{formatDate(record.date,locale)}</td><td>{cash.find(account=>account.id===record.account_id)?.name}</td><td>{record.name}</td><td className={signedAmount(record)>0?'amount positive':'amount'}>{formatSignedMoney(signedAmount(record),record.currency,locale)}</td><td className="amount muted">—</td></tr>;}
   const moved=item.row,account=cash.find(a=>a.id===moved.account_id),entered=enteredCashMove(moved,account?.currency??fallback);
   return <tr key={moved.id}><td>{formatDate(moved.investment_history.occurred_on,locale)}</td><td>{account?.name}</td><td>{data.records.find(record=>record.id===moved.investment_history.record_id)?.name}</td><td className="amount">{formatMoney(entered.amount,entered.currency,locale)}</td><td className="amount muted">—</td></tr>;})}</>;
}

/** Every section of a page in one table under one header row. */
function ActivityTable({ activity, data, fallback, onOpen }: { activity: Activity; data: PlanningData; fallback: string; onOpen?: (record: Entry) => void }) {
 const { t, locale } = useLanguage();
 const cash = [...data.records,...(data.closed??[])].filter(record=>record.kind==='Cash');
 if(!activity.activity.length&&!activity.movements.length&&!activity.cashFlow.length)return null;
 const context={data,cash,fallback,t,locale,onOpen};
 return <div className="table-scroll"><table className="account-activity-table"><ActivityHead t={t}/><tbody>
  {operationRows(activity,context)}{movementRows(activity,context)}{cashFlowRows(activity,context)}
 </tbody></table></div>;
}

/** The loading Recent activity: the same header and columns, with placeholder rows. */
function ActivityTableSkeleton({ label }: { label: string }) {
 const { t } = useLanguage();
 return <div role="status" aria-busy="true" className="table-scroll"><span className="sr-only">{label}</span><table aria-hidden="true" className="account-activity-table"><ActivityHead t={t}/><tbody>
  {[0,1,2,3,4,5].map(row=><tr key={row}><td><Skeleton className="h-4 w-28"/></td><td><Skeleton className="h-4 w-32 max-w-full"/></td><td><Skeleton className="h-4 w-24 max-w-full"/></td><td><Skeleton className="ms-auto h-4 w-16"/></td><td><Skeleton className="ms-auto h-4 w-16"/></td></tr>)}
 </tbody></table></div>;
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
  <ActivityTable activity={activity} data={data} fallback={currency} onOpen={onOpen}/>{!activity.total&&<p className="muted">{t('No account operations yet.')}</p>}
  <Pagination label={t('Account activity')} summary={t('Page {page} of {pages} · {count} records',{page:formatNumber(activity.page,locale,0),pages:formatNumber(activity.pages,locale,0),count:formatNumber(activity.total,locale,0)})} page={activity.page} pageCount={activity.pages} hasNext={activity.page<activity.pages} onPage={page=>setActivityPage({owner,page})}/>
  </ResourceState>}
 </section>;
}
