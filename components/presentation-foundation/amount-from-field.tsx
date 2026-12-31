"use client";
import { NativeSelect } from '@/components/ui/native-select';
import { useLanguage } from '@/components/language-provider';
import { depositToday } from '@/lib/deposit-interest';
import { formatMonthYear } from '@/lib/format';
import { amountChanged, amountMonth, amountMonths, type AmountDraft, type EarlierAmount } from '@/lib/schedule-amounts';

type Amounts = { amount: number; currency: string; date?: string | null; earlier_amounts?: readonly EarlierAmount[] | null };

/** The month a saved schedule's new amount starts, shown once the amount differs from what its month had. It starts on the
 * month the form was opened from; the months before keep their amount, and the schedule's first month changes them all. */
export function AmountFromField({ draft, stored, disabled = false, onChange }: { draft: { amount: number; currency: string } & AmountDraft; stored?: Amounts; disabled?: boolean; onChange: (month: string) => void }) {
 const { t, locale } = useLanguage();
 if (!stored?.date || !draft.shown_month || !amountChanged(draft, stored)) return null;
 const months = amountMonths(stored.date, draft.shown_month, depositToday()), month = amountMonth(draft)!;
 return <label>{t('New amount from')}<NativeSelect value={month < months[0] ? months[0] : month} disabled={disabled} onChange={event => onChange(event.target.value)}>
  {months.map(value => <option key={value} value={value}>{formatMonthYear(value, locale)}</option>)}
 </NativeSelect></label>;
}
