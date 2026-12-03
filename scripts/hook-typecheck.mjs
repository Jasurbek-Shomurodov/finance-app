// The pre-push type check (.githooks/pre-push). Runs `tsc --noEmit` incrementally (build info kept in
// node_modules/.cache), so a push after a small change checks in a few seconds instead of a full cold run.
// Several sessions share this folder, so the working tree can hold another session's unfinished files. An error in a
// file with uncommitted changes (or an untracked file) is that work in progress: it is printed as a warning and does not
// block the push. An error in a file that matches HEAD is in what is being pushed, and refuses it. CI still type-checks
// the whole committed tree (npm run typecheck), so nothing escapes it.
import { execFileSync, spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

/** `file(line,col): error TSnnnn: …` lines grouped by file; other lines stay with the error above them. */
export function parseErrors(output) {
 const errors = [];
 for (const line of output.split('\n')) {
  const match = /^(.+?)\(\d+,\d+\): error TS\d+:/.exec(line);
  if (match) errors.push({ file: match[1].replaceAll('\\', '/'), lines: [line] });
  else if (line.trim() && errors.length) errors.at(-1).lines.push(line);
 }
 return errors;
}

/** Paths with uncommitted changes or untracked, from `git status --porcelain -z`. */
export function dirtyFiles(porcelain) {
 const files = new Set(), entries = porcelain.split('\0');
 for (let index = 0; index < entries.length; index++) {
  const entry = entries[index];
  if (entry.length < 4) continue;
  files.add(entry.slice(3));
  if (entry[0] === 'R' || entry[0] === 'C') files.add(entries[++index]);
 }
 return files;
}

/** Splits errors into the ones that block (clean files) and work in progress (dirty files). */
export function classify(errors, dirty) {
 const blocking = errors.filter(error => !dirty.has(error.file)), elsewhere = errors.filter(error => dirty.has(error.file));
 return { blocking, elsewhere };
}

function main() {
 const tsc = spawnSync(process.execPath, ['node_modules/typescript/bin/tsc', '--noEmit', '--incremental', '--tsBuildInfoFile', 'node_modules/.cache/tsc-hook.tsbuildinfo', '--pretty', 'false'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
 if (tsc.status === 0) return 0;
 const output = (tsc.stdout ?? '') + (tsc.stderr ?? ''), errors = parseErrors(output);
 if (!errors.length) { console.error(output); return 1; }
 const dirty = dirtyFiles(execFileSync('git', ['status', '--porcelain', '-z', '--untracked-files=all'], { encoding: 'utf8' }));
 const { blocking, elsewhere } = classify(errors, dirty);
 if (elsewhere.length) {
  console.warn(`typecheck: ${elsewhere.length} error(s) in files with uncommitted changes (not part of this push, ignored here):`);
  for (const error of elsewhere) console.warn(error.lines.join('\n'));
 }
 if (!blocking.length) return 0;
 console.error(`typecheck: ${blocking.length} error(s) in committed files:`);
 for (const error of blocking) console.error(error.lines.join('\n'));
 return 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) process.exitCode = main();
