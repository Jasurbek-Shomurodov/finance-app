"use client";
import type { CSSProperties, ReactNode } from 'react';
import { AssetIcon } from '@/components/presentation-foundation/asset-icon';
import { CategoryBadge } from '@/components/presentation-foundation/category-badge';
import { useLanguage } from '@/components/language-provider';
import type { StatTone } from '@/components/presentation-foundation/stat-tile';
import { categoryColor } from '@/lib/category-colors';
import { formatPercent } from '@/lib/format';
import { openProps } from '@/lib/row-open';
import type { AccountGoal } from '@/lib/account-goal';
import type { Entry } from '@/lib/finance';

type Props = {
 record: Pick<Entry, 'kind' | 'name'>; label: string; menu?: ReactNode;
 worth: string; note?: ReactNode; fact?: { label: string; value: string; tone?: StatTone };
 share: number | null; /** An account's goal: its row joins the fact, and the bar shows its progress in place of the share. */ goal?: AccountGoal; detailsLabel: ReactNode; details: ReactNode; children?: ReactNode;
 onOpen?: () => void; openLabel?: string;
};


/** One holding or account: what it is, what it is worth, its weight in the portfolio, and its details, always shown.
 * With `onOpen` a tap on the card (but its own controls) runs it; without, the card is not clickable. */
export function AssetCard({ record, label, menu, worth, note, fact, share, goal, detailsLabel, details, children, onOpen, openLabel }: Props) {
 const { t, locale } = useLanguage();
 const filled = goal ? goal.percent : share;
 const reached = goal ? goal.percent === null ? '—' : formatPercent(goal.percent, locale, 0) : share === null ? '—' : formatPercent(share, locale, 1);
 return <article className="asset-card" style={{ '--asset-color': categoryColor(record.kind) } as CSSProperties} {...openProps(onOpen, openLabel ?? t('View details for {name}', { name: record.name }))}>
  <header className="asset-card-header"><span className="asset-card-icon"><AssetIcon record={record}/></span><div><h3>{record.name}</h3><CategoryBadge kind={record.kind} label={label}/></div>{menu}</header>
  <div className="asset-card-worth"><span className="sr-only">{t('Current value')}</span><strong>{worth}</strong>{note}</div>
  {(fact || goal) && <dl className="asset-card-facts">{fact && <div><dt>{fact.label}</dt><dd className={fact.tone}>{fact.value}</dd></div>}{goal && <div><dt>{t('Goal')}</dt><dd className={(goal.percent ?? 0) >= 100 ? 'positive' : undefined}>{t('{percent} of {amount}', { percent: reached, amount: goal.amount })}</dd></div>}</dl>}
  <div className="asset-card-share" role="img" aria-label={`${t(goal ? 'Goal progress' : 'Share of holdings')}: ${reached}`}><i style={{ width: `${Math.max(0, Math.min(100, filled ?? 0))}%` }}/></div>
  <section className="asset-card-details"><div className="asset-card-details-head">{detailsLabel}</div>{details}</section>
  {children && <footer className="asset-card-actions">{children}</footer>}
 </article>;
}
