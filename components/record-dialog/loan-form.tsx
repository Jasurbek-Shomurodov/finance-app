"use client";
import { useId, useState, type ReactNode, type SetStateAction } from 'react';
import { useLanguage } from '@/components/language-provider';
import { DatePicker } from '@/components/presentation-foundation/date-picker';
import { FieldError } from '@/components/presentation-foundation/field-error';
import { FormattedNumberInput } from '@/components/presentation-foundation/formatted-number-input';
import { HintedLabel } from '@/components/presentation-foundation/hinted-label';
import { NativeSelect } from '@/components/ui/native-select';
import { addMonths } from '@/lib/calendar-days';
import { depositToday as today } from '@/lib/deposit-interest';
import { liabilities, type Entry } from '@/lib/finance';
import { formatDate, formatMoney, formatNumber, formatPercent } from '@/lib/format';
import { debtProgress } from '@/lib/debt-plan';
import { ErrorPopup } from '@/components/presentation-foundation/error-popup';
import { Button } from '@/components/ui/button';
import { loanAccountKinds } from '@/lib/loan-account';
import { balanceAfter, changeLoanTerms, loanSchedule, loanTermsOf, paymentTooSmall, type LoanTerms, type LoanTermsChange } from '@/lib/loan-terms';
import { changeRecordKind } from '@/lib/record-kind';
import { RepaymentPlanField } from './repayment-plan-field';
import { BorrowerField } from './borrower-field';
import { DateFields } from './date-fields';
import { LoanAccountField } from './loan-account-field';
import { PaymentDayField } from './payment-day-field';
import { IdentityFields, InterestFields, KindSelect, OptionalRecordDetails, RecordCurrency, type FormContext } from './record-form';
import { useLoanHistory, type LoanHistory } from './use-loan-history';

type Unit = 'months' | 'years';

/** A loan moved to another kind: a new loan, debt or mortgage ends on the day its term gives, never today by default, and an account
 * link is kept only where the new kind moves money through one. */
export function withKind(editing: Entry, kind: Entry['kind'], existing: boolean, end = ''): Entry {
 const next = changeRecordKind(editing, kind, today());
 const fresh = !existing && liabilities.includes(kind);
 return { ...next, ...(fresh ? { date: end } : {}), ...(loanAccountKinds.includes(kind) && liabilities.includes(kind) === liabilities.includes(editing.kind) ? {} : { lent_from: null }) };
}

/** Payoff at a glance: how many payments, the day of the last one and the interest paid on the way. A final day that
 * comes before the payments repay the loan says what is still due on it. */
function LoanSummary({ terms, currency, existing }: { terms: LoanTerms; currency: string; existing: boolean }) {
 const { t, locale } = useLanguage();
 const schedule = loanSchedule(terms.amount, terms.rate, terms.payment);
 if (!schedule) return null;
 const due = terms.months && terms.months < schedule.months ? balanceAfter(terms.amount, terms.rate, terms.payment, terms.months) : null;
 const count = formatNumber(due ? terms.months! : schedule.months, locale, 0);
 const headline = due ? t('{count} payments, then {amount} due on {date}', { count, amount: formatMoney(due, currency, locale), date: formatDate(terms.end, locale) })
  : t(existing ? '{count} payments left · paid off {date}' : '{count} payments · paid off {date}', { count, date: formatDate(addMonths(terms.start, schedule.months), locale) });
 const interest = due ? terms.payment * terms.months! + due - terms.amount : schedule.interest;
 return <div className="ownership-summary loan-summary" aria-live="polite">
  <p><strong>{headline}</strong></p>
  <p>{t('Total interest: {amount}', { amount: formatMoney(interest, currency, locale) })}</p>
 </div>;
}

export type Repayment = { terms: LoanTerms; unit: Unit; setUnit: (unit: Unit) => void; change: (item: LoanTermsChange) => void };

/** The loan's terms as the form keeps them in step (lib/loan-terms.ts): the term and which of term and payment the
 * person set last live here, the rest on the record. A saved loan counts its term from today, on the balance still owed. */
