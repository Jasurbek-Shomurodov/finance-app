"use client";
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useLanguage } from '@/components/language-provider';
import { Button } from '@/components/ui/button';
import { scrollBehavior } from '@/hooks/scroll-behavior';
import type { Goal } from '@/lib/planning';

type Props = { goals: readonly Goal[]; selected: string; onSelect: (id: string) => void; /** The card's content: the goal's cover, figures and progress. */summary: (goal: Goal) => ReactNode };

/** The planner's goals side by side, each with its progress; pressing one plans it. The row scrolls when the cards do
 * not fit, and only then shows Previous and Next. The chosen card is brought into view. */
export function GoalCarousel({ goals, selected, onSelect, summary }: Props) {
 const { t } = useLanguage();
 const list = useRef<HTMLUListElement>(null);
 const [room, setRoom] = useState({ before: false, after: false });
 useEffect(() => {
  const row = list.current;
  if (!row) return;
  const measure = () => {
   // Right to left, the distance scrolled is negative.
   const moved = Math.abs(row.scrollLeft), before = moved > 2, after = moved + row.clientWidth < row.scrollWidth - 2;
   setRoom(last => last.before === before && last.after === after ? last : { before, after });
  };
  const observer = new ResizeObserver(measure);
  observer.observe(row);
  row.addEventListener('scroll', measure, { passive: true });
  return () => { observer.disconnect(); row.removeEventListener('scroll', measure); };
 }, [goals.length]);
 useEffect(() => {
  const row = list.current, card = row?.querySelector<HTMLElement>('[aria-current]')?.parentElement;
  if (row && card) row.scrollTo({ left: card.offsetLeft - (row.clientWidth - card.offsetWidth) / 2, behavior: scrollBehavior() });
 }, [selected]);
 const turn = (step: 1 | -1) => {
  const row = list.current;
  if (row) row.scrollBy({ left: row.clientWidth * .8 * step * (getComputedStyle(row).direction === 'rtl' ? -1 : 1), behavior: scrollBehavior() });
 };
 const scrolls = room.before || room.after;
 return <div className="goal-carousel" role="group" aria-label={t('Goals')}>
  {scrolls && <Button variant="outline" size="icon" aria-label={t('Previous')} disabled={!room.before} onClick={() => turn(-1)}><ChevronLeft size={18} aria-hidden="true"/></Button>}
  <ul ref={list}>{goals.map(goal => <li key={goal.id}>
   <button type="button" className="goal-carousel-card" aria-current={goal.id === selected || undefined} data-leaves-form={goal.id === selected ? undefined : ''} onClick={() => onSelect(goal.id)}>{summary(goal)}</button>
  </li>)}</ul>
  {scrolls && <Button variant="outline" size="icon" aria-label={t('Next')} disabled={!room.after} onClick={() => turn(1)}><ChevronRight size={18} aria-hidden="true"/></Button>}
 </div>;
}
