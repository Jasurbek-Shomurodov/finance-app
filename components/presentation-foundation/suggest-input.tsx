"use client";
import { useId, useRef, useState, type ComponentProps, type KeyboardEvent, type ReactNode } from 'react';
import { Input } from '@/components/ui/input';
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover';
import { isComposingKey } from '@/lib/keyboard-flow';

export type Suggestion = { value: string; /** Shown at the end of the option, such as a count. */ detail?: ReactNode };
type Props = Omit<ComponentProps<'input'>, 'value' | 'onChange' | 'list'> & { value: string; onValueChange: (value: string) => void; suggestions: readonly Suggestion[]; /** Names the list for screen readers. */ listLabel: string };

/** A text field that offers values as it is typed: a list under the field, walked with the arrow keys, taken with Enter
 * or a click, closed with Escape. The field stays free text; a value is only a shortcut, and once taken the list stays
 * closed until the text is typed again. */
export function SuggestInput({ value, onValueChange, suggestions, listLabel, onKeyDown, onBlur, onFocus, ...input }: Props) {
 const id = useId();
 const field = useRef<HTMLInputElement>(null);
 const [active, setActive] = useState(-1), [focused, setFocused] = useState(false), [taken, setTaken] = useState<string | null>(null);
 const open = focused && taken !== value && suggestions.length > 0;
 const current = active < suggestions.length ? active : -1;
 const take = (next: string) => { setTaken(next); setActive(-1); onValueChange(next); };
 function keyDown(event: KeyboardEvent<HTMLInputElement>) {
  onKeyDown?.(event);
  if (event.defaultPrevented || isComposingKey(event)) return;
  if (!open) { if (event.key === 'ArrowDown' && suggestions.length) { setTaken(null); setActive(0); event.preventDefault(); } return; }
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
   event.preventDefault();
   const last = suggestions.length - 1;
   setActive(event.key === 'ArrowDown' ? (current >= last ? 0 : current + 1) : (current <= 0 ? last : current - 1));
  } else if (event.key === 'Enter' && current >= 0) { event.preventDefault(); take(suggestions[current].value); }
 }
 // The list is the topmost layer while open, so Escape closes it first and the dialog around it on the next press.
 const close = () => { setTaken(value); setActive(-1); };
 return <Popover open={open} onOpenChange={next => { if (!next) close(); }}>
  <PopoverAnchor asChild>
   <Input {...input} ref={field} value={value} autoComplete="off" role="combobox" aria-autocomplete="list" aria-expanded={open} aria-controls={open ? id + '-list' : undefined} aria-activedescendant={open && current >= 0 ? `${id}-${current}` : undefined}
    onChange={event => { setTaken(null); setActive(-1); onValueChange(event.currentTarget.value); }}
    onFocus={event => { setFocused(true); onFocus?.(event); }} onBlur={event => { setFocused(false); setActive(-1); onBlur?.(event); }} onKeyDown={keyDown}/>
  </PopoverAnchor>
  <PopoverContent align="start" sideOffset={4} collisionPadding={16} className="suggest-popover" onOpenAutoFocus={event => event.preventDefault()} onCloseAutoFocus={event => event.preventDefault()} onInteractOutside={event => { if (event.target === field.current) event.preventDefault(); }}>
   <ul id={id + '-list'} role="listbox" aria-label={listLabel}>
    {suggestions.map((item, index) => <li key={item.value} id={`${id}-${index}`} role="option" aria-selected={index === current} data-active={index === current || undefined}
     onMouseDown={event => event.preventDefault()} onMouseMove={() => setActive(index)} onClick={() => take(item.value)}>
     <span>{item.value}</span>{item.detail}
    </li>)}
   </ul>
  </PopoverContent>
 </Popover>;
}
