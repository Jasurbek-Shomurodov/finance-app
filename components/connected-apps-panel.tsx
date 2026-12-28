"use client";
import { useState } from 'react';
import { Copy } from 'lucide-react';
import { useLanguage } from '@/components/language-provider';
import { ConfirmDialog } from '@/components/presentation-foundation/confirm-dialog';
import { InfoHint } from '@/components/presentation-foundation/info-hint';
import { InlineError } from '@/components/presentation-foundation/inline-error';
import { LoadingPlaceholder } from '@/components/presentation-foundation/loading-placeholder';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useSessionResource } from '@/hooks/use-owner-resource';
import { requestJson } from '@/lib/api-client';
import { showNotice, showSaved } from '@/lib/feedback';
import { formatDateTime } from '@/lib/format';

type App = { id: string; name: string; host: string | null; created_at: string; last_used_at: string | null };
type Apps = { address: string | null; connections: App[] };
const none: Apps | null = null, unavailable = 'Connection unavailable. Please try again.';

/** The apps allowed to read the signed-in person's finances (MCP): the address to give a new one, and a way to end each. */
export function ConnectedAppsPanel({ demo }: { demo: boolean }) {
 const { t, locale } = useLanguage();
 const [revision, setRevision] = useState(0), remote = useSessionResource<Apps | null>('/api/mcp/connections', !demo, revision, none, unavailable);
 // The answer of a disconnect replaces the list until it is read again.
 const [changed, setChanged] = useState<Apps | null>(null), apps = changed ?? remote.data;
 const [leaving, setLeaving] = useState<App | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState('');
 const failed = remote.error || (apps && !apps.address ? unavailable : '');
 async function copy(address: string) {
  // Without clipboard access the address stays selectable in its field.
  try { await navigator.clipboard.writeText(address); showNotice('Link copied'); } catch {}
 }
 async function disconnect(app: App) {
  setBusy(true); setError('');
  try { setChanged(await requestJson<Apps>('/api/mcp/connections', { method: 'DELETE', body: { id: app.id }, fallback: unavailable })); setLeaving(null); showSaved(); }
  catch (reason) { setError(t((reason as Error).message)); } finally { setBusy(false); }
 }
 const day = (app: App) => app.last_used_at ? t('Last used {date}', { date: formatDateTime(app.last_used_at, locale) }) : t('Connected {date}', { date: formatDateTime(app.created_at, locale) });
 return <section className="panel preferences-card connected-apps"><header><h3>{t('Connected apps')}<InfoHint>{t('Let Claude or another assistant that supports MCP answer questions about your finances. Apps can only read your own workspace: they cannot add, change or delete anything, and households you belong to are not included.')} {t(demo ? 'Sign in to connect apps to your own workspace.' : 'Add this address in the app as a custom connector, then allow it here.')}</InfoHint></h3></header>
  {demo && <div className="entry-actions"><span title={t('Sign in to connect apps to your own workspace.')}><Button type="button" disabled><Copy size={16} aria-hidden="true"/>{t('Copy link')}</Button></span></div>}
  {failed && <InlineError message={t(failed)} onRetry={() => { setChanged(null); setRevision(value => value + 1); }}/>}
  {!demo && !failed && !apps && <LoadingPlaceholder label={t('Connected apps')}/>}
  {!failed && apps?.address && <>
   <div className="household-link"><Input readOnly dir="ltr" aria-label={t('Connector address')} value={apps.address} onFocus={event => event.currentTarget.select()}/><Button type="button" onClick={() => void copy(apps.address!)}><Copy size={16} aria-hidden="true"/>{t('Copy link')}</Button></div>
   {apps.connections.length ? <ul className="household-people">{apps.connections.map(app => <li key={app.id}>
    <strong><bdi>{app.name}</bdi></strong><small>{app.host ? <bdi>{app.host}</bdi> : t('This computer')} · {day(app)}</small>
    <Button type="button" size="sm" variant="outline" disabled={busy} aria-label={t('Disconnect {name}', { name: app.name })} onClick={() => { setError(''); setLeaving(app); }}>{t('Disconnect')}</Button>
   </li>)}</ul> : <p className="muted">{t('No apps connected yet.')}</p>}
  </>}
  <ConfirmDialog open={!!leaving} onClose={() => setLeaving(null)} busy={busy} destructive title={t('Disconnect {name}?', { name: leaving?.name ?? '' })} description={t('The app can no longer read your finances. You can connect it again at any time.')} confirmLabel={t('Disconnect')} error={error} onConfirm={() => disconnect(leaving!)}/>
 </section>;
}
