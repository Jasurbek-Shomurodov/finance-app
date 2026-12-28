import { cookies } from 'next/headers';
import { z } from 'zod';
import { readJson, reply as answer, tooManyAttempts } from '@/lib/api-route';
import { allowApp } from '@/lib/mcp/connections';
import { mcpSetup } from '@/lib/mcp/http';
import { appAnswer, appRequestCookie, readAppRequest, redirectHost, shownRequest, unpackAppRequest } from '@/lib/mcp/oauth';
import { reportError } from '@/lib/monitoring';
import { limits, rateLimited } from '@/lib/rate-limit';
import { sameOrigin, session } from '@/lib/supabase';

const reply = (data: unknown, status = 200) => answer(data, status, { noReferrer: true });
const failure = 'Could not connect the app. Please try again.';
const body = z.discriminatedUnion('action', [z.object({ action: z.literal('preview') }), z.object({ action: z.literal('cancel') }), z.object({ action: z.literal('confirm'), shown: z.string().max(64) })]);
/** The confirmation page: which app is asking, for which account, the Allow itself, and Cancel. Nothing is connected
 * until a signed-in person allows exactly the request they were shown. */
export async function POST(req: Request) {
 if (!sameOrigin(req)) return reply({ error: 'Request rejected.' }, 403);
 const parsed = body.safeParse(await readJson(req)), setup = mcpSetup();
 if (!parsed.success) return reply({ error: failure }, 400);
 if (!setup) return reply({ error: failure }, 503);
 const { origin, db, secret } = setup, jar = await cookies(), waiting = jar.get(appRequestCookie)?.value, now = new Date();
 try {
  const params = unpackAppRequest(waiting, now), asked = params && readAppRequest(params, origin, secret);
  if (!waiting || !asked || 'refused' in asked) { jar.delete(appRequestCookie); return reply({ state: 'expired' }); }
  const { request, client } = asked;
  if (parsed.data.action === 'cancel') { jar.delete(appRequestCookie); return reply({ state: 'cancelled', redirect: appAnswer(request, origin, { error: 'access_denied' }) }); }
  const app = { app: client.name, host: redirectHost(request.redirect_uri) }, signedIn = await session();
  if (!signedIn) return reply({ state: 'sign_in', ...app });
  const shown = shownRequest(waiting, signedIn.user.id), confirm = { state: 'confirm', ...app, account: signedIn.user.email || signedIn.user.phone || '', shown };
  // Another request or account since the page was drawn: it is shown again, never allowed unseen.
  if (parsed.data.action === 'preview' || parsed.data.shown !== shown) return reply(confirm);
  if (await rateLimited(req, 'mcp-connect', limits.account, signedIn.user.id, { perIp: false })) return tooManyAttempts(true);
  const code = await allowApp(db, signedIn.user.id, request, client, now);
  if (!code) return reply({ error: 'You have too many connected apps. Disconnect one in Settings first.' }, 409);
  jar.delete(appRequestCookie);
  return reply({ state: 'connected', redirect: appAnswer(request, origin, { code }) });
 } catch (error) {
  await reportError('mcp', error, { route: '/api/mcp/connect', status: 503 }, { alert: 'repeated' });
  return reply({ error: failure }, 503);
 }
}
