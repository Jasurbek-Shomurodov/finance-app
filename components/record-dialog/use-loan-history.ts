"use client";
import { useEffect, useMemo, useState } from 'react';
import { demoHistory } from '@/lib/demo-finance';
import { depositToday as today } from '@/lib/deposit-interest';
import type { Entry } from '@/lib/finance';
import type { HistoryEvent } from '@/lib/investment-history';

/** A saved loan's tracker history: null while it loads, 'failed' when it did not. */
export type LoanHistory = readonly HistoryEvent[] | null | 'failed';

/** The tracker history of the loan being edited, read once for the whole form: the account it moved through and how far
 * it is paid off both come from it. A new loan has none; the sample workspace builds its own from its rows. */
export function useLoanHistory(entry: Entry, existing: boolean, demo: boolean, rows: Entry[]): LoanHistory {
 const [loaded, setLoaded] = useState<{ id: string; events: readonly HistoryEvent[] | 'failed' } | null>(null);
 const live = existing && !demo;
 useEffect(() => {
  if (!live) return;
  const controller = new AbortController();
  fetch('/api/investment-history?record=' + entry.id, { signal: controller.signal })
   .then(async response => { if (!response.ok) throw Error(); return response.json() as Promise<HistoryEvent[]>; })
   .then(events => { if (!controller.signal.aborted) setLoaded({ id: entry.id, events }); })
   .catch(() => { if (!controller.signal.aborted) setLoaded({ id: entry.id, events: 'failed' }); });
  return () => controller.abort();
 }, [live, entry.id]);
 const sample = useMemo(() => existing && demo ? demoHistory(rows, today()).events.filter(event => event.record_id === entry.id) : null, [existing, demo, rows, entry.id]);
 if (!existing) return [];
 if (demo) return sample;
 return loaded?.id === entry.id ? loaded.events : null;
}
