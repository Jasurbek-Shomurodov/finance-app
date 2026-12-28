// What the connected-app routes share: the site's own address, the answers OAuth asks for, and the setup they need.
import { accountOrigin } from '../account-access';
import { reportError } from '../monitoring';
import { serviceDatabase } from '../service-role';

/** The address, database and signing secret, or null until the server has all three. */
export function mcpSetup() {
 const origin = accountOrigin(), db = serviceDatabase(), secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
 return origin && db && secret ? { origin, db, secret } : null;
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
