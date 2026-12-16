import { isInvestmentRecord } from './comparison-profile';
import { assets, liabilities, value, type Entry } from './finance';
import { marketEntry, type MarketData } from './market';

/** The one net worth every screen, the bot, the assistant and the reports show (the user's rule, 16 December 2026).
 * What is owned, `totalAssets`, is three parts: `holdings` (what Investments lists, cash set aside for investing
 * included), `cash` (spending cash accounts) and `receivable` (money lent, owed to you). What is owed, `totalDebt`, is
 * every mortgage, loan and debt. `netWorth` is `totalAssets − totalDebt`, always. `netLending` is money owed to you
 * less money you owe, as Loans & debts shows it. All figures are in one currency; nothing is rounded. */
export type NetWorth = { holdings: number; cash: number; receivable: number; totalAssets: number; totalDebt: number; netWorth: number; netLending: number };

export type NetWorthPart = 'holdings' | 'cash' | 'receivable' | 'debt';
/** Which part of net worth a record counts in; null when it counts in none (income, expenses). */
export function netWorthPart(record: Pick<Entry, 'kind'> & Partial<Entry>): NetWorthPart | null {
 if (liabilities.includes(record.kind)) return 'debt';
 if (!assets.includes(record.kind)) return null;
 if (record.kind === 'Money lent') return 'receivable';
 return record.kind === 'Cash' && !isInvestmentRecord(record as Entry) ? 'cash' : 'holdings';
}

/** Net worth from records with each record's worth read by `worth` (already in one currency). Null when `worth` has no
 * figure for a record that counts, so a total is never shown with a part silently missing. */
export function netWorthBy(records: readonly Entry[], worth: (record: Entry) => number | null): NetWorth | null {
 const sum = { holdings: 0, cash: 0, receivable: 0, debt: 0 };
 for (const record of records) {
  const part = netWorthPart(record);
  if (!part) continue;
  const amount = worth(record);
  if (amount === null || !Number.isFinite(amount)) return null;
  sum[part] += amount;
 }
 const totalAssets = sum.holdings + sum.cash + sum.receivable;
 return { holdings: sum.holdings, cash: sum.cash, receivable: sum.receivable, totalAssets, totalDebt: sum.debt, netWorth: totalAssets - sum.debt, netLending: sum.receivable - sum.debt };
}

/** Net worth of records already in one currency, each at its owned value. */
export const netWorthOf = (records: readonly Entry[]): NetWorth => netWorthBy(records, value)!;

/** Net worth in `currency` at the market's quotes and rates. Records no rate converts are left out and their currencies
 * listed in `excludedCurrencies` (a partial total says so); `complete` is false then. `current` is every record that
 * converted, in `currency`. */
export function netWorthIn(records: readonly Entry[], currency: string, market: MarketData | null) {
 const current: Entry[] = [], excluded = new Set<string>();
 for (const record of records) {
  const converted = marketEntry(record, currency, market);
  if (converted) current.push(converted);
  else if (netWorthPart(record)) excluded.add(record.currency);
 }
 return { worth: netWorthOf(current), current, excludedCurrencies: [...excluded], complete: excluded.size === 0 };
}
