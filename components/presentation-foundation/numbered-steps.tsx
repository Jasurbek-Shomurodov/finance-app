"use client";
import { useLanguage } from '@/components/language-provider';
import { formatNumber } from '@/lib/format';

/** Two-digit step numbers ("01", "02"), in Latin digits like every figure in the app. */
export const stepNumber = (index: number, locale: string) => formatNumber(index + 1, locale, 0).padStart(2, '0');

/** Thin numbered progress tabs for a stepper: "01 02 03 …" over hairlines, where the steps already passed are drawn in
 * ink and a line grows under the current one. It is one progressbar for assistive technology; the numbers are visual. */
export function NumberedSteps({ total, current, label, className }: { total: number; /** Zero-based. */ current: number; label: string; className?: string }) {
 const { locale } = useLanguage();
 return <div className={className ? `numbered-steps ${className}` : 'numbered-steps'} role="progressbar" aria-valuemin={1} aria-valuemax={total} aria-valuenow={current + 1} aria-label={label}>
  {Array.from({ length: total }, (_, index) => <span key={index} className="numbered-step" data-state={index < current ? 'done' : index === current ? 'current' : 'next'} aria-hidden="true"><span>{stepNumber(index, locale)}</span><i/></span>)}
 </div>;
}
