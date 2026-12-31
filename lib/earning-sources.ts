import { z } from 'zod';
import { fiatCurrency, isoDate as date } from './api-validation';
import { scheduleDates, type Entry, type Schedule } from './finance';
import { daysBetween, shiftDay, shiftMonth } from './calendar-days';
import { salaryDueDate } from './income-sources';
export const earningSourceSchema=z.object({
 id:z.string().uuid(),name:z.string().trim().min(1).max(120),kind:z.enum(['Salary','Rent income','Business income','Other income']),
 currency:fiatCurrency,mode:z.enum(['fixed','variable']),archived:z.boolean().default(false),
 amount:z.number().finite().nonnegative().max(1e15).nullable(),recurrence_days:z.number().int().min(1).max(366).nullable().optional(),frequency:z.enum(['Weekly','Fortnightly','Monthly','Yearly','Custom']).nullable(),start_date:date.nullable(),end_date:date.nullable(),
 linked_record_id:z.string().uuid().nullable().default(null),
 approx_monthly:z.number().finite().positive().max(1e15).nullable().optional(),
 /** A saved source's new amount: the first day of the month it counts from (migration 187). */
 amount_from:date.refine(day=>day.endsWith('-01')).optional(),
}).superRefine((source,ctx)=>{
 if((source.frequency==='Custom')!==(source.recurrence_days!=null))ctx.addIssue({code:'custom',message:'Check the schedule interval.'});
 if(source.mode==='fixed'&&(!source.amount||!source.frequency||!source.start_date||(source.end_date&&source.end_date<source.start_date)))ctx.addIssue({code:'custom',message:'Set an amount and schedule for fixed income.'});
 if(source.mode==='variable'&&[source.amount,source.frequency,source.start_date,source.end_date].some(value=>value!==null))ctx.addIssue({code:'custom',message:'Variable income has no fixed amount or schedule.'});
 if(source.mode==='fixed'&&source.approx_monthly!=null)ctx.addIssue({code:'custom',message:'Only variable income has an approximate amount.'});
 if(['Business income','Rent income'].includes(source.kind)&&!source.linked_record_id)ctx.addIssue({code:'custom',message:'Choose a matching income source.'});
 if(!['Business income','Rent income'].includes(source.kind)&&source.linked_record_id)ctx.addIssue({code:'custom',message:'Choose a matching income source.'});
});
type DueOccurrence={record_id:string;due_on:string;status:string};
export type EarningSource=z.infer<typeof earningSourceSchema>&{schedule_id?:string|null;/** In the editor only: the month its amount is shown for. */shown_month?:string};
/** Whether an edit keeps a source's recorded payments valid (migration 171): the type, currency, pattern, cadence and
 * link stay, and the start date stays except that a monthly source may move to another day of its start month. */
export function keepsRecordedPayments(original:EarningSource,source:EarningSource):boolean{
 const same=(['kind','currency','mode','frequency','recurrence_days','linked_record_id'] as const).every(key=>(original[key]??null)===(source[key]??null));
 const start=original.start_date===source.start_date||(original.frequency==='Monthly'&&!!original.start_date&&!!source.start_date&&original.start_date.slice(0,7)===source.start_date.slice(0,7));
 return same&&start;
}
/** A blank source for the editor. A fixed one repeats monthly from `today`; a variable one has no schedule. */
export const newEarningSource=(currency:string,mode:EarningSource['mode'],today:string,id=crypto.randomUUID()):EarningSource=>({id,name:'',kind:'Other income',currency,mode,archived:false,linked_record_id:null,...(mode==='fixed'?{amount:0,frequency:'Monthly',recurrence_days:null,start_date:today,end_date:null,approx_monthly:null}:{amount:null,frequency:null,start_date:null,end_date:null})});
export function sourceSchedule(source:EarningSource):Entry|null{
 if(source.mode!=='fixed'||source.archived)return null;
 return {id:source.schedule_id??source.id,name:source.name,kind:source.kind,currency:source.currency,amount:source.amount!,date:source.start_date!,recurrence_days:source.recurrence_days,frequency:source.frequency!,end_date:source.end_date,quantity:1,cost:0,rate:0,notes:'',business_id:source.kind==='Business income'?source.linked_record_id:null,income_source_id:source.kind==='Rent income'?source.linked_record_id:null};
}
export function selectEarningSource(entry:Entry,source:EarningSource,bonus=false):Partial<Entry>{
 return {earning_source_id:source.id,payment_type:bonus?'bonus':'regular',name:source.name,kind:bonus?'Other income':source.kind,frequency:'Once',recurrence_days:null,end_date:null,business_id:!bonus&&source.kind==='Business income'?source.linked_record_id:null,income_source_id:null,income_due_on:null,earning_due_on:source.mode==='fixed'&&!bonus?salaryDueDate({date:source.start_date!,recurrence_days:source.recurrence_days,frequency:source.frequency!},entry.date):null};
}
/** The due date a new receipt from a fixed source starts on (the user's rule of 30 December 2026): the earliest date still
 * open in the month it was received, due already or not (a schedule counted in days: only one already due, so a week paid a
 * day late across a month's end keeps its own date); with none there, the open date closest to the day it was
 * received; with none open, the date of the period it was received in. `settled` holds the paid or skipped due dates. */
