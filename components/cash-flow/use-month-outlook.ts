"use client";
import { useMemo } from 'react';
import { incomeStillExpected, monthOutlook, type MonthOutlook } from '@/lib/cash-flow-outlook';
import { depositToday } from '@/lib/deposit-interest';
import type { EarningSource } from '@/lib/earning-sources';
import { expectedSpending, type ExpectedBudget } from '@/lib/expected-spending';
import { convertAmount, marketRates, type MarketData } from '@/lib/market';
import { monthEnd } from '@/lib/calendar-days';
import { monthlyIncomeCards } from '@/lib/monthly-income-cards';
import { upcomingPayments, type PlanningData } from '@/lib/planning';
import { monthlyReview, type TransactionSplit } from '@/lib/transaction-tools';

type Input = { data: PlanningData; sources: EarningSource[]; splits: TransactionSplit[]; month: string; currency: string; market: MarketData | null;
 /** Budget as the projected cash reads it, so both expect the same spending; null while it is unknown. */budget: ExpectedBudget | null };

/** What the chosen month is still expected to bring (`monthOutlook`), from the records the page already holds: the same
 * income cards, review totals and open due dates its panels show. Null for a month that is not the running one. */
export function useMonthOutlook({ data, sources, splits, month, currency, market, budget }: Input): MonthOutlook | null {
 const today = depositToday();
 const rates = marketRates(market);
 return useMemo(() => {
  if (today.slice(0, 7) !== month) return null;
  const convert = (amount: number, from: string) => convertAmount(amount, from, currency, rates);
  const review = monthlyReview(data.records, splits, [], month, currency, today, data.activity, rates, data.investmentLinks);
  const known = !review.missing;
  // Mortgage months are read with the payments made, so a paid one owes no interest twice.
  const items = upcomingPayments(data.records, data.occurrences, today, monthEnd(month), data.debtPayments ?? []);
  const spending = expectedSpending({ budget: budget ?? { linesFor: () => ({ lines: [], missing: 0 }), spent: new Map() }, items, payments: data.debtPayments, month, today, currency, rates });
  return monthOutlook({
   month, today, received: known ? review.received : null, spent: known ? review.spent : null, billsDue: spending.bills, budgetLeft: budget ? spending.left : null,
   incomeExpected: incomeStillExpected(monthlyIncomeCards(data.records, month, sources, today, rates), convert),
  });
 }, [data, sources, splits, month, currency, rates, today, budget]);
}
