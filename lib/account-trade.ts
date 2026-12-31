// Trading inside an investment account (the Trade dialog, components/planning/accounts/trade-dialog.tsx): buying a
// coin or a share with cash, selling it back to cash, and swapping one coin for another. Every trade is one asset
// movement, as `record_asset_movement` keeps it (migration 025 and its patches): a buy debits the cash and adds units
// at their cost; a sell or a swap takes units out at their average cost, so the difference to the trade's value is the
// realized gain, and the coin received costs what the trade was worth. A coin the account does not hold yet is saved
// empty in the account first, and the trade fills it; a trade given up takes that empty holding back (`untouchedCoin`).
import { decimalSum } from './decimal-amounts';
import type { Entry } from './finance';
import { quoteFractionDigits } from './format';
import { isHolding, type AssetMovement } from './asset-movements';
import type { HoldingAccount } from './holding-accounts';
import { instrumentFor } from './market';
import { freshEntry } from './record-save';

export type TradeMode = 'buy' | 'sell' | 'swap';
/** The modes an account offers: a crypto account also swaps one coin for another. */
export const tradeModes = (account: Pick<HoldingAccount, 'kind'>): TradeMode[] => account.kind === 'Crypto' ? ['buy', 'sell', 'swap'] : ['buy', 'sell'];

/** What the Trade dialog holds. `received`, `value` and both prices are null while they follow the live price. */
export type TradeDraft = {
 mode: TradeMode;
 /** The movement's id, kept across retries so a trade is never recorded twice. */ id: string;
 /** The id a coin the account does not hold yet is saved under. */ newId: string;
 /** What pays: a cash balance for a buy, a holding for a sell or a swap. */ from: string;
 /** Where it goes: a cash balance for a sell. */ to: string;
 /** The coin or share bought or received, as the instrument picker names it. */ coin: string;
 sent: number; received: number | null;
 /** A swap's or sale's value in the paying side's currency; null follows the price. */ value: number | null;
 /** The price of one unit given, or of one received, as typed; null takes the market's. */ fromPrice: number | null; toPrice: number | null;
 /** The cost in the received holding's currency, only when it differs from the paying side's. */ cost: number;
 fee: number; date: string; notes: string;
};

export const newTradeDraft = (mode: TradeMode, date: string, ids: () => string, preset: { from?: string; coin?: string } = {}): TradeDraft =>
 ({ mode, id: ids(), newId: ids(), from: preset.from ?? '', to: '', coin: preset.coin ?? '', sent: 0, received: null, value: null, fromPrice: null, toPrice: null, cost: 0, fee: 0, date, notes: '' });

