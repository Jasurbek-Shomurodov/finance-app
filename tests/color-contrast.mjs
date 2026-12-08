import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// The colour roles of docs/design-language.md, measured: text reaches WCAG AA (4.5:1) and bars, markers and focus rings
// reach 3:1 on the canvas and on a card, in the dark palette (the default :root) and the light one.
const files = ['app/styles/foundation.css', 'app/styles/forms.css'].map(file => fs.readFileSync(file, 'utf8'));
const lightBlock = /:root\[data-theme="light"\]\s*\{([^}]*)\}/g;
const tokens = css => Object.fromEntries([...css.matchAll(/(--[\w-]+)\s*:\s*(#[0-9a-fA-F]{6})\s*(?=[;}])/g)].map(match => [match[1], match[2]]));
const dark = Object.assign({}, ...files.map(css => tokens(css.replace(lightBlock, ''))));
const light = Object.assign({}, dark, ...files.flatMap(css => [...css.matchAll(lightBlock)].map(match => tokens(match[1]))));

const channel = value => (value /= 255) <= .03928 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4;
const luminance = hex => [1, 3, 5].map(at => channel(parseInt(hex.slice(at, at + 2), 16))).reduce((sum, value, index) => sum + value * [.2126, .7152, .0722][index], 0);
const contrast = (a, b) => { const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x); return (hi + .05) / (lo + .05); };

const text = ['--foreground', '--muted-foreground', '--brand-ink', '--positive', '--negative', '--caution', '--info'];
const marks = ['--brand', '--spend', '--ring', ...Array.from({ length: 8 }, (_, index) => `--series-${index + 1}`)];

for (const [name, palette] of [['dark', dark], ['light', light]]) {
 test(`${name} palette: every colour role is defined as a plain colour`, () => {
  for (const token of [...text, ...marks, '--on-brand', '--background', '--card']) assert.match(palette[token] ?? '', /^#[0-9a-f]{6}$/i, token);
 });
 test(`${name} palette: text colours reach 4.5:1 on the canvas and on a card`, () => {
  for (const token of text) for (const surface of ['--background', '--card']) {
   const ratio = contrast(palette[token], palette[surface]);
   assert.ok(ratio >= 4.5, `${token} on ${surface} is ${ratio.toFixed(2)}:1`);
  }
 });
 test(`${name} palette: bars, markers and focus rings reach 3:1 on the canvas and on a card`, () => {
  for (const token of marks) for (const surface of ['--background', '--card']) {
   const ratio = contrast(palette[token], palette[surface]);
   assert.ok(ratio >= 3, `${token} on ${surface} is ${ratio.toFixed(2)}:1`);
  }
 });
 test(`${name} palette: the label on a solid brand fill reaches 4.5:1`, () => {
  const ratio = contrast(palette['--on-brand'], palette['--brand-ink']);
  assert.ok(ratio >= 4.5, `--on-brand on --brand-ink is ${ratio.toFixed(2)}:1`);
 });
 test(`${name} palette: the warning yellow is not the brand orange, and series colours are distinct`, () => {
  assert.notEqual(palette['--caution'], palette['--brand']);
  assert.notEqual(palette['--caution'], palette['--brand-ink']);
  assert.equal(new Set(marks.slice(3).map(token => palette[token])).size, 8);
 });
}
