// Signing a connected app in, the OAuth 2.1 way MCP clients expect: an app registers itself, sends the person to the
// confirmation page, and trades the one-time code (with its PKCE proof) for short-lived tokens. This file holds the
// rules; lib/mcp/connections.ts keeps the connections. Tokens are ours alone and open only the read-only address.
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';

export const mcpPath = '/mcp';
/** The only permission there is. */
export const mcpScope = 'finance:read';
/** Holds an app's request while the person signs in, so every sign-in method can return to the confirmation page. */
export const appRequestCookie = 'hf_mcp_connect';
export const connectAppPage = '/connect/app';
export const appRequestMinutes = 15;
export const mcpAddress = (origin: string) => origin + mcpPath;

export const hashSecret = (value: string) => createHash('sha256').update(value).digest('hex');
export const newSecret = (prefix: 'hfc' | 'hfa' | 'hfr') => `${prefix}_${randomBytes(32).toString('base64url')}`;
export const isSecret = (value: unknown, prefix: 'hfc' | 'hfa' | 'hfr'): value is string => typeof value === 'string' && value.startsWith(prefix + '_') && /^[A-Za-z0-9_-]{47}$/.test(value);
const same = (a: string, b: string) => { const left = Buffer.from(a), right = Buffer.from(b); return left.length === right.length && timingSafeEqual(left, right); };

/** The web addresses a code may be sent to: Claude's and ChatGPT's own. Anything else on the web is refused, so a link made by
 * someone else cannot carry a person's code to a site of theirs. */
const webCallbacks = [
 /^https:\/\/claude\.(?:ai|com)\/api\/mcp\/auth_callback$/,
 /^https:\/\/chatgpt\.com\/connector_platform_oauth_redirect$/,
 /^https:\/\/chatgpt\.com\/connector\/oauth\/[A-Za-z0-9_-]{1,128}$/,
];
/** An app on the person's own computer listens on a port of its choice (RFC 8252). */
function loopback(uri: string) {
 try {
  const url = new URL(uri);
  return url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) && !url.username && !url.password && !url.hash ? url : null;
 } catch { return null; }
}
export const allowedRedirect = (uri: string) => uri.length <= 512 && (webCallbacks.some(pattern => pattern.test(uri)) || !!loopback(uri));
/** Whether a request's address is one the app registered; a local app may come back on another port. */
export function redirectMatches(registered: readonly string[], uri: string) {
 if (!allowedRedirect(uri)) return false;
 if (registered.includes(uri)) return true;
 const wanted = loopback(uri);
 return !!wanted && registered.some(item => { const known = loopback(item); return !!known && known.hostname === wanted.hostname && known.pathname === wanted.pathname && known.search === wanted.search; });
}
/** Where the code goes, as the confirmation page names it. */
export const redirectHost = (uri: string) => loopback(uri) ? null : new URL(uri).host;

export type AppClient = { name: string; redirects: string[] };
const clientShape = z.object({ n: z.string().min(1).max(80), r: z.array(z.string().max(512)).min(1).max(5) });
const registration = z.object({ client_name: z.string().optional(), redirect_uris: z.array(z.string()).min(1).max(20), token_endpoint_auth_method: z.string().optional() });
/** A name an app gave itself, made safe to show: no control or direction characters, one line. */
const plainName = (name: string | undefined) => Array.from((name ?? '').replace(/[\p{C}\p{Zl}\p{Zp}]/gu, ' ').replace(/\s+/g, ' ').trim()).slice(0, 40).join('') || 'MCP app';
/** The keys an app's id is signed with. `legacy` is the server's database key, which signed every id at first
 * (`payload.signature`, version v1) and still does until MCP_CLIENT_SECRET is set. `current` is that secret: it signs
 * every new id (`payload.v2.signature`). A plain string is the legacy key alone. To retire the legacy key one day, stop
 * reading ids that carry no version in `readClient`; every app registered before the secret then registers again. */
export type ClientKeys = { current: string | null; legacy: string };
const clientKeys = (keys: ClientKeys | string): ClientKeys => typeof keys === 'string' ? { current: null, legacy: keys } : keys;
const currentVersion = 'v2';
const signature = (payload: string, secret: string, version = 'v1') => createHmac('sha256', secret).update(`mcp-client:${version}:${payload}`).digest('base64url');
/** Registers an app without storing anything: its id is its own signed details. */
export function registerClient(body: unknown, keys: ClientKeys | string): { client_id: string; client: AppClient } | { error: 'invalid_redirect_uri' | 'invalid_client_metadata' } {
 const parsed = registration.safeParse(body);
 if (!parsed.success) return { error: 'invalid_client_metadata' };
 // Editors name every address they may use; the ones a code may go to are kept, and the answer says which.
 const redirects = [...new Set(parsed.data.redirect_uris)].filter(allowedRedirect).slice(0, 5);
 if (!redirects.length) return { error: 'invalid_redirect_uri' };
 const client = { name: plainName(parsed.data.client_name), redirects };
 const payload = Buffer.from(JSON.stringify({ n: client.name, r: client.redirects })).toString('base64url');
 const { current, legacy } = clientKeys(keys);
 return { client_id: current ? `${payload}.${currentVersion}.${signature(payload, current, currentVersion)}` : `${payload}.${signature(payload, legacy)}`, client };
}
/** The app behind an id, or null when we never signed it. An id without a version was signed with the legacy key, one
 * marked v2 with the current one; no id is accepted under the other's key. */
