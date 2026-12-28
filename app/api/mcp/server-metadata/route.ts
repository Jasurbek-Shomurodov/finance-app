import { mcpSetup, oauthReply, oauthUnavailable } from '@/lib/mcp/http';
import { serverMetadata } from '@/lib/mcp/oauth';

/** Served at /.well-known/oauth-authorization-server (next.config.ts): how an app registers and signs a person in. */
export const dynamic = 'force-dynamic';
export async function GET() {
 const setup = mcpSetup();
 return setup ? oauthReply(serverMetadata(setup.origin)) : oauthUnavailable('/api/mcp/server-metadata');
}