/** Another mode starts the amounts again, and keeps the paying side only where it can still pay. */
export function withMode(draft: TradeDraft, mode: TradeMode, sources: readonly Entry[]): TradeDraft {
 if (draft.mode === mode) return draft;
 return { ...draft, mode, from: sources.some(record => record.id === draft.from) ? draft.from : '', to: '', sent: 0, received: null, value: null, fromPrice: null, toPrice: null, cost: 0, fee: 0 };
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

// A worked-out value keeps up to eight decimals, as a unit price and a quantity do (lib/holding-cost.ts): rounded to
// cents, 100 units at 0.00001 came to nothing and could not be saved, and a small sale lost part of what it fetched.
// That holds for units and for a swap's value between two holdings. What a person typed is never rounded.
const units = (value: number) => Math.round(value * 1e8) / 1e8;
// Money worked out for a cash side (what a sale fetches) is rounded as its field shows it, to the currency's minor unit
// from one up and eight decimals below, so what is credited is what was shown and no tail reaches the cash balance
// (which "Use all" and the balance field would then fill in).
const money = (value: number, currency: string) => { const scale = 10 ** quoteFractionDigits(value, currency); return Math.round(value * scale) / scale; };
/** The live prices of one unit, in each holding's own currency, when they are known. */
export type TradePrices = { from?: number | null; to?: number | null };
/** What the dialog shows and saves: the trade's value, the units (or money) received, and the price of one unit on each
 * side, which reads what was typed, else what the typed amounts make it, else the market's. */
export type TradeFigures = { same: boolean; value: number; received: number; fromPrice: number | null; toPrice: number | null };

/** A trade's figures. The price given sets the value (units given × price); the price received sets the units
 * received (value ÷ price) until they are typed, and then reads what they make it. A sale's money received works the
 * same way against the price of what was sold. */
export function tradeFigures(draft: TradeDraft, sides: TradeSides, prices: TradePrices): TradeFigures {
 const { from, to } = sides, same = !!from && !!to && from.currency === to.currency;
 const fromPrice = draft.mode === 'buy' ? null : draft.fromPrice ?? prices.from ?? null;
 const worked = fromPrice && draft.sent > 0 ? draft.sent * fromPrice : 0;
 const priced = draft.mode === 'sell' && from ? money(worked, from.currency) : units(worked);
 return draft.mode === 'sell' ? saleFigures(draft, same, priced, fromPrice) : receivedFigures(draft, same, priced, fromPrice, draft.toPrice ?? prices.to ?? null);
}

/** A sale: in one currency the money received is its value, and typed it makes the price of what was sold. */
function saleFigures(draft: TradeDraft, same: boolean, priced: number, fromPrice: number | null): TradeFigures {
 if (!same) return { same, value: draft.value ?? priced, received: draft.received ?? 0, fromPrice, toPrice: null };
 const received = draft.received ?? priced;
 return { same, value: received, received, fromPrice: draft.received !== null && draft.sent > 0 ? received / draft.sent : fromPrice, toPrice: null };
}

/** A buy or a swap: the units received follow the price received until they are typed, and then make that price. */
function receivedFigures(draft: TradeDraft, same: boolean, priced: number, fromPrice: number | null, toPrice: number | null): TradeFigures {
 const value = draft.mode === 'buy' ? draft.sent : same ? priced : draft.value ?? priced;
 const received = draft.received ?? (same && toPrice && value > 0 ? units(value / toPrice) : 0);
 return { same, value, received, fromPrice, toPrice: draft.received !== null && received > 0 && same ? value / received : toPrice };
}

/** The amounts of the dialog that are money, each null in the draft while it is worked out. */
export type TradeMoneyField = 'received' | 'value';
/** Whether a money field shows a worked-out amount rather than a typed one: the field then shows it to the currency's
 * minor unit (eight decimals below one), never the sum's whole tail, while the movement keeps the amount as worked out. */
export const workedOut = (draft: Pick<TradeDraft, TradeMoneyField>, field: TradeMoneyField) => draft[field] === null;

/** The movement the trade saves, as `/api/asset-movements` takes it. */
export function tradeMovement(draft: TradeDraft, sides: Required<Pick<TradeSides, 'from' | 'to'>>, figures: Pick<TradeFigures, 'same' | 'value' | 'received'>): AssetMovement {
 const { from, to } = sides, { same, value, received } = figures;
 // The cash side's value is its own amount; a holding's is the trade's value in its currency.
 const sourceValue = draft.mode === 'buy' ? draft.sent : draft.mode === 'sell' && same ? received : value;
 const targetValue = draft.mode === 'sell' ? received : same ? sourceValue : draft.cost;
 return { id: draft.id, kind: draft.mode === 'buy' ? 'buy' : 'sell', source_id: from.id, target_id: to.id, sent: draft.sent, received, source_value: sourceValue, target_value: targetValue, fee: draft.fee, date: draft.date, notes: draft.notes.trim() };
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

/** What `save_finance_record` answers when the id sent is on file already with other details (an identical repeat is
 * answered with the saved record instead, so a lost reply can simply be sent again). */
export const recordOnFileMessage = 'This record changed since you opened it. Reload it before saving.';
/** Where the save of a coin the account did not hold stands: not on file, perhaps on file (a reply never came), on file. */
export type CoinSave = 'none' | 'unknown' | 'saved';
const confirmed = (reason: unknown) => !!(reason as { confirmedFailure?: boolean } | null)?.confirmedFailure;
/** The coin's save after one more attempt; `failure` is what it threw, nothing when it was saved. The coin's id is made
 * in the dialog, so a record on file under it can only be the dialog's own earlier save: that answer means saved. A
 * refusal the server confirmed leaves nothing on file only when no earlier attempt may have been saved. */
export function afterCoinSave(before: CoinSave, failure?: unknown): CoinSave {
 if (before === 'saved' || failure === undefined || (failure as Error | null)?.message === recordOnFileMessage) return 'saved';
 return before === 'none' && confirmed(failure) ? 'none' : 'unknown';
}
/** Whether `row`, as the server holds it now, is still the empty holding the dialog saved as `created`: the same coin in
 * the same account, with no units, no cost and no price. Only such a holding is taken back when the trade is given up. */
export const untouchedCoin = (row: Entry | undefined, created: Pick<Entry, 'id' | 'kind' | 'name' | 'holding_account_id'>) =>
 !!row && row.id === created.id && row.kind === created.kind && row.name === created.name && row.holding_account_id === created.holding_account_id
 && !row.closed_on && Number(row.quantity) === 0 && Number(row.cost) === 0 && Number(row.amount) === 0;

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