export function openEarningDue(source:EarningSource,receivedOn:string,settled:ReadonlySet<string>):string|null{
 const plan=earningPlan(source);
 return plan&&openScheduleDue(plan,receivedOn,settled);
}
/** A fixed source's schedule, as `scheduleDates` reads it; null for a variable one. */
export const earningPlan=(source:EarningSource):Schedule|null=>source.mode!=='fixed'||!source.start_date||!source.frequency?null:{date:source.start_date,frequency:source.frequency,recurrence_days:source.recurrence_days??null,end_date:source.end_date};
/** `openEarningDue` for any schedule (an income source or a salary plan). */
export function openScheduleDue(plan:Schedule,receivedOn:string,settled:ReadonlySet<string>):string{
 const open=scheduleDueChoices(plan,receivedOn,settled);
 const away=(day:string)=>Math.abs(daysBetween(receivedOn,day));
 const ahead=plan.frequency==='Monthly'||plan.frequency==='Yearly';
 return open.find(day=>day.slice(0,7)===receivedOn.slice(0,7)&&(ahead||day<=receivedOn))??open.reduce<string|undefined>((best,day)=>best&&away(best)<=away(day)?best:day,undefined)??salaryDueDate(plan,receivedOn);
}
/** The recorded dates offered beside the open ones, from the period a receipt arrived in up to the next open date: a salary
 * paid in parts, early or not, adds its next part to one (migration 145). `settled` holds the paid and skipped due dates,
 * `paid` only the paid ones. */
export function recordedDueChoices(plan:Schedule,receivedOn:string,settled:ReadonlySet<string>,paid:ReadonlySet<string>):string[]{
 const next=scheduleDueChoices(plan,receivedOn,settled).find(day=>day>receivedOn)??shiftMonth(receivedOn.slice(0,7),13)+'-01';
 return scheduleDates(plan,salaryDueDate(plan,receivedOn),next).filter(day=>paid.has(day));
}
/** The due dates a receipt on `receivedOn` may be recorded against, oldest first: the open ones from two months before
 * its month through the day it arrived (a late payment), then the next open one after it (a salary paid early, the
 * user's rule of 24 October 2026). The database accepts any scheduled date that is not already recorded. */
export function scheduleDueChoices(plan:Schedule,receivedOn:string,settled:ReadonlySet<string>):string[]{
 const month=receivedOn.slice(0,7);
 const open=(from:string,through:string)=>scheduleDates(plan,from,through).filter(day=>!settled.has(day));
 const next=open(shiftDay(receivedOn,1),shiftMonth(month,13)+'-01')[0];
 return [...open(shiftMonth(month,-2)+'-01',receivedOn),...(next?[next]:[])];
}
/** The scheduled dates a new receipt of `plan` may pay, the recorded ones near it among them, and the one it starts on. */
export function dueDates(plan:Schedule|null,schedule:string|undefined,receivedOn:string|undefined,occurrences:readonly DueOccurrence[]){
 if(!plan||!receivedOn)return {choices:[] as string[],recorded:[] as string[],suggested:null};
 const own=occurrences.filter(occurrence=>occurrence.record_id===schedule);
 const settled=new Set(own.map(occurrence=>occurrence.due_on));
 const recorded=recordedDueChoices(plan,receivedOn,settled,new Set(own.filter(occurrence=>occurrence.status==='paid').map(occurrence=>occurrence.due_on)));
 return {choices:[...scheduleDueChoices(plan,receivedOn,settled),...recorded].sort(),recorded,suggested:openScheduleDue(plan,receivedOn,settled)};
}
/** The schedule a saved payment belongs to while the form still names the source it was saved with: its due date may
 * then move (migration 186). Null for a new or unlinked payment, or when the schedule is not among `records`. */
export function savedSchedule(editing:Entry,original:Entry|undefined,records:readonly Entry[]):Entry|null{
 if(!original?.occurrence_record_id||!editing.occurrence_due_on||editing.frequency!=='Once')return null;
 const same=(['earning_source_id','income_source_id'] as const).every(key=>(editing[key]??null)===(original[key]??null))&&(editing.payment_type??'regular')===(original.payment_type??'regular');
 return same?records.find(record=>record.id===original.occurrence_record_id&&record.frequency!=='Once')??null:null;
}
/** The dates of its `schedule` a saved payment may count for: the ones a new receipt of its day could pay, its own
 * settled date counting as open, and always the date it has now. */
