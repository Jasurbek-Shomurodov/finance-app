// An account's goal (migration 184): the balance the person wants it to reach, kept on the account in its own currency.
// It only measures; money set aside for something is a savings goal on the Goals screen.
import type { Entry } from './finance';
import { formatMoney } from './format';
import { convertAmount } from './market';

/** Accounts that carry a goal of their own: cash accounts and deposits. Cash inside an investment account counts toward
 * that account's goal instead. */
export const hasOwnGoal = (record: Pick<Entry, 'kind' | 'holding_account_id'>) => record.kind === 'Deposit' || (record.kind === 'Cash' && !record.holding_account_id);

/** How much of `target` the balance has reached, in whole percent and never rounded up, so 100 means it is there. Above
 * 100 once passed, 0 for an overdrawn account, null for a balance that is not known. */
export function goalPercent(target: number, balance: number | null): number | null {
 if (balance === null || !Number.isFinite(balance) || !(target > 0)) return null;
 return Math.max(0, Math.floor(balance / target * 100 + 1e-9));
}

export type AccountGoal = { amount: string; percent: number | null };
type Shown = { currency: string; locale: string; rates?: Record<string, number> };
/** What an account's card says about its goal, or undefined when it has none. The progress is measured in the account's
 * own currency, so exchange rates never move it; the amount reads in the display currency like the balance above it, and
 * in the account's own when no rate converts it. */
export function accountGoal(account: { currency: string; goal_amount?: number | null }, balance: number | null, { currency, locale, rates }: Shown): AccountGoal | undefined {
 const target = Number(account.goal_amount);
 if (!(target > 0)) return undefined;
 const shown = convertAmount(target, account.currency, currency, rates);
 return { amount: shown === null ? formatMoney(target, account.currency, locale) : formatMoney(shown, currency, locale), percent: goalPercent(target, balance) };
}
