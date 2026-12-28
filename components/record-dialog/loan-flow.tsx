"use client";
import { useState, type FormEvent } from 'react';
import { KindChip } from '@/components/add-asset/what-step';
import { useLanguage } from '@/components/language-provider';
import { ErrorPopup } from '@/components/presentation-foundation/error-popup';
import { FormattedNumberInput } from '@/components/presentation-foundation/formatted-number-input';
import { RecordIcon } from '@/components/presentation-foundation/record-icon';
import { Segmented } from '@/components/presentation-foundation/segmented';
import { SetupFlowBar } from '@/components/setup-flow-bar';
import { Button } from '@/components/ui/button';
import { DialogContent } from '@/components/ui/dialog';
import { useStepFocus } from '@/hooks/use-step-focus';
import { addMonths } from '@/lib/calendar-days';
import { depositToday as today } from '@/lib/deposit-interest';
import { liabilities, type Entry } from '@/lib/finance';
import { asksLoanAccount, loanProblem, loanStepLabels, loanSteps, type MoneyRoute } from '@/lib/loan-flow';
import { BorrowerField } from './borrower-field';
import { RepaymentPlanField } from './repayment-plan-field';
import { DateFields } from './date-fields';
import { LoanAccountField } from './loan-account-field';
import { RepaymentFields, useRepayment, withKind, type Repayment } from './loan-form';
import { IdentityFields, InterestFields, OptionalRecordDetails, RecordCurrency, type FormContext } from './record-form';

type Flow = { form: FormContext; repayment: Repayment; chosen: boolean; route: MoneyRoute; setRoute: (route: MoneyRoute) => void; choose: (kind: Entry['kind']) => void };

/** Step one: what the person owes (a mortgage, a loan, a debt) or what is owed to them (money lent), as tiles. */
function KindStep({ form, chosen, choose }: Flow) {
 const { t } = useLanguage();
 const removed = form.planning.data.removedKinds ?? [];
 const offered = (kinds: readonly string[]) => kinds.filter(kind => form.recordKinds.includes(kind) && !removed.includes(kind)) as Entry['kind'][];
 const groups = [['I owe', offered(liabilities)], ['Owed to me', offered(['Money lent'])]] as const;
 return <section className="goal-setup-select">
  <h1>{t('What are you adding?')}</h1>
  {groups.map(([label, kinds]) => kinds.length > 0 && <div key={label} className="loan-kind-group"><h2>{t(label)}</h2>
   <div className="asset-type-options">{kinds.map(kind => <button key={kind} type="button" aria-pressed={chosen && kind === form.editing.kind} onClick={() => choose(kind)}><RecordIcon record={{ kind, name: '' }}/><span>{t(kind)}</span></button>)}</div>
  </div>)}
 </section>;
}

/** Whether the money moved through one of the person's accounts (and which), or the loan existed already and no
 * account changes. */
function MoneyFields({ form, route, setRoute }: Flow) {
 const { t } = useLanguage();
 const { editing } = form, lent = editing.kind === 'Money lent';
 const question = t(lent ? 'Where did the money come from?' : 'Where did the money go?');
 return <div className="loan-terms loan-money">
  <h3 className="loan-terms-title">{question}</h3>
  <Segmented className="asset-paid-choice" label={question} value={route} onChange={setRoute} options={[{ value: 'existing', label: t('An existing loan') }, { value: 'account', label: t(lent ? 'Lent from an account' : 'Received into an account') }]}/>
  {route === 'account' && <LoanAccountField key={editing.id} entry={editing} existing={false} demo={form.demo} records={form.planning.data.records} loading={form.planning.loading} error={form.planning.error} busy={form.busy} allowNone={false} onChange={lent_from => form.setEditing({ ...editing, lent_from })}/>}
 </div>;
}

/** Step two, the only other one: its name and currency, how much and how it is repaid (money lent takes its rate and
 * dates), then where the money moved. Notes wait behind Optional details. */
