"use client";
import { AccountGoalField } from '@/components/account-goal-field';
import { hasOwnGoal } from '@/lib/account-goal';
import { ErrorPopup } from '@/components/presentation-foundation/error-popup';
import { CashInvestmentOption } from '@/components/cash-investment-option';
import { CurrencySelect } from '@/components/presentation-foundation/currency-select';
import { CurrencyValue } from '@/components/presentation-foundation/currency-value';
import { CashAccountField } from '@/components/cash-account-field';
import { Button } from '@/components/ui/button';
import { NativeSelect } from '@/components/ui/native-select';
import { InstrumentPicker } from '@/components/instrument-picker';
import { RecordIcon } from '@/components/presentation-foundation/record-icon';
import { RecordNameInput } from '@/components/record-name-input';
import { DatePicker } from '@/components/presentation-foundation/date-picker';
import { DateFields, RecurrenceFields, openingDated } from './date-fields';
import { FormattedNumberInput } from '@/components/presentation-foundation/formatted-number-input';
import { quoteFractionDigits } from '@/lib/format';
import { useLanguage } from '@/components/language-provider';
import { instrumentFor } from '@/lib/market';
import { holdingAccountLabel } from '@/lib/holding-accounts';
import { lendingRecordKinds, interestKinds, liabilities, income, simpleInterestKinds, unitPricedKinds, valuedKinds, type Entry } from '@/lib/finance';
import { MetalFields } from './metal-fields';
import { OwnershipFields } from './ownership-fields';
import { depositToday as today } from '@/lib/deposit-interest';
import { changeRecordKind } from '@/lib/record-kind';
import { namePlaceholder } from '@/lib/record-names';
import { instrumentKind } from '@/lib/add-asset';
import { changeHoldingCost, holdingCostStart, shownHoldingTotal, type HoldingCost, type HoldingCostField } from '@/lib/holding-cost';
import { useState, type ReactNode } from 'react';
import { HintedLabel } from '@/components/presentation-foundation/hinted-label';
import { isBusinessAccount, withAccount } from '@/lib/business';
import { accountOwnerChange, sharedWorkspace, type HouseholdState } from '@/lib/household';
import { BusinessProfileFields } from '@/components/business-profile-fields';

/** What every section of the record form reads: the dialog's props with the record being edited, and what the dialog
 * worked out about it (saved before, an asset, a debt) and how to leave it. */
export type FormContext=Omit<RecordDialogProps,'editing'>&{editing:Entry;existing:boolean;assetRecord:boolean;liability:boolean;formatDate:(date:string)=>string;onCancel:()=>void};
// A transaction moved to another account takes that account's business and, in a household, its owner.
export const withAccountAndOwner=(entry:Entry,accountId:string|null,records:Entry[],household?:HouseholdState|null):Entry=>({...withAccount(entry,accountId,records),...(household&&sharedWorkspace(household)?accountOwnerChange(entry,accountId,records,household):{})});