export function useRepayment(form: FormContext): Repayment {
 const { editing, setEditing, existing } = form;
 const from = existing ? today() : editing.opened_on || today();
 const [kept, setKept] = useState(() => { const terms = loanTermsOf({ ...editing, opened_on: from }, today()); return { months: terms.months, driver: terms.driver, unit: (!terms.months || terms.months % 12 === 0 ? 'years' : 'months') as Unit }; });
 const terms: LoanTerms = { amount: editing.amount, rate: editing.rate, start: from, end: editing.date, months: kept.months, payment: Number(editing.estimated_monthly_payment) || 0, driver: kept.driver };
 const change = (item: LoanTermsChange) => {
  // A saved loan's balance changes alone: its term and payment are the ones its lender set.
  if (existing && item.field === 'amount') { setEditing({ ...editing, amount: item.value }); return; }
  const next = changeLoanTerms(terms, item);
  setKept(previous => ({ months: next.months, driver: next.driver, unit: item.field !== 'months' && (next.months ?? 0) % 12 !== 0 ? 'months' : previous.unit }));
  setEditing({ ...editing, amount: next.amount, rate: next.rate, date: next.end, estimated_monthly_payment: next.payment, ...(existing ? {} : { opened_on: next.start }) });
 };
 return { terms, unit: kept.unit, setUnit: unit => setKept(previous => ({ ...previous, unit })), change };
}

/** How a loan, debt or mortgage is repaid, in three pairs: when it began and at what rate; how long, as the term beside
 * the final payment day; and each month, as the payment beside the day it falls on. Term and payment are each worked
 * out from the other. */
export function RepaymentFields({ form, repayment }: { form: FormContext; repayment: Repayment }) {
 const { t } = useLanguage();
 const { editing, existing } = form;
 const { terms, unit, setUnit, change } = repayment;
 const paymentError = useId();
 const years = unit === 'years', tooSmall = paymentTooSmall(terms), auto = terms.driver === 'term' && terms.payment > 0;
 return <section className="loan-terms" aria-label={t('Repayment')}>
  <h3 className="loan-terms-title">{t('Repayment')}</h3>
  <div className="form-grid">
   <HintedLabel label={t('Start date')} hint={t(existing ? 'Monthly payments fall on this day of each month. It cannot be after a recorded payment.' : 'When this debt or loan began. Enter the principal outstanding on that date, then record later repayments in Tracker.')}>
    <DatePicker value={existing ? editing.opened_on ?? '' : terms.start} max={editing.date && editing.date < today() ? editing.date : today()} onChange={date => existing ? form.field('opened_on', date) : change({ field: 'start', value: date })}/>
   </HintedLabel>
   <label>{t('Annual interest rate (%)')}<FormattedNumberInput key={editing.id + ':rate'} value={editing.rate} required={false} max={1000} onValueChange={value => change({ field: 'rate', value })}/></label>
  </div>
  {/* How long: the term beside the day it ends. */}
  <div className="form-grid">
   <label>{t(existing ? 'Remaining term' : 'Term')}<span className="loan-term-input">
    <FormattedNumberInput key={editing.id + ':term:' + unit} value={terms.months ? (years ? terms.months / 12 : terms.months) : 0} required={false} max={years ? 100 : 1200} displayFractionDigits={years ? 2 : 0} onValueChange={(value, blank) => change({ field: 'months', value: blank || !value ? null : years ? value * 12 : value })}/>
    <NativeSelect aria-label={t('Term unit')} value={unit} onChange={event => setUnit(event.target.value as Unit)}><option value="months">{t('Months')}</option><option value="years">{t('Years')}</option></NativeSelect>
   </span></label>
   <label>{t('Final payment date')}<DatePicker value={editing.date} required={false} min={terms.start} onChange={date => change({ field: 'end', value: date })}/></label>
  </div>
  {/* Each month: the payment beside the day it falls on. */}
  <div className="form-grid">
   <HintedLabel label={<>{t('Monthly payment')}{auto && <span className="status-badge">{t('Calculated')}</span>}</>} hint={t('Worked out from the amount, rate and term. Type the figure from your bank schedule to use it instead; the term then follows it.')}>
    <FormattedNumberInput key={editing.id + ':payment'} value={terms.payment} required={false} invalid={tooSmall} describedBy={tooSmall ? paymentError : undefined} onValueChange={value => change({ field: 'payment', value })}/>
    <FieldError id={paymentError} message={tooSmall ? 'This payment does not cover the monthly interest.' : undefined}/>
   </HintedLabel>
   {existing && <PaymentDayField record={editing} onChange={date => form.field('opened_on', date)}/>}
  </div>
  <LoanSummary terms={terms} currency={editing.currency} existing={existing}/>
 </section>;
}

