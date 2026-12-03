import test from 'node:test';
import assert from 'node:assert/strict';
import { classify, dirtyFiles, parseErrors } from '../scripts/hook-typecheck.mjs';

test('parseErrors groups tsc lines by file and keeps continuation lines', () => {
 const errors = parseErrors("lib/a.ts(1,2): error TS2322: Type 'string' is not assignable.\n  Details here\ncomponents/b.tsx(3,4): error TS2304: Cannot find name 'x'.\n");
 assert.deepEqual(errors.map(error => error.file), ['lib/a.ts', 'components/b.tsx']);
 assert.equal(errors[0].lines.length, 2);
});

test('dirtyFiles reads porcelain -z output, renames included', () => {
 const files = dirtyFiles(' M lib/a.ts\0?? lib/new.ts\0R  lib/to.ts\0lib/from.ts\0');
 assert.deepEqual([...files].sort(), ['lib/a.ts', 'lib/from.ts', 'lib/new.ts', 'lib/to.ts']);
});

test('errors in committed files block the push; errors in work in progress only warn', () => {
 const errors = parseErrors('lib/clean.ts(1,1): error TS1: x\nlib/wip.ts(1,1): error TS1: y\n');
 const { blocking, elsewhere } = classify(errors, new Set(['lib/wip.ts']));
 assert.deepEqual(blocking.map(error => error.file), ['lib/clean.ts']);
 assert.deepEqual(elsewhere.map(error => error.file), ['lib/wip.ts']);
 assert.equal(classify(parseErrors('lib/wip.ts(1,1): error TS1: y'), new Set(['lib/wip.ts'])).blocking.length, 0);
});
