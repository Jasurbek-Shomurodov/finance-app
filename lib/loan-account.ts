import type { HistoryEvent } from './investment-history';

/** The records whose money moves through a cash account: money lent leaves one, a loan or debt taken lands in one. */
export const loanAccountKinds: readonly string[] = ['Money lent', 'Loan', 'Debt'];

/** A loan's opening as Edit record shows it: the amount it opened with, the day, and the cash account that amount moved
 * through (`linked`, in the account's own currency), or null when it moved through none. */
export type LoanOpening = { amount: number; day: string; linked: { account: string; amount: number; currency: string } | null };

type Event = Pick<HistoryEvent, 'id' | 'event_type' | 'occurred_on' | 'balance' | 'account_link'> & { amount: number | null };

/** Read from the record's tracker history, oldest first. Money lent from an account, or a loan received into one, is
 * saved as an opening of zero and an addition carrying the record's own id, linked to the account (migrations 121 and
 * 177); any other record opens with its first balance. */
export function loanOpening(recordId: string, events: readonly Event[]): LoanOpening {
 const link = events.find(event => event.id === recordId && event.event_type === 'contribution' && event.account_link);
 if (link?.account_link) return { amount: Number(link.amount ?? 0), day: link.occurred_on, linked: { account: link.account_link.account_id, amount: Math.abs(Number(link.account_link.amount)), currency: link.account_link.account_currency ?? '' } };
 const first = events.find(event => event.balance !== null && event.balance !== undefined);
 return { amount: first ? Number(first.balance) : 0, day: first?.occurred_on ?? '', linked: null };
}
