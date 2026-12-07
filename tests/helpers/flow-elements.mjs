// Stand-ins for the DOM elements lib/keyboard-flow.ts reads: a scope (form, dialog) holding controls in reading order.
export function control(tagName, attributes = {}, extra = {}) {
 const node = {
  tagName, attributes: { ...attributes }, scope: null, focused: 0, selected: 0, rects: 1, inside: null,
  get type() { return this.attributes.type; },
  get disabled() { return 'disabled' in this.attributes; },
  get readOnly() { return 'readonly' in this.attributes; },
  get tabIndex() { return Number(this.attributes.tabindex ?? 0); },
  getAttribute(name) { return this.attributes[name] ?? null; },
  hasAttribute(name) { return name in this.attributes; },
  setAttribute(name, value) { this.attributes[name] = String(value); },
  removeAttribute(name) { delete this.attributes[name]; },
  // Only the two questions the rules ask: the scope around a control, and a hidden or skipped ancestor.
  closest(selector) { return selector.startsWith('[inert]') ? this.inside : selector === 'form' ? (this.scope?.tagName === 'FORM' ? this.scope : null) : this.scope; },
  getClientRects() { return { length: this.rects }; },
  focus() { this.focused += 1; },
  select() { this.selected += 1; },
  ...extra,
 };
 return node;
}

export const input = (attributes = {}, extra) => control('INPUT', attributes, extra);

export function scope(tagName, controls, attributes = {}) {
 const node = control(tagName, attributes);
 node.controls = controls;
 node.submitted = [];
 node.querySelectorAll = () => node.controls;
 node.requestSubmit = button => node.submitted.push(button);
 for (const item of controls) item.scope = node;
 return node;
}

export const form = (controls, attributes) => scope('FORM', controls, attributes);
export const key = (extra = {}) => ({ key: 'Enter', defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, ...extra });
