"use client";
import { useMemo, type ComponentProps } from 'react';
import { InvestmentTracker } from '@/components/investment-tracker-lazy';
import { useWorkspace } from '@/components/workspace/workspace-provider';
import { useInvestmentPnl } from '@/hooks/use-investment-pnl';
import { usePerformanceReader } from '@/hooks/use-holding-performance';
import { isHolding } from '@/lib/asset-movements';

type Props = Omit<ComponentProps<typeof InvestmentTracker>, 'performance'>;

/** A holding's Tracker with what was invested in it against its market value over time, read from the history the
 * Investments screen shares (one request), in the holding's own currency. */
export function TrackedHolding(props: Props) {
 const { user, demo, reload, rows, market } = useWorkspace();
 const { record } = props;
 const earned = useInvestmentPnl({ owner: demo ? null : user, demo, revision: reload, records: rows, currency: record.currency, market });
 const records = useMemo(() => rows.some(row => row.id === record.id) ? rows : [...rows, record], [rows, record]);
 const read = usePerformanceReader(earned, { records, market, currency: record.currency, local: true });
 const performance = useMemo(() => isHolding(record) ? read([record.id]) : null, [read, record]);
 return <InvestmentTracker {...props} performance={performance}/>;
}
