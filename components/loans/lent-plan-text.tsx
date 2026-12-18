"use client";
import { useDisplayMoney } from '@/components/display-money';
import { useLanguage } from '@/components/language-provider';
import { depositToday } from '@/lib/deposit-interest';
import type { Entry, RepayEvery } from '@/lib/finance';
import { formatDate, formatNumber } from '@/lib/format';
import { lentPlanFacts } from '@/lib/lent-plan';

const everyText: Record<RepayEvery, string> = { day: '{amount} every day', week: '{amount} every week', month: '{amount} every month' };

/** Money lent repaid in parts, as words: "$100 every month · Next: 18 January 2027 · Payments left: 21" for one loan, in
 * its own currency, and the nearest next repayment among several loans for a card. */
export function useLentPlan() {
 const { t, locale } = useLanguage();
 const { entered } = useDisplayMoney();
 const today = depositToday();
 const facts = (entry: Entry) => lentPlanFacts(entry, entry.amount, today);
 return {
  line(entry: Entry) {
   const plan = facts(entry);
   if (!plan) return null;
   return [t(everyText[plan.every], { amount: entered(plan.amount, entry.currency) }), plan.next && t('Next: {date}', { date: formatDate(plan.next, locale) }), t('Payments left: {count}', { count: formatNumber(plan.payments, locale, 0) })].filter(Boolean).join(' · ');
  },
  next(entries: readonly Entry[]) {
   const days = entries.map(entry => facts(entry)?.next).filter((day): day is string => !!day).sort();
   return days[0] ?? null;
  },
 };
}
