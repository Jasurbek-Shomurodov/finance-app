import { liabilities, type Entry } from './finance';
import { settled } from './lending-groups';

/** One card of the Loans & debts grid: every record of one kind under one name (spaces and case ignored), so eight
 * loans to Uncle Sherzod read as one card with what he owes in all. `rows` keep the list's order. */
export type LoanCard<T> = { key: string; name: string; kind: string; rows: T[] };

/** A name as the grid gathers it: spaces trimmed and squeezed, case ignored. */
export const loanNameKey = (name: string) => name.trim().replace(/\s+/g, ' ').toLocaleLowerCase();

/** The kinds whose records are renamed together, one person at a time (`rename_loan_person`, migration 178). */
export const loanPersonKinds = ['Money lent', 'Loan', 'Debt', 'Mortgage'] as const;

/** A name as it is saved: spaces trimmed and squeezed. */
export const cleanPersonName = (name: string) => name.trim().replace(/\s+/g, ' ');

/** Every record of `kind` under the name `from` (spaces and case ignored) renamed to `to`, as the database does it in
 * `rename_loan_person`; `changed` counts the records whose name changed. */
export function renameLoanPerson(records: Entry[], kind: string, from: string, to: string) {
 const key = loanNameKey(from), next = cleanPersonName(to);
 let changed = 0;
 const renamed = records.map(record => {
  if (record.kind !== kind || loanNameKey(record.name) !== key || record.name === next) return record;
  changed++;
  return { ...record, name: next };
 });
 return { changed, records: renamed };
}

/** The list's records gathered into cards, one per kind and name, each placed where its first record was. A mortgage and
 * money lent under the same name stay two cards, since one is owed and the other is owed to you. */
export function loanCards<T>(rows: readonly T[], entryOf: (row: T) => Entry, nameOf: (row: T) => string = row => entryOf(row).name): LoanCard<T>[] {
 const cards = new Map<string, LoanCard<T>>();
 for (const row of rows) {
  const entry = entryOf(row), name = nameOf(row), key = entry.kind + '|' + loanNameKey(name);
  const card = cards.get(key);
  if (card) card.rows.push(row);
  else cards.set(key, { key, name: name.trim(), kind: entry.kind, rows: [row] });
 }
 return [...cards.values()];
}

/** The day a record began: the start date of what you owe, the day the money was lent for money lent. */
export const loanBegan = (entry: Pick<Entry, 'kind' | 'opened_on' | 'lent_date'>) => (liabilities.includes(entry.kind) ? entry.opened_on : entry.lent_date) || null;

/** What a card says under its total: the nearest due date among its open records, the first day one of them began,
 * and how many are paid off. A date nothing carries is null. */
export function loanCardFacts(entries: readonly Entry[]) {
 const open = entries.filter(entry => !settled(entry));
 const due = open.map(entry => entry.date).filter(Boolean).sort()[0] ?? null;
 const began = entries.map(loanBegan).filter((day): day is string => !!day).sort()[0] ?? null;
 return { due, began, paid: entries.length - open.length };
}

/** A card's records as its details list them: the newest first by the day they began (undated last), so the latest loan
 * to someone is at the top. */
export function loanCardRows<T>(rows: readonly T[], entryOf: (row: T) => Entry): T[] {
 return [...rows].sort((a, b) => (loanBegan(entryOf(b)) ?? '').localeCompare(loanBegan(entryOf(a)) ?? ''));
}
