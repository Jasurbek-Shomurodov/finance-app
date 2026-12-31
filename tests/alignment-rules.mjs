// The static half of the alignment rule (docs/agents/interface.md, Alignment); the measured half is
// e2e/alignment.spec.mjs. Controls side by side share one height token and one line, and a table header starts where
// its column does.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {loadTS} from './helpers/load-ts.mjs';
import {stylesheet} from './helpers/stylesheet.mjs';

const css=stylesheet().replace(/\/\*[\s\S]*?\*\//g,'');
/** Every `selector{declarations}` of the stylesheet, with the rules inside @media and @container blocks. */
const rules=[...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([,selector,body])=>({selector:selector.trim(),body}));
const rule=selector=>rules.find(found=>found.selector===selector)?.body??assert.fail(`no rule for ${selector}`);

test('a form row is FieldRow: a label, a switch and a button share one line whether or not they have a label',()=>{
 const {Field,FieldRow}=loadTS('components/presentation-foundation/field-row.tsx');
 const h=React.createElement;
 const html=renderToStaticMarkup(h(FieldRow,null,
  h(Field,{label:'Name'},h('input')),
  h(Field,{label:'Direction',group:true,fit:true},h('div',{className:'segmented'})),
  h(Field,{fit:true},h('button',null,'Add change'))));
 assert.equal(html,'<div class="field-row">'
  +'<label class="field"><span class="field-label">Name</span><input/></label>'
  // Buttons cannot sit inside a label (a press on its words would press the first one): same look, a div.
  +'<div class="field" data-fit="true"><span class="field-label">Direction</span><div class="segmented"></div></div>'
  +'<div class="field" data-fit="true"><button>Add change</button></div></div>');
 assert.equal(renderToStaticMarkup(h(FieldRow,{className:'tools'})),'<div class="field-row tools"></div>');
 // The row lines its fields up from the bottom, and a field carries no margin of its own: the global label margin
 // is what pushed unlabelled controls 20px below their neighbours.
 assert.match(rule('.field-row'),/display:flex/);
 assert.match(rule('.field-row'),/align-items:flex-end/);
 assert.match(rule('.field-row>.field'),/margin:0/);
 // A note under a control ("Only 1,500 USDT available") is part of its field, so a stacked row cannot put the next
 // label on top of it (the Trade dialog at 320px, 31 December 2026); the row's other fields keep the same room under
 // their controls, so the note cannot lift its control above its neighbour's (15 December 2026). One variable is the
 // gap of every field, so a form that changes it changes the note's room with it.
 assert.doesNotMatch(rule('.field-row>.field>small'),/margin/);
 assert.match(rule('.field-row>.field'),/gap:var\(--field-gap\)/);
 assert.match(rule('.field-row:has(>.field>small)>.field:not(:has(>small))'),/padding-block-end:calc\(var\(--type-small\) \* 1\.5 \+ var\(--field-gap\)\)/);
 assert.match(rule('.record-dialog .record-form .field-row'),/--field-gap:8px/);
 assert.match(rule('.record-dialog .record-form .field-row>.field'),/gap:var\(--field-gap\);font-size:var\(--type-compact\)/);
 assert.match(rule('.field-row>.field>:is([data-slot=button],.date-picker-trigger,input,select,[data-slot=select-trigger])'),/height:var\(--control-height\);min-height:var\(--control-height\)/);
 // The What if form of Cash flow › Forecast, where this was found, and its shimmer.
 assert.match(fs.readFileSync('components/cash-forecast.tsx','utf8'),/<form className="forecast-what-if-form"[^\n]*><FieldRow>/);
 assert.match(fs.readFileSync('components/presentation-foundation/tab-skeletons.tsx','utf8'),/className="forecast-what-if-form"><div className="field-row">/);
});

test('long labels, pickers and switches keep a row of fields level (QA of 24 December 2026)',()=>{
 // A label longer than its control wraps over it instead of running into the next field's.
 assert.doesNotMatch(rule('.field-row>.field>.field-label'),/nowrap/);
 // The coin and share picker is one line and as tall as the fields beside it (the Trade dialog).
 assert.match(rule('.field-row .instrument-trigger'),/height:var\(--control-height\)/);
 assert.match(rule('.field-row .instrument-trigger>span'),/text-overflow:ellipsis;white-space:nowrap/);
 assert.match(rule('.instrument-field'),/grid-template-columns:minmax\(0,1fr\)/);
 // On touch a switch's options are 44px, so its padding and edge add nothing to its height in a row.
 assert.match(css,/@media\(pointer:coarse\)\{\.field-row>\.field>\.segmented\{padding-block:0;border:0;/);
 // The touch floor never stretches a checkbox or a round colour dot.
 assert.match(css,/\.report-drill>button,\[role=checkbox\],\.business-color-field button,\.benchmark-color\)\{min-height:44px!important\}/);
});

test('everything filled in or picked is one height, from one token',()=>{
 assert.match(css,/--control-height:\s*44px/);
 assert.match(rule('input,select,textarea'),/min-height:var\(--control-height\)!important/);
 assert.match(rule('.date-picker-trigger'),/min-height:var\(--control-height\)/);
 // 3px of padding and a 1px edge on each side of a switch's options.
 assert.match(rule('.segmented>button'),/height:calc\(var\(--control-height\) - 8px\)/);
 assert.match(rule('.segmented'),/padding:3px;border:1px solid/);
 // A button is 40px or less; right after a field it takes the field's height (an icon button is centred instead).
 assert.match(css,/\.date-picker-trigger\)\+\[data-slot=button\]:not\(\[data-size\^=icon\]\)\{height:var\(--control-height\);min-height:var\(--control-height\)\}/);
 // No field or picker states its height in pixels again (the touch floor in tables.css, the one !important, is a
 // minimum for everything a thumb aims at, not a field's size).
 const literal=rules.filter(found=>/[(,]\s*(input|select|\.date-picker-trigger)\s*[,)]|(^|,)\s*(input|select|\.date-picker-trigger)\s*(,|$)/.test(found.selector)&&/(^|;)\s*(min-)?height:\s*\d+px(?!\s*!important)/.test(found.body));
 assert.deepEqual(literal.map(found=>found.selector),[]);
});

test('a row that lines fields up from the bottom gives its labels no margin',()=>{
 // `label` carries a bottom margin for forms that stack. In a row aligned to the bottom that margin lifts every
 // labelled field above the unlabelled controls beside it, so the row's own label rule must clear it.
 const bottomRows=rules.filter(found=>/display:(inline-)?flex/.test(found.body)&&/align-items:(flex-)?end/.test(found.body)&&!/flex-direction:column/.test(found.body));
 const lifted=[];
 for(const row of bottomRows) for(const selector of row.selector.split(',').map(part=>part.trim())){
  // The row's own class, wherever a rule names it: `.workspace .content .record-filters label` clears `.record-filters`.
  const own=selector.split(/[\s>]+/).pop().replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  const labels=rules.filter(found=>found.selector.split(',').some(part=>new RegExp('(^|[\\s>])'+own+'\\s*>?\\s*label$').test(part.trim())));
  if(labels.length&&!labels.some(found=>/margin(-bottom)?:0/.test(found.body))) lifted.push(selector);
 }
 assert.deepEqual(lifted,[]);
});

test('a table header starts where its column starts',()=>{
 // Browsers centre a th; the one base rule puts it at the start, and columns of figures end both header and cells.
 assert.match(rule('th'),/text-align:start/);
 assert.match(rule('table'),/text-align:start/);
 const centred=rules.filter(found=>/(^|[\s>,])th\b/.test(found.selector)&&/text-align:center/.test(found.body));
 assert.deepEqual(centred.map(found=>found.selector),[]);
});

test('the browser check walks every screen, tab, Settings section and dialog at three widths',()=>{
 const spec=fs.readFileSync('e2e/alignment.spec.mjs','utf8');
 assert.match(spec,/for \(const screen of workspace\) test\(`ALIGN \$\{screen\.name\}`/);
 assert.match(spec,/\.segmented\.page-tabs > button/);
 assert.match(spec,/for \(const dialog of dialogs\) test\(`ALIGN dialog/);
 assert.match(spec,/desktop: \{ width: 1280[^}]*\}, tablet: \{ width: 820[^}]*\}, phone: \{ width: 390/);
 // The /dr size sweep measures the same thing at its own widths.
 assert.match(fs.readFileSync('.claude/skills/dr/scripts/size-sweep.mjs','utf8'),/alignmentProblems/);
});

test('a dialog footer keeps its bin a 44px square beside Cancel and Save, also on a phone', () => {
  assert.match(rule('.record-form-footer .delete-button[data-slot=button]'), /flex:none;inline-size:44px;block-size:44px/);
  // The phone rule that shares the footer's width among its buttons leaves the bin out, so it is never stretched.
  const phoneShare=rules.find(found=>found.selector.startsWith(':is(.record-form-footer,[data-slot=dialog-footer]) :is(button,a)[data-slot=button]')&&/flex:1 1 0/.test(found.body));
  assert.ok(phoneShare, 'no phone rule sharing the footer width');
  assert.match(phoneShare.selector, /:not\(\.delete-button\)/);
});

test('on a phone the small controls take the tap across 44px, from the last stylesheet so no screen undoes it (RESP-044)',()=>{
 const entry=fs.readFileSync('app/globals.css','utf8'),phone=fs.readFileSync('app/styles/phone-targets.css','utf8');
 assert.match(entry,/phone-targets\.css";\s*$/,'the phone sizes load last');
 // Only touch phones: tablets and desktops keep their sizes.
 assert.match(phone,/^\/\*[^]*?\*\/\s*@media\(pointer:coarse\) and \(max-width:767px\)\{[^]*\n\}\s*$/);
 for(const rule of [/\.pos-day\{height:var\(--control-height\)\}/,/\.pos-month-heading\{grid-template-columns:var\(--control-height\) minmax\(0,1fr\) var\(--control-height\)\}/,/\.page-tabs>:is\(button,\.page-tab-skeleton\)\{min-width:var\(--control-height\)\}/,/\.records-pagination button::after\{[^}]*inset:0 -2px\}/,/>div:not\(:has\(>:nth-child\(8\)\)\)\{gap:4px 8px\}/,/\.transaction-category-button\{min-height:33px\}/,/\.transaction-member-button::after\{[^}]*inset:0 -10px\}/,/\.record-dialog \[data-slot=dialog-body\] \[data-slot=dialog-close\]::after\{[^}]*inset:0 -14px\}/,/\.sortable-item>\.drag-handle:not\(\.dashboard-card>\*\)::after\{[^}]*inset:0 -6px\}/,/:where\(\.sortable-item>\.drag-handle\)\{position:relative\}/,/\.tag-selector-open\{width:var\(--control-height\);height:var\(--control-height\)/,/\.transaction-details-link::after\{[^}]*inset:-8px -9px\}/]) assert.match(phone,rule);
 // The chip's area ends inside its row's 10px of padding, so the list never scrolls by itself.
 const below=Number(phone.match(/category-button::after\{inset-block-end:-(\d+)px/)[1])-1,pad=Number(fs.readFileSync('app/styles/transactions-table.css','utf8').match(/tr\.transaction-row\{[^}]*padding:(\d+)px/)[1]);
 assert.ok(below<=pad,`${below}px under the chip, ${pad}px of padding`);
 // The seven columns share the picker's width, so taller days never make a month scroll sideways.
 assert.match(fs.readFileSync('app/styles/forms.css','utf8'),/\.pos-month-grid\{display:grid;grid-template-columns:repeat\(7,minmax\(0,1fr\)\)/);
});

test('a dropdown\u2019s arrow and the record form\u2019s Close sit at the end edge in either direction (RTL-012)',()=>{
 const select=loadTS('components/ui/native-select.tsx',{'@/lib/utils':{cn:(...parts)=>parts.filter(Boolean).join(' ')}}).NativeSelect;
 const html=renderToStaticMarkup(React.createElement(select,null,React.createElement('option',null,'A')));
 const icon=html.match(/<svg[^>]*>/)[0];
 assert.match(icon,/\bend-3\.5\b/);assert.match(html,/\bpe-10\b/);
 // A physical side wins over the stylesheet's logical one in a right-to-left page, and the arrow covers the text.
 assert.doesNotMatch(html,/(?<![\w-])(?:right|left|pr|pl)-[\d.]+/);
 assert.match(fs.readFileSync('components/record-dialog.tsx','utf8'),/<DialogClose className="absolute top-4 end-4"/);
});

test('a month switcher wraps on a narrow phone, so Today is never cut off (RESP-045)',()=>{
 assert.match(css,/\.budget-month-nav\{display:flex;flex-wrap:wrap;/);
 // A date field fills its line by default, which in a wrapping row would split the switcher over three lines.
 assert.match(css,/\.budget-month-nav \.date-picker-trigger\{width:auto\}/);
});
