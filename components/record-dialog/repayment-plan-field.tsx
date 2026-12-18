"use client";
import { useState } from 'react';
import { useLanguage } from '@/components/language-provider';
import { Field, FieldRow } from '@/components/presentation-foundation/field-row';
import { FormattedNumberInput } from '@/components/presentation-foundation/formatted-number-input';
import { Segmented } from '@/components/presentation-foundation/segmented';
import type { Entry, RepayEvery } from '@/lib/finance';
import { repayEveryOptions } from '@/lib/lent-plan';

const everyLabels: Record<RepayEvery, string> = { day: 'Every day', week: 'Every week', month: 'Every month' };

/** Money lent repaid in parts: how much comes back each day, week or month (migration 179). Left empty, the loan has
 * no plan; the parts that come back are still recorded with Receive. */
export function RepaymentPlanField({ entry, disabled, onChange }: { entry: Entry; disabled?: boolean; onChange: (plan: Pick<Entry, 'repay_amount' | 'repay_every'>) => void }) {
 const { t } = useLanguage();
 const [every, setEvery] = useState<RepayEvery>(entry.repay_every ?? 'month');
 const amount = Number(entry.repay_amount) || 0;
 const set = (next: number, period = every) => onChange(next > 0 ? { repay_amount: next, repay_every: period } : { repay_amount: null, repay_every: null });
 return <FieldRow className="repayment-plan-field">
  <Field label={t('Repaid in parts (optional)')}><FormattedNumberInput key={entry.id + ':repay'} value={amount} required={false} max={1e15} ariaLabel={t('Repaid in parts (optional)')} onValueChange={value => set(value)}/></Field>
  <Field label={t('How often')} group fit><Segmented label={t('How often')} value={every} onChange={period => { if (disabled) return; setEvery(period); set(amount, period); }} options={repayEveryOptions.map(value => ({ value, label: t(everyLabels[value]) }))}/></Field>
 </FieldRow>;
}
