import { accountChanges, type DrillContext } from './cash-flow-drill';
import { cashBalances } from './cash-flow-balance';
import { add } from './cash-flow-drill-base';
import { liabilities, type Entry } from './finance';

/** Where a period's left over sits, by the kind of place it went; each name is a label every locale already has. */
export type LeftOverGroup = 'Cash' | 'Deposits' | 'Investments' | 'Money lent' | 'Debt payments' | 'No account' | 'Not traced';
/** One kind of place and how much of the left over went there (signed: below zero, money was taken from it). */
export type LeftOverPart = { group: LeftOverGroup; amount: number; /** Cash only: what the cash accounts hold together, in the running month. */balance?: number };

/** The kind of place an account, holding or debt is ('' is income and spending recorded against no account). */
function groupOf(key: string, byId: Map<string, Entry>): LeftOverGroup {
 if (!key) return 'No account';
 const kind = byId.get(key)?.kind;
 if (!kind || kind === 'Cash') return 'Cash';
 if (kind === 'Deposit') return 'Deposits';
 if (kind === 'Money lent') return 'Money lent';
 return liabilities.includes(kind) ? 'Debt payments' : 'Investments';
}

/** Where income less spending went in the period: how much each kind of place grew (cash accounts, deposits,
 * investments, money lent, debts paid down) or was drawn on, from the same flows as the savings Sankey. What the records
 * cannot explain (transfer fees, exchange differences) is "Not traced", so the parts add up to `savings`. Null when a
 * flow has no rate, since its share could not be placed; in the running month Cash also carries its balance, so its change is not read as one. Parts under half a unit are left out. Largest first. */
export function leftOverParts(savings: number, context: DrillContext): LeftOverPart[] | null {
 const { changes, missing } = accountChanges(context);
 if (missing) return null;
 const byId = new Map((context.data.records as Entry[]).map(record => [record.id, record]));
 const sums = new Map<string, number>();
 let traced = 0;
 for (const [key, value] of changes) { add(sums, groupOf(key, byId), value); traced += value; }
 add(sums, 'Not traced', savings - traced);
 const balances = cashBalances(context), held = balances?.size ? [...balances.values()].reduce((sum, amount) => sum + amount, 0) : undefined;
 return [...sums].filter(([, amount]) => Math.abs(amount) >= .5)
  .map(([group, amount]) => ({ group: group as LeftOverGroup, amount, ...(group === 'Cash' && held !== undefined ? { balance: held } : {}) }))
  .sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount));
}
