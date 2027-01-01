// What the connected-app routes share: the site's own address, the answers OAuth asks for, and the setup they need.
import { accountOrigin } from '../account-access';
import { reportError } from '../monitoring';
import { serviceDatabase } from '../service-role';
import type { ClientKeys } from './oauth';

export const minClientSecret = 32;
let shortSecretReported = false;
/** MCP_CLIENT_SECRET, the key of new app ids. Unset, or too short to be a secret, it is null and the server's key signs
 * as before; a short one is reported once per server instance and never stops a request. */
function clientSecret() {
 const value = process.env.MCP_CLIENT_SECRET?.trim();
 if (!value || value.length >= minClientSecret) return value || null;
 if (!shortSecretReported) {
  shortSecretReported = true;
  void reportError('mcp', Error(`MCP_CLIENT_SECRET is shorter than ${minClientSecret} characters and is ignored: app ids are still signed with the server's key.`), {}, { alert: true });
 }
 return null;
}
/** The address, database and the keys of app ids, or null until the server has all three. */
export function mcpSetup() {
 const origin = accountOrigin(), db = serviceDatabase(), legacy = process.env.SUPABASE_SERVICE_ROLE_KEY;
 if (!origin || !db || !legacy) return null;
 const keys: ClientKeys = { current: clientSecret(), legacy };
 return { origin, db, keys };
}
export const oauthReply = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store', Pragma: 'no-cache', 'Referrer-Policy': 'no-referrer' } });
export const oauthError = (error: string, status = 400) => oauthReply({ error }, status);
/** The database or setup failing is ours, not the app's: it may try again. */
export async function oauthUnavailable(route: string, error?: unknown) {
 if (error) await reportError('mcp', error, { route, status: 503 }, { alert: 'repeated' });
 return oauthError('temporarily_unavailable', 503);
}
/** A form body's fields; null when it is too long, not a form, or repeats a field. */
export async function readForm(req: Request, read: (req: Request, max: number) => Promise<string | null>) {
 if (!/^application\/x-www-form-urlencoded\b/i.test(req.headers.get('content-type') ?? '')) return null;
 const text = await read(req, 16384);
 if (text === null) return null;
 const params = new URLSearchParams(text), keys = [...params.keys()];
 return new Set(keys).size === keys.length ? params : null;
}
