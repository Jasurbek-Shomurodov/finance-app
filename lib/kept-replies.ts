// The last good reply of each read, in this page's memory only: a screen opened again shows it at once while the read runs
// again behind it (hooks/use-owner-resource.ts). Any save forgets every reply, and a read that started before the save is
// never kept, so a figure from before a save is not shown after it. Signing out forgets them too. Nothing is written to
// disk, and a reload starts empty.

/** Replies kept at most, the least recently kept dropped first: a person paging through years of months keeps no more. */
const maxReplies = 60;
/** A reply older than this is not shown: a page left open overnight loads as on a first visit. */
export const keptForMs = 30 * 60_000;
const replies = new Map<string, { text: string; at: number }>();
let version = 0;

/** Changes with every save. A read notes it before it starts and hands it back to `keepReply`. */
export const repliesVersion = () => version;
/** Keeps a read's reply, unless something was saved since `startedAt`. */
export function keepReply(scope: string, text: string, startedAt: number, now = Date.now()) {
 if (startedAt !== version) return;
 replies.delete(scope);
 replies.set(scope, { text, at: now });
 if (replies.size > maxReplies) replies.delete(replies.keys().next().value!);
}
/** The kept reply of `scope` as its own copy, or undefined. */
export function keptReply<T>(scope: string, now = Date.now()): T | undefined {
 const kept = replies.get(scope);
 return kept && now - kept.at < keptForMs ? JSON.parse(kept.text) as T : undefined;
}
/** Nobody is signed in: nothing kept may be shown to whoever signs in next. */
export function dropReplies() { replies.clear(); }
/** After a save: every reply kept or under way is out of date. */
export function forgetReplies() { version++; replies.clear(); }
