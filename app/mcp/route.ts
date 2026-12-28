import { createMcpHandler } from '@modelcontextprotocol/server';
import { readCapped } from '@/lib/api-route';
import { afterResponse } from '@/lib/after-response';
import { connectionOf, markUsed } from '@/lib/mcp/connections';
import { mcpSetup, oauthError, oauthUnavailable } from '@/lib/mcp/http';
import { challenge } from '@/lib/mcp/oauth';
import { mcpServer } from '@/lib/mcp/tools';
import { limits, rateLimited } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/** The read-only address for connected apps (MCP). Every request carries its own token; nothing is kept between them. */
async function answer(req: Request) {
 const setup = mcpSetup();
 if (!setup) return oauthUnavailable('/mcp');
 const { origin, db } = setup, from = req.headers.get('origin');
 // A web page elsewhere has no business here; apps and their servers send no Origin.
 if (from && from !== origin) return oauthError('invalid_request', 403);
 const header = req.headers.get('authorization'), token = /^Bearer +(\S+)$/i.exec(header ?? '')?.[1], now = new Date();
 let connection: Awaited<ReturnType<typeof connectionOf>>;
 try { connection = await connectionOf(db, token, now); } catch (error) { return oauthUnavailable('/mcp', error); }
 if (!connection) return Response.json({ error: header ? 'invalid_token' : 'unauthorized' }, { status: 401, headers: { 'Cache-Control': 'no-store', 'WWW-Authenticate': challenge(origin, !!header) } });
 const { user_id: owner } = connection, used = connection;
 if (await rateLimited(req, 'mcp', limits.mcp, owner, { perIp: false })) return Response.json({ error: 'Too many requests. Please try again later.' }, { status: 429, headers: { 'Cache-Control': 'no-store', 'Retry-After': '60' } });
 afterResponse(() => markUsed(db, used, now).catch(() => null));
 const message = req.method === 'POST' ? await readCapped(req, 65536).catch(() => null) : null;
 if (req.method === 'POST' && message === null) return oauthError('invalid_request', 413);
 // The limit counts requests, so one request is one message: a list of them (dropped from MCP in 2025) is refused.
 if (message?.trimStart().startsWith('[')) return Response.json({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Send one message per request; batches are not supported.' } }, { status: 400, headers: { 'Cache-Control': 'no-store' } });
 // Nothing here ever changes while an app listens, so no stream is kept open.
 const response = await createMcpHandler(() => mcpServer(owner), { legacy: 'stateless', maxSubscriptions: 0 }).fetch(message === null ? req : new Request(req.url, { method: 'POST', headers: req.headers, body: message, signal: req.signal }));
 response.headers.set('Cache-Control', 'no-store');
 return response;
}
export { answer as GET, answer as POST, answer as DELETE };
