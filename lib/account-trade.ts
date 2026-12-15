// Trading inside an investment account (the Trade dialog, components/planning/accounts/trade-dialog.tsx): buying a
// coin or a share with cash, selling it back to cash, and swapping one coin for another. Every trade is one asset
// movement, as `record_asset_movement` keeps it (migration 025 and its patches): a buy debits the cash and adds units
// at their cost; a sell or a swap takes units out at their average cost, so the difference to the trade's value is the
// realized gain, and the coin received costs what the trade was worth. A coin the account does not hold yet is saved
// empty in the account first, and the trade fills it.
import { decimalSum } from './decimal-amounts';
import type { Entry } from './finance';
import { isHolding, type AssetMovement } from './asset-movements';
import type { HoldingAccount } from './holding-accounts';
import { instrumentFor } from './market';
import { freshEntry } from './record-save';

export type TradeMode = 'buy' | 'sell' | 'swap';
/** The modes an account offers: a crypto account also swaps one coin for another. */
export const tradeModes = (account: Pick<HoldingAccount, 'kind'>): TradeMode[] => account.kind === 'Crypto' ? ['buy', 'sell', 'swap'] : ['buy', 'sell'];

/** What the Trade dialog holds. `received` and `value` are null while they follow the live price. */
export type TradeDraft = {
 mode: TradeMode;
 /** The movement's id, kept across retries so a trade is never recorded twice. */ id: string;
 /** The id a coin the account does not hold yet is saved under. */ newId: string;
 /** What pays: a cash balance for a buy, a holding for a sell or a swap. */ from: string;
 /** Where it goes: a cash balance for a sell. */ to: string;
 /** The coin or share bought or received, as the instrument picker names it. */ coin: string;
 sent: number; received: number | null;
 /** A swap's or sale's value in the paying side's currency; null follows the price. */ value: number | null;
 /** The cost in the received holding's currency, only when it differs from the paying side's. */ cost: number;
 fee: number; date: string; notes: string;
};

export const newTradeDraft = (mode: TradeMode, date: string, ids: () => string, preset: { from?: string; coin?: string } = {}): TradeDraft =>
 ({ mode, id: ids(), newId: ids(), from: preset.from ?? '', to: '', coin: preset.coin ?? '', sent: 0, received: null, value: null, cost: 0, fee: 0, date, notes: '' });

/** Another mode starts the amounts again, and keeps the paying side only where it can still pay. */
export function withMode(draft: TradeDraft, mode: TradeMode, sources: readonly Entry[]): TradeDraft {
 if (draft.mode === mode) return draft;
 return { ...draft, mode, from: sources.some(record => record.id === draft.from) ? draft.from : '', to: '', sent: 0, received: null, value: null, cost: 0, fee: 0 };
}

const isCash = (record: Pick<Entry, 'kind'>) => record.kind === 'Cash' || record.kind === 'Deposit';
const open = (record: Entry) => !record.closed_on;
/** The account's own first, then everything else, each in its saved order. */
const ownFirst = (account: Pick<HoldingAccount, 'id'>, records: readonly Entry[]) =>
 [...records.filter(record => record.holding_account_id === account.id), ...records.filter(record => record.holding_account_id !== account.id)];

/** The account's holdings that can be traded: its own kind, with units to give. */
export const accountHoldings = (account: Pick<HoldingAccount, 'id' | 'kind'>, records: readonly Entry[]) =>
 records.filter(record => open(record) && record.holding_account_id === account.id && record.kind === account.kind && isHolding(record));

/** Where cash comes from for a buy, or goes for a sale: the account's own cash balances first, then the others. */
export const tradeCash = (account: Pick<HoldingAccount, 'id'>, records: readonly Entry[]) => ownFirst(account, records.filter(record => open(record) && isCash(record)));

/** What can pay in a mode: cash for a buy, a holding with units for a sell or a swap. */
export const tradeSources = (mode: TradeMode, account: Pick<HoldingAccount, 'id' | 'kind'>, records: readonly Entry[]) =>
 mode === 'buy' ? tradeCash(account, records) : accountHoldings(account, records).filter(record => Number(record.quantity) > 0);

