import { mcpSetup, oauthReply, oauthUnavailable } from '@/lib/mcp/http';
import { resourceMetadata } from '@/lib/mcp/oauth';

/** Served at /.well-known/oauth-protected-resource (next.config.ts): who signs people in for /mcp. */
export const dynamic = 'force-dynamic';
export async function GET() {
 const setup = mcpSetup();
 return setup ? oauthReply(resourceMetadata(setup.origin)) : oauthUnavailable('/api/mcp/resource-metadata');
}
