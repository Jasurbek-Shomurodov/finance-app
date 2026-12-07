/** Keyboard flow for every form in the app (interface.md, Keyboard): Enter in a single-line field goes to the next
 * field and saves from the last one, ⌘/Ctrl+Enter saves from anywhere, and the phone keyboard's action key says which
 * of the two it will do. The rules are here, free of React, so they can be tested; `components/keyboard-flow.tsx`
 * listens once for the whole document. */

/** The little of an element these rules read, so tests can stand in for the DOM. */
export type FlowElement = {
 tagName: string;
 type?: string;
 disabled?: boolean;
 readOnly?: boolean;
 tabIndex?: number;
 isContentEditable?: boolean;
 enterKeyHint?: string;
 getAttribute(name: string): string | null;
 hasAttribute(name: string): boolean;
 setAttribute?(name: string, value: string): void;
 removeAttribute?(name: string): void;
 closest(selector: string): FlowElement | null;
 querySelectorAll?(selector: string): ArrayLike<FlowElement>;
 getClientRects?(): { length: number };
 focus?(): void;
 select?(): void;
 requestSubmit?(submitter?: FlowElement): void;
};

export type FlowKey = { key: string; keyCode?: number; isComposing?: boolean; /** React's event keeps `isComposing` on the browser's own. */ nativeEvent?: { isComposing?: boolean }; repeat?: boolean; defaultPrevented?: boolean; shiftKey?: boolean; altKey?: boolean; ctrlKey?: boolean; metaKey?: boolean };

/** Marks a control Enter passes over on its way to the next field, such as the ⓘ beside a label. */
export const skipAttribute = 'data-field-skip';
/** Marks an action-key label this module wrote, so it may rewrite it; a label the author wrote is never touched. */
const hintAttribute = 'data-enter-hint';
/** Where Enter looks for the next field: the form, or a dialog or popover that holds fields without one. */
const scopeSelector = 'form,[role=dialog],[role=alertdialog]';
const candidates = 'input,select,textarea,button,[role=combobox]';
/** Inputs a person types a line into. Checkboxes, radios, files and buttons keep their own Enter. */
const typedInputs = new Set(['', 'text', 'number', 'email', 'tel', 'url', 'password']);
/** A label the author chose for the action key that means "Enter acts here", so the field keeps its Enter. */
const actingHints = new Set(['search', 'go', 'send', 'done', 'enter', 'previous']);

const tag = (element: FlowElement) => element.tagName.toUpperCase();
const inputType = (element: FlowElement) => (element.type ?? element.getAttribute('type') ?? '').toLowerCase();

/** Enter that belongs to an input method: it confirms a word being composed, so it must not move or save. Safari sends
 * that Enter after the composition has ended, with `isComposing` false, and only keyCode 229 gives it away. */
export function isComposingKey(event: FlowKey) {
 return event.isComposing === true || event.nativeEvent?.isComposing === true || event.keyCode === 229;
}

/** A single-line field a person types into. */
function isTypedInput(element: FlowElement) {
 return tag(element) === 'INPUT' && typedInputs.has(inputType(element));
}

/** Whether Enter may leave this field: a typed single-line input or a closed list. A note keeps its line breaks, a
 * button, checkbox or picker its own Enter, a search its search, and a field with an open list of suggestions its pick. */
export function leavesOnEnter(element: FlowElement) {
 if (element.isContentEditable) return false;
 if (tag(element) === 'SELECT') return true;
 if (!isTypedInput(element)) return false;
 if (element.getAttribute('role') === 'searchbox') return false;
 if (element.getAttribute('aria-expanded') === 'true' && element.getAttribute('aria-activedescendant')) return false;
 const hint = element.hasAttribute(hintAttribute) ? '' : (element.getAttribute('enterkeyhint') ?? '').toLowerCase();
 return !actingHints.has(hint);
}

/** A control Enter stops at: something to fill in or choose. Buttons count only when they open a picker (a date, an
 * account, a category); toggles, checkboxes, ⓘ hints and the footer's buttons are reached with Tab. */
export function isField(element: FlowElement) {
 if (element.disabled || element.hasAttribute(skipAttribute) || element.tabIndex === -1) return false;
 if (element.getAttribute('aria-hidden') === 'true' || element.closest(`[inert],[aria-hidden=true],[${skipAttribute}]`)) return false;
 if (element.getClientRects && element.getClientRects().length === 0) return false;
 const name = tag(element);
 if (name === 'SELECT' || name === 'TEXTAREA') return !element.readOnly;
 if (name === 'INPUT') return !element.readOnly && (typedInputs.has(inputType(element)) || inputType(element) === 'search');
 if (element.getAttribute('role') === 'combobox') return true;
 const popup = element.getAttribute('aria-haspopup');
 return name === 'BUTTON' && (popup === 'dialog' || popup === 'listbox');
}

