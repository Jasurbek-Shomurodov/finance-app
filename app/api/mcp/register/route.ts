import { readCapped } from '@/lib/api-route';
import { mcpSetup, oauthError, oauthReply, oauthUnavailable } from '@/lib/mcp/http';
import { mcpScope, registerClient } from '@/lib/mcp/oauth';
import { limits, rateLimited } from '@/lib/rate-limit';

/** An app introduces itself (RFC 7591). Nothing is stored: its id is its own signed name and addresses. */
export async function POST(req: Request) {
 const setup = mcpSetup();
 if (!setup) return oauthUnavailable('/api/mcp/register');
 if (await rateLimited(req, 'mcp-register', limits.mcpSignIn)) return oauthError('temporarily_unavailable', 429);
 const text = await readCapped(req, 16384);
 let body: unknown = null;
 try { body = JSON.parse(text ?? ''); } catch { return oauthError('invalid_client_metadata'); }
 const made = registerClient(body, setup.secret);
 if ('error' in made) return oauthError(made.error);
 return oauthReply({ client_id: made.client_id, client_name: made.client.name, redirect_uris: made.client.redirects, grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none', scope: mcpScope }, 201);
}
