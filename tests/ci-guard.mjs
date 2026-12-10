import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { failureLines, gh, statusMessage } from '../scripts/ci-guard.mjs';

const run = (conclusion, title = 'A commit') => ({ status: 'completed', conclusion, headBranch: 'main', displayTitle: title, url: 'https://example.test/run', createdAt: '2026-11-14T10:00:00Z' });

test('a passed or unknown last run says nothing; a failed one names the branch, the commit and how long it has been red', () => {
 assert.equal(statusMessage([run('success')]), null);
 assert.equal(statusMessage([]), null);
 assert.equal(statusMessage(null), null);
 // A run still in progress is passed over for the last finished one.
 assert.equal(statusMessage([{ status: 'in_progress' }, run('success')]), null);
 const message = statusMessage([{ status: 'queued' }, run('failure', 'Dashboard: a change')], '2026-11-14');
 assert.match(message, /^CI is failure on main \(red since 2026-11-14\): "Dashboard: a change"/);
 assert.match(message, /https:\/\/example\.test\/run/);
});

test('only failed jobs and their failed steps are listed', () => {
 const lines = failureLines({ jobs: [
  { name: 'verify', conclusion: 'failure', steps: [{ name: 'npm ci', conclusion: 'success' }, { name: 'Run npm run test:coverage', conclusion: 'failure' }] },
  { name: 'e2e', conclusion: 'success', steps: [] },
  { name: 'lint', conclusion: 'failure', steps: [] },
 ] });
 assert.deepEqual(lines, ['  verify: Run npm run test:coverage', '  lint: failed']);
 assert.deepEqual(failureLines(null), []);
});

test('gh answers parsed JSON, and a missing, signed-out or offline gh reads as unknown instead of failing the push', () => {
 assert.deepEqual(gh(['run', 'list'], () => '[{"status":"completed"}]'), [{ status: 'completed' }]);
 assert.equal(gh(['run', 'list'], () => { throw new Error('gh: command not found'); }), null);
 assert.equal(gh(['run', 'list'], () => 'not json'), null);
});

test('the pre-push hook warns about a red CI, refuses any branch but main and a failing type check, and watches the pushed commit', () => {
 const hook = fs.readFileSync('.githooks/pre-push', 'utf8');
 assert.match(hook, /ci-guard\.mjs status/);
 // The type check is the incremental one (scripts/hook-typecheck.mjs); a failure in a committed file stops the push.
 assert.match(hook, /node scripts\/hook-typecheck\.mjs[\s\S]*exit 1/);
 assert.match(hook, /ci-guard\.mjs spawn-watch "\$local_sha"/);
 // The unit tests that mention the pushed files run before the push (scripts/hook-tests.mjs); a failure stops it.
 assert.match(hook, /node scripts\/hook-tests\.mjs \$\(pushed_files\)[\s\S]*exit 1/);
 // Work goes straight to main (the user's rule, 26 November 2026): any other branch is refused, deleting one is not.
 assert.match(hook, /zero=0{40}\n/);
 assert.match(hook, /"\$zero"\|""\) continue ;;[\s\S]*refs\/heads\/main\|refs\/tags\/\*\) ;; \*\)[\s\S]*exit 1 ;;[\s\S]*done \|\| \{ finish; exit 1; \}/);
 assert.doesNotMatch(hook, /main-ready/);
 // Every migration is on the live database before a push (the user's rule, 26 November 2026).
 assert.match(hook, /check-migrations\.mjs --strict[\s\S]*exit 1/);
 assert.ok(fs.statSync('.githooks/pre-push').mode & 0o111, 'the hook is executable');
});

test('CI runs the browser tests in one job, one run per commit, and commits redrawn Linux pictures to main', () => {
 const workflow = fs.readFileSync('.github/workflows/checks.yml', 'utf8');
 assert.match(workflow, /group: checks-\$\{\{ github\.sha \}\}/);
 // About four jobs (the owner's ask, 26 November 2026): no shard matrix.
 assert.doesNotMatch(workflow, /matrix/);
 assert.match(workflow, /- run: npx playwright test \$\{\{/);
 assert.match(workflow, /REDRAW: \$\{\{ github\.event_name == 'push' \}\}/);
 assert.doesNotMatch(workflow, /github\.ref != 'refs\/heads\/main'/);
 assert.match(workflow, /--update-snapshots=changed/);
 assert.match(workflow, /gh workflow run checks\.yml[\s\S]*gh run cancel "\$GITHUB_RUN_ID"/);
 assert.match(fs.readFileSync('playwright.config.mjs', 'utf8'), /fullyParallel: true/);
});
