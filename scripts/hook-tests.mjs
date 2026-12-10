// The pre-push unit tests (.githooks/pre-push). CI's unit job takes a quarter of an hour, so a test broken by a push
// used to be found after the next pushes had landed on it: on 3 December 2026 one markup test stayed red through eight
// pushes. This runs, before the push, the test files that mention what the pushed commits change: a test file that is
// itself changed, and every test whose text names a changed file (an import, or a source file it reads to assert on its
// markup). It is a quick net, not the whole suite: a test that reaches a changed file only through another module is
// left to CI, which still runs everything.
// Several sessions share this folder (see scripts/hook-typecheck.mjs). A failing test that is itself uncommitted, or
// that mentions a file with uncommitted changes, may be failing on that work in progress: it is printed as a warning
// and does not block the push. Any other failure is in what is being pushed, and refuses it.
//   node scripts/hook-tests.mjs <changed file>...
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import { pathToFileURL } from 'node:url';
import { dirtyFiles } from './hook-typecheck.mjs';

const extension = /\.(tsx?|mts|mjs|cjs|jsx?|css|json|sql|md|ya?ml)$/;
// The browser tests and their pictures are CI's; the integration test needs the production build.
const skipped = file => file.startsWith('e2e/') || file === 'tests/google-auth.mjs';

/** How a test names a file: its path without the extension (`lib/format`), or `helpers/x` for a shared test helper. */
export function mentionKey(file) {
 if (skipped(file)) return null;
 const bare = file.replace(extension, '');
 if (bare.startsWith('tests/helpers/')) return bare.slice('tests/'.length);
 return bare.startsWith('tests/') ? null : bare;
}

/** The test files to run for a list of changed files. `read` returns a test file's text. */
export function relatedTests(changed, tests, read) {
 const keys = changed.map(mentionKey).filter(Boolean), own = new Set(changed);
 return tests.filter(test => own.has(test) || (keys.length > 0 && keys.some(key => read(test).includes(key))));
}

/** Splits failed test files into those that block the push and those that may be another session's work in progress. */
export function classifyFailures(failed, dirty, read) {
 const keys = [...dirty].map(mentionKey).filter(Boolean);
 const blocking = [], warnings = [];
 for (const test of failed) (dirty.has(test) || keys.some(key => read(test).includes(key)) ? warnings : blocking).push(test);
 return { blocking, warnings };
}

/** The failing tests of one file's output, without the passing lines. */
export function failureText(output) {
 const lines = output.split('\n'), start = lines.findIndex(line => /^✖ failing tests:/.test(line));
 return (start < 0 ? lines.slice(-40) : lines.slice(start + 1)).join('\n').trim();
}

function runOne(test) {
 return new Promise(resolve => {
  const child = spawn(process.execPath, ['--experimental-strip-types', '--experimental-specifier-resolution=node', '--test', '--test-reporter=spec', test],
   { env: { ...process.env, PGLITE_MODULE: process.env.PGLITE_MODULE ?? import.meta.resolve('@electric-sql/pglite') } });
  let output = '';
  child.stdout.on('data', chunk => { output += chunk; });
  child.stderr.on('data', chunk => { output += chunk; });
  child.on('close', code => resolve({ test, ok: code === 0, output }));
  child.on('error', error => resolve({ test, ok: false, output: String(error) }));
 });
}

async function runAll(tests) {
 const queue = [...tests], results = [];
 const worker = async () => { for (let test = queue.shift(); test; test = queue.shift()) results.push(await runOne(test)); };
 await Promise.all(Array.from({ length: Math.min(os.availableParallelism(), tests.length) }, worker));
 return results;
}

async function main() {
 const changed = process.argv.slice(2);
 const tests = fs.readdirSync('tests').filter(name => name.endsWith('.mjs')).map(name => `tests/${name}`).filter(test => !skipped(test)).sort();
 const read = test => fs.readFileSync(test, 'utf8');
 const related = relatedTests(changed, tests, read);
 if (!related.length) { console.log('pre-push: no unit test mentions the pushed files'); return 0; }
 console.log(`pre-push: running ${related.length} of ${tests.length} unit test files that mention the pushed files`);
 const failed = (await runAll(related)).filter(result => !result.ok);
 if (!failed.length) return 0;
 const dirty = dirtyFiles(execFileSync('git', ['status', '--porcelain', '-z', '--untracked-files=all'], { encoding: 'utf8' }));
 const { blocking, warnings } = classifyFailures(failed.map(result => result.test), dirty, read);
 for (const result of failed) console.error(`\n${result.test}\n${failureText(result.output)}`);
 if (warnings.length) console.warn(`\npre-push: failing on files with uncommitted changes (another session's work in progress?), not blocking:\n  ${warnings.join('\n  ')}`);
 if (!blocking.length) return 0;
 console.error(`\npre-push: ${blocking.length} test file(s) fail on what is being pushed:\n  ${blocking.join('\n  ')}\nRun one with: node --experimental-strip-types --experimental-specifier-resolution=node --test ${blocking[0]}`);
 return 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) process.exit(await main());
