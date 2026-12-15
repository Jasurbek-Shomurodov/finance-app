import type { Entry } from './finance';
import { recordDay } from './record-filters';

/** A borrower group as it groups loans: spaces trimmed, case ignored. No name is no group. */
export const borrowerKey = (name: string | null | undefined) => name?.trim().toLocaleLowerCase() || null;

/** The borrower groups money lent already names, each once (first spelling wins), in alphabetical order. */
export function borrowers(records: readonly Entry[]): string[] {
 const names = new Map<string, string>();
 for (const record of records) {
  const key = record.kind === 'Money lent' ? borrowerKey(record.borrower_group) : null;
  if (key && !names.has(key)) names.set(key, record.borrower_group!.trim());
 }
 return [...names.values()].sort((a, b) => a.localeCompare(b));
}

export type LendingItem<T> = { row: T } | { borrower: string; rows: T[] };

/** A loan, debt or loan to someone with nothing left to pay or collect: it reads as settled and sits after the open ones. */
export const settled = (entry: Pick<Entry, 'amount'>) => Number(entry.amount) <= 0;

/** A list with money lent of the same borrower group gathered under one heading, placed where the group's first loan
 * was. A group with one loan, a loan without a group and every other record stay rows of their own. Settled records
 * keep their order but follow the open ones, so a borrower group with an open loan stays among the open rows. */
export function lendingSequence<T>(listed: readonly T[], entryOf: (row: T) => Entry): LendingItem<T>[] {
 const rows = [...listed.filter(row => !settled(entryOf(row))), ...listed.filter(row => settled(entryOf(row)))];
 const keyOf = (row: T) => { const entry = entryOf(row); return entry.kind === 'Money lent' ? borrowerKey(entry.borrower_group) : null; };
 const counts = new Map<string, number>();
 for (const row of rows) { const key = keyOf(row); if (key) counts.set(key, (counts.get(key) ?? 0) + 1); }
 const groups = new Map<string, { borrower: string; rows: T[] }>(), items: LendingItem<T>[] = [];
 for (const row of rows) {
  const key = keyOf(row);
  if (!key || counts.get(key)! < 2) { items.push({ row }); continue; }
  let group = groups.get(key);
  if (!group) { group = { borrower: entryOf(row).borrower_group!.trim(), rows: [] }; groups.set(key, group); items.push(group); }
  group.rows.push(row);
 }
 return items;
}

/** A list split into one section per month, in the list's order. The month is the day the list sorts by: the lent date
 * for money lent and the start date for the rest, else the due date; borrowers gather within their month. */
export function lendingMonths<T>(rows: readonly T[], entryOf: (row: T) => Entry) {
 const months = new Map<string, T[]>();
 for (const row of rows) {
  const month = recordDay(entryOf(row))?.slice(0, 7) ?? '';
  months.set(month, [...months.get(month) ?? [], row]);
 }
 return [...months].map(([month, list]) => ({ month, rows: list, items: lendingSequence(list, entryOf) }));
}

/** The kinds Loans & debts lists apart, in order, each under its own heading: what you owe by kind, then what you are owed. */
export const loanKindGroups = [{ kind: 'Mortgage', label: 'Mortgages' }, { kind: 'Loan', label: 'Loans' }, { kind: 'Debt', label: 'Debts' }, { kind: 'Money lent', label: 'Owed to you' }] as const;

/** A list split by kind (`loanKindGroups`), in the list's order within each; a kind with nothing is left out. */
export function lendingKinds<T>(rows: readonly T[], entryOf: (row: T) => Entry) {
 return loanKindGroups.map(group => ({ ...group, rows: rows.filter(row => entryOf(row).kind === group.kind) })).filter(group => group.rows.length > 0);
}
