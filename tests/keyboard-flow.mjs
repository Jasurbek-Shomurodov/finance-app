import test from 'node:test';
import assert from 'node:assert/strict';
import { loadTS } from './helpers/load-ts.mjs';
import { control, form, input, key, scope } from './helpers/flow-elements.mjs';

const flow = loadTS('lib/keyboard-flow.ts');
const { handleEnter, nextField, isField, leavesOnEnter, labelEnterKey, isComposingKey, dismissesAlerts, defaultButton, submitForm, focusNextField, skipAttribute } = flow;

const button = (attributes = {}) => control('BUTTON', attributes);
/** Amount, an ⓘ, a date picker, a note, a checkbox, Notes, then Cancel and Save: the shape of a record form. */
function recordForm() {
 const amount = input({ type: 'text', inputmode: 'decimal' }), hint = button({ type: 'button', 'aria-haspopup': 'dialog', [skipAttribute]: '' });
 const date = button({ type: 'button', 'aria-haspopup': 'dialog' }), name = input(), recurring = input({ type: 'checkbox' });
 const notes = control('TEXTAREA'), cancel = button({ type: 'button' }), save = button({ type: 'submit' });
 return { amount, hint, date, name, recurring, notes, cancel, save, form: form([amount, hint, date, name, recurring, notes, cancel, save]) };
}

test('Enter in a typed field goes to the next field, passing hints, and selects what a typed field holds', () => {
 const f = recordForm();
 assert.equal(handleEnter(key(), f.amount), 'next');
 assert.equal(f.date.focused, 1, 'the ⓘ is passed over; the date picker is a field');
 assert.equal(f.hint.focused, 0);
 assert.equal(f.date.selected, 0, 'a button has nothing to select');
 assert.equal(nextField(f.date), f.name);
 assert.equal(focusNextField(f.date), true);
 assert.deepEqual([f.name.focused, f.name.selected], [1, 1]);
 assert.equal(handleEnter(key(), f.name), 'next');
 assert.equal(f.notes.focused, 1, 'the checkbox is reached with Tab, not Enter');
 assert.equal(f.recurring.focused, 0);
 assert.deepEqual(f.form.submitted, []);
});

test('the last typed field leaves Enter to the browser, which saves the form; a last list saves through the default button', () => {
 const first = input(), last = input({ type: 'number' }), save = button({ type: 'submit' });
 const typed = form([first, last, button({ type: 'button' }), save]);
 assert.equal(handleEnter(key(), last), 'default');
 assert.deepEqual(typed.submitted, []);
 const list = control('SELECT'), listed = form([input(), list, button({ type: 'button' }), save]);
 assert.equal(handleEnter(key(), list), 'submit');
 assert.deepEqual(listed.submitted, [save]);
 const middle = control('SELECT'), after = input({ type: 'number' });
 form([middle, after, save]);
 assert.equal(handleEnter(key(), middle), 'next');
 assert.deepEqual([after.focused, after.selected], [1, 0], 'a number field has no selection to make');
});

test('a Save that is switched off stays off, and a form with no submit button is not saved', () => {
 const off = button({ type: 'submit', disabled: '' }), list = control('SELECT');
 const blocked = form([list, off]);
 assert.equal(handleEnter(key(), list), 'default');
 assert.equal(handleEnter(key({ metaKey: true }), list), 'default');
 assert.deepEqual(blocked.submitted, []);
 const bare = form([input(), button({ type: 'button' }), button({ type: 'reset' })]);
 assert.equal(defaultButton(bare), null);
 assert.equal(submitForm(bare), false);
 assert.equal(defaultButton(scope('DIV', [button()], { role: 'dialog' })), null, 'only a form has a default button');
 const implied = button(), submitInput = input({ type: 'submit' });
 assert.equal(defaultButton(form([input(), implied])), implied, 'a button without a type submits');
 assert.equal(defaultButton(form([input(), submitInput])), submitInput);
 const noRequest = form([input(), button({ type: 'submit' })]); delete noRequest.requestSubmit;
 assert.equal(submitForm(noRequest), false);
});

