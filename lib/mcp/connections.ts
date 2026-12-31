// The connections people allowed (migration 183): made on the confirmation page, exchanged once for tokens, renewed by
// the app, and ended in Settings. Reached only with the server's key, and only token hashes are stored.
import type { ServiceDatabase } from '../service-role';
import { hashSecret, isSecret, newSecret, provesChallenge, type AppClient, type AppRequest } from './oauth';

const table = '/rest/v1/mcp_connections', tokenTable = '/rest/v1/mcp_tokens';
const codeMinutes = 5, accessMinutes = 60, refreshDays = 90;
/** A replaced refresh token still renews this long: the answer was lost, or the app renewed from two places at once. Later it is a stolen one. */
const retrySeconds = 60;
export const maxConnections = 20;
const failed = (): never => { throw Error('Database request failed.'); };
const later = (now: Date, ms: number) => new Date(now.getTime() + ms).toISOString();
const at = (value: string) => encodeURIComponent(value);

type Pending = { id: string; client_hash: string; redirect_uri: string; code_challenge: string; code_expires_at: string; code_used_at: string | null };
type Used = { id: string; user_id: string; last_used_at: string | null };
export type Tokens = { access_token: string; refresh_token: string; expires_in: number };
export type Connection = { id: string; client_name: string; redirect_uri: string; created_at: string; last_used_at: string | null };

async function remove(db: ServiceDatabase, filter: string, from = table) { const response = await db.write(`${from}?${filter}`, { method: 'DELETE' }); if (!response.ok) failed(); }
async function change(db: ServiceDatabase, path: string, values: Record<string, unknown>) {
 const response = await db.write(`${path}&select=*`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(values) });
 if (!response.ok) failed();
 return (await response.json() as unknown[]).length > 0;
}

/** Records the person's Allow and returns the one-time code for the app; null when they have too many connections. */
export async function allowApp(db: ServiceDatabase, user: string, request: AppRequest, client: AppClient, now: Date): Promise<string | null> {
 // Codes never exchanged and connections that ran out show nowhere, so they never count against the limit.
 const past = at(now.toISOString());
 await remove(db, `user_id=eq.${user}&code_used_at=is.null&code_expires_at=lt.${past}`);
 await remove(db, `user_id=eq.${user}&expires_at=lt.${past}`);
 const open = await db.read<unknown[]>(`${table}?select=id&user_id=eq.${user}&limit=${maxConnections}`);
 if (open.length >= maxConnections) return null;
 const code = newSecret('hfc');
 const saved = await db.write(table, { method: 'POST', body: JSON.stringify({ user_id: user, client_hash: hashSecret(request.client_id), client_name: client.name, redirect_uri: request.redirect_uri, code_hash: hashSecret(code), code_challenge: request.code_challenge, code_expires_at: later(now, codeMinutes * 60000) }) });
 if (!saved.ok) failed();
 return code;
}

/** New tokens for a connection; the ones it already has stay as they are. Null when it was ended meanwhile. */
async function issue(db: ServiceDatabase, connection: string, now: Date): Promise<Tokens | null> {
 const access = newSecret('hfa'), refresh = newSecret('hfr'), expires = later(now, refreshDays * 86400000);
 if (!await change(db, `${table}?id=eq.${connection}`, { expires_at: expires })) return null;
 const saved = await db.write(tokenTable, { method: 'POST', body: JSON.stringify([{ token_hash: hashSecret(access), connection_id: connection, kind: 'access', expires_at: later(now, accessMinutes * 60000) }, { token_hash: hashSecret(refresh), connection_id: connection, kind: 'refresh', expires_at: expires }]) });
 if (saved.status === 409) return null;
 if (!saved.ok) failed();
 return { access_token: access, refresh_token: refresh, expires_in: accessMinutes * 60 };
}

/** Trades the one-time code for tokens. A code shown a second time ends the connection it made. */
export async function exchangeCode(db: ServiceDatabase, input: { code: unknown; client_id: string; redirect_uri: unknown; code_verifier: unknown }, now: Date): Promise<Tokens | null> {
 if (!isSecret(input.code, 'hfc')) return null;
 const [row] = await db.read<Pending[]>(`${table}?select=id,client_hash,redirect_uri,code_challenge,code_expires_at,code_used_at&code_hash=eq.${hashSecret(input.code)}`);
 if (!row || row.client_hash !== hashSecret(input.client_id) || row.redirect_uri !== input.redirect_uri || !provesChallenge(input.code_verifier, row.code_challenge)) return null;
 if (row.code_used_at) { await remove(db, `id=eq.${row.id}`); return null; }
 if (new Date(row.code_expires_at) <= now) return null;
 // Of two exchanges at once only one takes the code.
 return await change(db, `${table}?id=eq.${row.id}&code_used_at=is.null`, { code_used_at: now.toISOString() }) ? issue(db, row.id, now) : null;
}

