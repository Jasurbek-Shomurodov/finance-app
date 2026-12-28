import { cookies } from 'next/headers';
import { mcpSetup, oauthError, oauthUnavailable } from '@/lib/mcp/http';
import { appAnswer, appRequestCookie, appRequestMinutes, connectAppPage, packAppRequest, readAppRequest } from '@/lib/mcp/oauth';
import { limits, rateLimited } from '@/lib/rate-limit';

const go = (location: string) => new Response(null, { status: 303, headers: { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', Location: location } });
/** Where an app sends the person. The request waits in a cookie while they sign in, then the confirmation page reads it.
 * An app we cannot recognise is sent nowhere: the page says the request is not valid. */
export async function GET(req: Request) {
 const setup = mcpSetup();
 if (!setup) return oauthUnavailable('/api/mcp/authorize');
 if (await rateLimited(req, 'mcp-authorize', limits.mcpSignIn)) return oauthError('temporarily_unavailable', 429);
 const { origin, secret } = setup, params = new URL(req.url).searchParams, asked = readAppRequest(params, origin, secret), jar = await cookies();
 if (asked && 'refused' in asked) return go(appAnswer(asked, origin, { error: asked.refused }));
 const waiting = asked && packAppRequest(params, new Date());
 if (waiting) jar.set(appRequestCookie, waiting, { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/', maxAge: appRequestMinutes * 60 });
 else jar.delete(appRequestCookie);
 return go(origin + connectAppPage);
}