test('⌘Enter and Ctrl+Enter save from any field, a note included, and only from a field', () => {
 const f = recordForm();
 assert.equal(handleEnter(key({ metaKey: true }), f.amount), 'submit');
 assert.equal(handleEnter(key({ ctrlKey: true }), f.notes), 'submit');
 assert.deepEqual(f.form.submitted, [f.save, f.save]);
 assert.equal(handleEnter(key({ metaKey: true }), f.date), 'default', 'a button keeps its own Enter');
 assert.equal(f.amount.focused + f.date.focused + f.name.focused, 0, 'nothing moved');
 // A picker's search sits in a popover outside the form: nothing to save there.
 const search = input(), popover = scope('DIV', [search], { role: 'dialog' });
 assert.equal(handleEnter(key({ metaKey: true }), search), 'default');
 assert.deepEqual(popover.submitted, []);
});

test('Enter that is not the form\'s is left alone', () => {
 const f = recordForm();
 const left = (event, target) => { assert.equal(handleEnter(event, target), 'default'); };
 left(key({ defaultPrevented: true }), f.amount);
 left(key({ isComposing: true }), f.amount);
 left(key({ keyCode: 229 }), f.amount);
 left(key({ repeat: true }), f.amount);
 left(key({ shiftKey: true }), f.amount);
 left(key({ altKey: true }), f.amount);
 left(key({ key: 'a' }), f.amount);
 left(key(), null);
 left(key(), f.notes);
 left(key(), f.recurring);
 left(key(), f.date);
 left(key(), f.save);
 const loose = input(); left(key(), loose);
 assert.equal(nextField(loose), null, 'a field outside every form and dialog has no next');
 assert.equal(f.date.focused + f.name.focused + f.notes.focused, 0);
 assert.deepEqual(f.form.submitted, []);
});

test('an input method\'s confirming Enter is told apart, also when Safari sends it after the composition ended', () => {
 assert.equal(isComposingKey({ key: 'Enter', isComposing: true }), true);
 assert.equal(isComposingKey({ key: 'Enter', isComposing: false, keyCode: 229 }), true);
 assert.equal(isComposingKey({ key: 'Enter', isComposing: false, keyCode: 13 }), false);
 assert.equal(isComposingKey({ key: 'Enter' }), false);
 assert.equal(isComposingKey({ key: 'Enter', nativeEvent: { isComposing: true } }), true, 'a React event keeps it on the browser\'s own');
 assert.equal(isComposingKey({ key: 'Enter', nativeEvent: {} }), false);
});

test('which fields Enter may leave', () => {
 assert.equal(leavesOnEnter(input()), true);
 for (const type of ['text', 'number', 'email', 'tel', 'url', 'password', 'TEXT']) assert.equal(leavesOnEnter(input({ type })), true, type);
 for (const type of ['search', 'checkbox', 'radio', 'file', 'submit', 'button', 'range', 'color']) assert.equal(leavesOnEnter(input({ type })), false, type);
 assert.equal(leavesOnEnter(control('SELECT')), true);
 assert.equal(leavesOnEnter(control('TEXTAREA')), false);
 assert.equal(leavesOnEnter(button()), false);
 assert.equal(leavesOnEnter(input({}, { isContentEditable: true })), false);
 assert.equal(leavesOnEnter(input({ role: 'searchbox' })), false);
 assert.equal(leavesOnEnter(input({ role: 'combobox', 'aria-expanded': 'true', 'aria-activedescendant': 'option-2' })), false, 'Enter takes the highlighted suggestion');
 assert.equal(leavesOnEnter(input({ role: 'combobox', 'aria-expanded': 'true' })), true, 'no suggestion highlighted: the typed text stands');
 assert.equal(leavesOnEnter(input({ role: 'combobox', 'aria-expanded': 'false' })), true);
 for (const hint of ['search', 'go', 'send', 'done', 'enter', 'previous', 'SEND']) assert.equal(leavesOnEnter(input({ enterkeyhint: hint })), false, hint);
 assert.equal(leavesOnEnter(input({ enterkeyhint: 'next' })), true);
 assert.equal(leavesOnEnter(input({ enterkeyhint: 'done', 'data-enter-hint': '' })), true, 'a label this module wrote does not hold the field');
 const typeFromAttribute = control('INPUT', { type: 'checkbox' }); Object.defineProperty(typeFromAttribute, 'type', { value: undefined });
 assert.equal(leavesOnEnter(typeFromAttribute), false, 'the type attribute counts when the property is missing');
});

