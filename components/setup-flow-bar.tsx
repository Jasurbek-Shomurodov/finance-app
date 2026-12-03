"use client";
import { ArrowLeft, Check, X } from 'lucide-react';
import { useLanguage } from '@/components/language-provider';
import { Button } from '@/components/ui/button';
import { DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { formatNumber } from '@/lib/format';

type Props = {
 /** The flow's name, read to screen readers as the dialog's title. */
 title: string;
 /** Each step's label, untranslated, in order. */
 labels: readonly string[];
 step: number;
 onGo: (step: number) => void;
 onClose: () => void;
 /** Saving: nothing can be pressed but the steps stay. */
 busy?: boolean;
 /** Saved already: Back is gone and finished steps no longer reopen. */
 locked?: boolean;
};

/** The bar across a full-screen add flow (Add asset, Add loan or debt): Back, the numbered steps (a finished one is a way
 * back to it), Close, and the progress line under them. */
export function SetupFlowBar({ title, labels, step, onGo, onClose, busy = false, locked = false }: Props) {
 const { t, locale } = useLanguage();
 const fixed = busy || locked;
 return <>
  <header className="goal-setup-bar">
   {step > 0 && !locked ? <Button type="button" variant="ghost" size="icon" disabled={busy} aria-label={t('Back')} onClick={() => onGo(step - 1)}><ArrowLeft size={18} aria-hidden="true"/></Button> : <span className="goal-setup-spacer"/>}
   <DialogTitle className="sr-only">{t(title)}</DialogTitle><DialogDescription className="sr-only">{t(labels[step] ?? '')}</DialogDescription>
   <ol className="goal-setup-steps">{labels.map((label, index) => <li key={label} aria-current={index === step ? 'step' : undefined}>
    {index < step ? <button type="button" disabled={fixed} onClick={() => onGo(index)}><span className="goal-setup-step-mark" aria-hidden="true"><Check size={13}/></span>{t(label)}</button> : <span><span className="goal-setup-step-mark" aria-hidden="true">{formatNumber(index + 1, locale, 0)}</span>{t(label)}</span>}
   </li>)}</ol>
   <Button type="button" variant="ghost" size="icon" disabled={busy} aria-label={t('Close')} onClick={onClose}><X size={18} aria-hidden="true"/></Button>
  </header>
  <div className="goal-setup-progress" aria-hidden="true"><span style={{ width: `${(step + 1) / labels.length * 100}%` }}/></div>
 </>;
}
