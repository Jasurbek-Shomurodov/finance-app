"use client";
import { useId, useState } from 'react';
import { useLanguage } from '@/components/language-provider';
import { useDueLabel } from '@/components/planning/recurring-rows';
import { AmountCurrencyFields } from '@/components/presentation-foundation/amount-currency-fields';
import { CategoryIcon } from '@/components/presentation-foundation/category-icon';
import { DatePicker } from '@/components/presentation-foundation/date-picker';
import { ExchangeRatePreview } from '@/components/presentation-foundation/exchange-rate-preview';
import { FieldError } from '@/components/presentation-foundation/field-error';
import { FormattedNumberInput } from '@/components/presentation-foundation/formatted-number-input';
import { CategoryChoiceButton } from '@/components/transactions/pickers';
import { NativeSelect } from '@/components/ui/native-select';
import { Textarea } from '@/components/ui/textarea';
import { formatAccountOption, formatDate, formatMoney, formatMonthYear } from '@/lib/format';
import { decimalSum } from '@/lib/decimal-amounts';
import { owedBefore, withAmount, withEntered, withSplit, type PaymentDraft, type PaymentPlan } from '@/lib/payment-plan';
import type { Category } from '@/lib/planning';
import type { PaymentFormState } from './use-payment-form';

type Part = { form: PaymentFormState };

/** Who or what is paid, and how much is still due, in its own currency. */
export function PaymentSummary({ form }: Part) {
 const { t, locale } = useLanguage();
 const { plan } = form, { target } = plan;
 const due = formatMoney(plan.kind === 'mortgage' ? owedBefore(plan) : plan.due, target.currency, locale);
 return <div className="payment-summary"><CategoryIcon kind={target.kind}/><span><strong>{target.name}</strong>
  <small>{plan.kind === 'schedule' ? t('Still due: {amount}', { amount: due }) : t('Outstanding balance: {amount}', { amount: due })}</small>
  {plan.extra && plan.kind !== 'schedule' && <small>{t('{month} is already paid: this is an extra payment.', { month: formatMonthYear(plan.date, locale) })}</small>}</span></div>;
}

/** A loan or mortgage payment back in the loan's own currency, starting again from nothing. */
const inOwnCurrency = (plan: PaymentPlan, draft: PaymentDraft) => plan.kind === 'mortgage' ? withAmount({ ...draft, entered: undefined }, 0) : { ...draft, entered: undefined, amount: 0 };

/** The whole payment. A scheduled payment may be typed in the currency it arrived in: its schedule's, the cash
 * account's or a preferred one; the schedule's own brings its scheduled amount back. A new loan or mortgage payment may
 * be typed in the account's or a preferred currency too (what the bank took, in UZS for a USD mortgage), and is
 * converted into the loan's at the day's official rate. */
export function AmountField({ form, currencies }: Part & { currencies: readonly string[] }) {
 const { plan, draft, setDraft, account, currency, typed, errors, locked } = form;
 const own = plan.target.currency, schedule = plan.kind === 'schedule';
 const offered = schedule || !plan.editing ? [...new Set([own, account?.currency, ...currencies].filter((code): code is string => !!code))] : [own];
 const shown = !schedule && draft.entered ? draft.entered : { amount: draft.amount, currency };
 return <div data-field="amount"><AmountCurrencyFields amount={shown.amount} currency={shown.currency} currencies={offered} currencyLocked={offered.length < 2} disabled={locked} error={errors.amount}
  max={plan.kind === 'debt' && !draft.entered ? plan.due : 1e15}
  onAmountChange={amount => setDraft(draft.entered && !schedule ? withEntered(plan, draft, { ...draft.entered, amount }, typed.rate) : plan.kind === 'mortgage' ? withAmount(draft, amount) : { ...draft, amount })}
  onCurrencyChange={code => setDraft(schedule ? { ...draft, currency: code === own ? undefined : code, amount: code === own ? plan.amount : 0 }
   : code === own ? inOwnCurrency(plan, draft) : withEntered(plan, draft, { amount: 0, currency: code }, null))}/></div>;
}

/** The day it was paid: never ahead of today, nor before the schedule or the mortgage began. */
export function DateField({ form }: Part) {
 const { t } = useLanguage();
 const { plan, draft, setDraft, today, errors } = form;
 const id = useId();
 const min = plan.kind === 'schedule' ? plan.target.date : plan.kind === 'mortgage' ? plan.target.opened_on ?? undefined : undefined;
 return <label data-field="date">{t('Payment date')}<DatePicker value={draft.date} min={min || undefined} max={today} onChange={date => setDraft({ ...draft, date: date || today })}/><FieldError id={id} message={errors.date}/></label>;
}

/** The cash account that pays, or that the money reaches. */
export function AccountField({ form }: Part) {
 const { t, locale } = useLanguage();
 const { plan, draft, setDraft, accounts, errors } = form;
 const id = useId();
 return <label data-field="account">{t(plan.incoming ? 'Received into' : 'Paid from')}
  <NativeSelect value={draft.account_id} aria-invalid={!!errors.account || undefined} aria-describedby={errors.account ? id : undefined} onChange={event => setDraft({ ...draft, account_id: event.target.value })}>
   <option value="">{t('Choose a cash account')}</option>{accounts.map(account => <option key={account.id} value={account.id}>{formatAccountOption(account, locale)}</option>)}
  </NativeSelect>
  <FieldError id={id} message={errors.account}/>
  {!accounts.length && <small className="muted">{t('Add a cash account to record this transaction.')}</small>}
 </label>;
}

