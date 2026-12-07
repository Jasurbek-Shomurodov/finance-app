"use client";
import { useEffect } from 'react';
import { toast } from 'sonner';
import { dismissesAlerts, handleEnter, labelEnterKey, type FlowElement } from '@/lib/keyboard-flow';

const asElement = (target: EventTarget | null) => target instanceof HTMLElement ? target as unknown as FlowElement : null;

/** One Enter or Escape, after the page's own handlers have had it: a key a component already used is left alone. */
export function flowKeyDown(event: KeyboardEvent) {
 if (event.key === 'Enter') { if (handleEnter(event, asElement(event.target)) !== 'default') event.preventDefault(); return; }
 if (dismissesAlerts(event) && toast.getToasts().length) toast.dismiss();
}

export function flowFocusIn(event: FocusEvent) {
 labelEnterKey(asElement(event.target));
}

/** Keyboard flow for the whole app, mounted once in the root layout (interface.md, Keyboard): Enter moves through a
 * form's fields and saves from the last, ⌘/Ctrl+Enter saves, the phone keyboard's action key reads Next or Done, and
 * an Escape that no dialog, menu or popover took dismisses the alerts. The document hears a key after every
 * component, so a field with its own Enter or Escape keeps it by calling `preventDefault`. */
export function KeyboardFlow() {
 useEffect(() => {
  document.addEventListener('keydown', flowKeyDown);
  document.addEventListener('focusin', flowFocusIn);
  return () => { document.removeEventListener('keydown', flowKeyDown); document.removeEventListener('focusin', flowFocusIn); };
 }, []);
 return null;
}