test('which controls Enter stops at', () => {
 assert.equal(isField(input()), true);
 assert.equal(isField(input({ type: 'search' })), true);
 assert.equal(isField(control('SELECT')), true);
 assert.equal(isField(control('TEXTAREA')), true);
 assert.equal(isField(button({ 'aria-haspopup': 'dialog' })), true);
 assert.equal(isField(button({ 'aria-haspopup': 'listbox' })), true);
 assert.equal(isField(button({ role: 'combobox' })), true);
 assert.equal(isField(button({ 'aria-haspopup': 'menu' })), false, 'a ⋯ menu is not a field');
 assert.equal(isField(button()), false);
 assert.equal(isField(control('DIV', { 'aria-haspopup': 'dialog' })), false);
 for (const type of ['checkbox', 'radio', 'hidden', 'file', 'submit']) assert.equal(isField(input({ type })), false, type);
 assert.equal(isField(input({ disabled: '' })), false);
 assert.equal(isField(input({ readonly: '' })), false);
 assert.equal(isField(control('TEXTAREA', { readonly: '' })), false);
 assert.equal(isField(input({ tabindex: '-1' })), false);
 assert.equal(isField(input({ 'aria-hidden': 'true' })), false);
 assert.equal(isField(input({ [skipAttribute]: '' })), false);
 assert.equal(isField(input({}, { rects: 0 })), false, 'inside a closed fold or hidden step');
 assert.equal(isField(input({}, { inside: {} })), false, 'inside an inert, hidden or skipped block');
 const unmeasured = input(); delete unmeasured.getClientRects;
 assert.equal(isField(unmeasured), true);
});

test('fields that cannot take the focus are passed over, and a dialog without a form still moves but never saves', () => {
 const first = input(), hidden = input({}, { rects: 0 }), off = control('SELECT', { disabled: '' }), last = input();
 const dialog = scope('DIV', [first, hidden, off, last, button()], { role: 'dialog' });
 assert.equal(handleEnter(key(), first), 'next');
 assert.equal(last.focused, 1);
 assert.equal(handleEnter(key(), last), 'default');
 const list = control('SELECT'); scope('DIV', [list], { role: 'dialog' });
 assert.equal(handleEnter(key(), list), 'default');
 assert.deepEqual(dialog.submitted, []);
 assert.equal(nextField(first, null), null);
 assert.equal(nextField(first, control('DIV')), null, 'a scope that cannot be searched');
 assert.equal(nextField(input(), dialog), null, 'a control that is not in the scope');
 assert.equal(focusNextField(last), false);
 const next = input({}, { select() { throw new Error('no selection'); } }); form([first, next]);
 assert.equal(focusNextField(first), true, 'a field that cannot be selected is still focused');
});

test('the phone keyboard\'s action key reads Next while fields follow and Done on the last one of a form', () => {
 const first = input(), second = input(), note = control('TEXTAREA');
 form([first, second, button({ type: 'submit' })]);
 labelEnterKey(first); labelEnterKey(second);
 assert.equal(first.getAttribute('enterkeyhint'), 'next');
 assert.equal(second.getAttribute('enterkeyhint'), 'done');
 // A field added after the last one: the label is rewritten on the next focus.
 const third = input(); second.scope.controls.splice(2, 0, third); third.scope = second.scope;
 labelEnterKey(second);
 assert.equal(second.getAttribute('enterkeyhint'), 'next');
 assert.equal(handleEnter(key(), second), 'next', 'its own label never holds a field');
 // Left alone: a label the author wrote, a search, a note, a field outside every scope, nothing at all.
 const authored = input({ enterkeyhint: 'send' }), search = input({ type: 'search' }), loose = input();
 form([authored, search, note, input()]);
 for (const target of [authored, search, note, loose, null]) labelEnterKey(target);
 assert.equal(authored.getAttribute('enterkeyhint'), 'send');
 for (const target of [search, note, loose]) assert.equal(target.hasAttribute('enterkeyhint'), false);
 const expanded = input({ role: 'combobox', 'aria-expanded': 'true', 'aria-activedescendant': 'o1' }); form([expanded, input()]);
 labelEnterKey(expanded);
 assert.equal(expanded.hasAttribute('enterkeyhint'), false);
 const fixed = input(); delete fixed.setAttribute; form([fixed, input()]);
 assert.doesNotThrow(() => labelEnterKey(fixed));
});