const symbolOf = (kind: Entry['kind'], name: string) => name ? instrumentFor({ kind, name })?.symbol ?? null : null;
/** The symbols the account holds, so the coin list can show them first. */
export const heldSymbols = (account: Pick<HoldingAccount, 'id' | 'kind'>, records: readonly Entry[]) =>
 accountHoldings(account, records).map(record => symbolOf(record.kind, record.name)).filter((symbol): symbol is string => !!symbol);

/** The account's holding of the coin picked, when it holds one. */
export function heldCoin(account: Pick<HoldingAccount, 'id' | 'kind'>, records: readonly Entry[], coin: string): Entry | undefined {
 const symbol = symbolOf(account.kind, coin);
 return symbol ? accountHoldings(account, records).find(record => symbolOf(record.kind, record.name) === symbol) : undefined;
}

/** The coin picked as a new, empty holding of the account, in the currency it is paid in: the trade fills it. */
export const newCoin = (account: Pick<HoldingAccount, 'id' | 'kind'>, coin: { name: string; currency: string; id: string; date: string }, owner?: Pick<Entry, 'member_id' | 'shared'>): Entry =>
 ({ ...freshEntry(), ...owner, id: coin.id, kind: account.kind, name: coin.name, currency: coin.currency, amount: 0, quantity: 0, cost: 0, date: coin.date, lent_date: coin.date, opened_on: coin.date, holding_account_id: account.id });

/** The two sides of the trade, once they are chosen: what pays, and what receives (a new coin is `created`). */
export type TradeSides = { from?: Entry; to?: Entry; created?: Entry };
export function tradeSides(draft: TradeDraft, account: Pick<HoldingAccount, 'id' | 'kind'>, records: readonly Entry[], owner?: Pick<Entry, 'member_id' | 'shared'>): TradeSides {
 const from = records.find(record => record.id === draft.from);
 if (draft.mode === 'sell') return { from, to: records.find(record => record.id === draft.to) };
 if (!draft.coin || !from) return { from };
 const held = heldCoin(account, records, draft.coin);
 if (held) return { from, to: held };
 const created = newCoin(account, { name: draft.coin, currency: from.currency, id: draft.newId, date: draft.date }, owner);
 return { from, to: created, created };
}

const units = (value: number) => Math.round(value * 1e8) / 1e8;
const cents = (value: number) => Math.round(value * 100) / 100;
/** A value filled in from the price reads whole (1,499, never 1,498.6); under one unit of money it keeps its cents. */
const wholeValue = (value: number) => value >= 1 ? Math.round(value) : cents(value);
/** The live prices of one unit, in each holding's own currency, when they are known. */
export type TradePrices = { from?: number | null; to?: number | null };

/** What follows the price while the person has not typed it: the units received and a trade's value. */
export function tradeFigures(draft: TradeDraft, sides: TradeSides, prices: TradePrices) {
 const { from, to } = sides, same = !!from && !!to && from.currency === to.currency;
 const fromPrice = prices.from ?? null, toPrice = prices.to ?? null;
 // A sale or a swap is worth the units given at their price; a buy is worth what was spent.
 const valueGuess = draft.mode === 'buy' ? draft.sent : fromPrice && draft.sent > 0 ? wholeValue(draft.sent * fromPrice) : 0;
 const value = draft.mode === 'buy' ? draft.sent : draft.value ?? valueGuess;
 const receivedGuess = draft.mode === 'sell' ? (same ? value : 0) : same && toPrice && value > 0 ? units(value / toPrice) : 0;
 const received = draft.received ?? receivedGuess;
 return { same, value, received };
}