/** A mortgage payment's two parts, from the bank statement: only the principal reduces what is owed. */
export function SplitFields({ form }: Part) {
 const { t } = useLanguage();
 const { plan, draft, setDraft, errors } = form;
 const id = useId();
 // Typed in another currency, the split reads in the loan's and shares out the converted whole: one part sets the other.
 const unit = draft.entered ? ` · ${plan.target.currency}` : '';
 const principalChange = (principal: number) => setDraft(draft.entered ? { ...draft, interest: Math.max(0, decimalSum([draft.amount, -principal])) } : withSplit(draft, { principal }));
 const interestChange = (interest: number) => setDraft(draft.entered ? { ...draft, interest } : withSplit(draft, { interest }));
 return <div className="form-grid" data-field="split">
  <label>{t('Principal repayment')}{unit}<FormattedNumberInput value={draft.principal} required={false} max={owedBefore(plan)} invalid={!!errors.split} describedBy={errors.split ? id : undefined} onValueChange={principalChange}/><FieldError id={id} message={errors.split}/></label>
  <label>{t('Interest paid')}{unit}<FormattedNumberInput value={draft.interest} required={false} onValueChange={interestChange}/></label>
 </div>;
}

/** Which due date this pays: the one whose row was opened, or another still open, such as last month's. */
export function DueField({ form }: Part) {
 const { t, locale } = useLanguage(), dueLabel = useDueLabel();
 const { plan, draft, setDraft, today } = form;
 const dues = plan.dues ?? [draft.due];
 return <label>{t('Scheduled payment')}<NativeSelect value={draft.due} disabled={dues.length < 2} onChange={event => setDraft({ ...draft, due: event.target.value })}>
  {dues.map(day => <option key={day} value={day}>{formatDate(day, locale)} · {dueLabel(today, day)}</option>)}
 </NativeSelect></label>;
}

/** Rarely needed, folded away: a loan's interest on top of the repayment, a mortgage payment's category, and a note. */
export function PaymentDetails({ form, categories, removed }: Part & { categories?: readonly Category[]; removed?: readonly string[] }) {
 const { t } = useLanguage();
 const { plan, draft, setDraft } = form;
 const [open] = useState(() => !!draft.notes);
 const category = draft.category ?? plan.category;
 return <details className="record-optional-details" open={open || undefined}><summary>{t('Optional details')}</summary><div className="record-optional-fields">
  {plan.kind === 'debt' && <label>{t(plan.incoming ? 'Interest received' : 'Interest paid')} · {plan.target.currency}<FormattedNumberInput value={draft.interest} required={false} onValueChange={interest => setDraft({ ...draft, interest })}/></label>}
  {plan.kind === 'mortgage' && categories && category && <label>{t('Category')}<CategoryChoiceButton categories={categories} removed={removed} direction="expense" value={category} placeholder={t('Category')} onChange={choice => { if (choice) setDraft({ ...draft, category: choice }); }}/></label>}
  <label>{t('Notes (optional)')}<Textarea rows={2} maxLength={2000} value={draft.notes} onChange={event => setDraft({ ...draft, notes: event.target.value })}/></label>
 </div></details>;
}

/** The day's rates the payment uses: from the currency it was typed in, and from the account's when that is another. */
function Rates({ form, sameAsAccount }: Part & { sameAsAccount: boolean }) {
 const { draft, typed, fx, needed } = form;
 return <>{draft.entered && <ExchangeRatePreview fx={typed}/>}{needed && !sameAsAccount && <ExchangeRatePreview fx={fx}/>}</>;
}

/** What the payment does: the dated rate and the account's amount when currencies differ, then what is still owed and
 * what the account holds afterwards. */
export function PaymentEffect({ form }: Part) {
 const { t, locale } = useLanguage();
 const { plan, draft, account, needed, cash } = form;
 const own = (amount: number) => formatMoney(amount, plan.target.currency, locale);
 const owed = plan.kind === 'mortgage' ? owedBefore(plan) - draft.principal : plan.due - draft.amount;
 const after = account && cash.moved !== null ? cash.available + (plan.incoming ? cash.moved : -cash.moved) : null;
 // Typed in the account's own currency, the account's amount is what was typed: one rate and no second line.
 const sameAsAccount = !!draft.entered && draft.entered.currency === account?.currency;
 const converted = needed && !sameAsAccount && account && cash.moved !== null;
 return <>
  <Rates form={form} sameAsAccount={sameAsAccount}/>
  {(converted || plan.kind !== 'schedule') && <div className="ownership-summary" aria-live="polite">
   {draft.entered && <p>{t('In {currency}', { currency: plan.target.currency })}: {own(draft.amount)}</p>}
   {converted && <p>{t('Account amount')}: {formatMoney(cash.moved ?? 0, account.currency, locale)}</p>}
   {plan.kind !== 'schedule' && <p>{t('Remaining balance: {amount}', { amount: own(owed) })}</p>}
   {plan.kind !== 'schedule' && account && after !== null && <p>{t('Cash balance after update')}: {formatMoney(after, account.currency, locale)}</p>}
  </div>}
 </>;
}
