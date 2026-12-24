"use client";
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { TriangleAlert } from 'lucide-react';
import { LanguageProvider, useLanguage } from '@/components/language-provider';
import { Brand } from '@/components/presentation-foundation/brand';
import { EmptyState } from '@/components/presentation-foundation/empty-state';
import { InlineError } from '@/components/presentation-foundation/inline-error';
import { Button } from '@/components/ui/button';
import { clientError, reportClientError } from '@/lib/client-errors';
import { isMissingCode, reloadForNewVersion, reloadWaitMs } from '@/lib/stale-build';

export type BoundaryError = Error & { digest?: string };
function ErrorMessage({ reset }: { reset: () => void }) {
 const { t } = useLanguage();
 return <section className="panel"><EmptyState icon={<TriangleAlert aria-hidden="true"/>}>
  <InlineError message={t('Please try again.')} onRetry={reset}/>
  <Button variant="outline" asChild><Link href="/">{t('Open app')}</Link></Button>
 </EmptyState></section>;
}
/** What the error boundaries show: the brand, a retry and a way back, in the visitor's language. The error is
 * reported with Next's digest, which links it to the server log line of the same failure. When the app was updated while
 * this tab was open, its old code is gone: the page reloads by itself, and the card shows only if that did not help. */
export function ErrorScreen({ error, reset }: { error: BoundaryError; reset: () => void }) {
 const missingCode = isMissingCode(error);
 const [reloading, setReloading] = useState(missingCode);
 useEffect(() => {
  reportClientError(clientError('boundary', error, window.location.pathname, error.digest));
  if (!isMissingCode(error)) return;
  // The card shows at once when the page cannot reload, or when a reload under way does not get through.
  const show = setTimeout(() => setReloading(false), reloadForNewVersion() ? reloadWaitMs : 0);
  return () => clearTimeout(show);
 }, [error]);
 // Rendering again would ask for the same missing file, so Retry loads the page afresh.
 const retry = missingCode ? () => window.location.reload() : reset;
 return <LanguageProvider><main className="auth-page" aria-busy={reloading || undefined}><header className="auth-page-header"><Brand/></header>{!reloading && <ErrorMessage reset={retry}/>}</main></LanguageProvider>;
}
