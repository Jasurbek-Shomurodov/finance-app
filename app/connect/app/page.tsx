"use client";
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { LanguageProvider, useLanguage } from '@/components/language-provider';
import { Brand } from '@/components/presentation-foundation/brand';
import { LoadingPlaceholder } from '@/components/presentation-foundation/loading-placeholder';
import { Button } from '@/components/ui/button';
import { requestJson } from '@/lib/api-client';
import { signInPath } from '@/lib/sign-in-path';

type Asking = { app: string; /** The site the app answers from; null for a program on this computer. */ host: string | null };
type Result = { state: 'expired' } | { state: 'connected' | 'cancelled'; redirect: string } | { state: 'sign_in' } & Asking | { state: 'confirm'; account: string; shown: string } & Asking;
type View = { state: 'loading' } | { state: 'error'; message: string } | Result;
type Step = { action: 'preview' | 'cancel' } | { action: 'confirm'; shown: string };
const request = (body: Step) => requestJson<Result>('/api/mcp/connect', { body, fallback: 'Could not connect the app. Please try again.' });

/** Where an app that asks to read someone's finances (MCP) lands: they sign in, check which app and account are being joined, and allow it or not. */
function ConnectApp() {
  const { t } = useLanguage(), router = useRouter();
  const [view, setView] = useState<View>({ state: 'loading' });
  const [busy, setBusy] = useState(false);
  const started = useRef(false);
  const run = async (step: Step) => {
    setBusy(true);
    try {
      const next = await request(step);
      // Both answers go back to the app; the panel only stays when the app cannot be opened.
      if ('redirect' in next) window.location.href = next.redirect;
      setView(next);
    } catch (reason) { setView({ state: 'error', message: (reason as Error).message }); } finally { setBusy(false); }
  };
  useEffect(() => { if (started.current) return; started.current = true; void run({ action: 'preview' }); }, []);
  const cancel = <Button variant="outline" disabled={busy} onClick={() => void run({ action: 'cancel' })}>{t('Cancel')}</Button>;
  // The app chooses its own name: plain text, isolated from the page's direction. The address is the part it cannot choose.
  const facts = 'app' in view && <dl className="connect-facts">
    <div><dt>{t('App')}</dt><dd><bdi>{view.app}</bdi></dd></div>
    <div><dt>{t('Connects to')}</dt><dd>{view.host ? <bdi>{view.host}</bdi> : t('This computer')}</dd></div>
    {view.state === 'confirm' && <div><dt>{t('Account')}</dt><dd><bdi>{view.account || '—'}</bdi></dd></div>}
  </dl>;
  return <section className="panel connect-telegram">
    <h1>{t('Connect an app')}</h1>
    {view.state === 'loading' && <LoadingPlaceholder label={t('Connect an app')} rows={1}/>}
    {view.state === 'error' && <>
      <p role="alert">{t(view.message)}</p>
      <div className="entry-actions"><Button disabled={busy} onClick={() => void run({ action: 'preview' })}>{t('Retry')}</Button>{cancel}</div>
    </>}
    {view.state === 'sign_in' && <>
      {facts}
      <p>{t('Sign in to the account this app should read. You will come back here to finish.')}</p>
      <div className="entry-actions"><Button onClick={() => router.push(signInPath)}>{t('Continue to sign in')}</Button>{cancel}</div>
    </>}
    {view.state === 'confirm' && <>
      {facts}
      <p role="note">{t('This app will be able to read all your finances in Hoggish. It cannot change anything. Allow it only if you started connecting it just now: the app chooses the name shown above.')}</p>
      <div className="entry-actions"><Button disabled={busy} onClick={() => void run({ action: 'confirm', shown: view.shown })}>{t('Allow')}</Button>{cancel}</div>
    </>}
    {(view.state === 'connected' || view.state === 'cancelled' || view.state === 'expired') && <>
      <p role="status">{t(view.state === 'connected' ? 'The app is connected. You can close this page.' : view.state === 'cancelled' ? 'Nothing was connected.' : 'This request has expired or was already used. Start connecting again from the app.')}</p>
      <div className="entry-actions"><Button variant="outline" asChild><Link href="/">{t('Open app')}</Link></Button></div>
    </>}
  </section>;
}
export default function ConnectAppPage() {
  return <LanguageProvider><main className="auth-page"><header className="auth-page-header"><Brand/></header><ConnectApp/></main></LanguageProvider>;
}
