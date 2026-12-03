import type { Entry } from './finance';
import type { PlanningData } from './planning';
import { isHolding } from './asset-movements';
import { enteredCashMove, type accountActivityPage } from './account-activity-page';
import { newestRecordFirst } from './record-dates';
import { operationLabels } from './account-story';
import { signedAmount } from './transaction-list';

/** What a row of Recent activity is filed under: `label` is a translation key unless `named` (an added category's own
 * name); `icon` is what `CategoryIcon` resolves (a built-in kind, or an added category's name). */
export type ActivityCategory = { label: string; named?: boolean; icon: string };

/** One line of Accounts › Recent activity, told from the side of the account in `account`: what it was (`name`, or the
 * translation key `nameKey`), its category, the account it went through, and
 * by how much that account moved. `amount` is signed (money in is positive, money out negative) in `currency`, the
 * currency it was entered in; `units`, when set, is a holding whose quantity the amount counts instead. `balance` is
 * that account's balance right after, where the records keep it. `record` is the transaction a click opens. */
export type ActivityRow = { id: string; date: string; created_at?: string | null; name: string; nameKey?: string; notes?: string;
 category: ActivityCategory; account: string; amount: number | null; currency: string; units?: Entry;
 balance?: { amount: number; currency: string }; record?: Entry };

type Page = ReturnType<typeof accountActivityPage>;
type Operation = PlanningData['activity'][number];
type Movement = NonNullable<PlanningData['movements']>[number];
type CashLink = NonNullable<PlanningData['investmentLinks']>[number];

/** The category an operation files under: a mortgage payment and a repayment under what they paid, the rest by what they did. */
const operationCategory: Record<string, string> = { transfer: 'Transfer', reconcile: 'Balance correction', repayment: 'Repayment', mortgage: 'Mortgage payment' };
const movementCategory: Record<Movement['kind'], string> = { transfer: 'Transfer', buy: 'Buy', sell: 'Sell / convert holding', interest: 'Interest' };
const finite = (value: unknown) => value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value));

/** Builds the rows of one page of Recent activity, newest first across every kind, so nothing splits into sections. */
export function activityRows(page: Pick<Page, 'activity' | 'movements' | 'cashFlow'>, data: Pick<PlanningData, 'records' | 'closed' | 'categories'>, fallback: string): ActivityRow[] {
 const records = new Map([...data.records, ...(data.closed ?? [])].map(record => [record.id, record]));
 const nameOf = (id: string | null | undefined) => (id && records.get(id)?.name) || '';
 const unitOf = (id: string | null | undefined) => (id && records.get(id)?.currency) || fallback;
 const categories = new Map(data.categories.map(category => [category.id, category.name]));
 const rows: ActivityRow[] = [
  ...page.activity.map(row => operationRow(row, { nameOf, unitOf, records })),
  ...page.movements.map(row => movementRow(row, records, fallback)),
  ...page.cashFlow.map(item => item.kind === 'records' ? transactionRow(item.row, nameOf, categories) : cashLinkRow(item.row, records, fallback)),
 ];
 return rows.sort(newestRecordFirst);
}

/** A transaction booked to an account: its own name, its category and the amount as it was entered. */
function transactionRow(record: Entry, nameOf: (id: string | null | undefined) => string, categories: Map<string, string>): ActivityRow {
 const custom = record.custom_category_id ? categories.get(record.custom_category_id) : undefined;
 return { id: record.id, date: record.date, created_at: record.created_at, name: record.name, notes: record.notes || undefined,
  category: custom ? { label: custom, named: true, icon: custom } : { label: record.kind, icon: record.kind },
  account: nameOf(record.account_id), amount: signedAmount(record), currency: record.currency, record };
}

/** A transfer, reconciliation, repayment or mortgage payment: by how much the account's balance moved, and where it stood after. */
function operationRow(row: Operation, { nameOf, unitOf, records }: { nameOf: (id: string | null) => string; unitOf: (id: string | null) => string; records: Map<string, Entry> }): ActivityRow {
 const target = row.target_id ? records.get(row.target_id) : undefined, currency = unitOf(row.account_id);
 const kept = finite(row.before_balance) && finite(row.after_balance);
 // What the account kept tells the move best (a repayment of money lent comes in); without it, what the operation paid out.
 const amount = kept ? Number(row.after_balance) - Number(row.before_balance) : row.action === 'reconcile' ? null : -(Number(row.amount) + (row.action === 'mortgage' ? Number(row.fee) || 0 : 0));
 const icon = row.action === 'mortgage' ? 'Mortgage' : row.action === 'repayment' && target ? target.kind : 'Cash';
 return { id: row.id, date: row.occurred_on, created_at: row.created_at, name: target?.name ?? '', nameKey: target ? undefined : operationLabels[row.action] ?? row.action,
  notes: row.notes || undefined, category: { label: operationCategory[row.action] ?? row.action, icon }, account: nameOf(row.account_id),
  amount, currency,
  balance: finite(row.after_balance) ? { amount: Number(row.after_balance), currency } : undefined };
}

/** Money or a holding moved between two of the person's accounts, told from the side that holds money: what left a cash
 * account for a purchase, what reached it from a sale, what a deposit earned. */
function movementRow(row: Movement, records: Map<string, Entry>, fallback: string): ActivityRow {
 const source = row.kind === 'interest' ? undefined : records.get(row.source_id ?? ''), target = records.get(row.target_id);
 const incoming = !source || isHolding(source);
 const [side, other] = incoming ? [target, source] : [source, target];
 const shown = side ?? other;
 return { id: row.id, date: row.occurred_on, created_at: row.created_at, name: (other ?? side)?.name ?? '', notes: row.notes || undefined,
  category: { label: movementCategory[row.kind], icon: (other ?? side)?.kind ?? 'Cash' }, account: side?.name ?? '',
  amount: incoming ? Number(row.received) : -Number(row.sent), currency: shown?.currency ?? fallback, units: side && isHolding(side) ? side : undefined };
}

/** Cash moved for a holding, a business or a loan, in the currency it was entered in. */
function cashLinkRow(link: CashLink, records: Map<string, Entry>, fallback: string): ActivityRow {
 const account = records.get(link.account_id), holding = records.get(link.investment_history.record_id);
 const entered = enteredCashMove(link, account?.currency ?? fallback);
 return { id: link.id, date: link.investment_history.occurred_on, created_at: link.created_at, name: holding?.name ?? '',
  category: { label: holding?.kind ?? 'Other', icon: holding?.kind ?? 'Other' }, account: account?.name ?? '',
  amount: entered.amount, currency: entered.currency };
}
