import { monthEnd } from './calendar-days';
import type { DrillContext, DrillNode, DrillTarget } from './cash-flow-drill-types';
import type { Share } from './cash-flow-report';
import { assets, liabilities, type Entry } from './finance';
import { cashFlowItems, type CashFlowItem } from './spending';
import { categoryName } from './transaction-categories';
import { transactionsHref, type TransactionLink } from './transaction-list';

/** Helpers every Cash flow drill-down view shares (`cash-flow-drill`, `cash-flow-group`, `cash-flow-principal`…). */
export const add = (totals: Map<string, number>, key: string, amount: number) => totals.set(key, (totals.get(key) ?? 0) + amount);
export const shares = (totals: Map<string, number>): Share[] => [...totals].filter(([, amount]) => amount > 0).map(([key, amount]) => ({ key, amount, share: 0 })).sort((a, b) => b.amount - a.amount || a.key.localeCompare(b.key));
/** The period's first day and its last day so far. */
export function span(months: string[], today: string) {
 const last = months.at(-1) ?? today.slice(0, 7), end = monthEnd(last);
 return { from: (months[0] ?? last) + '-01', to: today < end ? today : end };
}

export type Item = CashFlowItem<Entry>;
/** The payer or merchant a transaction is grouped under: its name, else its category; a Tracker expense has neither. */
export const merchantOf = (item: Item, t: (key: string) => string) => item.record ? item.record.name.trim() || t(item.record.kind) : t('Other expense');
/** What a payer or merchant group reads as. Transactions without a name share their general category's group; when all of
 * them in the period have the same added category, the group reads as that one. Otherwise it reads as its key, so a
 * name never covers transactions of another category. Only the name: groups and their amounts stay as `merchantOf`
 * makes them, and it is told from the same transactions the group opens. */
export function merchantNames(income: boolean, { data, splits, months, today, t }: DrillContext): (key: string) => string {
 const { from, to } = span(months, today), names = new Map<string, string>();
 for (const item of cashFlowItems(data.records as Entry[], from, to, { splits, investmentLinks: data.investmentLinks })) {
  if (item.income !== income) continue;
  const key = merchantOf(item, t), record = item.record;
  // Spending split over other categories is not all the record's own, so it keeps the general name.
  const own = record && (income || item.parts.every(part => part.category === record.custom_category_id));
  const name = record?.name.trim() || (own ? categoryName(record, data.categories ?? [], t) : key);
  names.set(key, (names.get(key) ?? name) === name ? name : key);
 }
 return key => names.get(key) ?? key;
}
/** The account a transaction was recorded against, or the account of the operation that made it; '' for none. */
export const accountOf = (item: Item, activityAccount: Map<string, string>) => (item.record ? item.record.account_id ?? activityAccount.get(item.record.id) : item.link?.account_id) ?? '';
/** A category node; a tap on it opens that category's Sankey. */
export const categoryNode = (key: string, income: boolean, context: DrillContext): DrillNode => ({ name: (context.label ?? context.t)(key), kind: income ? 'income' : 'expense', open: { side: income ? 'income' : 'expense', key } });

/** Where money is kept to spend: cash and deposits. Any other asset is a holding (stocks, crypto, bonds, property…). */
const balanceKinds = new Set(['Cash', 'Deposit']);
const nodeKind = (record: Entry | undefined): DrillNode['kind'] => !record ? 'account' : liabilities.includes(record.kind) ? 'debt' : assets.includes(record.kind) && !balanceKinds.has(record.kind) ? 'holding' : 'account';
/** The node for an account, holding or debt; a tap on it opens that account's own Sankey. */
export function accountNode(key: string, byId: Map<string, Entry>, t: (key: string) => string): DrillNode {
 // Transactions recorded against no account open together, as if they were one.
 if (!key) return { name: t('No account'), kind: 'untraced', open: { side: 'account', key } };
 const record = byId.get(key);
 return { name: record?.name.trim() || t(record?.kind ?? 'Other'), kind: nodeKind(record), open: { side: 'account', key } };
}

/** The page a view's own node opens, so every node of every Sankey responds: an account's on Accounts, a holding's on
 * Investments, a debt's on Loans & debts, and transactions (no account, a category, a merchant) on Transactions. */
export const pageOf = (kind: DrillNode['kind'] | 'transactions'): DrillTarget => ({ side: 'link', href: kind === 'holding' ? '/assets' : kind === 'debt' ? '/loans-debts' : kind === 'account' ? '/assets' : kind === 'savings' ? '/goals' : '/transactions' });
/** Transactions filtered to what a view's own node shows (a merchant by search, a category, income or spending) over the
 * view's period, so the list opens on exactly those transactions. */
export const transactionsOf = (link: TransactionLink, context: Pick<DrillContext, 'months' | 'today'>): DrillTarget => ({ side: 'link', href: transactionsHref({ ...link, range: span(context.months, context.today) }) });
