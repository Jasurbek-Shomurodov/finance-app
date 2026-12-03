import { liabilities, type Entry } from './finance';
import { loanAccountKinds } from './loan-account';

/** The steps of Add loan or debt: which kind, what it is, how much and how it is repaid, and whether its money moved
 * through one of the person's accounts or it is a loan they had already. */
export type LoanStep = 'kind' | 'what' | 'amount' | 'money';
export const loanStepLabels: Record<LoanStep, string> = { kind: 'Kind', what: 'What', amount: 'How much', money: 'Account' };

/** A mortgage's money goes to the seller, never into the person's account, so it has no account step. */
export const loanSteps = (kind: string): LoanStep[] => loanAccountKinds.includes(kind) ? ['kind', 'what', 'amount', 'money'] : ['kind', 'what', 'amount'];

/** How a new loan's money moved: through one of the person's accounts, or not at all because the loan already existed. */
export type MoneyRoute = 'account' | 'existing' | null;

/** Why a step cannot move on yet, as the English message shown under it; empty when it can. */
export function loanStepProblem(entry: Entry, step: LoanStep, route: MoneyRoute): string {
 if (step === 'what') return entry.name.trim() ? '' : 'Enter a name.';
 if (step === 'amount') {
  if (!(entry.amount > 0)) return 'Enter an amount greater than zero.';
  if (entry.kind === 'Money lent') return !entry.lent_date ? 'Date lent is required.' : entry.date && entry.date < entry.lent_date ? 'Due date must not precede lending date.' : '';
  if (liabilities.includes(entry.kind) && !entry.date) return 'Enter the term or the final payment date.';
  if (liabilities.includes(entry.kind) && entry.opened_on && entry.date < entry.opened_on) return 'The final payment date cannot be before the start date.';
  return '';
 }
 if (step === 'money') {
  if (!route) return 'Choose whether the money moved through an account.';
  if (route === 'account' && !entry.lent_from) return 'Choose an account.';
 }
 return '';
}
