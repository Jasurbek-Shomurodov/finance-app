// What the connected-app tools read: the same routes and helpers the screens use, run for the connection's owner
// (lib/owner-reader.ts), so a figure an app quotes is the one the person sees. Only ever called inside readAsOwner.
import { GET as readPlanning } from '@/app/api/planning/route';
import { afterResponse } from '../after-response';
import { isCurrency } from '../currencies';
import { depositToday } from '../deposit-interest';
import { normalizeEntry, type Entry } from '../finance';
import { convertAmount, marketRates, marketSymbols, type MarketData } from '../market';
import { cachedMarket } from '../market-cache';
import type { PlanningData } from '../planning';
import { readOwnerRows } from '../server-records';
import { ratesOf } from '../transaction-rates';
import { normalizeSplits } from '../transaction-tools';
import { preferredCurrencies } from '../viewer-day-rates';
import { readerOwner } from '../owner-reader';

/** A mistake in what the app asked for, said back to it in words. */
export class ToolInputError extends Error {}
const reader = () => { const id = readerOwner(); if (!id) throw Error('No owner to read.'); return { token: '', user: { id } }; };
/** Every row of one of the owner's tables. */
export const ownRows = <T>(table: string, extra?: Record<string, string>) => { reader(); return readOwnerRows<T>(table, '', extra); };

export type Workspace = { today: string; currency: string; data: PlanningData; records: Entry[]; market: MarketData; rates: Record<string, number> | undefined };
/** The owner's records with the transactions of `from` to `month`, and today's rates. Only a tool that values holdings
 * asks for their `prices`: an old one is fetched from the feeds before the answer. */
export async function readWorkspace(month: string, from: string, asked?: string, { prices = false } = {}): Promise<Workspace> {
 const wanted = asked?.toUpperCase();
 if (wanted && !isCurrency(wanted)) throw new ToolInputError('Unknown currency. Use a three-letter code such as USD.');
 const [planning, preferred] = await Promise.all([readPlanning(new Request(`https://local/api/planning?scope=budget&debts=1&month=${month}&from=${from}`)), preferredCurrencies(reader())]);
 if (!planning.ok) throw Error(`Planning read failed (HTTP ${planning.status}).`);
 const data = await planning.json() as PlanningData, records = data.records.map(normalizeEntry);
 const market = await readMarket(prices ? records : []);
 return { today: depositToday(), currency: wanted ?? preferred[0] ?? 'USD', data: { ...data, records }, records, market, rates: marketRates(market) };
}
const readMarket = (records: readonly Entry[]) => cachedMarket({ fx: true, rates: true, ...marketSymbols(records), stockAccess: true, metalAccess: true }, { later: afterResponse });

export const readSplits = () => ownRows<Parameters<typeof normalizeSplits>[0][number]>('transaction_splits', { order: 'record_id.asc,position.asc' }).then(normalizeSplits);
/** A total as the app shows it: a whole amount; half rounds away from zero as
 * formatMoney does; null when a part has no exchange rate, never a smaller figure. */
export const whole = (amount: number | null | undefined) => amount === null || amount === undefined || !Number.isFinite(amount) ? null : Math.sign(amount) * Math.round(Math.abs(amount)) + 0;
/** Converts at today's rates, or at the transaction's own day's when it is given. */
export const converter = (space: Pick<Workspace, 'currency' | 'rates'>) => (amount: number, currency: string, record?: Entry) => convertAmount(amount, currency, space.currency, record ? ratesOf(record, space.rates) : space.rates);
/** A category's name for its key: an added category's own, else the built-in one. */
export const namer = (data: Pick<PlanningData, 'categories'>) => { const names = new Map(data.categories.map(category => [category.id, category.name])); return (key: string) => names.get(key) ?? key; };