export function readClient(id: unknown, keys: ClientKeys | string): AppClient | null {
 if (typeof id !== 'string' || id.length > 4096) return null;
 const parts = id.split('.'), marked = parts.length === 3 && parts[1] === currentVersion, payload = parts[0], signed = parts[marked ? 2 : 1];
 if (!payload || !signed || (parts.length !== 2 && !marked)) return null;
 const { current, legacy } = clientKeys(keys);
 // Both signatures are worked out and compared in full every time, so how long an answer takes says nothing about the keys.
 const byCurrent = same(signed, signature(payload, current ?? legacy, currentVersion)), byLegacy = same(signed, signature(payload, legacy));
 if (!(marked ? byCurrent && current !== null : byLegacy)) return null;
 try { const parsed = clientShape.safeParse(JSON.parse(Buffer.from(payload, 'base64url').toString())); return parsed.success ? { name: parsed.data.n, redirects: parsed.data.r } : null; } catch { return null; }
}

export type AppRequest = { client_id: string; redirect_uri: string; state: string | null; code_challenge: string };
/** An app's request to connect. `refused` is an answer the app may hear (its address is checked by then); null means
 * the app or its address is unknown, and nobody is sent anywhere. A repeated parameter is refused too. */
export function readAppRequest(params: URLSearchParams, origin: string, keys: ClientKeys | string): { request: AppRequest; client: AppClient } | { refused: string; redirect_uri: string; state: string | null } | null {
 const one = (name: string) => { const all = params.getAll(name); return all.length === 1 ? all[0] : null; };
 const client = readClient(one('client_id'), keys), redirect_uri = one('redirect_uri');
 if (!client || !redirect_uri || !redirectMatches(client.redirects, redirect_uri)) return null;
 const state = one('state'), refuse = (refused: string) => ({ refused, redirect_uri, state: state && state.length <= 1024 ? state : null });
 if ((state?.length ?? 0) > 1024 || ['state', 'scope', 'resource', 'code_challenge', 'code_challenge_method', 'response_type'].some(name => params.getAll(name).length > 1)) return refuse('invalid_request');
 if (one('response_type') !== 'code') return refuse('unsupported_response_type');
 const code_challenge = one('code_challenge') ?? '';
 if (one('code_challenge_method') !== 'S256' || !/^[A-Za-z0-9_-]{43}$/.test(code_challenge)) return refuse('invalid_request');
 if (!isOurs(one('resource'), origin)) return refuse('invalid_target');
 const scopes = (one('scope') ?? '').split(' ').filter(Boolean);
 // Others asked for beside ours (offline_access) are left out of what is granted; the token answer says so.
 if (scopes.length && !scopes.includes(mcpScope)) return refuse('invalid_scope');
 return { request: { client_id: one('client_id')!, redirect_uri, state, code_challenge }, client };
}
/** A named resource must be this address; older apps name none. */
export const isOurs = (resource: string | null | undefined, origin: string) => !resource || resource.replace(/\/$/, '') === mcpAddress(origin);
/** The app's address with the answer on it, naming us as the one who answered (RFC 9207). */
export function appAnswer(request: { redirect_uri: string; state: string | null }, origin: string, answer: { code: string } | { error: string }) {
 const url = new URL(request.redirect_uri);
 for (const [key, value] of Object.entries(answer)) url.searchParams.set(key, value);
 if (request.state !== null) url.searchParams.set('state', request.state);
 url.searchParams.set('iss', origin);
 return url.href;
}

const cookieShape = z.object({ q: z.string().max(6000), at: z.number() });
/** The waiting request as a cookie value, or null when it would not fit in one. */
export function packAppRequest(params: URLSearchParams, now: Date) {
 const value = Buffer.from(JSON.stringify({ q: params.toString(), at: now.getTime() })).toString('base64url');
 return value.length <= 3800 ? value : null;
}
export function unpackAppRequest(value: unknown, now: Date): URLSearchParams | null {
 if (typeof value !== 'string' || !value) return null;
 try {
  const parsed = cookieShape.safeParse(JSON.parse(Buffer.from(value, 'base64url').toString()));
  if (!parsed.success || parsed.data.at > now.getTime() + 60000 || now.getTime() - parsed.data.at > appRequestMinutes * 60000) return null;
  return new URLSearchParams(parsed.data.q);
 } catch { return null; }
}
/** What the person was shown, so their Allow counts for exactly that request and account and no other. */
export const shownRequest = (cookie: string, user: string) => hashSecret(`${user}:${cookie}`);

/** The PKCE proof: the verifier behind the challenge the app sent first. */
export const provesChallenge = (verifier: unknown, challenge: string) => typeof verifier === 'string' && /^[A-Za-z0-9._~-]{43,128}$/.test(verifier) && same(createHash('sha256').update(verifier).digest('base64url'), challenge);

export const resourceMetadata = (origin: string) => ({ resource: mcpAddress(origin), authorization_servers: [origin], scopes_supported: [mcpScope], bearer_methods_supported: ['header'], resource_name: 'Hoggish' });
export const serverMetadata = (origin: string) => ({
 issuer: origin,
 authorization_endpoint: origin + '/api/mcp/authorize', token_endpoint: origin + '/api/mcp/token', registration_endpoint: origin + '/api/mcp/register', revocation_endpoint: origin + '/api/mcp/revoke',
 response_types_supported: ['code'], response_modes_supported: ['query'], grant_types_supported: ['authorization_code', 'refresh_token'],
 code_challenge_methods_supported: ['S256'], token_endpoint_auth_methods_supported: ['none'], revocation_endpoint_auth_methods_supported: ['none'],
 scopes_supported: [mcpScope], authorization_response_iss_parameter_supported: true,
});
/** What a request without a valid token is told: where to sign in, and for what. */
export const challenge = (origin: string, invalid: boolean) => `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource${mcpPath}", scope="${mcpScope}"${invalid ? ', error="invalid_token"' : ''}`;
