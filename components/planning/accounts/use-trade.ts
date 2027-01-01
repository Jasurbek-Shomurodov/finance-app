"use client";
import { useRef, useState } from 'react';
import { useLanguage } from '@/components/language-provider';
import { accountHoldings, heldSymbols, newTradeDraft, realizedGain, tradeBlocker, tradeCash, tradeFigures, tradeMovement, tradeSides, tradeSources, withMode, type TradeDraft, type TradeMode, type TradeSides } from '@/lib/account-trade';
import type { AssetMovement } from '@/lib/asset-movements';
import { depositToday } from '@/lib/deposit-interest';
import type { Entry } from '@/lib/finance';
import { formatMoney } from '@/lib/format';
import type { HoldingAccount } from '@/lib/holding-accounts';
import { instrumentFor, type MarketData } from '@/lib/market';
import { unitQuote } from '@/lib/unit-quote';

/** Where the Trade dialog opens: a mode, and the holding or the coin it starts on. */
export type TradeStart = { account: HoldingAccount; mode: TradeMode; from?: string; coin?: string };
export type TradeSavers = {
 /** Records the trade and, in the same request, the coin the account did not hold yet when there is one. */ saveTrade: (movement: AssetMovement, created?: Entry | null) => Promise<void>;
 /** The current price of one unit, in the holding's own currency. */ quote: (record: Entry) => Promise<number>;
};
type Fetched = { key: string; price: number | null; failed: boolean };

/** The live price of a holding the market read has, or its saved price; null without either. */
function knownPrice(record: Entry | undefined, market: MarketData | null): number | null {
 if (!record) return null;
 try { if (market) return unitQuote(record, market); } catch { /* the saved price follows */ }
 return Number(record.amount) > 0 ? Number(record.amount) : null;
}
const priceKey = (record: Pick<Entry, 'kind' | 'name' | 'currency'>) => `${instrumentFor(record)?.symbol ?? record.name}:${record.currency}`;

/** The price of a coin the account does not hold yet, asked for when it is picked (never from an effect). */
function usePickedPrice(quote: TradeSavers['quote']) {
 const [fetched, setFetched] = useState<Fetched>({ key: '', price: null, failed: false });
 const ask = (record: Entry) => {
  const key = priceKey(record);
  if (fetched.key === key && !fetched.failed) return;
  setFetched({ key, price: null, failed: false });
  const settle = (next: Fetched) => setFetched(now => now.key === key ? next : now);
  quote(record).then(price => settle({ key, price, failed: false }), () => settle({ key, price: null, failed: true }));
 };
 const priceOf = (record?: Entry) => record && fetched.key === priceKey(record) ? fetched : null;
 return { ask, priceOf };
}

/** Both sides' unit prices: what is given from the market read, what is received from it or as fetched. */
function sidePrices(mode: TradeMode, sides: TradeSides, market: MarketData | null, picked: Fetched | null) {
 return { from: mode === 'buy' ? null : knownPrice(sides.from, market), to: sides.created ? picked?.price ?? null : knownPrice(sides.to, market) };
}

/** The line under the coin: that its price is on its way or unavailable, or its current price once the price field
 * reads another (typed, or made by the units typed); while the field shows the market's, it would only repeat it. */
function usePriceNote(sides: TradeSides, price: number | null, picked: Fetched | null, overridden: boolean) {
 const { t, locale } = useLanguage();
 if (picked && !picked.price) return t(picked.failed ? 'Price unavailable. Enter the quantity received.' : 'Loading the current price…');
 return price && sides.to && overridden ? t('Current price: {price}', { price: formatMoney(price, sides.to.currency, locale, true) }) : undefined;
}

/** The Trade dialog's state: the draft, both sides, what follows the price, the movement it saves and why it cannot
 * be saved yet (lib/account-trade.ts holds every rule). */
