// A tab left open across an update of the app still asks for the old version's script files, which the new deployment
// no longer serves. The next dialog or page it opens then fails to load. Only a fresh page can fix that.

/** How long after one automatic reload another is not tried: a file that is really missing must not reload forever.
 * Well above the two minutes webpack waits for a file that never answers, so a stalled connection reloads once too. */
export const reloadPauseMs = 10 * 60_000;
/** How long a reload may take to start before the visitor is offered a button instead. */
export const reloadWaitMs = 10_000;
const reloadedAtKey = 'hf_reloaded_at';

/** Whether an error says a part of the app's own code could not be loaded. */
export function isMissingCode(error: unknown) {
 return error instanceof Error && (error.name === 'ChunkLoadError' || /^(?:Loading (?:CSS )?chunk \S+ failed|Failed to load chunk )/.test(error.message));
}

type Page = { location: Pick<Location, 'reload'>; sessionStorage: Pick<Storage, 'getItem' | 'setItem'>; navigator: Pick<Navigator, 'onLine'> };
/** Reloads the page to pick up the current version, once in `reloadPauseMs` at most. False when it does not reload: offline, just
 * reloaded, or a browser that keeps no session storage, where a repeat could not be noticed. */
export function reloadForNewVersion(page: Page = window, now = Date.now()) {
 if (page.navigator.onLine === false) return false;
 try {
  const last = Number(page.sessionStorage.getItem(reloadedAtKey));
  if (last && Math.abs(now - last) < reloadPauseMs) return false;
  page.sessionStorage.setItem(reloadedAtKey, String(now));
 } catch { return false; }
 page.location.reload();
 return true;
}
