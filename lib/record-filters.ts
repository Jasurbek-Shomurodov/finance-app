import { matchesRecordDate, newestRecordFirst, oldestRecordFirst } from './record-dates';
import { liabilities, type Entry } from './finance';
export type RecordFiltersValue = {query:string;category:string;from:string;to:string;order:'newest'|'oldest'|'name'};
export const emptyRecordFilters:RecordFiltersValue = {query:'',category:'all',from:'',to:'',order:'newest'};
export function activeFilterCount(filters:RecordFiltersValue) {
 return Number(!!filters.query.trim())+Number(filters.category!=='all')+Number(!!filters.from)+Number(!!filters.to)+Number(filters.order!=='newest');
}
/** What narrows the list beyond the search: the type and the start dates (the order narrows nothing). */
export const narrowingFilterCount=(filters:RecordFiltersValue)=>Number(filters.category!=='all')+Number(!!filters.from)+Number(!!filters.to);
export function changeFilterStart(filters:RecordFiltersValue,from:string):RecordFiltersValue {
 return {...filters,from,to:from&&filters.to&&from>filters.to?'':filters.to};
}
// Money lent is dated by the day it was lent, and a loan, debt or mortgage by the day it started; their due date comes after.
export const recordDay=(record:Entry)=>record.kind==='Money lent'?record.lent_date||record.date:liabilities.includes(record.kind)?record.opened_on||record.date:record.date;
export function filterRecords(records:Entry[],filters:RecordFiltersValue,locale:string) {
 return records.filter(record=>(!filters.query.trim()||`${record.name} ${record.notes}`.toLocaleLowerCase(locale).includes(filters.query.trim().toLocaleLowerCase(locale)))&&(filters.category==='all'||record.kind===filters.category||record.custom_category_id===filters.category)&&matchesRecordDate(recordDay(record),filters.from,filters.to)).sort((a,b)=>filters.order==='name'?a.name.localeCompare(b.name,locale):(filters.order==='oldest'?oldestRecordFirst:newestRecordFirst)({...a,date:recordDay(a)},{...b,date:recordDay(b)}));
}
// Local filter changes must never change the server request identity.
export function recordsRequestKey(user:string|null,section:string,currency:string,page:number) {
 return `${user}:${section}:${currency}:${page}`;
}
