import { expenses, income, type Entry } from './finance';

/** A name past transactions were saved under, with how many expenses and how many income transactions carry it. */
export type TransactionName = { name: string; expense: number; income: number };
type Named = Pick<Entry, 'name' | 'kind'> & Partial<Pick<Entry, 'frequency'>>;

const categoryKeys = new Set<string>([...income, ...expenses]);
const normalize = (name: string) => name.trim().replace(/\s+/g, ' ');
const key = (name: string) => normalize(name).toLowerCase();

/** The names one-time income and expenses were saved under, most used first. A transaction saved without a name keeps
 * its category's key, which is not a name anyone typed, so it is left out; names differing only in case or spacing are
 * one name, shown as first met. */
export function countTransactionNames(rows: readonly Named[]): TransactionName[] {
 const names = new Map<string, TransactionName>();
 for (const row of rows) {
  const direction = income.includes(row.kind) ? 'income' : expenses.includes(row.kind) ? 'expense' : null;
  const name = normalize(row.name ?? '');
  if (!direction || (row.frequency && row.frequency !== 'Once') || !name || categoryKeys.has(name)) continue;
  const found = names.get(key(name)) ?? { name, expense: 0, income: 0 };
  found[direction]++;
  names.set(key(name), found);
 }
 return [...names.values()].sort((a, b) => b.expense + b.income - a.expense - a.income || a.name.localeCompare(b.name));
}

/** The names a rule's name field offers for what was typed: those containing it, in the rule's direction, the exact
 * name first and then the most used. Nothing until something is typed. */
export function suggestedTransactionNames(names: readonly TransactionName[], typed: string, direction: 'expense' | 'income' | 'any', limit = 8): Array<{ name: string; count: number }> {
 const query = key(typed);
 if (!query) return [];
 return names
  .map(item => ({ name: item.name, count: direction === 'any' ? item.expense + item.income : item[direction] }))
  .filter(item => item.count > 0 && key(item.name).includes(query))
  .sort((a, b) => Number(key(b.name) === query) - Number(key(a.name) === query) || b.count - a.count || a.name.localeCompare(b.name))
  .slice(0, limit);
}
