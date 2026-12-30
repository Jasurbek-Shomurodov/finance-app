"use client";
import {FormFooter} from '@/components/presentation-foundation/form-footer';
import { useDatedExchangeRate } from '@/hooks/use-dated-exchange-rate';
import { ErrorPopup } from '@/components/presentation-foundation/error-popup';
import { AmountCurrencyFields } from '@/components/presentation-foundation/amount-currency-fields';
import { ExchangeRatePreview } from '@/components/presentation-foundation/exchange-rate-preview';
import { useDiscardChanges } from '@/components/discard-changes';
import { useState } from 'react';
import { ArrowLeftRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { NativeSelect } from '@/components/ui/native-select';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { DatePicker } from '@/components/presentation-foundation/date-picker';
import { FormattedNumberInput } from '@/components/presentation-foundation/formatted-number-input';
import { useLanguage } from '@/components/language-provider';
import { formatAccountOption, formatMoney } from '@/lib/format';
import { depositToday } from '@/lib/deposit-interest';
import { isHolding, maxReceived, movementSources, holdingQuantity, movementTargets, transferAmounts, type AssetMovement, type MovementKind, type TransferSide } from '@/lib/asset-movements';
import type { Entry } from '@/lib/finance';
import type { HoldingAccount } from '@/lib/holding-accounts';
import { Textarea } from '@/components/ui/textarea';

export type MovementDraft = { kind:MovementKind; source_id?:string; target_id?:string };
export function AssetMovementDialog({initial,records,accounts=[],save,onClose}:{initial:MovementDraft;records:Entry[];accounts?:HoldingAccount[];save:(movement:AssetMovement)=>Promise<void>;onClose:()=>void}){
 const {t,locale}=useLanguage();
 const [draft,setDraft]=useState(()=>({exchange_rate:undefined as number|undefined,id:crypto.randomUUID(),kind:initial.kind,source_id:initial.source_id??'',target_id:initial.target_id??'',sent:0,received:0,source_value:0,target_value:0,fee:0,date:depositToday(),notes:''}));
 // Between two currencies the amount is typed in either one: the source's is what leaves, the destination's what arrives. The other follows from the day's rate.
 const [entered,setEntered]=useState<TransferSide>('sent');
 const [busy,setBusy]=useState(false),[submitted,setSubmitted]=useState(false),[error,setError]=useState('');
 const source=records.find(record=>record.id===draft.source_id);
 const target=draft.kind==='interest'?source:records.find(record=>record.id===draft.target_id);
 const trade=draft.kind==='buy'||draft.kind==='sell', interest=draft.kind==='interest';
 const sameCurrency=!!source&&!!target&&source.currency===target.currency;
 const fx=useDatedExchangeRate(draft.kind==='transfer'?source?.currency:undefined,target?.currency,draft.date);
 const crossTransfer=draft.kind==='transfer'&&!!source&&!!target&&!sameCurrency;
 const rate=submitted?draft.exchange_rate??fx.rate:fx.rate;
 const available=source?(isHolding(source)?source.quantity:source.amount):0;
 const {sent,received}=draft.kind==='transfer'?transferAmounts({entered,sent:draft.sent,received:draft.received,fee:draft.fee,rate:sameCurrency?1:rate,available}):draft;
 let sourceValue=source&&!isHolding(source)?sent:draft.source_value;
 let targetValue=target&&!isHolding(target)?received:draft.target_value;
 if(trade&&sameCurrency){
  const common=source&&!isHolding(source)?sent:target&&!isHolding(target)?received:draft.source_value;
  sourceValue=common;targetValue=common;
 }
 if(interest){sourceValue=0;targetValue=received;}
 const valid=!!source&&!!target&&(interest||(source.id!==target.id&&sent>0&&sent<=available&&sourceValue>0))&&received>0&&targetValue>0&&!!draft.date&&draft.date<=depositToday()&&(draft.kind!=='transfer'||draft.fee<sent);
 // Say why Save is unavailable, in words beside it, rather than leaving it switched off unexplained.
 const feeTooHigh=draft.kind==='transfer'&&draft.fee>0&&sent>0&&draft.fee>=sent;
 const blocked=valid||submitted?undefined:movementBlocker({draft:{...draft,sent},source,target,available,amounts:interest?[received,targetValue]:[sourceValue,received,targetValue],rateIssue:crossTransfer&&!rate?(fx.error?'Check the dated exchange rate.':'Loading exchange rate for the selected date…'):undefined});
 const title={transfer:'Transfer money',buy:'Buy holding',sell:'Sell / convert holding',interest:'Record capitalized interest'}[draft.kind];
 const accountName=(record:Entry)=>{const parent=accounts.find(account=>account.id===record.holding_account_id);return `${parent?parent.name+' · ':''}${isHolding(record)?`${record.name} · ${record.currency}`:formatAccountOption(record,locale)}`;};
 const units=(record:Entry,amount:number)=>isHolding(record)?holdingQuantity(t,record,amount,locale):formatMoney(amount,record.currency,locale);
 // The most that can arrive, in whole units that the balance surely covers.
 const most=maxReceived(available,draft.fee,rate);
 const onlyAvailable=source&&t('Only {amount} available',{amount:units(source,available)});
 const blockedReason=!blocked?undefined:source?t(blocked,{amount:entered==='received'&&target&&most!==undefined?units(target,Math.floor(most)):units(source,available)}):t(blocked);
 const change=(name:keyof typeof draft,value:string|number)=>setDraft({...draft,[name]:value});
 // The fee and the notes fold away; they open by themselves when there is a fee or a note, or the fee is the problem.
 const [detailsOpen]=useState(()=>draft.fee>0||!!draft.notes);
 // Swapping sends the money the other way; amounts start again, since they were in the old source's currency.
 const canSwap=!!source&&!!target&&movementSources('transfer',records).some(record=>record.id===target.id);
 const swap=()=>{setEntered('sent');setDraft({...draft,source_id:draft.target_id,target_id:draft.source_id,sent:0,received:0,source_value:0,target_value:0,fee:0});};
 const typed=draft[entered];
 // Another currency keeps the number typed, as in Add income and Add expense. So between currencies a number above the
 // balance is not cut back while it is typed (it may be meant in the other currency): Save says what is available.
 const chooseCurrency=(currency:string)=>{const side:TransferSide=currency===source?.currency?'sent':'received';setEntered(side);change(side,typed);};
 const [initialDraft]=useState(()=>JSON.stringify(draft));
 const guard=useDiscardChanges(JSON.stringify(draft)!==initialDraft,onClose,busy);
 return <><Dialog open onOpenChange={open=>{if(!open&&!busy)guard.close();}}><DialogContent className="record-dialog" showCloseButton={!busy} onOpenAutoFocus={focusAmount}>
  <DialogTitle>{t(title)}</DialogTitle><DialogDescription className="sr-only">{t(interest?'Record interest your bank has added to this deposit. It will earn interest from this date.':'Both sides are saved together. Enter the actual amounts from your transaction.')}</DialogDescription>
  <form className="record-form" onSubmit={async event=>{
   event.preventDefault();if((!valid&&!submitted)||busy)return;setBusy(true);setSubmitted(true);setError('');
   try{const payload={...draft,...(crossTransfer?{exchange_rate:rate!}:{})};setDraft(payload);await save({...payload,target_id:target!.id,sent:interest?0:sent,received,source_value:sourceValue,target_value:targetValue,fee:interest?0:draft.fee,...(crossTransfer&&entered==='received'?{entered}:{})});onClose();}
   catch(reason){setError((reason as Error).message);if((reason as Error & {confirmedFailure?:boolean}).confirmedFailure){setSubmitted(false);if(crossTransfer)fx.retry();}}
   finally{setBusy(false);}
  }}>
   <fieldset className="tracker-fields" disabled={busy||submitted}>
    <div className={draft.kind==='transfer'?'transfer-accounts':'contents'}><label>{t(interest?'Deposit':'From')}<NativeSelect required value={draft.source_id} onChange={event=>{setEntered('sent');setDraft({...draft,source_id:event.target.value,target_id:draft.target_id===event.target.value?'':draft.target_id,sent:0,received:0,source_value:0,target_value:0});}}><option value="">{t('Select account')}</option>{movementSources(draft.kind,records).map(record=><option key={record.id} value={record.id}>{accountName(record)}</option>)}</NativeSelect></label>
    {draft.kind==='transfer'&&<Button type="button" variant="outline" size="icon" className="transfer-swap" aria-label={t('Swap accounts')} title={t('Swap accounts')} disabled={!canSwap} onClick={swap}><ArrowLeftRight aria-hidden="true"/></Button>}
    {!interest&&<label>{t('To')}<NativeSelect required value={draft.target_id} onChange={event=>{setEntered('sent');setDraft({...draft,target_id:event.target.value,sent:entered==='sent'?draft.sent:0,received:0,source_value:0,target_value:0});}}><option value="">{t('Select account')}</option>{movementTargets(draft.kind,source,records).map(record=><option key={record.id} value={record.id}>{accountName(record)}</option>)}</NativeSelect></label>}</div>
    {source&&!interest&&<p className="muted">{t(isHolding(source)?'Available':'Balance')}: {units(source,available)}{draft.kind==='transfer'&&sent!==available&&<Button type="button" variant="link" size="sm" onClick={()=>{setEntered('sent');change('sent',available);}}>{t('Use all')}</Button>}</p>}
    {source&&trade&&<label>{t(isHolding(source)?'Quantity sent':'Total amount debited')} {isHolding(source)?source.name:source.currency}<FormattedNumberInput value={draft.sent} max={available} maxMessage={onlyAvailable} onValueChange={amount=>change('sent',amount)}/></label>}
    {target&&draft.kind!=='transfer'&&<label>{t(interest?'Interest credited':isHolding(target)?'Quantity received':'Net amount received')} {isHolding(target)?target.name:target.currency}<FormattedNumberInput value={draft.received} onValueChange={amount=>change('received',amount)}/></label>}
    {trade&&source&&target&&<>
     {isHolding(source)&&(!sameCurrency||isHolding(target))&&<label>{t(draft.kind==='buy'?'Total purchase cost (including fees)':'Net sale proceeds (after fees)')} {source.currency}<FormattedNumberInput value={draft.source_value} onValueChange={amount=>change('source_value',amount)}/></label>}
     {isHolding(target)&&!sameCurrency&&<label>{t('Total purchase cost (including fees)')} {target.currency}<FormattedNumberInput value={draft.target_value} onValueChange={amount=>change('target_value',amount)}/></label>}
     {(source.kind==='Crypto'||target.kind==='Crypto')&&<p className="muted">{t('USDT and USDC are crypto holdings. Enter the actual quantity and fiat value; no exchange rate is assumed.')}</p>}
    </>}
    {source&&draft.kind==='transfer'&&<AmountCurrencyFields prominent amount={typed} currency={entered==='received'&&target?target.currency:source.currency} currencies={crossTransfer?[source.currency,target.currency]:[source.currency]} currencyLocked={!crossTransfer} max={crossTransfer?undefined:available} maxMessage={onlyAvailable} onAmountChange={amount=>change(entered,amount)} onCurrencyChange={chooseCurrency}/>}
    {source&&target&&draft.kind==='transfer'&&(sameCurrency||!!rate)&&<p>{entered==='received'?`${t('Total amount debited')}: ${formatMoney(sent,source.currency,locale)}`:`${t('Net amount received')}: ${formatMoney(received,target.currency,locale)}`}</p>}
    {crossTransfer&&<ExchangeRatePreview fx={fx}/>}
    <label>{t('Date')}<DatePicker value={draft.date} max={depositToday()} onChange={date=>change('date',date)}/></label>
    <details className="record-optional-details" open={detailsOpen}><summary>{t('Optional details')}</summary><div className="record-optional-fields">
     {!interest&&<label>{t('Fee included in these amounts')} {draft.kind==='buy'?target?.currency:source?.currency}<FormattedNumberInput value={draft.fee} required={false} onValueChange={amount=>change('fee',amount)}/><small className="muted">{t('This records the fee as an expense without deducting it again.')}</small>{feeTooHigh&&<small role="alert" className="negative">{t('The transfer fee must be less than the amount sent.')}</small>}</label>}
     <label>{t('Notes (optional)')}<Textarea rows={2} maxLength={2000} value={draft.notes} onChange={event=>change('notes',event.target.value)}/></label>
    </div></details>
   </fieldset>
   {source&&target&&valid&&<div className="ownership-summary">{!interest&&<p>{source.name}: {units(source,available-sent)}</p>}<p>{target.name}: {units(target,(isHolding(target)?target.quantity:target.amount)+received)}</p><small>{t('Balances after this transaction')}</small></div>}
   {!interest&&(!movementSources(draft.kind,records).length||!movementTargets(draft.kind,source,records).length)&&<p className="muted">{t('Add the source and destination first. For a new holding or proceeds balance, start at zero.')}</p>}
   <ErrorPopup message={error}/>
   <FormFooter busy={busy} blocked={blockedReason} onCancel={guard.close}><Button disabled={busy||(!valid&&!submitted)}>{t(busy?'Saving…':submitted?'Retry':'Save')}</Button></FormFooter>
  </form>
 </DialogContent></Dialog>{guard.confirmation}</>;
}

/** Opening the dialog starts in the amount when the accounts are already chosen (a transfer from an account's row);
 * otherwise focus goes to the first field as usual. */
function focusAmount(event:Event){
 const amount=(event.currentTarget as HTMLElement).querySelector<HTMLElement>('.tracker-fields input[inputmode="decimal"]:not([disabled])');
 if(!amount)return;
 event.preventDefault();amount.focus();
}

type MovementState = { draft:{kind:MovementKind;sent:number;fee:number}; source?:Entry; target?:Entry; available:number; amounts:number[]; rateIssue?:string };
/** The first reason Save is unavailable, as an English key ({amount} is what the source holds): accounts first, then the amounts. */
function movementBlocker({draft,source,target,available,amounts,rateIssue}:MovementState){
 const interest=draft.kind==='interest';
 if(!source)return interest?'Choose a deposit for capitalized interest.':'Choose both accounts.';
 if(!target)return 'Choose both accounts.';
 if(!interest&&source.id===target.id)return 'Choose a different destination.';
 if(!interest&&draft.sent>available)return 'Only {amount} available';
 if(draft.kind==='transfer'&&draft.sent>0&&draft.fee>=draft.sent)return 'The transfer fee must be less than the amount sent.';
 if(rateIssue)return rateIssue;
 if((!interest&&draft.sent<=0)||amounts.some(amount=>amount<=0))return 'Enter an amount greater than zero.';
 return undefined;
}
