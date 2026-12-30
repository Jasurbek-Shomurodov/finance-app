"use client";
import { useLanguage } from '@/components/language-provider';
import { FormattedNumberInput } from '@/components/presentation-foundation/formatted-number-input';
import { HintedLabel } from '@/components/presentation-foundation/hinted-label';

/** The balance an account should reach, in its own currency; left empty, the account has no goal (migration 184). */
export function AccountGoalField({ account, onChange }: { account: { id: string; currency: string; goal_amount?: number | null }; onChange: (goal: number | null) => void }) {
 const { t } = useLanguage();
 return <HintedLabel label={`${t('Goal (optional)')} ${account.currency}`} hint={t('The balance you want this account to reach. Its card shows how close it is.')}><FormattedNumberInput key={account.id + ':goal'} value={account.goal_amount ?? 0} required={false} max={1e15} onValueChange={value => onChange(value > 0 ? value : null)}/></HintedLabel>;
}