/** What the record is called: its name, or for stocks and crypto the instrument; a new cash balance can be an investment. */
export function IdentityFields({form}:{form:FormContext}){
 const {t}=useLanguage();
 const {editing,setEditing,busy,rows,editingCashFlow,demo,summary,field,existing}=form;
 return <>{editing.kind==='Cash'&&!existing&&!form.accountMode&&<CashInvestmentOption record={editing} disabled={busy} onChange={existing?undefined:enabled=>setEditing({...editing,is_investment:enabled})}/>}{editing.kind === 'Crypto'||editing.kind === 'Stock'||editing.kind === 'Equity compensation' ? <InstrumentPicker key={editing.id+editing.kind} kind={editing.kind === 'Crypto' ? 'Crypto' : 'Stock'} value={editing.name} disabled={busy} onChange={name=>{const same=instrumentFor({...editing,name})?.symbol===instrumentFor(editing)?.symbol,next={...editing,name,amount:same?editing.amount:0};setEditing(next);if(!same)form.fetchPrice(next);}}/> : <RecordNameInput label={editing.kind === 'Money lent' ? t("Borrower name") : undefined} entry={editing} original={rows.find(r => r.id === editing.id)} rows={demo ? rows : summary} onChange={name => field('name', name)} placeholder={t(namePlaceholder(editing.kind, editingCashFlow))}/>}</>;
}
/** The kind of record, among `kinds` when given; a kind the person removed is offered only while the record has it. */
export function KindSelect({form,kinds}:{form:FormContext;kinds?:readonly string[]}){
 const {t}=useLanguage();
 const {accountMode,editing,setEditing,recordKinds,planning}=form;
 const removed=planning.data.removedKinds??[];
 return <label>{t(accountMode?(unitPricedKinds.includes(editing.kind)?"Holding type":"Account type"):"Category")}<NativeSelect leadingIcon={<RecordIcon record={editing} />} value={editing.kind} onChange={e => setEditing(changeRecordKind(editing, e.target.value as Entry['kind'], today()))}>{(kinds??recordKinds).filter(k => k === editing.kind || !removed.includes(k)).map(k => <option key={k} value={k}>{t(accountMode&&k==='Deposit'?'Interest-bearing deposit':k)}</option>)}</NativeSelect></label>;
}
/** The kind of record and its currency. `kinds` narrows the categories offered; `lead` takes the category's place. */
export function KindFields({form,kinds,lead}:{form:FormContext;kinds?:readonly string[];lead?:ReactNode}){
 return <><div className="form-grid">{lead??<KindSelect form={form} kinds={kinds}/>}<RecordCurrency form={form}/></div></>;
}
/** The record's currency: chosen for income, assets and loans (a new one drops an account link made in the old one), shown for the rest. */
export function RecordCurrency({form}:{form:FormContext}){
 const {currencies,editing,setEditing,busy,assetRecord,original}=form;
 return (income.includes(editing.kind)||assetRecord||lendingRecordKinds.includes(editing.kind))?<CurrencySelect value={editing.currency} currencies={currencies} savedCurrency={original?.currency} disabled={busy} onChange={currency=>setEditing({...editing,currency,...(editing.lent_from?{lent_from:null}:{}),account_exchange_rate:null,account_rate_date:null,account_currency:null})}/>:<CurrencyValue currency={editing.currency}/>;
}
/** What a cash flow or a business belongs to; an account's investment account and business are optional details. */
function LinkFields({form}:{form:FormContext}){
 const {t}=useLanguage();
 const {editing,setEditing,busy,editingCashFlow,availableBusinesses}=form;
 return <>{editingCashFlow && <label>{t(editing.kind==='Business income'?'Business':'Linked business (optional)')}<NativeSelect required={editing.kind==='Business income'} disabled={busy} value={editing.business_id || ''} onChange={event => setEditing({ ...editing, business_id: event.target.value || null })}><option value="">{t(editing.kind==='Business income'?'Choose a business':'No linked business')}</option>{availableBusinesses.map(business => <option key={business.id} value={business.id}>{business.name}</option>)}</NativeSelect></label>}{editing.kind === 'Business' && <BusinessProfileFields value={editing} disabled={busy} onChange={patch => setEditing({ ...editing, ...patch })}/>}</>;
}
/** How much it is worth: the amount, the estimate a property or business plans with, and ownership. */
function AmountFields({form}:{form:FormContext}){
 const {t}=useLanguage();
 const {editing,editingCashFlow,field,existing}=form;
 // A unit price is one of the holding's inputs, sized like Quantity; the headline figure is a balance or value.
 return <><label className={unitPricedKinds.includes(editing.kind)?undefined:'record-amount'}>{unitPricedKinds.includes(editing.kind) ? t("Current price per unit") : valuedKinds.includes(editing.kind) && editing.unit_label != null ? t("Value per unit") : editingCashFlow ? t("Amount per occurrence") : editing.kind === 'Business' ? t("Full business value") : ['Cash','Deposit'].includes(editing.kind) ? t(existing ? "Current balance" : "Opening balance") : editing.kind === 'Treasury bill' ? t(existing ? "Current value" : "Amount invested") : editing.kind === 'Bond' ? t("Face value") : t("Current value")}<FormattedNumberInput key={editing.id + ":amount"} value={editing.amount} max={1e15} displayFractionDigits={unitPricedKinds.includes(editing.kind) ? 8 : undefined} onValueChange={value => field('amount', value)}/></label>{['Property', 'Business'].includes(editing.kind) && <HintedLabel label={t('Estimated monthly income (your share)')} hint={t('A positive estimate creates a monthly income plan. Saving the record date also updates linked fixed-income start dates. Recorded payments stay unchanged.')}><FormattedNumberInput key={editing.id + ':estimate'} value={editing.estimated_monthly_income ?? 0} required={false} max={1e15} onValueChange={amount => field('estimated_monthly_income', amount)}/></HintedLabel>}{valuedKinds.includes(editing.kind) && <OwnershipFields key={editing.id + ':owned'} editing={editing} setEditing={form.setEditing} disabled={form.busy}/>}</>;
}
/** A holding's current price from the market, its quantity and what it cost. */
function HoldingFields({form}:{form:FormContext}){
 const {t}=useLanguage();
 const {editing,setEditing,fetchingPrice,fetchPrice,priceMessage}=form;
 // Quantity and unit price are stored; the total is typed or worked out, and the two entered last decide the third.
 const [entered,setEntered]=useState<{recent:HoldingCostField[];total:number}>({recent:['quantity','cost'],total:0});
 // A purchase price worked out from a total reads 52,612.18, not 52,612.18096379; the saved figure stays exact.
 const [costDigits]=useState(()=>quoteFractionDigits(editing.cost,editing.currency));
 const costs:HoldingCost=entered.recent.includes('total')?{quantity:editing.quantity,cost:editing.cost,total:entered.total,recent:entered.recent}:{...holdingCostStart(editing.quantity,editing.cost),recent:entered.recent};
 const change=(item:HoldingCostField,value:number)=>{const next=changeHoldingCost(costs,item,value);setEntered({recent:next.recent,total:next.total});setEditing({...editing,quantity:next.quantity,cost:next.cost});};
 return <>{unitPricedKinds.includes(editing.kind) && <><Button type="button" variant="outline" disabled={fetchingPrice || !instrumentFor(editing)} onClick={()=>fetchPrice()}>{t(fetchingPrice ? 'Fetching prices…' : 'Fetch current price')}</Button>{priceMessage && <p role="status" className="muted">{t(priceMessage)}</p>}</>}{unitPricedKinds.includes(editing.kind) && <div className="form-grid"><label>{t(editing.kind === 'Precious metals' ? "Weight" : editing.kind === 'Equity compensation' ? "Vested units" : "Quantity")}<FormattedNumberInput key={editing.id + ":quantity"} value={editing.quantity} max={1e12} onValueChange={value => change('quantity', value)}/></label><label>{t("Purchase price per unit")}<FormattedNumberInput key={editing.id + ":cost"} value={editing.cost} required={false} max={1e15} displayFractionDigits={costDigits} onValueChange={value => change('cost', value)}/></label></div>}{unitPricedKinds.includes(editing.kind) && <label>{t("Total purchase cost (including fees)")}<FormattedNumberInput key={editing.id + ":total"} value={shownHoldingTotal(costs)} required={false} max={1e15} onValueChange={value => change('total', value)}/></label>}</>;
}
/** What it earns: the interest rate or yield, how a deposit compounds, and the date an opening balance was held. */
export function InterestFields({form}:{form:FormContext}){
 const {t}=useLanguage();
 const {accountMode,editing,setEditing,rows,field}=form;
 // What the kind is for sits behind the rate's ⓘ, not as a paragraph under it.
 const rateHint=editing.kind==='Treasury bill'?<p>{t('Use Treasury bill for a government bill held to maturity. Enter its annual yield; it accrues without compounding until the maturity date.')}</p>:editing.kind==='Bond'?<p>{t('Use Bond for a government or corporate bond. Enter its face value and annual coupon rate; it earns without compounding until the maturity date.')}</p>:editing.kind==='Deposit'?<><p>{t('Use Deposit for an interest-bearing savings account. Enter an annual rate. Interest follows dated top-ups, withdrawals and the selected compounding schedule.')}</p>{accountMode&&<p>{t('To fund this deposit from cash, start with a zero balance. Then use Top-up to transfer from a cash account.')}</p>}</>:null;
 return <>{[...interestKinds, 'Money lent', ...liabilities].includes(editing.kind) && (rateHint ? <HintedLabel label={t(editing.kind === 'Treasury bill' ? "Annual yield (%)" : editing.kind === 'Bond' ? "Coupon rate (%)" : "Annual interest rate (%)")} hint={rateHint}><FormattedNumberInput key={editing.id + ":rate"} value={editing.rate} required={false} max={1000} onValueChange={value => field('rate', value)}/></HintedLabel> : <label>{t(editing.kind === 'Treasury bill' ? "Annual yield (%)" : editing.kind === 'Bond' ? "Coupon rate (%)" : "Annual interest rate (%)")}<FormattedNumberInput key={editing.id + ":rate"} value={editing.rate} required={false} max={1000} onValueChange={value => field('rate', value)}/></label>)}{editing.kind === 'Deposit' && <label>{t('Interest compounding')}<NativeSelect value={editing.deposit_compounding??'monthly'} onChange={event=>setEditing({...editing,deposit_compounding:event.target.value as Entry['deposit_compounding']})}><option value="monthly">{t('Monthly compounding')}</option><option value="daily">{t('Daily compounding')}</option><option value="none">{t('No compounding')}</option></NativeSelect></label>}{['Cash',...interestKinds,...unitPricedKinds].includes(editing.kind)&&editing.kind!=='Equity compensation'&&!rows.some(row=>row.id===editing.id)&&<HintedLabel label={t(simpleInterestKinds.includes(editing.kind)||editing.kind==='Precious metals'?'Purchase date':'Opening balance date')} hint={t('The date this starting balance was held. Enter later transactions in date order.')}><DatePicker value={editing.opened_on??today()} onChange={date=>setEditing({...editing,opened_on:date,...(openingDated(form)?{date}:{})})}/></HintedLabel>}</>;
}
/** The rarely used fields, folded away: the investment account that holds it, the business an account belongs to, and notes.
 * They open by themselves when one is filled in. */
