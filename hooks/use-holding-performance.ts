"use client";
import type { useInvestmentPnl } from '@/hooks/use-investment-pnl';
import { depositToday } from '@/lib/deposit-interest';
import type { Entry } from '@/lib/finance';
import { pricesByRecord } from '@/lib/holding-prices';
import { holdingPerformance, type HoldingPerformance } from '@/lib/holding-performance';
import { convertAmount, liveUnitPrice, marketRates, type MarketData } from '@/lib/market';

type Earned = Pick<ReturnType<typeof useInvestmentPnl>, 'history' | 'pnl' | 'rate'>;
/** Invested against market value for some holdings: undefined while the history loads, null when it has none. */
export type PerformanceReader = (ids: readonly string[]) => HoldingPerformance | null | undefined;

/** Reads invested and market value from the history Profit & loss already loaded (one request, shared). `currency` is
 * the pnl's: with `local` the figures stay in each holding's own currency, as one holding's Tracker shows them;
 * without, they are converted into `currency` at each day's rate. */
export function usePerformanceReader(earned: Earned, { records, market, currency, local = false }: { records: readonly Entry[]; market: MarketData | null; currency: string; local?: boolean }): PerformanceReader {
 const { history, pnl, rate } = earned;
 // The React Compiler keeps the reader while its inputs stay the same.
 if (!history || !pnl) return () => undefined;
 const today = depositToday();
 // The sample workspace's history has no past prices or trades: its values are its recorded ones.
 const prices = pricesByRecord(records, 'prices' in history ? history.prices : undefined);
 const movements = 'movements' in history ? history.movements : undefined;
 const unitEvents = 'unitEvents' in history ? history.unitEvents : undefined;
 const now = marketRates(market);
 const convert = local ? undefined : (amount: number, from: string, date: string) => {
  if (from === currency) return amount;
  const dated = date === today ? null : rate?.(from, currency, date);
  return dated && dated > 0 ? amount * dated : convertAmount(amount, from, currency, now);
 };
 return (ids: readonly string[]) => holdingPerformance({ ids, records: [...records], pnl, movements, unitEvents, prices, live: record => liveUnitPrice(record, market), today, convert });
}
