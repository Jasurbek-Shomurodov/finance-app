import { value, type Entry } from './finance';
import { marketEntry, type MarketData } from './market';

export type HoldingAccount = { id: string; name: string; kind: 'Cash' | 'Stock' | 'Crypto'; currency: string; /** The one person of the household it belongs to; shared without one. */ member_id?: string | null; /** The day it was closed (migration 168); its holdings moved out or closed with it. */ closed_on?: string | null; /** The value it should reach, in its currency (migration 184, lib/account-goal.ts). */ goal_amount?: number | null };
export const holdingAccountLabel = (kind: HoldingAccount['kind']) => kind === 'Cash' ? 'Cash investment account' : kind === 'Stock' ? 'Stock account' : 'Crypto account';
export function holdingAccountValue(account: HoldingAccount, records: Entry[], market: MarketData | null) {
 const holdings = records.filter(record => record.holding_account_id === account.id && (record.kind === account.kind || record.kind === 'Cash'));
 const converted = holdings.map(record => marketEntry(record, account.currency, market));
 return { holdings, total: converted.some(record => record === null) ? null : converted.reduce((sum, record) => sum + value(record!), 0) };
}

export const isInstrumentAccount = (account:HoldingAccount):account is HoldingAccount & {kind:'Stock'|'Crypto'} => account.kind==='Stock'||account.kind==='Crypto';

/** How many holdings an account's card lists; the rest wait in the account's details. */
export const cardHoldingLimit = 2;

/** The indexes of an account's largest holdings by their display value, biggest first, at most `limit`. A holding
 * without a value (no rate) comes after every valued one, in its saved order. */
export function largestHoldings(values: readonly (number | null)[], limit = cardHoldingLimit): number[] {
 return values.map((value, index) => ({ value, index }))
  .sort((a, b) => (a.value === null ? 1 : 0) - (b.value === null ? 1 : 0) || (b.value ?? 0) - (a.value ?? 0) || a.index - b.index)
  .slice(0, limit).map(item => item.index);
}