export function savedDueDates(schedule:Entry,payment:Entry,occurrences:readonly (DueOccurrence&{transaction_id?:string|null})[]):{choices:string[];recorded:string[]}{
 const current=payment.occurrence_due_on!,others=occurrences.filter(item=>item.record_id===schedule.id&&item.transaction_id!==payment.id);
 const {choices,recorded}=dueDates(schedule,schedule.id,payment.date,others);
 if(choices.includes(current))return {choices,recorded};
 return {choices:[...choices,current].sort(),recorded:others.some(item=>item.due_on===current&&item.status==='paid')?[...recorded,current]:recorded};
}
/** A saved payment moved to `due`: every column that names its due date says the same one, as the database keeps them. */
export const movedDue=(payment:Entry,due:string):Partial<Entry>=>({occurrence_due_on:due,...(payment.earning_due_on?{earning_due_on:due}:{}),...(payment.income_due_on?{income_due_on:due}:{})});
/** Choosing a saved payment's own source again brings back the date it was saved with, not the one its day falls in. */
export function keepSavedDue(patch:Partial<Entry>,original?:Entry):Partial<Entry>{
 if(!original?.occurrence_due_on)return patch;
 if(patch.earning_due_on&&patch.earning_source_id===original.earning_source_id)return {...patch,...movedDue(original,original.occurrence_due_on)};
 if(patch.income_due_on&&patch.income_source_id===original.income_source_id)return {...patch,...movedDue(original,original.occurrence_due_on)};
 return patch;
}
export function resolveEarningSource(entry:Entry,sources:EarningSource[],original?:Entry):Partial<Entry>{
 const source=sources.find(item=>item.id===entry.earning_source_id);
 if(!source||(source.archived&&original?.earning_source_id!==source.id))throw Error('Choose an active income source.');
 if(entry.frequency!=='Once')throw Error('Source payments must be one-time income.');
 const patch=selectEarningSource(entry,source,entry.payment_type==='bonus');
 if(patch.earning_due_on){
  const due=entry.earning_due_on??patch.earning_due_on;
  if(due<source.start_date!||(source.end_date&&due>source.end_date)||salaryDueDate({date:source.start_date!,recurrence_days:source.recurrence_days,frequency:source.frequency!},due)!==due)throw Error('Choose a scheduled payment date.');
  patch.earning_due_on=due;
 }else if(entry.earning_due_on)throw Error('Variable income and bonuses have no scheduled due date.');
 return patch;
}

export function legacyEarningSources(records:Entry[]):EarningSource[]{
 return records.filter(row=>!row.source_paused&&!row.archived&&row.frequency!=='Once'&&row.amount>0&&(row.kind==='Salary'||row.kind==='Other income'||(row.kind==='Business income'&&row.business_id)||(row.kind==='Rent income'&&row.income_source_id))).map(row=>({id:row.id,schedule_id:row.id,name:row.name,kind:row.kind as EarningSource['kind'],currency:row.currency,mode:'fixed',archived:false,amount:row.amount,recurrence_days:row.recurrence_days,frequency:row.frequency as EarningSource['frequency'],start_date:row.date,end_date:row.end_date??null,linked_record_id:row.kind==='Business income'?row.business_id!:row.kind==='Rent income'?row.income_source_id!:null}));
}

// Demo equivalent of the atomic asset-plan trigger. The schedule is reused on later edits.
export function withAssetIncomePlans(records:Entry[],sources:EarningSource[]=[]):Entry[]{
 const additions:Entry[]=[];
 for(const asset of records){
  if(!['Property','Business'].includes(asset.kind)||!(Number(asset.estimated_monthly_income)>0))continue;
  if(sources.some(source=>source.linked_record_id===asset.id)||records.some(row=>row.frequency!=='Once'&&(asset.kind==='Business'?row.kind==='Business income'&&row.business_id===asset.id:row.kind==='Rent income'&&row.income_source_id===asset.id)))continue;
  additions.push({...asset,id:crypto.randomUUID(),kind:asset.kind==='Business'?'Business income':'Rent income',amount:asset.estimated_monthly_income!,frequency:'Monthly',estimated_monthly_income:0,ownership_percentage:100,unit_label:undefined,quantity:1,cost:0,rate:0,business_id:asset.kind==='Business'?asset.id:null,income_source_id:asset.kind==='Property'?asset.id:null,notes:''});
 }
 return additions.length?[...records,...additions]:records;
}

export function earningSourcePaymentStatus(source:EarningSource,date:string,occurrences:readonly {record_id:string;due_on:string;status:string}[]){
 if(source.mode!=='fixed'||!source.start_date||!source.frequency)return null;
 const due=salaryDueDate({date:source.start_date,recurrence_days:source.recurrence_days,frequency:source.frequency},date);
 if(due<source.start_date||(source.end_date&&due>source.end_date))return null;
 return {due,paid:!!source.schedule_id&&occurrences.some(item=>item.record_id===source.schedule_id&&item.due_on===due&&item.status==='paid')};
}
