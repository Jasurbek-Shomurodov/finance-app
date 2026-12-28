import { AsyncLocalStorage } from 'node:async_hooks';
import { serviceKeyHeaders } from './service-role';

// Reading one person's finances with no browser session: the MCP address (/mcp), where a connected app shows its own
// token. Inside `readAsOwner`, session() and supa() (lib/supabase.ts) answer for that person, so the routes that build
// the screens' figures build the same ones here. The server's key bypasses row level security, so this file is the
// whole boundary: it can only GET, only the tables below, and every table it touches, embedded ones included, is
// narrowed to the owner the way row level security narrows it.

/** What a connected app's reads may touch. Sign-in, Telegram, household, backup and connection tables stay out. */
export const readableTables: ReadonlySet<string> = new Set([
 'finance_records', 'transaction_categories', 'transaction_splits', 'savings_goals', 'payment_occurrences', 'account_activity', 'asset_movements',
 'holding_accounts', 'investment_account_links', 'investment_history', 'mortgage_payments', 'budget_settings', 'budget_categories', 'budget_amounts',
 'workspace_preferences', 'user_preferences',
]);

const store = new AsyncLocalStorage<{ owner: string; currency?: string }>();
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** The person being read, or null in an ordinary request. */
export const readerOwner = () => store.getStore()?.owner ?? null;
/** The currency an app asked for totals in: dated rates have to reach it too, though the person never shows it. */
export const readerCurrency = () => store.getStore()?.currency;
/** Runs `work` with every session and database call answering for `owner`, read only. */
export function readAsOwner<T>(owner: string, work: () => Promise<T>, currency?: string): Promise<T> {
 if (!uuid.test(owner)) throw Error('Unknown owner.');
 return store.run({ owner, currency }, work);
}

const refused = () => Error('This read is not allowed for a connected app.');
/** The embedded tables of a PostgREST `select`, as filter prefixes: `a:table!hint(x,b:other(y))` gives a and a.b. */
export function embeddedTables(select: string, prefix = ''): Array<{ path: string; table: string }> {
 const found: Array<{ path: string; table: string }> = [];
 let start = 0, depth = 0, open = -1;
 for (let i = 0; i <= select.length; i++) {
  const char = select[i];
  if (char === '(') { if (depth++ === 0) open = i; continue; }
  if (char === ')') { if (--depth < 0) throw refused(); continue; }
  if ((char !== ',' && char !== undefined) || depth > 0) continue;
  if (open >= 0) {
   const match = /^(?:\.\.\.)?(?:([a-z_]+):)?([a-z_]+)(?:![a-z_]+)*$/.exec(select.slice(start, open).trim());
   if (!match || select.slice(start, i).trim().at(-1) !== ')') throw refused();
   const path = prefix + (match[1] ?? match[2]);
   found.push({ path, table: match[2] }, ...embeddedTables(select.slice(open + 1, select.lastIndexOf(')', i)), path + '.'));
  }
  start = i + 1; open = -1;
 }
 if (depth !== 0) throw refused();
 return found;
}

/** `path` narrowed to one owner, or an error when it is anything but a read of the tables above. */
export function ownerPath(path: string, method: string | undefined, owner: string) {
 if ((method ?? 'GET') !== 'GET' || path.includes('#') || !uuid.test(owner)) throw refused();
 const table = /^\/rest\/v1\/([a-z_]+)(?:\?|$)/.exec(path)?.[1];
 if (!table || !readableTables.has(table)) throw refused();
 const embedded = new URLSearchParams(path.split('?').slice(1).join('?')).getAll('select').flatMap(select => embeddedTables(select));
 if (embedded.some(item => !readableTables.has(item.table))) throw refused();
 const scope = ['user_id', ...embedded.map(item => item.path + '.user_id')].map(column => `${column}=eq.${owner}`).join('&');
 return path + (path.includes('?') ? '&' : '?') + scope;
}

/** The read itself. The caller's own headers and token are left behind: neither can widen it. */
export async function readForOwner(path: string, init: RequestInit, owner: string): Promise<Response> {
 const key = process.env.SUPABASE_SERVICE_ROLE_KEY, url = process.env.SUPABASE_URL;
 if (!key || !url) throw Error('Connected apps are awaiting server setup.');
 return fetch(url + ownerPath(path, init.method, owner), { method: 'GET', cache: 'no-store', signal: init.signal ?? AbortSignal.timeout(15000), headers: { ...serviceKeyHeaders(key), 'Content-Type': 'application/json' } });
}
