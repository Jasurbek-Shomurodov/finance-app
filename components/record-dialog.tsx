"use client";
import { RecordDialogHeading } from './record-dialog/heading';
import { RecordForm, type FormContext } from './record-dialog/record-form';
import { LoanRecordForm } from './record-dialog/loan-form';
import { LoanFlow } from './record-dialog/loan-flow';
import { ExpenseRecordForm } from './record-dialog/expense-form';
import { RecordEditHistory } from '@/components/record-edit-history';
import type { PaymentSaves } from '@/components/payments/use-payment-form';
import { IncomeRecordForm } from '@/components/income-record-form';
import { useDiscardChanges } from '@/components/discard-changes';
import { useState } from 'react';
import type { Dispatch, SetStateAction, FormEvent, ReactNode } from 'react';
import { X } from 'lucide-react';
import { Dialog, DialogContent, DialogClose } from '@/components/ui/dialog';
import { useLanguage } from '@/components/language-provider';
import { formatDate as sharedFormatDate } from '@/lib/format';
import { assetRecordKinds, lendingRecordKinds, liabilities, income, expenses, type Entry } from '@/lib/finance';
import { type HouseholdState } from '@/lib/household';
import type { PlanningData } from '@/lib/planning';
import { savedRecord } from '@/lib/record-table';
export type RecordDialogProps={navigate?:(path:string)=>void;/** Follows a link out of the dialog: closes it, or asks first when there are unsaved changes. */onLeave?:(event:{preventDefault:()=>void},path:string)=>void;/** Set by the dialog: fills in a suggestion (the last used cash account) as part of the draft as opened, so Cancel does not ask about it. */onSuggest?:(patch:Partial<Entry>)=>void;/** Where the expense form's Debt / mortgage tab saves a payment; without it the tab is not offered. */payments?:PaymentSaves;onPaymentDone?:()=>void;onPaymentDraftState?:(dirty:boolean,busy:boolean)=>void;requestPaymentSwitch?:(action:()=>void)=>void;earningSources?:import('@/hooks/use-earning-sources').EarningSourcesController;currencies:string[];accountMode?:boolean;/** The open household: a transaction moved to another account follows that account's owner. */household?:HouseholdState|null;editing:Entry|null;setEditing:Dispatch<SetStateAction<Entry|null>>;busy:boolean;rows:Entry[];save:(e:FormEvent)=>void;editingCashFlow:boolean;recordKinds:readonly string[];demo:boolean;summary:Entry[];field:(key:keyof Entry,value:string|number)=>void;availableBusinesses:Array<{id:string;name:string}>;money:(n:number,c?:string)=>string;fetchingPrice:boolean;fetchPrice:(next?:Entry)=>void;priceMessage:string;error:string;planning:{loading:boolean;error:string;data:PlanningData};/** Set by the dialog: the stored version of the record being edited, undefined for a new one. */original?:Entry};
type Props=RecordDialogProps;
// A transaction moved to another account takes that account's business and, in a household, its owner.
/** The record dialog: the expense form, the income form, or the record form for everything else, with the record's edit history. */
/** A new loan, debt or money lent is added step by step, like an asset; a saved one is edited in the dialog. */
const addedStepByStep=(editing:Entry|null,saved:boolean)=>!!editing&&!saved&&lendingRecordKinds.includes(editing.kind);

/** Loans and money lent have a form of their own; every other record that is not income or an expense shares one. */
function KindForm({form,history}:{form:FormContext;history:ReactNode}){return lendingRecordKinds.includes(form.editing.kind)?<LoanRecordForm key={form.editing.id} form={form} history={history}/>:<><RecordForm form={form}/>{history}</>;}

const historyOf=(editing:Entry|null,shown:boolean)=>shown&&editing?<RecordEditHistory key={'history:'+editing.id} record={editing}/>:null;
const isCashFlow=(editing:Entry|null)=>!!editing&&(expenses.includes(editing.kind)||income.includes(editing.kind));

export function RecordDialog(props:Props){
 const {accountMode=false,editing,setEditing,busy,rows,demo,planning}=props;
 const {t,locale}=useLanguage();const formatDate=(date:string)=>sharedFormatDate(date,locale);
 const [opened]=useState(()=>editing);
 const original=savedRecord(editing?.id,rows,planning.data.records,opened);
 const existing=!!original;
 // A saved record carries a revision, also one saved after the planning list loaded; a new draft has none.
 const saved=existing||!!editing?.revision;
 const [paymentState,setPaymentState]=useState({dirty:false,busy:false});
 const [initial,setInitial]=useState(()=>JSON.stringify(editing));
 const suggest=(patch:Partial<Entry>)=>{setInitial(previous=>JSON.stringify({...JSON.parse(previous),...patch}));setEditing(current=>current&&{...current,...patch});};
 const dirty=!!editing&&(JSON.stringify(editing)!==initial||paymentState.dirty);
 const guard=useDiscardChanges(dirty,()=>setEditing(null),busy||paymentState.busy);
 const assetRecord=!!editing&&assetRecordKinds.includes(editing.kind);
 const liability=!!editing&&liabilities.includes(editing.kind);
 const leave=(event:{preventDefault:()=>void},path:string)=>{if(!dirty){setEditing(null);return;}event.preventDefault();guard.request(()=>{setEditing(null);props.navigate?.(path);});};
 const formContext=(record:Entry)=>({...props,original,editing:record,accountMode,existing,assetRecord,liability,formatDate,onCancel:guard.close});
 // A record's change history: under an expense or income form, and above the Save of every other one, a loan's inside its form.
 const history=historyOf(editing,existing&&!demo);
 const cashFlow=isCashFlow(editing);
 return <><Dialog open={!!editing} onOpenChange={open => { if (!open && !busy)
        guard.close(); }}>{addedStepByStep(editing,saved)?<LoanFlow form={formContext(editing as Entry)}/>:<DialogContent className={editing&&expenses.includes(editing.kind)?"record-dialog expense-dialog":"record-dialog"} showCloseButton={false} onOpenAutoFocus={event=>{const dialog=event.currentTarget as HTMLElement;const field=dialog.querySelector<HTMLElement>(':is(.expense-form,.income-form) .amount-value-field input:not([disabled])')??dialog.querySelector<HTMLElement>('form :is(input:not([type=hidden]),select,textarea):not([disabled])');if(field){event.preventDefault();field.focus();}}}><DialogClose className="absolute top-4 right-4" aria-label={t('Close')} disabled={busy}><X size={18}/></DialogClose><RecordDialogHeading props={props} saved={saved} existing={existing} assetRecord={assetRecord} liability={liability} original={original}/>{editing && (expenses.includes(editing.kind)?<ExpenseRecordForm key={editing.id} {...props} original={original} onLeave={leave} onSuggest={suggest} busy={busy||paymentState.busy} onPaymentDone={()=>setEditing(null)} onPaymentDraftState={(dirty,paymentBusy)=>setPaymentState(previous=>previous.dirty===dirty&&previous.busy===paymentBusy?previous:{dirty,busy:paymentBusy})} requestPaymentSwitch={action=>{if(paymentState.dirty)guard.request(action);else action();}} setEditing={update=>update===null?guard.close():setEditing(update)}/>:income.includes(editing.kind)?<IncomeRecordForm key={editing.id} {...props} original={original} onLeave={leave} onSuggest={suggest} setEditing={update=>update===null?guard.close():setEditing(update)}/>:<KindForm form={formContext(editing)} history={history}/>)}{cashFlow&&history}</DialogContent>}</Dialog>{guard.confirmation}</>;
}