/** How far a saved loan is paid off, above its fields: the bar and what is paid of the total, as on the loans list.
 * Nothing until its history has loaded and something is paid. */
export function LoanProgress({ record, history }: { record: Entry; history: LoanHistory }) {
 const { t, locale } = useLanguage();
 const progress = history && history !== 'failed' ? debtProgress(record, history) : null;
 if (!progress || !(progress.share > 0)) return null;
 const percent = formatPercent(progress.share, locale, 0), owed = liabilities.includes(record.kind);
 return <div className="loan-edit-progress">
  <p><span>{t('Paid off')}</span><span><b>{formatMoney(progress.paid, record.currency, locale)}</b>{' · '}{t('{percent} of {amount}', { percent, amount: formatMoney(progress.total, record.currency, locale) })}</span></p>
  <span className="progress-track" data-tone={owed && record.amount > 0 ? 'debt' : undefined} role="img" aria-label={`${t('Paid off')}: ${percent}`}><span style={{ width: `${progress.share}%` }}/></span>
 </div>;
}

/** The form's foot: the rarely used fields, the record's change history, then Cancel and Save, which stay in view. */
function LoanFormFooter({ form, history }: { form: FormContext; history?: ReactNode }) {
 const { t } = useLanguage();
 const { busy, demo, error, onCancel } = form;
 return <><OptionalRecordDetails form={form}/>{history}<ErrorPopup message={error}/>
  <div className="record-form-footer"><Button type="button" variant="outline" disabled={busy} onClick={onCancel}>{t('Cancel')}</Button><Button className="primary" disabled={busy}>{t(busy ? 'Saving…' : demo ? 'Save in demo' : 'Save')}</Button></div></>;
}

/** The form for a saved loan, debt, mortgage or money lent (a new one is added in loan-flow.tsx). How far it is paid
 * off leads; then its name, the amount beside its currency, the account its money moved through, and its terms: the
 * dates, group and rate of money lent, or how a loan is repaid. Which way the money is owed was answered when it was
 * added and is not asked again. `history` is its change history, placed above Save. */
export function LoanRecordForm({ form, history }: { form: FormContext; history?: ReactNode }) {
 const { t } = useLanguage();
 const { editing, setEditing, existing } = form;
 const lent = editing.kind === 'Money lent';
 const repayment = useRepayment(form);
 const tracked = useLoanHistory(editing, existing, form.demo, form.rows);
 const kindForm = { ...form, setEditing: (update: SetStateAction<Entry | null>) => setEditing(previous => { const next = typeof update === 'function' ? update(previous) : update; return next && previous && next.kind !== previous.kind ? withKind(previous, next.kind, existing) : next; }) };
 return <form className="record-form loan-form" onSubmit={form.save}>
  <LoanProgress record={form.original ?? editing} history={tracked}/>
  <IdentityFields form={form}/>
  <div className="form-grid amount-currency-row is-prominent">
   <label className="amount-value-field">{t(lent ? 'Amount still owed' : 'Amount owed')}<FormattedNumberInput key={editing.id + ':amount'} value={editing.amount} max={1e15} onValueChange={value => lent ? form.field('amount', value) : repayment.change({ field: 'amount', value })}/></label>
   <RecordCurrency form={form}/>
  </div>
  {!lent && <KindSelect form={kindForm} kinds={liabilities}/>}
  {loanAccountKinds.includes(editing.kind) && <LoanAccountField key={editing.id} entry={editing} existing={existing} demo={form.demo} history={tracked} records={form.planning.data.records} loading={form.planning.loading} error={form.planning.error} busy={form.busy} onChange={lent_from => setEditing({ ...editing, lent_from })}/>}
  {lent ? <><DateFields form={form}/><div className="form-grid"><BorrowerField entry={editing} records={form.rows} disabled={form.busy} onChange={value => form.field('borrower_group', value)}/><InterestFields form={form}/></div><RepaymentPlanField entry={editing} disabled={form.busy} onChange={plan => setEditing({ ...editing, ...plan })}/></> : <RepaymentFields form={form} repayment={repayment}/>}
  <LoanFormFooter form={form} history={history}/>
 </form>;
}
