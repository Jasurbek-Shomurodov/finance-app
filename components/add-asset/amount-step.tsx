"use client";
import { Calculator, RefreshCw } from 'lucide-react';
import { useLanguage } from '@/components/language-provider';
import { CurrencySelect } from '@/components/presentation-foundation/currency-select';
import { DatePicker } from '@/components/presentation-foundation/date-picker';
import { FormattedNumberInput } from '@/components/presentation-foundation/formatted-number-input';
import { OwnershipFields } from '@/components/record-dialog/ownership-fields';
import { InfoHint } from '@/components/presentation-foundation/info-hint';
import { signTone } from '@/components/presentation-foundation/tone';
import { Button } from '@/components/ui/button';
import { calculatedCost, holdingResult, totalPaid, withCost } from '@/lib/add-asset';
import { simpleInterestKinds, unitPricedKinds, type Entry } from '@/lib/finance';
import { formatMoney, formatSignedMoney, formatSignedPercent } from '@/lib/format';
import type { HoldingCostField } from '@/lib/holding-cost';
import { instrumentFor } from '@/lib/market';
import { Field, QuoteStatus, type QuoteProps, type StepProps } from './field';

type AmountProps = StepProps & { today: string };
const quantityLabel = (kind: string) => kind === 'Precious metals' ? 'Weight' : kind === 'Equity compensation' ? 'Vested units' : 'Quantity';

/** The currency the asset is kept in, where the person has more than one; another currency is another price. */
function CurrencyField({ draft, change, disabled, currencies, onQuote }: StepProps & { currencies: string[]; onQuote?: (entry: Entry) => void }) {
 if (currencies.length < 2) return null;
 return <CurrencySelect value={draft.entry.currency} currencies={currencies} disabled={disabled} onChange={currency => {
  const quoted = unitPricedKinds.includes(draft.entry.kind), entry = { ...draft.entry, currency, ...(quoted ? { amount: 0 } : {}) };
  change({ ...draft, entry, pay: { ...draft.pay, account_id: '', debited: 0 } });
  if (quoted) onQuote?.(entry);
 }}/>;
}

/** The label of one of the three linked purchase fields, marked while it is the one being worked out. */
function CostLabel({ label, calculated }: { label: string; calculated: boolean }) {
 const { t } = useLanguage();
 return <span className="asset-cost-label">{label}{calculated && <span className="asset-calculated" title={t('Calculated')}><Calculator size={12} aria-hidden="true"/><span className="sr-only">{t('Calculated')}</span></span>}</span>;
}

/** What was paid: quantity × price per unit = total. Any two typed give the third; the one worked out is marked, and
 * whichever two were typed last win, so the fields never overwrite what is being typed. */
function PurchaseFields({ draft, change, problems }: StepProps) {
 const { t } = useLanguage();
 const { entry } = draft, calculated = calculatedCost(draft);
 const set = (field: HoldingCostField, amount: number) => change(withCost(draft, field, amount));
 return <fieldset className="asset-group">
  <legend className="asset-group-title"><span>{t('Purchase')}</span><span className="asset-group-currency">{entry.currency}</span><InfoHint>{t('Fill in any two. The third is worked out.')}</InfoHint></legend>
  <div className="asset-cost-row">
   <Field name="quantity" label={<CostLabel label={t(quantityLabel(entry.kind))} calculated={calculated === 'quantity'}/>} problem={problems.quantity}>{aria => <FormattedNumberInput value={entry.quantity} max={1e12} displayFractionDigits={8} invalid={aria.invalid} describedBy={aria.describedBy} onValueChange={amount => set('quantity', amount)}/>}</Field>
   <span className="asset-cost-operator" aria-hidden="true">×</span>
   <Field label={<CostLabel label={t('Price per unit')} calculated={calculated === 'cost'}/>}>{() => <FormattedNumberInput value={entry.cost} required={false} displayFractionDigits={8} onValueChange={amount => set('cost', amount)}/>}</Field>
   <span className="asset-cost-operator" aria-hidden="true">=</span>
   <Field name="total" label={<CostLabel label={t('Total paid')} calculated={calculated === 'total'}/>}>{() => <FormattedNumberInput value={totalPaid(draft)} required={false} onValueChange={amount => set('total', amount)}/>}</Field>
  </div>
 </fieldset>;
}

/** The current price, filled in from the market and open to typing over, with the button that fetches it again. */
function CurrentPriceField({ draft, change, problems, disabled, quote, onQuote }: StepProps & QuoteProps) {
 const { t } = useLanguage();
 const { entry } = draft, loading = quote.status === 'loading';
 return <div className="asset-price">
  <div className="asset-price-row">
   <Field name="price" label={`${t('Current price per unit')} (${entry.currency})`} problem={problems.price}>{aria => <FormattedNumberInput value={entry.amount} displayFractionDigits={8} invalid={aria.invalid} describedBy={aria.describedBy} onValueChange={amount => change({ ...draft, entry: { ...entry, amount } })}/>}</Field>
   {quote.status !== 'failed' && instrumentFor(entry) && <Button type="button" variant="outline" size="icon" className="asset-price-fetch" disabled={disabled || loading} aria-label={t('Fetch current price')} title={t('Fetch current price')} onClick={() => onQuote(entry)}><RefreshCw size={16} aria-hidden="true" className={loading ? 'asset-price-spin' : undefined}/></Button>}
  </div>
  <QuoteStatus entry={entry} quote={quote} onQuote={onQuote}/>
 </div>;
}

