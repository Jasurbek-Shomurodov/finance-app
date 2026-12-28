import { readCapped } from '@/lib/api-route';
import { revokeToken } from '@/lib/mcp/connections';
import { mcpSetup, oauthError, oauthReply, oauthUnavailable, readForm } from '@/lib/mcp/http';
import { readClient } from '@/lib/mcp/oauth';
import { limits, rateLimited } from '@/lib/rate-limit';

/** An app signs itself out (RFC 7009). An unknown token answers the same as a known one. */
export async function POST(req: Request) {
 const setup = mcpSetup();
 if (!setup) return oauthUnavailable('/api/mcp/revoke');
 if (await rateLimited(req, 'mcp-token', limits.mcpToken)) return oauthError('temporarily_unavailable', 429);
 const form = await readForm(req, readCapped);
 if (!form) return oauthError('invalid_request');
 const client_id = form.get('client_id') ?? '';
 if (!readClient(client_id, setup.secret)) return oauthError('invalid_client', 401);
 try { await revokeToken(setup.db, form.get('token'), client_id); return oauthReply({}); } catch (error) { return oauthUnavailable('/api/mcp/revoke', error); }
}
