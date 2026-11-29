"use client";
import { useRef, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import { useLanguage } from '@/components/language-provider';
import { shiftMonth } from '@/lib/calendar-days';
import { formatMonthShort, formatMonthYear } from '@/lib/format';

/** The months a scrubber shows: `count` months ending at `max`, or, when the chosen month is older than that window,
 * the window that starts at the chosen month. */
export function scrubberMonths(month: string, max: string, count: number) {
 const end = month >= shiftMonth(max, -(count - 1)) ? max : shiftMonth(month, count - 1);
 return Array.from({ length: count }, (_, index) => shiftMonth(end, index - (count - 1)));
}

/** The month under a point `fraction` (0–1) of the way along the track, read from the start edge. */
export function scrubberIndex(fraction: number, count: number) {
 return Math.min(count - 1, Math.max(0, Math.floor(fraction * count)));
}

/** A period scrubber: the recent months as one track. Press or drag along it to move through the months, or use the
 * arrow keys, Home and End; the thumb springs to the month under the pointer. It is a slider for assistive technology,
 * named by `label` and read as the month and year. */
export function MonthScrubber({ month, max, onChange, label, count = 12 }: { month: string; max: string; onChange: (month: string) => void; label: string; count?: number }) {
 const { locale } = useLanguage();
 const months = scrubberMonths(month, max, count), at = Math.max(0, months.indexOf(month));
 const track = useRef<HTMLDivElement>(null), dragging = useRef(false);
 const pick = (index: number) => { const next = months[index]; if (next && next !== month) onChange(next); };
 const pickAt = (clientX: number) => {
  const node = track.current;
  if (!node) return;
  const box = node.getBoundingClientRect(), rtl = getComputedStyle(node).direction === 'rtl';
  const fraction = box.width ? (clientX - box.left) / box.width : 0;
  pick(scrubberIndex(rtl ? 1 - fraction : fraction, months.length));
 };
 const down = (event: PointerEvent<HTMLDivElement>) => { dragging.current = true; event.currentTarget.setPointerCapture?.(event.pointerId); pickAt(event.clientX); };
 const move = (event: PointerEvent<HTMLDivElement>) => { if (dragging.current) pickAt(event.clientX); };
 const up = () => { dragging.current = false; };
 const key = (event: KeyboardEvent<HTMLDivElement>) => {
  const rtl = getComputedStyle(event.currentTarget).direction === 'rtl';
  const step = { ArrowLeft: rtl ? 1 : -1, ArrowRight: rtl ? -1 : 1, ArrowDown: -1, ArrowUp: 1 }[event.key];
  const target = step !== undefined ? at + step : event.key === 'Home' ? 0 : event.key === 'End' ? months.length - 1 : null;
  if (target === null) return;
  event.preventDefault();
  pick(Math.min(months.length - 1, Math.max(0, target)));
 };
 return <div ref={track} className="month-scrubber" role="slider" tabIndex={0} aria-label={label} aria-valuemin={1} aria-valuemax={months.length} aria-valuenow={at + 1} aria-valuetext={formatMonthYear(month, locale)}
  style={{ '--scrub-count': months.length, '--scrub-at': at } as CSSProperties} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onKeyDown={key}>
  <i className="month-scrubber-thumb" aria-hidden="true"/>
  {months.map(each => <span key={each} className="month-scrubber-tick" data-active={each === month || undefined} data-year={each.endsWith('-01') || undefined} aria-hidden="true">{formatMonthShort(each, locale)}</span>)}
 </div>;
}