/** The form, dialog or popover whose fields Enter walks through. */
export function flowScope(element: FlowElement) {
 return element.closest(scopeSelector);
}

/** The field after this one in its scope, in reading order. */
export function nextField(element: FlowElement, scope: FlowElement | null = flowScope(element)) {
 if (!scope?.querySelectorAll) return null;
 const all = Array.from(scope.querySelectorAll(candidates));
 const index = all.indexOf(element);
 if (index < 0) return null;
 return all.slice(index + 1).find(isField) ?? null;
}

/** Moves to the next field and selects what a typed field holds, as Tab does. False when this was the last one. */
export function focusNextField(element: FlowElement, scope?: FlowElement | null) {
 const next = nextField(element, scope);
 if (!next) return false;
 next.focus?.();
 if (isTypedInput(next) && inputType(next) !== 'number') { try { next.select?.(); } catch { /* an input kind without a selection */ } }
 return true;
}

/** The button Enter presses in a form: its first submit button, as in the browser's own rule. */
export function defaultButton(form: FlowElement) {
 if (tag(form) !== 'FORM' || !form.querySelectorAll) return null;
 return Array.from(form.querySelectorAll('button,input')).find(button => {
  const type = inputType(button);
  return tag(button) === 'BUTTON' ? type !== 'button' && type !== 'reset' : type === 'submit' || type === 'image';
 }) ?? null;
}

/** Saves the form through its default button, so a Save that is switched off stays off. */
export function submitForm(form: FlowElement) {
 const button = defaultButton(form);
 if (!button || button.disabled || !form.requestSubmit) return false;
 form.requestSubmit(button);
 return true;
}

/** What one Enter does. `next`: focus moved on. `submit`: this module saved the form (⌘/Ctrl+Enter, or Enter on a
 * last field that is a list). `default`: left to the browser, which saves a form from its last typed field and gives
 * every other control its own Enter. */
export type EnterOutcome = 'next' | 'submit' | 'default';

export function handleEnter(event: FlowKey, target: FlowElement | null): EnterOutcome {
 if (event.key !== 'Enter' || event.defaultPrevented || event.repeat || isComposingKey(event) || !target) return 'default';
 if (event.shiftKey || event.altKey) return 'default';
 const scope = flowScope(target);
 if (!scope) return 'default';
 if (event.metaKey || event.ctrlKey) {
  const name = tag(target);
  const inField = name === 'INPUT' || name === 'TEXTAREA' || name === 'SELECT';
  return inField && submitForm(target.closest('form') ?? scope) ? 'submit' : 'default';
 }
 if (!leavesOnEnter(target)) return 'default';
 if (focusNextField(target, scope)) return 'next';
 // The last field. The browser saves a form from a typed field by itself; a list has no such rule.
 return tag(target) === 'SELECT' && submitForm(scope) ? 'submit' : 'default';
}

/** Labels the phone keyboard's action key when a field takes the focus: "next" while fields follow, "done" on the
 * last one of a form. A label the author set, a search and a note are left alone. */
export function labelEnterKey(target: FlowElement | null) {
 if (!target || !isTypedInput(target) || !target.setAttribute) return;
 if (target.hasAttribute('enterkeyhint') && !target.hasAttribute(hintAttribute)) return;
 const scope = flowScope(target);
 if (!scope || !leavesOnEnter(target)) return;
 const hint = nextField(target, scope) ? 'next' : tag(scope) === 'FORM' ? 'done' : '';
 if (!hint) { if (target.hasAttribute(hintAttribute)) { target.removeAttribute?.('enterkeyhint'); target.removeAttribute?.(hintAttribute); } return; }
 target.setAttribute('enterkeyhint', hint);
 target.setAttribute(hintAttribute, '');
}

/** Escape that nothing took (no dialog, menu, popover or field's own editor closed on it) dismisses the alerts on
 * screen. Radix marks the Escape it used as handled, and an input method's Escape cancels its word. */
export function dismissesAlerts(event: FlowKey) {
 return event.key === 'Escape' && !event.defaultPrevented && !isComposingKey(event) && !event.shiftKey && !event.altKey && !event.ctrlKey && !event.metaKey;
}
