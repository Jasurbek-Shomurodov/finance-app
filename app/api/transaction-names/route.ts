import { signInAgain } from '@/lib/api-route';
import { expenses, income, type Entry } from '@/lib/finance';
import { workspaceOwner } from '@/lib/household';
import { readOwnerRows } from '@/lib/server-records';
import { session } from '@/lib/supabase';
import { countTransactionNames } from '@/lib/transaction-names';

/** The names the open workspace's one-time income and expenses were saved under, with how many carry each: what a
 * rule's name field suggests. Only names and kinds leave the database, and only the workspace owner's rows. */
export async function GET() {
 try {
  const auth = await session(); if (!auth) return signInAgain();
  const kinds = [...income, ...expenses].map(kind => `"${kind}"`).join(',');
  const rows = await readOwnerRows<Pick<Entry, 'name' | 'kind'>>('finance_records', auth.token, { select: 'name,kind', user_id: 'eq.' + workspaceOwner(auth), frequency: 'eq.Once', kind: `in.(${kinds})` });
  return Response.json({ names: countTransactionNames(rows) }, { headers: { 'Cache-Control': 'no-store' } });
 } catch { return Response.json({ error: 'Could not load transaction history. Check that the latest migrations are installed.' }, { status: 503 }); }
}
