import { readCapped } from '@/lib/api-route';
import { exchangeCode, renew } from '@/lib/mcp/connections';
import { mcpSetup, oauthError, oauthReply, oauthUnavailable, readForm } from '@/lib/mcp/http';
import { isOurs, mcpScope, readClient } from '@/lib/mcp/oauth';
import { limits, rateLimited } from '@/lib/rate-limit';

/** An app trades its one-time code for tokens, or renews them. */
export async function POST(req: Request) {
 const setup = mcpSetup();
 if (!setup) return oauthUnavailable('/api/mcp/token');
 if (await rateLimited(req, 'mcp-token', limits.mcpToken)) return oauthError('temporarily_unavailable', 429);
 const form = await readForm(req, readCapped);
 if (!form) return oauthError('invalid_request');
 const client_id = form.get('client_id') ?? '', grant = form.get('grant_type');
 if (!readClient(client_id, setup.secret)) return oauthError('invalid_client', 401);
 if (!isOurs(form.get('resource'), setup.origin)) return oauthError('invalid_target');
 if (grant !== 'authorization_code' && grant !== 'refresh_token') return oauthError('unsupported_grant_type');
 try {
  const now = new Date();
  const tokens = grant === 'authorization_code'
   ? await exchangeCode(setup.db, { code: form.get('code'), client_id, redirect_uri: form.get('redirect_uri'), code_verifier: form.get('code_verifier') }, now)
   : await renew(setup.db, { refresh_token: form.get('refresh_token'), client_id }, now);
  return tokens ? oauthReply({ ...tokens, token_type: 'Bearer', scope: mcpScope }) : oauthError('invalid_grant');
 } catch (error) { return oauthUnavailable('/api/mcp/token', error); }
}
