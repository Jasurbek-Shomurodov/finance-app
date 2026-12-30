import { forgetReplies } from './kept-replies';

/** An error from a JSON request. `confirmedFailure` is true when the server answered below 500,
 * so the change certainly did not happen and the same details can be sent again. */
export type RequestError = Error & { confirmedFailure: boolean; status: number };

/**
 * Sends `body` as JSON and returns the parsed reply. A reply that is not OK throws
 * `Error(result.error || fallback)`; the message is a translation key, so pass the exact text.
 * Anything but a GET may have saved, even when its reply failed, so the kept replies are forgotten (lib/kept-replies.ts);
 * `savesNothing` is for a request that changes no figure a screen shows.
 * A reply without a JSON body (a proxy's HTML error page) reads as `{}`, so the fallback is shown rather than a parse
 * error; without its own `fallback` that reads "Could not save changes.", never a blank message. A GET sends no body and is never cached; a read that should retry goes through `refreshRead` instead.
 */
export async function requestJson<T = Record<string, never>>(url: string, { method = 'POST', body, fallback = 'Could not save changes.', signal, savesNothing = method === 'GET' }: { method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'; body?: unknown; fallback?: string; signal?: AbortSignal; savesNothing?: boolean } = {}): Promise<T> {
 // Before the request, so a read under way is not kept, and after it, for one that started meanwhile.
 if (!savesNothing) forgetReplies();
 const response = await fetch(url, method === 'GET' ? { method, cache: 'no-store', signal } : { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}), signal }).finally(() => { if (!savesNothing) forgetReplies(); });
 const result = await response.json().catch(() => ({})) as T & { error?: string };
 if (!response.ok) throw Object.assign(Error(result.error || fallback), { confirmedFailure: response.status < 500, status: response.status }) as RequestError;
 return result;
}
