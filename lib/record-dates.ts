// ISO calendar dates sort lexically; missing dates stay last in either direction.
export function compareRecordDates(a:string|null|undefined,b:string|null|undefined,order:'newest'|'oldest'='newest') {
 if(!a)return b?1:0;
 if(!b)return -1;
 return order==='oldest'?a.localeCompare(b):b.localeCompare(a);
}

/** What orders a transaction or any other dated row in a list: its day, when it was added (`created_at`, set once by
 * the database and untouched by edits) and its id. */
export type Dated = { date: string | null | undefined; created_at?: string | null; id: string };

/** Newest first, the one order every list of transactions and account activity uses: the later day first, within a
 * day the one added later first, then by id so rows never trade places between reads. Rows with no day go last. */
export function newestRecordFirst(a:Dated,b:Dated) {
 return compareRecordDates(a.date,b.date)||(b.created_at??'').localeCompare(a.created_at??'')||b.id.localeCompare(a.id);
}

/** Oldest first, the exact reverse of `newestRecordFirst` for lists read forwards in time (a day's first-added first). */
export function oldestRecordFirst(a:Dated,b:Dated) {
 return compareRecordDates(a.date,b.date,'oldest')||(a.created_at??'').localeCompare(b.created_at??'')||a.id.localeCompare(b.id);
}

/** `newestRecordFirst` for rows that keep their day or creation time under other names (`occurred_on`, a joined row). */
export const newestFirstBy = <T,>(dated:(item:T)=>Dated) => (a:T,b:T) => newestRecordFirst(dated(a),dated(b));

/** The newest row of a list, by `newestRecordFirst`, without reordering it. */
export function newestOf<T extends Dated>(items:readonly T[]):T|undefined {
 return items.reduce<T|undefined>((best,item)=>!best||newestRecordFirst(item,best)<0?item:best,undefined);
}

export function matchesRecordDate(date:string|null|undefined,from:string,to:string) {
 if(!from&&!to)return true;
 return !!date&&(!from||date>=from)&&(!to||date<=to);
}