function DetailsStep(flow: Flow) {
 const { t } = useLanguage();
 const { form, repayment } = flow, { editing } = form, lent = editing.kind === 'Money lent';
 return <section className="goal-setup-single">
  <h1>{t('Details')}</h1>
  <IdentityFields form={form}/>
  <div className="form-grid">{lent && <BorrowerField entry={editing} records={form.rows} disabled={form.busy} onChange={value => form.field('borrower_group', value)}/>}<RecordCurrency form={form}/></div>
  <label className="record-amount">{t(lent ? 'Amount still owed' : 'Amount owed')}<FormattedNumberInput key={editing.id + ':amount'} value={editing.amount} max={1e15} onValueChange={value => lent ? form.field('amount', value) : repayment.change({ field: 'amount', value })}/></label>
  {lent ? <><InterestFields form={form}/><DateFields form={form}/><RepaymentPlanField entry={editing} disabled={form.busy} onChange={plan => form.setEditing({ ...editing, ...plan })}/></> : <RepaymentFields form={form} repayment={repayment}/>}
  {asksLoanAccount(editing.kind) && <MoneyFields {...flow}/>}
  <OptionalRecordDetails form={form}/>
 </section>;
}

/** Add loan or debt as a full-screen flow, like Add asset but in two steps: the kind, then one page with what it is, how
 * much and how it is repaid, and whether the money moved through an account or the loan already existed. Back keeps what
 * was typed; Save goes through the record dialog's own save. */
export function LoanFlow({ form }: { form: FormContext }) {
 const { t } = useLanguage();
 const { editing, setEditing, busy } = form;
 const repayment = useRepayment(form);
 const [step, setStep] = useState(0), [chosen, setChosen] = useState(false), [route, setRoute] = useState<MoneyRoute>(null), [issue, setIssue] = useState<{ text: string; entry: Entry } | null>(null);
 // A problem shows only until the person changes something it was about.
 const problem = issue?.entry === editing ? issue.text : '', setProblem = (text: string) => setIssue(text ? { text, entry: editing } : null);
 const name = loanSteps[step] ?? 'kind';
 const { ref, onOpenAutoFocus } = useStepFocus<HTMLDivElement>(step);
 const go = (to: number) => { setProblem(''); setStep(to); };
 const choose = (kind: Entry['kind']) => {
  const { months, start } = repayment.terms;
  setEditing(withKind(editing, kind, false, months ? addMonths(start || today(), months) : ''));
  setChosen(true); setRoute(null); go(1);
 };
 const pickRoute = (next: MoneyRoute) => { setRoute(next); setProblem(''); if (next === 'existing') setEditing({ ...editing, lent_from: null }); };
 function next(event: FormEvent<HTMLFormElement>) {
  event.preventDefault();
  if (busy) return;
  if (name === 'kind') { if (chosen) go(1); return; }
  // The name field says it itself: red, shaken and focused (`RecordNameInput`).
  if (!editing.name.trim()) { setProblem(''); event.currentTarget.querySelector<HTMLInputElement>('.record-name-field input')?.checkValidity(); return; }
  const issue = loanProblem(editing, route);
  if (issue) { setProblem(issue); return; }
  if (event.currentTarget.reportValidity()) form.save(event);
 }
 const flow: Flow = { form, repayment, chosen, route, setRoute: pickRoute, choose };
 const action = busy ? 'Saving…' : name === 'kind' ? 'Continue' : form.demo ? 'Save in demo' : 'Save';
 return <DialogContent className="goal-setup asset-flow loan-flow" size="full" showCloseButton={false} onOpenAutoFocus={onOpenAutoFocus}>
  <form className="asset-flow-form" noValidate onSubmit={next}>
   <SetupFlowBar title="Add loan or debt" labels={loanSteps.map(each => loanStepLabels[each])} step={step} onGo={go} onClose={form.onCancel} busy={busy}/>
   <div className="goal-setup-body" ref={ref}><div className="asset-flow-step" key={name}>
    {name !== 'kind' && <KindChip kind={editing.kind} disabled={busy} onChange={() => go(0)}/>}
    {name === 'kind' && <KindStep {...flow}/>}
    {name === 'details' && <DetailsStep {...flow}/>}
   </div></div>
   {(name !== 'kind' || chosen) && <footer className="goal-setup-footer asset-flow-footer">
    {problem && <p role="alert" className="field-error asset-save-error">{t(problem)}</p>}
    <ErrorPopup message={form.error}/>
    <Button disabled={busy}>{t(action)}</Button>
   </footer>}
  </form>
 </DialogContent>;
}
