"use client";
import { useState } from 'react';
import { Check, ChevronDown, Landmark } from 'lucide-react';
import { useLanguage } from '@/components/language-provider';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { formatNumber } from '@/lib/format';
import type { LoanChoice } from '@/lib/loan-transactions';

/** Transactions filter by loan or debt: one choice per Loans & debts card (a mortgage, or everything lent to one person),
 * any mix of them. Nothing chosen shows everything. */
export function LoanFilter({ choices, value, onChange }: { choices: readonly LoanChoice[]; value: readonly string[]; onChange: (value: string[]) => void }) {
 const { t, locale } = useLanguage();
 const [open, setOpen] = useState(false);
 const chosen = choices.filter(choice => value.includes(choice.key));
 const label = !chosen.length ? t('All loans & debts') : chosen.length === 1 ? chosen[0].name : t('{count} selected', { count: formatNumber(chosen.length, locale, 0) });
 const toggle = (key: string) => onChange(value.includes(key) ? value.filter(item => item !== key) : [...value, key]);
 return <Popover open={open} onOpenChange={setOpen}>
  <PopoverTrigger asChild><button type="button" className="business-filter-trigger" aria-label={t('Filter by loan or debt')} data-active={chosen.length > 0 || undefined}><Landmark size={16} aria-hidden="true"/><span>{label}</span><ChevronDown size={15} aria-hidden="true"/></button></PopoverTrigger>
  <PopoverContent className="business-filter-popover loan-filter-popover" align="start">
   <ul role="listbox" aria-multiselectable="true" aria-label={t('Filter by loan or debt')}>
    <li role="option" aria-selected={!chosen.length}><button type="button" onClick={() => onChange([])}><span className="business-filter-all" aria-hidden="true"/><span>{t('All loans & debts')}</span>{!chosen.length && <Check size={15} aria-hidden="true"/>}</button></li>
    {choices.map(choice => <li key={choice.key} role="option" aria-selected={value.includes(choice.key)}>
     <button type="button" onClick={() => toggle(choice.key)}><span className="loan-filter-name"><span>{choice.name}</span><small>{t(choice.kind)} · {formatNumber(choice.count, locale, 0)}</small></span>{value.includes(choice.key) && <Check size={15} aria-hidden="true"/>}</button>
    </li>)}
   </ul>
  </PopoverContent>
 </Popover>;
}