/** Renews a connection. Every renewal gives tokens of their own, so renewals at once never undo each other; a token
 * shown again more than a minute after it was replaced ends the connection. */
export async function renew(db: ServiceDatabase, input: { refresh_token: unknown; client_id: string }, now: Date): Promise<Tokens | null> {
 if (!isSecret(input.refresh_token, 'hfr')) return null;
 const hash = hashSecret(input.refresh_token);
 const [row] = await db.read<Array<{ replaced_at: string | null; connection: { id: string; client_hash: string } }>>(`${tokenTable}?select=replaced_at,connection:mcp_connections(id,client_hash)&token_hash=eq.${hash}&kind=eq.refresh&expires_at=gt.${at(now.toISOString())}`);
 if (!row || row.connection.client_hash !== hashSecret(input.client_id)) return null;
 const { id } = row.connection;
 if (row.replaced_at && now.getTime() - new Date(row.replaced_at).getTime() > retrySeconds * 1000) { await remove(db, `id=eq.${id}`); return null; }
 await remove(db, `connection_id=eq.${id}&expires_at=lt.${at(now.toISOString())}`, tokenTable);
 // Replaced only once the new ones are saved, so a renewal that failed can be tried again at any time. It is remembered
 // until it would have run out, so showing it again ends the connection.
 const tokens = await issue(db, id, now);
 if (tokens && !row.replaced_at) await change(db, `${tokenTable}?token_hash=eq.${hash}&replaced_at=is.null`, { replaced_at: now.toISOString() });
 return tokens;
}

/** Whose finances an access token reads; 'expired' when it is one of ours that ran out, null when nobody holds it
 * (a token of an ended connection is deleted with it, so it reads as null too). */
export async function connectionOf(db: ServiceDatabase, token: unknown, now: Date): Promise<Used | 'expired' | null> {
 if (!isSecret(token, 'hfa')) return null;
 // Read without the expiry, so a token that ran out ('expired': the app renews it) is told from one nobody holds (null).
 const [row] = await db.read<Array<{ expires_at: string; connection: Used | null }>>(`${tokenTable}?select=expires_at,connection:mcp_connections(id,user_id,last_used_at)&token_hash=eq.${hashSecret(token)}&kind=eq.access`);
 if (!row) return null;
 return row.connection && new Date(row.expires_at) > now ? row.connection : 'expired';
}
/** Notes that an app read something, at most every ten minutes. */
export async function markUsed(db: ServiceDatabase, connection: { id: string; last_used_at: string | null }, now: Date) {
 if (connection.last_used_at && now.getTime() - new Date(connection.last_used_at).getTime() < 600000) return;
 await db.write(`${table}?id=eq.${connection.id}`, { method: 'PATCH', body: JSON.stringify({ last_used_at: now.toISOString() }) });
}

/** The apps a person connected, newest first. A code never exchanged is not a connection. */
export const listConnections = (db: ServiceDatabase, user: string, now: Date) =>
 db.read<Connection[]>(`${table}?select=id,client_name,redirect_uri,created_at,last_used_at&user_id=eq.${user}&expires_at=gt.${at(now.toISOString())}&order=created_at.desc`);
/** Ends one of the person's own connections; its tokens stop at once. */
export const disconnect = (db: ServiceDatabase, user: string, id: string) => remove(db, `id=eq.${id}&user_id=eq.${user}`);
/** Ends them all, as a new password signs out every device: an app someone else connected does not outlive it. */
export const disconnectAll = (db: ServiceDatabase, user: string) => remove(db, `user_id=eq.${user}`);
/** An app signing itself out with any of its tokens. */
export async function revokeToken(db: ServiceDatabase, token: unknown, client_id: string) {
 if (!isSecret(token, 'hfa') && !isSecret(token, 'hfr')) return;
 const [row] = await db.read<Array<{ connection_id: string }>>(`${tokenTable}?select=connection_id&token_hash=eq.${hashSecret(token as string)}`);
 if (row) await remove(db, `id=eq.${row.connection_id}&client_hash=eq.${hashSecret(client_id)}`);
}