export function useTrade(start: TradeStart, records: readonly Entry[], market: MarketData | null, quote: TradeSavers['quote']) {
 const { account } = start;
 const today = depositToday();
 // A buy pays with the account's own cash when it has some, as a sell sends the money back there.
 const own = tradeCash(account, records).filter(record => record.holding_account_id === account.id && Number(record.amount) > 0)[0]?.id;
 const [draft, setDraft] = useState<TradeDraft>(() => ({ ...newTradeDraft(start.mode, today, () => crypto.randomUUID(), { from: start.from ?? (start.mode === 'buy' ? own : undefined), coin: start.coin }), to: start.mode === 'sell' ? own ?? '' : '' }));
 const picked = usePickedPrice(quote);
 // A new coin belongs to whoever the account belongs to, as its other holdings do.
 const owner = account.member_id ? { member_id: account.member_id, shared: false } : undefined;
 const sides = tradeSides(draft, account, records, owner);
 const fetched = sides.created ? picked.priceOf(sides.created) : null;
 const prices = sidePrices(draft.mode, sides, market, fetched);
 const figures = tradeFigures(draft, sides, prices);
 const movement = sides.from && sides.to ? tradeMovement(draft, { from: sides.from, to: sides.to }, figures) : null;
 const fromSymbol = sides.from ? instrumentFor(sides.from)?.symbol : undefined;
 // The price of a coin the account does not hold is asked for once both it and what pays for it are known, whichever
 // was chosen last: the price is in the paying side's currency.
 const askPrice = (fromId: string, coin: string) => {
  const from = records.find(record => record.id === fromId), symbol = instrumentFor({ kind: account.kind, name: coin })?.symbol;
  if (coin && from && !accountHoldings(account, records).some(record => instrumentFor(record)?.symbol === symbol)) picked.ask({ ...from, kind: account.kind, name: coin, quantity: 0 });
 };
 const change = (next: Partial<TradeDraft>) => {
  setDraft(now => ({ ...now, ...next }));
  if (next.from !== undefined && draft.mode !== 'sell') askPrice(next.from, next.coin ?? draft.coin);
 };
 const pickCoin = (coin: string) => {
  setDraft(now => ({ ...now, coin, received: null, toPrice: null, cost: 0 }));
  askPrice(draft.from, coin);
 };
 return {
  draft, change, pickCoin, sides, figures, movement, today, market: prices,
  setMode: (mode: TradeMode) => setDraft(now => {
   const next = withMode(now, mode, tradeSources(mode, account, records));
   return next === now ? now : { ...next, from: next.from || (mode === 'buy' ? own ?? '' : ''), to: mode === 'sell' ? own ?? '' : '' };
  }),
  sources: tradeSources(draft.mode, account, records), cash: tradeCash(account, records),
  held: heldSymbols(account, records).filter(symbol => draft.mode !== 'swap' || symbol !== fromSymbol),
  excluded: draft.mode === 'swap' && fromSymbol ? [fromSymbol] : [],
  priceNote: usePriceNote(sides, prices.to, fetched, draft.toPrice !== null || draft.received !== null),
  blocked: tradeBlocker(draft, sides, movement, today),
  gain: draft.mode !== 'buy' && sides.from && movement && draft.sent > 0 ? realizedGain(sides.from, draft.sent, movement.source_value) : null,
 };
}

/** Saving: the trade and, with it, a coin the account does not hold yet, as one request the database saves whole or
 * not at all. A refusal the server confirmed lets the amounts change; an answer that never came sends what was first
 * sent again, exactly, and the database answers a trade it already has as saved. */
export function useTradeSubmit({ saveTrade }: Pick<TradeSavers, 'saveTrade'>, onClose: () => void) {
 const [busy, setBusy] = useState(false), [error, setError] = useState(''), [sent, setSent] = useState(false);
 // The trade as it was first sent: a retry names this one, whatever the lists and prices have become since.
 const posted = useRef<{ movement: AssetMovement; created: Entry | null } | null>(null);
 async function submit(movement: AssetMovement, created?: Entry) {
  setBusy(true); setError(''); setSent(true);
  const trade = posted.current ??= { movement, created: created ?? null };
  try {
   await saveTrade(trade.movement, trade.created);
   onClose();
  } catch (reason) {
   setError((reason as Error).message);
   if ((reason as Error & { confirmedFailure?: boolean }).confirmedFailure) { posted.current = null; setSent(false); }
  } finally { setBusy(false); }
 }
 return { submit, busy, error, sent };
}
