"use client";
import { CalendarDays } from 'lucide-react';
import { NativeSelect } from '@/components/ui/native-select';
import { useLanguage } from '@/components/language-provider';
import { formatDate } from '@/lib/format';
import { movedDue, savedDueDates } from '@/lib/earning-sources';
import type { Entry } from '@/lib/finance';
import type { Occurrence } from '@/lib/planning';

function ScheduledPaymentSummary({date,label}:{date:string;label:string}){
 const {t,locale}=useLanguage();
 return <div className="scheduled-payment-summary">
  <span className="scheduled-payment-icon" aria-hidden="true"><CalendarDays size={21}/></span>
  <div className="scheduled-payment-details"><div className="scheduled-payment-heading"><span>{label}</span><span className="scheduled-payment-auto">{t('Automatic')}</span></div>
   <strong>{formatDate(date,locale)}</strong>
   <p>{t('From your income plan. Enter the date received below.')}</p>
  </div>
 </div>;
}

/** The scheduled date a new receipt pays. It starts on the open one `openScheduleDue` picks; when another open date
 * (a late or an early payment) or a `recorded` one (a further part of it) is on offer, the person chooses. */
export function DueDateField({label,date,choices,recorded,disabled,onChoose}:{label:string;date:string;choices:string[];recorded:string[];disabled:boolean;onChoose:(date:string)=>void}){
 const {t,locale}=useLanguage();
 if(choices.length<2)return <ScheduledPaymentSummary label={label} date={date}/>;
 return <label>{label}<NativeSelect value={date} disabled={disabled} leadingIcon={<CalendarDays size={16}/>} onChange={event=>onChoose(event.target.value)}>
  {choices.map(day=><option key={day} value={day}>{recorded.includes(day)?`${formatDate(day,locale)} · ${t('Paid')}`:formatDate(day,locale)}</option>)}
 </NativeSelect></label>;
}

/** The scheduled date a saved payment counts for: it may move to another date of its `schedule` (a salary that came
 * early belongs to next month), to an open one or, as a further part of it, to a recorded one near it. */
export function SavedDueDateField({schedule,editing,occurrences,disabled,onChange}:{schedule:Entry;editing:Entry;occurrences:readonly Occurrence[];disabled:boolean;onChange:(patch:Partial<Entry>)=>void}){
 const {t}=useLanguage();
 const {choices,recorded}=savedDueDates(schedule,editing,occurrences);
 return <DueDateField label={t('Scheduled payment date')} date={editing.occurrence_due_on!} choices={choices} recorded={recorded} disabled={disabled} onChoose={due=>onChange(movedDue(editing,due))}/>;
}