test('in a dialog without a form the last field gets no label, and one written earlier is taken back', () => {
 const first = input(), last = input(), dialog = scope('DIV', [first, last], { role: 'dialog' });
 labelEnterKey(first); labelEnterKey(last);
 assert.equal(first.getAttribute('enterkeyhint'), 'next');
 assert.equal(last.hasAttribute('enterkeyhint'), false);
 dialog.controls.pop();
 labelEnterKey(first);
 assert.equal(first.hasAttribute('enterkeyhint'), false);
 assert.equal(first.hasAttribute('data-enter-hint'), false);
});

test('Escape dismisses alerts only when nothing else took it', () => {
 assert.equal(dismissesAlerts({ key: 'Escape' }), true);
 assert.equal(dismissesAlerts({ key: 'Escape', defaultPrevented: true }), false, 'a dialog, menu or popover closed on it');
 assert.equal(dismissesAlerts({ key: 'Escape', isComposing: true }), false);
 assert.equal(dismissesAlerts({ key: 'Escape', keyCode: 229 }), false);
 for (const modifier of ['shiftKey', 'altKey', 'ctrlKey', 'metaKey']) assert.equal(dismissesAlerts({ key: 'Escape', [modifier]: true }), false, modifier);
 assert.equal(dismissesAlerts({ key: 'Enter' }), false);
});

test('the document listener: one for the whole app, after every component, and gone when unmounted', async () => {
 const React = (await import('react')).default;
 const { createRenderer } = await import('./helpers/component-tree.mjs');
 class HTMLElement {}
 const element = node => Object.setPrototypeOf(node, HTMLElement.prototype);
 const listeners = {}, toasts = { shown: [], dismissed: 0 };
 const before = { document: globalThis.document, HTMLElement: globalThis.HTMLElement };
 globalThis.HTMLElement = HTMLElement;
 globalThis.document = { addEventListener: (name, fn) => { listeners[name] = fn; }, removeEventListener: (name, fn) => { if (listeners[name] === fn) delete listeners[name]; } };
 try {
  const r = createRenderer();
  const { KeyboardFlow, flowKeyDown, flowFocusIn } = r.load('components/keyboard-flow.tsx', { sonner: { toast: { getToasts: () => toasts.shown, dismiss: () => { toasts.dismissed += 1; } } }, '@/lib/keyboard-flow': flow });
  r.mount(React.createElement(KeyboardFlow));
  await r.flush();
  assert.deepEqual([listeners.keydown, listeners.focusin], [flowKeyDown, flowFocusIn]);

  const first = element(input()), last = element(input()); form([first, last, control('BUTTON', { type: 'submit' })]);
  const moved = key({ target: first }); listeners.keydown(moved);
  assert.deepEqual([moved.defaultPrevented, last.focused], [true, 1], 'the browser must not also save the form');
  const saved = key({ target: last }); listeners.keydown(saved);
  assert.equal(saved.defaultPrevented, false, 'the last field keeps the browser\'s own save');
  const used = key({ target: first, defaultPrevented: true }); listeners.keydown(used);
  assert.equal(last.focused, 1, 'a component that used Enter keeps it');
  const elsewhere = key({ target: { tagName: 'INPUT' } }); listeners.keydown(elsewhere);
  assert.equal(elsewhere.defaultPrevented, false, 'a target that is not an element');

  listeners.focusin({ target: first });
  assert.equal(first.getAttribute('enterkeyhint'), 'next');
  assert.doesNotThrow(() => listeners.focusin({ target: null }));

  listeners.keydown(key({ key: 'Escape', target: first }));
  assert.equal(toasts.dismissed, 0, 'nothing on screen to dismiss');
  toasts.shown = [{ id: 'save-confirmation' }];
  listeners.keydown(key({ key: 'Escape', target: first, defaultPrevented: true }));
  assert.equal(toasts.dismissed, 0, 'the Escape that closed a dialog leaves the alert');
  listeners.keydown(key({ key: 'Escape', target: first }));
  assert.equal(toasts.dismissed, 1);
  listeners.keydown(key({ key: 'a', target: first }));
  assert.equal(toasts.dismissed, 1);

  r.unmount();
  await r.flush();
  assert.deepEqual(Object.keys(listeners), []);
 } finally { globalThis.document = before.document; globalThis.HTMLElement = before.HTMLElement; }
});
