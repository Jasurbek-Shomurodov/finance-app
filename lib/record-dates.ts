// ISO calendar dates sort lexically; missing dates stay last in either direction.
export function compareRecordDates(a:string|null|undefined,b:string|null|undefined,order:'newest'|'oldest'='newest') {
 if(!a)return b?1:0;
 if(!b)return -1;
 return order==='oldest'?a.localeCompare(b):b.localeCompare(a);
}

/** Transactions newest first: the later day first, and within a day the one added later first (`created_at`, set
 * once by the database and untouched by edits), then by id so rows never trade places between reads. */
export function newestRecordFirst(a:{date:string;created_at?:string|null;id:string},b:{date:string;created_at?:string|null;id:string}) {
 return compareRecordDates(a.date,b.date)||(b.created_at??'').localeCompare(a.created_at??'')||b.id.localeCompare(a.id);
}

export function matchesRecordDate(date:string|null|undefined,from:string,to:string) {
 if(!from&&!to)return true;
 return !!date&&(!from||date>=from)&&(!to||date<=to);
}
