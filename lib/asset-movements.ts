import { decimalSum } from './decimal-amounts';
import { unitPricedKinds, type Entry } from './finance';
import { formatNumber } from './format';
import { instrumentFor } from './market';
import { metalWeight } from './precious-metals';
import { newestFirstBy } from './record-dates';

export type MovementKind = 'transfer' | 'buy' | 'sell' | 'interest';
export type TransferSide = 'sent' | 'received';
export type AssetMovement = {
 exchange_rate?:number;
 /** Which amount of a transfer between currencies was typed; the other one is worked out. The amount sent when absent. */
 entered?:TransferSide;
 id: string; kind: MovementKind; source_id: string; target_id: string;
 sent: number; received: number; source_value: number; target_value: number;
 fee: number; date: string; notes: string;
};
/** Anything held in units at a quoted price (stocks, crypto, precious metals, vested equity): bought and sold by quantity. */
export const isHolding = (record: Pick<Entry, 'kind'>) => unitPricedKinds.includes(record.kind);
/** A holding's quantity in words: "1 unit", "0.55 units". */
export const unitCount = (t: (key: string, params?: Record<string, string | number>) => string, quantity: number, locale: string) => quantity === 1 ? t('1 unit') : t('{quantity} units', { quantity: formatNumber(quantity, locale, 8) });
/** The ticker a holding is quoted by (BTC, USDT, AAPL); null for a metal or a holding no price feed knows. */
export function holdingTicker(record: Pick<Entry, 'kind' | 'name'> & { metal?: string | null }): string | null {
 const instrument = record.name ? instrumentFor(record) : null;
 return instrument && instrument.kind !== 'Metal' ? instrument.symbol : null;
}
/** A holding's quantity as it is held: a metal by its weight ("6 troy oz", "100 g"), a quoted coin or share by its
 * ticker ("0.141089 BTC", "1,500 USDT"), and anything else in units ("3 units"). */
export const holdingQuantity = (t: (key: string, params?: Record<string, string | number>) => string, record: Pick<Entry, 'kind' | 'name' | 'metal_unit'> & { metal?: string | null }, quantity: number, locale: string) => {
 if (record.kind === 'Precious metals') return metalWeight({ quantity, metal_unit: record.metal_unit }, locale, t);
 const ticker = holdingTicker(record);
 return ticker ? t('{quantity} {symbol}', { quantity: formatNumber(quantity, locale, 8), symbol: ticker }) : unitCount(t, quantity, locale);
};
const isBalanceAccount = (record: Pick<Entry, 'kind'>) => record.kind === 'Cash' || record.kind === 'Deposit';
export function movementSources(kind: MovementKind, records: Entry[]) {
 return records.filter(record => kind === 'transfer' ? isBalanceAccount(record) : kind === 'interest' ? record.kind === 'Deposit' : kind === 'sell' ? isHolding(record) : (isBalanceAccount(record) || isHolding(record)));
}
export function movementTargets(kind: MovementKind, source: Entry | undefined, records: Entry[]) {
 return records.filter(record => record.id !== source?.id && (kind === 'transfer' ? isBalanceAccount(record) : kind === 'buy' ? isHolding(record) : (isBalanceAccount(record) || isHolding(record))));
}
/** Where `sourceId` last sent money: the target of its newest transfer, so Transfer money opens on the usual pair.
 * Undefined when it has sent none, or that account can no longer receive one. */
export function lastTransferTarget(movements: readonly { id?: string; kind: MovementKind; source_id: string; target_id: string; occurred_on?: string; date?: string; created_at?: string | null }[], sourceId: string | undefined, records: Entry[]): string | undefined {
 if (!sourceId) return undefined;
 const source = records.find(record => record.id === sourceId);
 const targets = new Set(movementTargets('transfer', source, records).map(record => record.id));
 return movements.filter(movement => movement.kind === 'transfer' && movement.source_id === sourceId && targets.has(movement.target_id))
  .sort(newestFirstBy(movement => ({ date: movement.occurred_on ?? movement.date, created_at: movement.created_at, id: movement.id ?? '' })))[0]?.target_id;
}
/** Both sides of a transfer at `rate` (destination units for one source unit): the typed one exactly as typed, the other
 * worked out. The fee is part of the amount sent. A sum that is the whole balance but for a floating-point tail is the
 * whole balance, as in record_transfer_with_fx. */
export function transferAmounts({ entered, sent, received, fee, rate, available }: { entered: TransferSide; sent: number; received: number; fee: number; rate: number | null | undefined; available: number }): { sent: number; received: number } {
 if (entered === 'sent') return { sent, received: rate ? Math.max(0, decimalSum([sent, -fee])) * rate : 0 };
 if (!rate || received <= 0) return { sent: 0, received };
 const debit = received / rate + fee;
 return { sent: Math.abs(debit - available) <= available * 1e-12 ? available : debit, received };
}
/** The most that can arrive from `available` after the fee, in the destination's currency. */
export const maxReceived = (available: number, fee: number, rate: number | null | undefined) => rate ? Math.max(0, decimalSum([available, -fee])) * rate : undefined;
