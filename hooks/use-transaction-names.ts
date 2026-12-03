"use client";
import { useMemo } from 'react';
import { useOwnerResource } from '@/hooks/use-owner-resource';
import type { Entry } from '@/lib/finance';
import { countTransactionNames, type TransactionName } from '@/lib/transaction-names';

const emptyNames: { names: TransactionName[] } = { names: [] };

/** The names past transactions carry, read only while `enabled` (a rule dialog is open). Signed in, the database counts
 * every transaction of the open workspace; the sample workspace counts its own records. */
export function useTransactionNames(owner: string | null, demo: boolean, enabled: boolean, revision: number, records: readonly Entry[]): readonly TransactionName[] {
 const remote = useOwnerResource('/api/transaction-names', owner, enabled && !!owner && !demo, revision, emptyNames);
 const sample = useMemo(() => demo && enabled ? countTransactionNames(records) : [], [demo, enabled, records]);
 return demo ? sample : remote.data.names;
}
