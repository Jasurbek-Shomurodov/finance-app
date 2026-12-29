"use client";
import { ChevronRight } from 'lucide-react';
import { useLanguage } from '@/components/language-provider';
import { DrawerLink } from '@/components/presentation-foundation/drawer-link';
import { cashRemainder, type CashLine } from '@/lib/cash-lines';
import { formatNumber, formatSignedMoney } from '@/lib/format';

/** The hover card has room for the day's largest lines; the details list every one. */
const hoverLines = 3;
/** Money in is green and money out stays in ink, as in Transactions. */
const incoming = (amount: number) => amount > 0 ? 'positive' : undefined;

function Line({ line, linked }: { line: CashLine; linked: boolean }) {
 const { t, locale } = useLanguage();
 const category = line.category ?? t(line.label), name = line.name || category;
 const body = <><div><strong>{name}</strong>{category !== name && <span>{category}</span>}{line.notes && <span className="cash-line-note">{line.notes}</span>}</div><b className={incoming(line.amount)}>{formatSignedMoney(line.amount, line.currency, locale)}</b></>;
 if (!linked || !line.link) return <li><div className="portfolio-tooltip-row">{body}</div></li>;
 const page = t(line.link.label, { name: line.link.page ? t(line.link.page) : '' });
 return <li><DrawerLink href={line.link.href} className="portfolio-tooltip-row detail-row-link" aria-label={`${name} · ${page}`}>{body}<ChevronRight className="detail-row-chevron" aria-hidden/></DrawerLink></li>;
}

/** Where the day's cash went, under its figure: each record that moved it, with its category and the comment written on
 * it, then what no record explains. In the pinned details (`linked`) each line opens the page it came from. */
export function CashLines({ change, lines, currency, linked }: { change: number; lines: readonly CashLine[]; currency: string; linked: boolean }) {
 const { t, locale } = useLanguage();
 const shown = linked ? lines : lines.slice(0, hoverLines), more = lines.length - shown.length, rest = cashRemainder(change, lines);
 if (!lines.length && rest === null) return null;
 return <ul className="cash-lines">
  {shown.map(line => <Line key={line.id} line={line} linked={linked}/>)}
  {more > 0 && <li className="cash-lines-more">{t('{count} more', { count: formatNumber(more, locale, 0) })}</li>}
  {rest !== null && <li><div className="portfolio-tooltip-row"><div><span>{t('Exchange rates and other balance changes')}</span></div><b className={incoming(rest)}>{formatSignedMoney(rest, currency, locale)}</b></div></li>}
 </ul>;
}