export function OptionalRecordDetails({form}:{form:FormContext}){
 const {t}=useLanguage();
 const {editing,setEditing,busy,availableBusinesses,planning,field}=form;
 const [open]=useState(()=>!!(editing.holding_account_id||editing.notes||(isBusinessAccount(editing)&&editing.business_id)));
 return <details className="record-optional-details" open={open}><summary>{t('Optional details')}</summary><div className="record-optional-fields">{['Cash','Stock','Crypto'].includes(editing.kind)&&<HintedLabel label={t('Investment account (optional)')} hint={t(editing.kind==='Cash'?'Link only cash held at a broker or crypto exchange. Leave unlinked for a bank account or wallet.':'Choose the account that holds this investment, or leave it unlinked.')}><NativeSelect disabled={busy||planning.loading||!!planning.error} value={editing.holding_account_id??''} onChange={event=>setEditing({...editing,holding_account_id:event.target.value||null})}><option value="">{t('No investment account')}</option>{(planning.data.holdingAccounts??[]).filter(account=>editing.kind==='Cash'||account.kind===editing.kind).map(account=><option key={account.id} value={account.id}>{account.name} · {t(holdingAccountLabel(account.kind))}</option>)}</NativeSelect></HintedLabel>}{isBusinessAccount(editing) && availableBusinesses.length > 0 && <HintedLabel label={t('Business (optional)')} hint={t('Its transactions count toward this business unless you assign them elsewhere.')}><NativeSelect disabled={busy} value={editing.business_id ?? ''} onChange={event => setEditing({ ...editing, business_id: event.target.value || null })}><option value="">{t('Household')}</option>{availableBusinesses.map(business => <option key={business.id} value={business.id}>{business.name}</option>)}</NativeSelect></HintedLabel>}<label>{t("Notes (optional)")}<Textarea value={editing.notes} maxLength={2000} rows={2} placeholder={t("Account, lender, borrower, or other details")} onChange={e => field('notes', e.target.value)}/></label></div></details>;
}
/** Where income and spending are booked, the notes, and saving. */
export function BookingFields({form}:{form:FormContext}){
 const {t}=useLanguage();
 const {household,editing,setEditing,busy,editingCashFlow,demo,error,planning,onCancel,original}=form;
 // A holding priced by the market needs its instrument; the footer says so beside the Save it switches off.
 const unnamed=!!instrumentKind(editing.kind)&&!instrumentFor(editing);
 return <>{editingCashFlow && <><CashAccountField entry={editing} records={planning.data.records} saved={original} loading={planning.loading} error={planning.error} busy={busy} onChange={account_id=>setEditing(withAccountAndOwner(editing,account_id,planning.data.records,household))}/><label>{t('Category')}<NativeSelect value={editing.custom_category_id||''} onChange={e=>setEditing({...editing,custom_category_id:e.target.value||null})}><option value="">{t('None')}</option>{planning.data.categories.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</NativeSelect></label></>}<OptionalRecordDetails form={form}/><ErrorPopup message={error}/><div className="record-form-footer">{unnamed&&!busy&&<p className="form-blocked-reason" role="status">{t(editing.kind==='Crypto'?'Choose a coin.':'Choose a stock or ETF.')}</p>}<Button type="button" variant="outline" disabled={busy} onClick={onCancel}>{t("Cancel")}</Button><Button className="primary" disabled={busy||unnamed}>{busy ? t("Saving…") : demo ? t("Save in demo") : t("Save record")}</Button></div></>;
}

/** The form for every record that is not income, an expense or a loan (loan-form.tsx): assets, accounts and holdings. */
export function RecordForm({form}:{form:FormContext}){
 return <form className="record-form" onSubmit={form.save}><IdentityFields form={form}/><KindFields form={form}/>{form.editing.kind === 'Precious metals' && <MetalFields editing={form.editing} setEditing={form.setEditing} disabled={form.busy}/>}<LinkFields form={form}/><AmountFields form={form}/>{hasOwnGoal(form.editing)&&<AccountGoalField account={form.editing} onChange={goal_amount=>form.setEditing({...form.editing,goal_amount})}/>}<HoldingFields form={form}/><InterestFields form={form}/><DateFields form={form}/><RecurrenceFields form={form}/><BookingFields form={form}/></form>;
}
import type { RecordDialogProps } from '../record-dialog';
import { Textarea } from '@/components/ui/textarea';
