"use client";
import { useSyncExternalStore } from 'react';
import { Skeleton } from '@/components/ui/skeleton';
import { Bar, times } from './skeleton-kit';

/** Phones get the stacked rows the loaded list measures its way to (useColumnsFit), so the rows keep their height. */
const phone = '(max-width: 640px)';
function usePhoneRows() {
 return useSyncExternalStore(change => { const query = window.matchMedia(phone); query.addEventListener('change', change); return () => query.removeEventListener('change', change); }, () => window.matchMedia(phone).matches, () => false);
}

/** A schedule on its day: tick, icon and name, its status, the amount, then Record payment and the row menu. */
export function RecurringRowSkeleton({ row }: { row: number }) {
 return <li className="recurring-row"><span className="transaction-merchant"><Skeleton className="done-tick"/><Skeleton className="size-[38px] shrink-0 rounded-[10px]"/><span><Bar width={110 + (row % 3) * 30}/><Skeleton className="mt-1.5 h-3 w-28"/></span></span><Skeleton className="status-badge h-6 w-20 rounded-full p-0"/><span className="transaction-amount"><Skeleton className="ms-auto h-5 w-16"/></span><div className="row-actions"><Skeleton className="h-9 w-32 rounded-lg"/><Skeleton className="size-9 rounded-lg"/></div></li>;
}

/** The schedules grouped by day, in the list's columns or, on a phone, stacked. */
export function RecurringListSkeleton() {
 const stacked = usePhoneRows();
 return <ul data-layout={stacked ? 'stacked' : 'columns'}>{[3, 4].flatMap((rows, day) => [<li className="transaction-day-heading" key={'d' + day}><Skeleton className="h-5 w-40"/><Skeleton className="h-5 w-16"/></li>, ...times(rows).map(row => <RecurringRowSkeleton key={day + '-' + row} row={row}/>)])}</ul>;
}
