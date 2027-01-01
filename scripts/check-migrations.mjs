// Are the migrations in migrations/ applied to the database this checkout talks to?
// The database reports its schema version through finance_capabilities() (the same
// number lib/database-capabilities.ts requires); each migration file carries its
// number in its name. The pre-commit hook runs this after lint and prints the
// migrations the database has not seen yet, so a commit that needs one is never a
// surprise on deploy. It warns by default; MIGRATIONS_CHECK=strict refuses the commit
// instead. Without SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env / .env.local
// (or the environment) it says so and lets the commit through, so a fresh clone
// still commits. Also runs on its own: npm run migrations:check.
// The pre-push hook passes `--pushed <file>...`: only the migration files in the commits being pushed are checked, so
// another session's untracked migration in the same folder never holds up this push. With `--pushed` and no files the
// database is not asked at all.
// A database at the right version is then compared by shape (migration 189): finance_schema_fingerprint() gives a mark
// for every table, column, constraint, index, policy, trigger, function and grant of the public schema, and the same
// function run on database/setup.sql in PGlite gives what they should be. What is missing or different is named and,
// in strict mode, refused; what the database has beyond setup.sql is only listed. The comparison is skipped, with a
// line saying why, when the database has no such function yet, when setup.sql is at another version than the database
// (another session's migration, not applied yet) or when PGlite cannot be loaded.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

