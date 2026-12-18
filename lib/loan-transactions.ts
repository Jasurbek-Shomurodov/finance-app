import type { Entry } from './finance';
import { loanCards, loanNameKey, loanPersonKinds } from './loan-cards';

/** The Transactions read's record columns (`planningReadFilters`, scope `budget`): every column, and what a payment
 * transaction was made for, through its mortgage payment or its Tracker event. `withLoanLinks` folds both into `loan_id`. */
export const loanLinkColumns = '*,loan_payment:mortgage_payments!mortgage_payment_id(mortgage_id),loan_event:investment_history!history_event_id(record_id)';

type LinkedRow = Entry & { loan_payment?: { mortgage_id?: string | null } | null; loan_event?: { record_id?: string | null } | null };

/** Each transaction with the loan, debt, mortgage or money lent it paid or came from (`loan_id`): its mortgage payment's
 * mortgage, its Tracker event's record, or the target of the account operation it belongs to. The read's embedded rows
 * are dropped, so nothing else sees them. A link to anything that is not a loan sets nothing. */
export function withLoanLinks(rows: readonly LinkedRow[], activity: readonly { id: string; target_id?: string | null }[] = []): Entry[] {
 const loans = new Set(rows.filter(row => (loanPersonKinds as readonly string[]).includes(row.kind)).map(row => row.id));
 const targets = new Map(activity.map(row => [row.id, row.target_id ?? null]));
 return rows.map(row => {
  const { loan_payment, loan_event, ...entry } = row;
  const linked = loan_payment?.mortgage_id ?? loan_event?.record_id ?? (row.operation_id ? targets.get(row.operation_id) : null) ?? null;
  return linked && linked !== row.id && loans.has(linked) ? { ...entry, loan_id: linked } : entry;
 });
}

/** One choice of the Transactions loan filter: a Loans & debts card (every record of one kind under one name), with how
 * many of the listed transactions belong to it. */
export type LoanChoice = { key: string; name: string; kind: string; count: number };

/** Which loan card a transaction belongs to, by the loan it is linked to, or else by a name that is exactly a loan's
 * name (spaces and case ignored) when only one card has that name. */
export function loanFinder(records: readonly Entry[]) {
 const loans = records.filter(record => (loanPersonKinds as readonly string[]).includes(record.kind));
 const cards = loanCards(loans, row => row), byId = new Map<string, string>(), byName = new Map<string, string | null>();
 for (const card of cards) {
  for (const row of card.rows) byId.set(row.id, card.key);
  const name = loanNameKey(card.name);
  byName.set(name, byName.has(name) ? null : card.key);
 }
 return {
  cards,
  keyOf: (record: Pick<Entry, 'loan_id' | 'name'>) => (record.loan_id ? byId.get(record.loan_id) : undefined) ?? byName.get(loanNameKey(record.name)) ?? null,
 };
}

/** The loan cards the filter offers: those with at least one of `transactions`, and any already chosen, by name. */
export function loanChoices(finder: ReturnType<typeof loanFinder>, transactions: readonly Entry[], chosen: readonly string[] = []): LoanChoice[] {
 const counts = new Map<string, number>();
 for (const record of transactions) { const key = finder.keyOf(record); if (key) counts.set(key, (counts.get(key) ?? 0) + 1); }
 return finder.cards.filter(card => counts.has(card.key) || chosen.includes(card.key))
  .map(card => ({ key: card.key, name: card.name, kind: card.kind, count: counts.get(card.key) ?? 0 }))
  .sort((a, b) => a.name.localeCompare(b.name) || a.kind.localeCompare(b.kind));
}

/** A transaction passes when no loan is chosen, or it belongs to one of the chosen cards. */
export const inLoanFilter = (chosen: readonly string[], key: string | null) => !chosen.length || (!!key && chosen.includes(key));