/** The movement the trade saves, as `/api/asset-movements` takes it. */
export function tradeMovement(draft: TradeDraft, sides: Required<Pick<TradeSides, 'from' | 'to'>>, figures: { same: boolean; value: number; received: number }): AssetMovement {
 const { from, to } = sides, { same, value, received } = figures;
 // The cash side's value is its own amount; a holding's is the trade's value in its currency.
 const sourceValue = draft.mode === 'buy' ? draft.sent : draft.mode === 'sell' && same ? received : value;
 const targetValue = draft.mode === 'sell' ? received : same ? sourceValue : draft.cost;
 return { id: draft.id, kind: draft.mode === 'buy' ? 'buy' : 'sell', source_id: from.id, target_id: to.id, sent: draft.sent, received, source_value: sourceValue, target_value: targetValue, fee: draft.fee, date: draft.date, notes: draft.notes.trim() };
}

/** The price one unit changed hands at, in that holding's own currency: what was given went at the trade's value over
 * its units, what was received came at its cost over its units. Cash has no price of its own, so a buy shows only the
 * bought price and a sale only the sold one. */
export type TradePrice = { record: Entry; price: number };
export function tradePrices(movement: AssetMovement | null, sides: TradeSides): { sold?: TradePrice; bought?: TradePrice } {
 const { from, to } = sides;
 if (!movement) return {};
 const sold = from && isHolding(from) && movement.sent > 0 && movement.source_value > 0 ? { record: from, price: movement.source_value / movement.sent } : undefined;
 const bought = to && isHolding(to) && movement.received > 0 && movement.target_value > 0 ? { record: to, price: movement.target_value / movement.received } : undefined;
 return { sold, bought };
}

/** What a holding given up gains or loses: the trade's value less the cost of the units given (the database's own sum). */
export const realizedGain = (from: Pick<Entry, 'cost'>, sent: number, value: number) => decimalSum([value, -sent * Number(from.cost)]);

/** What the paying side holds: units of a holding, the balance of cash. */
export const available = (record: Pick<Entry, 'kind' | 'amount' | 'quantity'>) => isHolding(record) ? Number(record.quantity) : Number(record.amount);

/** The first reason Save is unavailable, as an English key ({amount} is what the paying side holds); none when ready. */
export function tradeBlocker(draft: TradeDraft, sides: TradeSides, movement: AssetMovement | null, today: string): string | undefined {
 const { from, to } = sides;
 if (!from) return draft.mode === 'buy' ? 'Choose what to pay with.' : 'Choose what to give.';
 if (!to) return draft.mode === 'sell' ? 'Choose where the money goes.' : draft.mode === 'buy' ? 'Choose a coin or a share to buy.' : 'Choose what to receive.';
 if (from.id === to.id) return 'Choose a different destination.';
 if (draft.sent > available(from)) return 'Only {amount} available';
 if (!draft.date || draft.date > today) return 'Choose a date that is not in the future.';
 if (!movement || draft.sent <= 0 || movement.received <= 0 || movement.source_value <= 0 || movement.target_value <= 0) return 'Enter an amount greater than zero.';
 if (draft.mode === 'buy' && draft.fee > movement.target_value) return 'The purchase fee cannot exceed its total cost.';
 return undefined;
}

/** The sample workspace's copy of `record_asset_movement`: the paying side gives what was sent, the receiving side
 * takes the units at their cost (a holding that was empty takes the trade's price as its price). */
export function demoTrade(rows: readonly Entry[], movement: AssetMovement, created?: Entry | null): Entry[] {
 const all = created && !rows.some(row => row.id === created.id) ? [...rows, created] : [...rows];
 return all.map(row => {
  if (row.id === movement.source_id) return isHolding(row) ? { ...row, quantity: units(Number(row.quantity) - movement.sent) } : { ...row, amount: decimalSum([Number(row.amount), -movement.sent]) };
  if (row.id !== movement.target_id) return row;
  if (!isHolding(row)) return { ...row, amount: decimalSum([Number(row.amount), movement.received]) };
  const before = Number(row.quantity), after = units(before + movement.received);
  return { ...row, quantity: after, amount: before === 0 ? movement.target_value / movement.received : row.amount, cost: (before * Number(row.cost) + movement.target_value) / after };
 });
}
