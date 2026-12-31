"use client";
import { InfoHint } from '@/components/presentation-foundation/info-hint';
import { Plus } from 'lucide-react';
import {ScheduleFields} from '@/components/presentation-foundation/schedule-fields';
import { ErrorPopup } from '@/components/presentation-foundation/error-popup';
import { FormFooter } from '@/components/presentation-foundation/form-footer';
import { RowMenu } from '@/components/presentation-foundation/row-menu';
import { PanelTitle } from '@/components/presentation-foundation/panel-title';
import { ResourceState } from '@/components/presentation-foundation/resource-state';
import {frequencyLabels} from '@/lib/finance';
import { useState } from 'react';
import { useLanguage } from '@/components/language-provider';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { Dialog,DialogContent,DialogTitle,DialogDescription } from '@/components/ui/dialog';
import { AmountFromField } from '@/components/presentation-foundation/amount-from-field';
import { scheduleIn, scheduleToSave } from '@/lib/schedule-amounts';
import { CurrencySelect } from '@/components/presentation-foundation/currency-select';
import { DatePicker } from '@/components/presentation-foundation/date-picker';
import { MonthDayField } from '@/components/presentation-foundation/month-day-field';
import { FormattedNumberInput } from '@/components/presentation-foundation/formatted-number-input';
import { useDiscardChanges } from '@/components/discard-changes';
import { useDisplayMoney } from '@/components/display-money';
import { depositToday } from '@/lib/deposit-interest';
import { income,type Entry } from '@/lib/finance';
import { newEarningSource, type EarningSource } from '@/lib/earning-sources';
import type { EarningSourcesController } from '@/hooks/use-earning-sources';
export function IncomeSourcesPanel({controller,currencies,records,onRecord,adding}:{/** Opens with the editor on a new source, as Overview's Add income source asks. */adding?:boolean;controller:EarningSourcesController;currencies:string[];records:Entry[];onRecord:(source:EarningSource,bonus?:boolean)=>void}){
 const {t}=useLanguage();const {entered}=useDisplayMoney();const [draft,setDraft]=useState<EarningSource|null>(()=>adding?newEarningSource(currencies[0],'variable',depositToday()):null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 async function archive(source:EarningSource){setBusy(true);setError('');try{await controller.save({...source,archived:!source.archived});}catch(error){setError((error as Error).message);}finally{setBusy(false);}}
 return <section id="income-sources" className="panel tools-panel"><PanelTitle title={t('Income sources')} hint={t('Fixed sources have a schedule. Variable sources record only what you actually receive.')}><Button variant="outline" onClick={()=>setDraft(newEarningSource(currencies[0],'variable',depositToday()))}><Plus size={16} aria-hidden="true"/>{t('Add income source')}</Button></PanelTitle>
 <ResourceState loading={controller.loading} error={controller.error}><ul className="tool-list">{controller.sources.map(source=><li key={source.id}><div><strong>{source.name}</strong><p className="muted">{t(source.archived?'Archived':source.mode==='fixed'?'Fixed income':'Variable income')} · {t(source.kind)}{source.mode==='fixed'&&<> · {entered(source.amount??0,source.currency)} · {t(frequencyLabels[source.frequency??'Monthly'])}</>}{source.mode==='variable'&&source.approx_monthly!=null&&<> · {t('Estimated: {amount} · {frequency}',{amount:entered(source.approx_monthly,source.currency),frequency:t(frequencyLabels.Monthly)})}</>}</p></div><div className="row-actions">{!source.archived&&<><Button size="sm" variant="outline" disabled={busy} onClick={()=>onRecord(source)}>{t('Record income')}</Button><Button size="sm" variant="ghost" disabled={busy} onClick={()=>onRecord(source,true)}>{t('Record bonus')}</Button></>}<RowMenu label={t('Actions for {name}',{name:source.name})} items={[{label:t('Edit'),disabled:busy,onSelect:()=>setDraft(source)},{label:t(source.archived?'Restore':'Archive'),disabled:busy,onSelect:()=>void archive(source)}]}/></div></li>)}</ul></ResourceState>
 {!controller.loading&&!controller.error&&!controller.sources.length&&<p className="muted">{t('Add sources such as EPAM or Freelance interviews, then record each payment against them.')}</p>}<ErrorPopup message={error}/>
 {draft&&<IncomeSourceEditor key={draft.id} initial={draft} currencies={currencies} records={records} save={controller.save} close={()=>setDraft(null)}/>}
 </section>;
}
/** A saved fixed source as the editor opens it: with the amount its schedule has in the month shown, and what saving sends. */
function sourceAmounts(source:EarningSource,records:Entry[]){
 const stored=source.mode==='fixed'?records.find(row=>row.id===source.schedule_id):undefined;
 if(!stored)return {initial:source,stored,toSave:(draft:EarningSource)=>draft};
 const month=source.shown_month??depositToday().slice(0,7),{amount,currency}=scheduleIn(stored,month);
 const toSave=(draft:EarningSource):EarningSource=>{
  if(draft.mode!=='fixed')return draft;
  const saved=scheduleToSave({...stored,amount:draft.amount??0,currency:draft.currency,shown_month:month,amount_from:draft.amount_from},stored);
  return {...draft,amount:saved.amount,currency:saved.currency,amount_from:saved.amount_from,shown_month:undefined};
 };
 return {initial:{...source,amount,currency,shown_month:month},stored,toSave};
}
export function IncomeSourceEditor({initial:source,currencies,records,save,close}:{initial:EarningSource;currencies:string[];records:Entry[];save:(source:EarningSource)=>Promise<void>;close:()=>void}){
 const {t}=useLanguage();const [{initial,stored,toSave}]=useState(()=>sourceAmounts(source,records));const [draft,setDraft]=useState(initial),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const guard=useDiscardChanges(JSON.stringify(initial)!==JSON.stringify(draft),close,busy);
 // A saved schedule keeps its start date; a monthly one picks another day of its start month (migration 171).
 const saved=initial.mode==='fixed'&&!!initial.schedule_id&&draft.mode==='fixed';
 const needsLink=['Rent income','Business income'].includes(draft.kind);
 const linked=records.filter(row=>row.kind===(draft.kind==='Rent income'?'Property':'Business'));
 return <><Dialog open onOpenChange={open=>{if(!open)guard.close();}}><DialogContent className="record-dialog"><DialogTitle>{t('Income source')}<InfoHint>{t('A source organizes payments. Creating it does not add money to your account.')}</InfoHint></DialogTitle><DialogDescription className="sr-only">{t('A source organizes payments. Creating it does not add money to your account.')}</DialogDescription><form className="record-form" onSubmit={async event=>{event.preventDefault();setBusy(true);setError('');try{await save(toSave(draft));close();}catch(error){setError((error as Error).message);}finally{setBusy(false);}}}>
 <label>{t('Source name')}<Input value={draft.name} required maxLength={120} disabled={busy} onChange={event=>setDraft({...draft,name:event.target.value})}/></label>
 <div className="form-grid"><label>{t('Category')}<NativeSelect value={draft.kind} disabled={busy} onChange={event=>setDraft({...draft,kind:event.target.value as EarningSource['kind'],linked_record_id:null})}>{income.map(kind=><option key={kind} value={kind}>{t(kind)}</option>)}</NativeSelect></label><CurrencySelect value={draft.currency} currencies={currencies} savedCurrency={initial.currency} disabled={busy} onChange={currency=>setDraft({...draft,currency})}/></div>
 <label>{t('Income pattern')}<NativeSelect value={draft.mode} disabled={busy} onChange={event=>setDraft({...draft,mode:event.target.value as EarningSource['mode'],...(event.target.value==='variable'?{amount:null,frequency:null,recurrence_days:null,start_date:null,end_date:null}:{amount:0,frequency:'Monthly',start_date:depositToday(),end_date:null,approx_monthly:null})})}><option value="fixed">{t('Fixed income')}</option><option value="variable">{t('Variable income')}</option></NativeSelect></label>
 {needsLink&&<label>{t(draft.kind==='Rent income'?'Linked rental':'Linked business')}<NativeSelect value={draft.linked_record_id??''} disabled={busy||!linked.length} onChange={event=>setDraft({...draft,linked_record_id:event.target.value||null})}><option value="">{t(draft.kind==='Rent income'?'Choose a rental':'Choose a business')}</option>{linked.map(row=><option key={row.id} value={row.id}>{row.name}</option>)}</NativeSelect>{!linked.length&&<small className="muted">{t(draft.kind==='Rent income'?'Add a property in Assets & investments first.':'Add a business in Assets & investments first.')}</small>}</label>}
 {draft.mode==='fixed'?<><label>{t('Expected amount')}<FormattedNumberInput value={draft.amount??0} max={1e15} onValueChange={amount=>setDraft({...draft,amount})}/></label><AmountFromField draft={{...draft,amount:draft.amount??0}} stored={stored} disabled={busy} onChange={amount_from=>setDraft({...draft,amount_from})}/><div className="form-grid"><ScheduleFields frequency={draft.frequency??'Monthly'} days={draft.recurrence_days} disabled={busy} onChange={(frequency,recurrence_days)=>setDraft({...draft,frequency:frequency as NonNullable<EarningSource['frequency']>,recurrence_days})}/><label>{t('Start date')}<DatePicker value={draft.start_date??''} disabled={saved} onChange={start_date=>setDraft({...draft,start_date})}/></label>{saved&&draft.frequency==='Monthly'&&<MonthDayField date={draft.start_date??''} disabled={busy} onChange={start_date=>setDraft({...draft,start_date})}/>}</div><label>{t('End date (optional)')}<DatePicker value={draft.end_date??''} min={draft.start_date??undefined} required={false} onChange={date=>setDraft({...draft,end_date:date||null})}/></label></>:<><label>{t('Approximate monthly income (optional)')}<FormattedNumberInput required={false} value={draft.approx_monthly??0} max={1e15} onValueChange={value=>setDraft({...draft,approx_monthly:value>0?value:null})}/></label><p className="muted">{t('A rough guess for your own reference. Forecasts count it as estimated income.')} {t('No expected amount or due date. Record any number of payments, including none in a month.')}</p></>}
 <ErrorPopup message={error}/><FormFooter busy={busy} onCancel={guard.close}><Button disabled={busy||!draft.name.trim()||(draft.mode==='fixed'&&!draft.amount)||(needsLink&&!draft.linked_record_id)}>{t(busy?'Saving…':'Save income source')}</Button></FormFooter>
 </form></DialogContent></Dialog>{guard.confirmation}</>;
}