/** KEY=value lines of the env files that exist, later files winning; never printed. */
export function readEnv(files, read = file => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '')) {
 const env = {};
 for (const file of files) for (const line of read(file).split('\n')) {
  const match = /^\s*(?:export\s+)?([A-Z_][A-Z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
  if (match) env[match[1]] = match[2].replace(/^(["'])(.*)\1$/, '$2');
 }
 return env;
}

/** The migration files by number: `001_lending_dates.sql` → 1. Files without the three-digit prefix are ignored. */
export function migrationNumbers(names) {
 return names.map(name => ({ name, number: Number(/^(\d{3})_.*\.sql$/.exec(name)?.[1]) })).filter(item => Number.isInteger(item.number)).sort((a, b) => a.number - b.number);
}

/** The migrations the database has not applied: every file numbered above its schema version. */
export const pendingMigrations = (names, applied) => migrationNumbers(names).filter(item => item.number > applied).map(item => item.name);

/** The version the app requires, from lib/database-capabilities.ts. */
export const requiredVersion = source => Number(/requiredSchemaVersion\s*=\s*(\d+)/.exec(source)?.[1] ?? NaN);

/** Asks the database for its schema version through finance_capabilities(); the key is sent, never shown. */
export async function fetchSchemaVersion(url, key, fetcher = fetch) {
 const response = await fetcher(url.replace(/\/$/, '') + '/rest/v1/rpc/finance_capabilities', {
  method: 'POST', headers: { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' }, body: '{}', signal: AbortSignal.timeout(8000),
 });
 if (!response.ok) throw Error(`the database answered HTTP ${response.status}`);
 const data = await response.json();
 if (!data || typeof data.schema_version !== 'number') throw Error('the database did not report a schema version');
 return data.schema_version;
}

/** What to say, and whether the database is behind. */
export function report({ applied, names, required }) {
 const pending = pendingMigrations(names, applied);
 const lines = [`migrations: database at schema version ${applied}, app requires ${required}, newest file ${migrationNumbers(names).at(-1)?.number ?? 'none'}.`];
 if (!pending.length) lines.push('migrations: every migration is applied.');
 else lines.push(`migrations: ${pending.length} not yet applied to the database (apply in order):`, ...pending.map(name => '  migrations/' + name));
 if (Number.isInteger(required) && required > applied) lines.push(`migrations: the app will refuse this database until it reaches ${required}.`);
 return { lines, pending, behind: pending.length > 0 };
}

/** The database's fingerprint from finance_schema_fingerprint(), or null when it has no such function yet (below 189). */
export async function fetchFingerprint(url, key, fetcher = fetch) {
 const response = await fetcher(url.replace(/\/$/, '') + '/rest/v1/rpc/finance_schema_fingerprint', {
  method: 'POST', headers: { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' }, body: '{}', signal: AbortSignal.timeout(20000),
 });
 if (response.status === 404) return null;
 if (!response.ok) throw Error(`the database answered HTTP ${response.status}`);
 const data = await response.json();
 if (!data || typeof data !== 'object' || Array.isArray(data)) throw Error('the database did not report its shape');
 return data;
}

/** The schema version database/setup.sql ends at: the last finance_capabilities() it defines. */
export const setupVersion = sql => Number(/'schema_version',(\d+)/.exec(sql.slice(sql.lastIndexOf('FUNCTION public.finance_capabilities()')))?.[1] ?? NaN);

// What a Supabase database has before setup.sql runs, as the SQL tests stand it in.
const preamble = "CREATE ROLE anon;CREATE ROLE authenticated;CREATE ROLE service_role;CREATE SCHEMA auth;CREATE TABLE auth.users(id uuid PRIMARY KEY);CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;GRANT USAGE ON SCHEMA auth TO authenticated;";

/** The fingerprint setup.sql produces: the script loaded into PGlite, then the same function the database runs. */
export async function expectedFingerprint(sql, load = () => import('@electric-sql/pglite')) {
 const { PGlite } = await load(), db = new PGlite();
 try {
  await db.exec(preamble);
  await db.exec(sql);
  return (await db.query('SELECT public.finance_schema_fingerprint() AS shape')).rows[0].shape;
 } finally { await db.close(); }
}

// What Supabase itself keeps in the public schema: the function behind its "enable row level security on new tables"
// event trigger. It is no part of setup.sql and no drift.
const platformObjects = new Set(['functions rls_auto_enable()', 'function_grants rls_auto_enable()']);
const kindLabels = { tables: 'table', columns: 'column', constraints: 'constraint', indexes: 'index', policies: 'policy', triggers: 'trigger', functions: 'function', function_grants: 'grants on function', table_grants: 'grants on table' };
const tableParts = ['columns', 'constraints', 'indexes', 'policies', 'triggers'];
/** The table or function an entry belongs to, when it is a part of one: `finance_records.amount` → finance_records. */
function parentOf(kind, name) {
 if (tableParts.includes(kind)) return 'tables ' + name.slice(0, name.indexOf('.'));
 return kind === 'table_grants' ? 'tables ' + name : kind === 'function_grants' ? 'functions ' + name : null;
}
const readable = mark => typeof mark === 'string' && !/^[0-9a-f]{32}$/.test(mark);

/** What differs between the shape setup.sql produces and the database's: each entry is named once, as its kind and
 * name. A table or function that is missing or extra stands for its parts (its columns, its grants). */
export function schemaDrift(expected, live) {
 const drift = { missing: [], different: [], extra: [] }, whole = new Set();
 const kinds = [...new Set([...Object.keys(kindLabels), ...Object.keys(expected), ...Object.keys(live)])];
 for (const kind of kinds) {
  const want = expected[kind] ?? {}, have = live[kind] ?? {};
  for (const name of [...new Set([...Object.keys(want), ...Object.keys(have)])].sort()) {
   const key = kind + ' ' + name, parent = parentOf(kind, name);
   if (want[name] === have[name] || platformObjects.has(key) || (parent && whole.has(parent))) continue;
   const label = (kindLabels[kind] ?? kind) + ' ' + name;
   if (!(name in have)) { drift.missing.push(label); whole.add(key); }
   else if (!(name in want)) { drift.extra.push(label); whole.add(key); }
   else drift.different.push(readable(want[name]) ? `${label} (database: ${have[name]}; setup.sql: ${want[name]})` : label);
  }
 }
 return drift;
}

/** What to say about the shape, and whether something setup.sql makes is missing or different. */
export function driftReport(drift) {
 const drifted = drift.missing.length + drift.different.length > 0;
 if (!drifted && !drift.extra.length) return { lines: ['migrations: the database has the shape database/setup.sql makes.'], drifted };
 const lines = [drifted ? 'migrations: the database differs from what database/setup.sql makes:' : 'migrations: the database has what database/setup.sql makes, and more:'];
 for (const [list, words] of [[drift.missing, 'missing on the database'], [drift.different, 'different on the database'], [drift.extra, 'on the database only']]) for (const item of list) lines.push(`  ${words}: ${item}`);
 return { lines, drifted };
}

/** Compares the database's shape with setup.sql's once their versions agree; true when it should refuse a strict check. */
async function shapeDrifted({ url, key, applied, setup, fetcher, shape, log, warn }) {
 const made = setupVersion(setup);
 if (made !== applied) { log(`migrations: database/setup.sql is at version ${made} and the database at ${applied}; skipped the shape comparison until they match.`); return false; }
 let live, expected;
 try { live = await fetchFingerprint(url, key, fetcher); }
 catch (error) { warn(`migrations: could not read the database's shape (${error.message}); skipped the shape comparison.`); return false; }
 if (!live && applied >= 189) { warn('migrations: the database reports version ' + applied + ' and has no finance_schema_fingerprint() (migration 189): missing on the database: function finance_schema_fingerprint()'); return true; }
 if (!live) { log('migrations: the database has no finance_schema_fingerprint() yet (migration 189); skipped the shape comparison.'); return false; }
 try { expected = await shape(setup); }
 catch (error) { warn(`migrations: could not build database/setup.sql in PGlite (${String(error.message).split('\n')[0]}); skipped the shape comparison.`); return false; }
 const result = driftReport(schemaDrift(expected, live));
 for (const line of result.lines) (result.drifted ? warn : log)(line);
 return result.drifted;
}

/** Runs the check; returns the exit code. `strict` turns a database that is behind, or one whose shape differs from
 * setup.sql's, into a failure. `setup` and `shape` stand in for database/setup.sql and its PGlite build in tests. */
export async function check({ env = readEnv(['.env', '.env.local']), names = fs.readdirSync('migrations'), source = fs.readFileSync('lib/database-capabilities.ts', 'utf8'), fetcher = fetch, strict = false, log = console.log, warn = console.error, setup = () => fs.readFileSync('database/setup.sql', 'utf8'), shape = expectedFingerprint } = {}) {
 const url = process.env.SUPABASE_URL || env.SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_SERVICE_ROLE_KEY;
 if (!url || !key) { log('migrations: SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY not set; skipped the applied-migrations check.'); return 0; }
 let applied;
 try { applied = await fetchSchemaVersion(url, key, fetcher); }
 catch (error) { warn(`migrations: could not read the database schema version (${error.message}); skipped the check.`); return 0; }
 const result = report({ applied, names, required: requiredVersion(source) });
 for (const line of result.lines) (result.behind ? warn : log)(line);
 if (result.behind && strict) { warn('migrations: strict check, refused until the migrations above are applied.'); return 1; }
 if (result.behind) return 0;
 const drifted = await shapeDrifted({ url, key, applied, setup: setup(), fetcher, shape, log, warn });
 if (drifted && strict) { warn('migrations: strict check, refused until the database matches database/setup.sql (docs/agents/database-and-tests.md).'); return 1; }
 return 0;
}

/** The migration file names after `--pushed` (paths or bare names), or null when the flag is absent. */
export function pushedNames(argv) {
 const at = argv.indexOf('--pushed');
 if (at < 0) return null;
 return argv.slice(at + 1).filter(arg => !arg.startsWith('--')).map(arg => path.basename(arg));
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
 const args = process.argv.slice(2), pushed = pushedNames(args);
 const strict = process.env.MIGRATIONS_CHECK === 'strict' || args.includes('--strict');
 if (pushed && !migrationNumbers(pushed).length) console.log('migrations: no migration in the commits being pushed; skipped the database check.');
 else process.exitCode = await check({ strict, ...(pushed ? { names: pushed } : {}) });
}
