import { budgetKey, expenses, monthlyMortgageInterest, type BudgetLine } from './finance';
import { convertAmount } from './market';
import type { DebtPayment, DueItem } from './planning';

type Rates = number | Record<string, number> | undefined;

/** Budget as every expectation reads it, in the display currency: each month's spending lines with the count of budgets
 * no rate converts, and this month's spending so far per category key. `unknown` holds the categories with spending no
 * rate converts: what is left of their budget is unknown, never too much. */
export type ExpectedBudget = { linesFor: (month: string) => { lines: BudgetLine[]; missing: number }; spent: ReadonlyMap<string, number>; unknown?: ReadonlySet<string> };

type Input = { budget: ExpectedBudget; /** Open due dates (`upcomingPayments`), overdue ones included. */ items: readonly DueItem[]; /** Loan payments made: a mortgage's interest is budgeted where its latest payment is filed. */ payments?: readonly DebtPayment[]; month: string; today: string; currency: string; rates: Rates };

type Bill = { amount: number; currency: string; key: string };

/** The budget key a mortgage's next payment is filed under: its latest payment's (migration 164), else Other expense. */
const mortgageKey = (id: string, payments: readonly DebtPayment[]) => payments.filter(payment => payment.record_id === id && payment.category).sort((a, b) => b.date.localeCompare(a.date))[0]?.category ?? 'Other expense';

/** The spending of `month` that is owed and not paid yet, overdue included: scheduled bills, and the interest in mortgage
 * payments not made yet. Loan payments and mortgage principal are transfers, not spending (lib/spending.ts). */
function openBills(items: readonly DueItem[], month: string, payments: readonly DebtPayment[] = []): Bill[] {
 return items.filter(item => item.date.slice(0, 7) === month).flatMap(({ type, record, amount }) =>
  type === 'scheduled' && expenses.includes(record.kind) ? [{ amount: Number(amount), currency: record.currency, key: budgetKey(record) }]
  : type === 'installment' && record.kind === 'Mortgage' ? [{ amount: monthlyMortgageInterest(record), currency: record.currency, key: mortgageKey(record.id, payments) }] : []);
}

/** The one rule for spending a month still expects beyond its bills; Cash flow's Other expected spending and the
 * projected cash (Forecast, the Dashboard's below-zero warning) both read it. Each budget is expected to be spent in full: what is
 * left of it after this month's spending so far and the bills of its categories still to pay, never below zero. One
 * category's overspending or spending without a budget never uses up another's. `missing` counts the budgets whose rest is
 * unknown for want of a rate: they are left out of `lines`, never counted as zero or twice. */
export function budgetsLeft({ budget, items, payments, month, today, currency, rates }: Input) {
 const { lines, missing } = budget.linesFor(month), current = month === today.slice(0, 7), bills = openBills(items, month, payments);
 const left: { line: BudgetLine; amount: number }[] = [];
 let unknown = missing;
 for (const line of lines) {
  let amount = line.amount - (current ? line.categoryKeys.reduce((sum, key) => sum + (budget.spent.get(key) ?? 0), 0) : 0), known = !(current && line.categoryKeys.some(key => budget.unknown?.has(key)));
  for (const bill of bills) {
   if (!line.categoryKeys.includes(bill.key)) continue;
   const value = convertAmount(bill.amount, bill.currency, currency, rates);
   if (value === null) known = false; else amount -= value;
  }
  if (!known) unknown++;
  else if (amount > 0) left.push({ line, amount });
 }
 return { lines: left, missing: unknown };
}

/** What is still to pay in `month` (`openBills`), converted and added; null when a rate is missing. */
export function billsStillDue(items: readonly DueItem[], month: string, convert: (amount: number, currency: string) => number | null): number | null {
 return openBills(items, month).reduce<number | null>((sum, bill) => { const value = convert(bill.amount, bill.currency); return sum === null || value === null ? null : sum + value; }, 0);
}

/** What the running month still expects to spend: the bills, and what is left of the budgets beside them. */
export function expectedSpending(input: Input): { bills: number | null; left: number | null } {
 const { lines, missing } = budgetsLeft(input);
 return { bills: billsStillDue(input.items, input.month, (amount, from) => convertAmount(amount, from, input.currency, input.rates)), left: missing ? null : lines.reduce((sum, { amount }) => sum + amount, 0) };
}