/** The result of the numbers above, once a quantity and a current price are in: paid, worth today, and the difference. */
function HoldingResult({ draft }: { draft: StepProps['draft'] }) {
 const { t, locale } = useLanguage();
 const result = holdingResult(draft), currency = draft.entry.currency;
 if (!result) return null;
 const paid = result.paid > 0;
 return <dl className="asset-result" aria-live="polite">
  {paid && <div><dt>{t('Paid')}</dt><dd>{formatMoney(result.paid, currency, locale)}</dd></div>}
  <div><dt>{t('Value today')}</dt><dd>{formatMoney(result.worth, currency, locale)}</dd></div>
  {paid && <div data-tone={signTone(Math.round(result.gain))}><dt>{t('Gain/loss')}</dt><dd>{formatSignedMoney(result.gain, currency, locale)}<small>{formatSignedPercent(Math.round(result.gain) === 0 ? 0 : result.percent, locale)}</small></dd></div>}
 </dl>;
}

/** A holding held in units: what was paid for it (two of quantity, unit price and total give the third), its current
 * price from the market, and the result of the two. */
function QuotedFields(props: StepProps & QuoteProps) {
 const { t } = useLanguage();
 const { draft, change, problems } = props, { entry } = draft;
 return <>
  <PurchaseFields {...props}/>
  <CurrentPriceField {...props}/>
  {entry.kind === 'Equity compensation' && <Field name="vesting" label={t('Vesting date')} problem={problems.vesting}>{() => <DatePicker value={entry.date} onChange={date => change({ ...draft, entry: { ...entry, date } })}/>}</Field>}
  <HoldingResult draft={draft}/>
 </>;
}

/** A Treasury bill or a bond: what was put in, what it earns, and the two dates it runs between. */
function InterestFields({ draft, change, problems, today }: AmountProps) {
 const { t } = useLanguage();
 const { entry } = draft, bill = entry.kind === 'Treasury bill';
 const set = (patch: Partial<Entry>) => change({ ...draft, entry: { ...entry, ...patch } });
 return <>
  <div className="form-grid">
   <Field name="value" label={`${t(bill ? 'Amount invested' : 'Face value')} (${entry.currency})`} problem={problems.value}>{aria => <FormattedNumberInput value={entry.amount} invalid={aria.invalid} describedBy={aria.describedBy} onValueChange={amount => set({ amount })}/>}</Field>
   <Field label={t(bill ? 'Annual yield (%)' : 'Coupon rate (%)')}>{() => <FormattedNumberInput value={entry.rate} required={false} max={1000} onValueChange={rate => set({ rate })}/>}</Field>
  </div>
  <div className="form-grid">
   <Field name="date" label={t('Purchase date')} problem={problems.date}>{() => <DatePicker value={entry.opened_on ?? today} max={today} onChange={opened_on => set({ opened_on })}/>}</Field>
   <Field name="maturity" label={t('Maturity date')} problem={problems.maturity}>{() => <DatePicker value={entry.date} min={entry.opened_on ?? today} onChange={date => set({ date })}/>}</Field>
  </div>
 </>;
}

/** Something valued by hand: one value, and from the record form's own fields whether it is counted in units and how
 * much of it the person owns. */
function ValuedFields({ draft, change, problems, disabled }: StepProps) {
 const { t } = useLanguage();
 const { entry } = draft;
 const setEntry = (next: Entry) => change({ ...draft, entry: next, pay: { ...draft.pay, paid: null } });
 const problem = problems.units ?? problems.unit ?? problems.ownership;
 return <>
  <Field name="value" label={`${t(entry.unit_label != null ? 'Value per unit' : 'Current value')} (${entry.currency})`} problem={problems.value}>{aria => <FormattedNumberInput value={entry.amount} invalid={aria.invalid} describedBy={aria.describedBy} onValueChange={amount => setEntry({ ...entry, amount })}/>}</Field>
  <div className="asset-owned" data-field={problems.units ? 'units' : problems.unit ? 'unit' : 'ownership'}>
   <OwnershipFields editing={entry} setEditing={setEntry} disabled={disabled} inlineProblem={false}/>
   {problem && <small role="alert" className="field-error">{t(problem.message)}</small>}
  </div>
 </>;
}

/** Step three: how much. Each kind shows only its own fields. */
export function AmountStep(props: AmountProps & QuoteProps & { currencies: string[] }) {
 const { t } = useLanguage();
 const { draft, currencies, onQuote } = props, kind = draft.entry.kind;
 const quoted = unitPricedKinds.includes(kind);
 return <section className="goal-setup-single">
  <h1>{t('How much?')}</h1>
  <CurrencyField {...props} currencies={currencies} onQuote={onQuote}/>
  {quoted ? <QuotedFields {...props}/> : simpleInterestKinds.includes(kind) ? <InterestFields {...props}/> : <ValuedFields {...props}/>}
 </section>;
}
