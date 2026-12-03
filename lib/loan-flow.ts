import { liabilities, type Entry } from './finance';
import { loanAccountKinds } from './loan-account';

/** The steps of Add loan or debt: which kind, then one page for the rest (3 December 2026: the person asked for fewer
 * steps than Kind, What, How much, Account). */
export type LoanStep = 'kind' | 'details';
export const loanSteps: readonly LoanStep[] = ['kind', 'details'];
export const loanStepLabels: Record<LoanStep, string> = { kind: 'Kind', details: 'Details' };

/** Whether the details ask where the money moved. A mortgage's money goes to the seller, never into the person's
 * account, so it is not asked. */
export const asksLoanAccount = (kind: string) => loanAccountKinds.includes(kind);

/** How a new loan's money moved: through one of the person's accounts, or not at all because the loan already existed. */
export type MoneyRoute = 'account' | 'existing' | null;

function termsProblem(entry: Entry): string {
 if (entry.kind === 'Money lent') return !entry.lent_date ? 'Date lent is required.' : entry.date && entry.date < entry.lent_date ? 'Due date must not precede lending date.' : '';
 if (!liabilities.includes(entry.kind)) return '';
 if (!entry.date) return 'Enter the term or the final payment date.';
 return entry.opened_on && entry.date < entry.opened_on ? 'The final payment date cannot be before the start date.' : '';
}

/** Why the details cannot be saved yet, as the English message shown under them, in the page's order: the name, the
 * amount, its dates, then where the money moved. Empty when they can. */
export function loanProblem(entry: Entry, route: MoneyRoute): string {
 if (!entry.name.trim()) return 'Enter a name.';
 if (!(entry.amount > 0)) return 'Enter an amount greater than zero.';
 const terms = termsProblem(entry);
 if (terms || !asksLoanAccount(entry.kind)) return terms;
 if (!route) return 'Choose whether the money moved through an account.';
 return route === 'account' && !entry.lent_from ? 'Choose an account.' : '';
}
