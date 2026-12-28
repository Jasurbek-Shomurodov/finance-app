import { z } from 'zod';
import { crossSite, readJson, reply, signInAgain } from '@/lib/api-route';
import { disconnect, listConnections } from '@/lib/mcp/connections';
import { mcpSetup } from '@/lib/mcp/http';
import { mcpAddress, redirectHost } from '@/lib/mcp/oauth';
import { reportError } from '@/lib/monitoring';
import { sameOrigin, session } from '@/lib/supabase';

const unavailable = 'Connection unavailable. Please try again.';
const failed = async (error: unknown) => { await reportError('mcp', error, { route: '/api/mcp/connections', status: 503 }, { alert: 'repeated' }); return reply({ error: unavailable }, 503); };
/** The signed-in person's own connected apps, whichever workspace is open, and the address to give a new one. */
async function state(user: string) {
 const setup = mcpSetup();
 if (!setup) return reply({ address: null, connections: [] });
 const rows = await listConnections(setup.db, user, new Date());
 return reply({ address: mcpAddress(setup.origin), connections: rows.map(({ redirect_uri, client_name, ...row }) => ({ ...row, name: client_name, host: redirectHost(redirect_uri) })) });
}
export async function GET() {
 try { const auth = await session(); return auth ? await state(auth.user.id) : signInAgain(); } catch (error) { return failed(error); }
}
export async function DELETE(req: Request) {
 if (!sameOrigin(req)) return crossSite();
 try {
  const auth = await session(); if (!auth) return signInAgain();
  const parsed = z.object({ id: z.string().uuid() }).safeParse(await readJson(req)), setup = mcpSetup();
  if (!parsed.success || !setup) return reply({ error: unavailable }, 400);
  await disconnect(setup.db, auth.user.id, parsed.data.id);
  return await state(auth.user.id);
 } catch (error) { return failed(error); }
}
