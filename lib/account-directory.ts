import type { Entry } from './finance';
import type { PlanningData } from './planning';

/** Cash accounts outside an investment account, and deposits: the accounts that hold a balance of their own. */
export const balanceAccounts = (records: readonly Entry[]) => records.filter(record => (record.kind === 'Cash' && !record.holding_account_id) || record.kind === 'Deposit');

/** Stocks and crypto not yet placed in an investment account. */
export const unassignedHoldings = (records: readonly Entry[]) => records.filter(record => ['Stock', 'Crypto'].includes(record.kind) && !record.holding_account_id);

/** What the savings goals of a cash account hold of its balance; archived goals hold nothing. */
export const allocatedToGoals = (goals: PlanningData['goals'], accountId: string) => goals.filter(goal => goal.account_id === accountId && !goal.archived).reduce((sum, goal) => sum + Number(goal.allocated), 0);

/** Records with their accounts in the person's order: the saved Accounts order first, then the rest as they were
 * created. Only account positions change, so every account picker lists them in one order. */
export function inAccountOrder<T extends Entry>(records: readonly T[], ids: readonly string[]): T[] {
 const accounts = new Set<Entry>(balanceAccounts(records));
 const position = new Map(ids.map((id, index) => [id, index]));
 const created = (record: Entry) => (record as { created_at?: string }).created_at ?? '';
 const sorted = [...accounts].sort((a, b) => (position.get(a.id) ?? Infinity) - (position.get(b.id) ?? Infinity) || created(a).localeCompare(created(b)));
 let next = 0;
 return records.map(record => accounts.has(record) ? sorted[next++] as T : record);
}
