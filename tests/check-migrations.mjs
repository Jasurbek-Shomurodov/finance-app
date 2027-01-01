import test from 'node:test';
import assert from 'node:assert/strict';
import { check, driftReport, expectedFingerprint, fetchFingerprint, fetchSchemaVersion, migrationNumbers, pendingMigrations, pushedNames, readEnv, report, requiredVersion, schemaDrift, setupVersion } from '../scripts/check-migrations.mjs';

const names = ['001_lending_dates.sql', '137_category_bills.sql', '138_delete_category_into_built_in.sql', '139_budget_amount_once.sql', 'README.md'];
const reply = (status, body) => ({ ok: status < 300, status, json: async () => body });
/** A setup.sql that ends at a schema version. */
const setupAt = version => `CREATE FUNCTION public.finance_capabilities() x 'schema_version',1,;\nCREATE OR REPLACE FUNCTION public.finance_capabilities() RETURNS jsonb AS $$ SELECT jsonb_build_object('schema_version',${version},'record_revisions',true) $$;`;
const capture = () => { const out = [], err = []; return { out, err, log: line => out.push(line), warn: line => err.push(line) }; };

test('migration files are read by their three-digit number, in order; other files are ignored', () => {
 assert.deepEqual(migrationNumbers(['139_b.sql', '001_a.sql', 'notes.md', '12_short.sql']).map(item => item.number), [1, 139]);
 assert.deepEqual(pendingMigrations(names, 136), ['137_category_bills.sql', '138_delete_category_into_built_in.sql', '139_budget_amount_once.sql']);
 assert.deepEqual(pendingMigrations(names, 139), []);
 assert.equal(requiredVersion('const requiredSchemaVersion = 139;\n'), 139);
});

test('env files are read KEY=value with quotes stripped, later files winning, and comments skipped', () => {
 const files = { '.env': 'SUPABASE_URL=https://a.supabase.co\n# comment\nSUPABASE_SERVICE_ROLE_KEY="old"\n', '.env.local': "export SUPABASE_SERVICE_ROLE_KEY='new'\nEMPTY=\n" };
 assert.deepEqual(readEnv(['.env', '.env.local', '.env.missing'], file => files[file] ?? ''), { SUPABASE_URL: 'https://a.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'new', EMPTY: '' });
});

test('the schema version comes from finance_capabilities with the key in the headers; refusals and odd answers throw', async () => {
 const calls = [];
 const fetcher = async (url, init) => { calls.push({ url, init }); return reply(200, { schema_version: 136, record_revisions: true }); };
 assert.equal(await fetchSchemaVersion('https://a.supabase.co/', 'secret', fetcher), 136);
 assert.equal(calls[0].url, 'https://a.supabase.co/rest/v1/rpc/finance_capabilities');
 assert.equal(calls[0].init.headers.Authorization, 'Bearer secret');
 await assert.rejects(fetchSchemaVersion('https://a.supabase.co', 'k', async () => reply(401, {})), /HTTP 401/);
 await assert.rejects(fetchSchemaVersion('https://a.supabase.co', 'k', async () => reply(200, {})), /schema version/);
});

test('the report names every unapplied migration in order and says when the app will refuse the database', () => {
 const behind = report({ applied: 136, names, required: 139 });
 assert.equal(behind.behind, true);
 assert.match(behind.lines[0], /database at schema version 136, app requires 139, newest file 139/);
 assert.match(behind.lines[1], /3 not yet applied/);
 assert.deepEqual(behind.lines.slice(2, 5), ['  migrations/137_category_bills.sql', '  migrations/138_delete_category_into_built_in.sql', '  migrations/139_budget_amount_once.sql']);
 assert.match(behind.lines[5], /refuse this database until it reaches 139/);
 const current = report({ applied: 139, names, required: 139 });
 assert.deepEqual([current.behind, current.lines[1]], [false, 'migrations: every migration is applied.']);
});

test('check warns by default, refuses only in strict mode, and lets a commit through without credentials or a reachable database', async () => {
 const env = { SUPABASE_URL: 'https://a.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k' }, source = 'const requiredSchemaVersion = 139;', setup = () => setupAt(1);
 const behind = async () => reply(200, { schema_version: 137 });
 let io = capture();
 assert.equal(await check({ env, names, source, setup, fetcher: behind, ...io }), 0);
 assert.ok(io.err.some(line => line.includes('138_delete_category_into_built_in.sql')), 'unapplied migrations are named on stderr');
 io = capture();
 assert.equal(await check({ env, names, source, setup, fetcher: behind, strict: true, ...io }), 1);
 assert.ok(io.err.at(-1).includes('refused until the migrations above are applied'));
 io = capture();
 assert.equal(await check({ env, names, source, setup, fetcher: async () => reply(200, { schema_version: 139 }), strict: true, ...io }), 0);
 assert.deepEqual(io.err, []);
 io = capture();
 assert.equal(await check({ env: {}, names, source, setup, fetcher: behind, strict: true, ...io }), 0);
 assert.match(io.out[0], /not set; skipped/);
 io = capture();
 assert.equal(await check({ env, names, source, setup, fetcher: async () => { throw Error('fetch failed'); }, strict: true, ...io }), 0);
 assert.match(io.err[0], /could not read the database schema version \(fetch failed\)/);
});

test('pushedNames reads the migration files after --pushed, and null without the flag', () => {
 assert.equal(pushedNames(['--strict']), null);
 assert.deepEqual(pushedNames(['--strict', '--pushed']), []);
 assert.deepEqual(pushedNames(['--strict', '--pushed', 'migrations/177_loan_account.sql', 'migrations/178_x.sql']), ['177_loan_account.sql', '178_x.sql']);
});

test('a push only waits on its own migrations, not on other files in the folder', async () => {
 const fetcher = async () => ({ ok: true, json: async () => ({ schema_version: 176 }) });
 const env = { SUPABASE_URL: 'https://db.example', SUPABASE_SERVICE_ROLE_KEY: 'k' };
 const quiet = { log() {}, warn() {}, source: 'requiredSchemaVersion = 176', setup: () => setupAt(1) };
 assert.equal(await check({ ...quiet, env, fetcher, strict: true, names: ['175_a.sql', '176_b.sql'] }), 0);
 assert.equal(await check({ ...quiet, env, fetcher, strict: true, names: ['177_c.sql'] }), 1);
});

// The shape comparison (migration 189): what setup.sql makes against what the database has.
const made = {
 tables: { finance_records: 'row security true, forced false', telegram_updates: 'row security true, forced false' },
 columns: { 'finance_records.amount': 'a'.repeat(32), 'telegram_updates.chat_id': 'b'.repeat(32) },
 constraints: { 'user_preferences.user_preferences_language_check': 'c'.repeat(32) },
 triggers: { 'finance_records.guard_category_bill_move': 'd'.repeat(32) },
 functions: { 'finance_capabilities()': 'e'.repeat(32), 'record_trade_with_holding(p_record jsonb, p_data jsonb)': 'f'.repeat(32) },
 function_grants: { 'finance_capabilities()': 'anon false, authenticated true', 'record_trade_with_holding(p_record jsonb, p_data jsonb)': 'anon false, authenticated true' },
 table_grants: { finance_records: 'anon nothing, authenticated DELETE,INSERT,SELECT,UPDATE', telegram_updates: 'anon nothing, authenticated nothing' },
};
const copy = value => JSON.parse(JSON.stringify(value));

test('the fingerprint comes from finance_schema_fingerprint with the key in the headers; a database without it answers null', async () => {
 const calls = [];
 assert.deepEqual(await fetchFingerprint('https://a.supabase.co/', 'secret', async (url, init) => { calls.push({ url, init }); return reply(200, made); }), made);
 assert.equal(calls[0].url, 'https://a.supabase.co/rest/v1/rpc/finance_schema_fingerprint');
 assert.deepEqual([calls[0].init.method, calls[0].init.headers.apikey, calls[0].init.headers.Authorization], ['POST', 'secret', 'Bearer secret']);
 assert.equal(await fetchFingerprint('https://a.supabase.co', 'k', async () => reply(404, { code: 'PGRST202' })), null);
 await assert.rejects(fetchFingerprint('https://a.supabase.co', 'k', async () => reply(500, {})), /HTTP 500/);
 await assert.rejects(fetchFingerprint('https://a.supabase.co', 'k', async () => reply(200, [])), /did not report its shape/);
 await assert.rejects(fetchFingerprint('https://a.supabase.co', 'k', async () => reply(200, null)), /did not report its shape/);
});

test('setup.sql is at the version its last finance_capabilities reports', () => {
 assert.equal(setupVersion(setupAt(189)), 189);
 assert.ok(Number.isNaN(setupVersion('CREATE TABLE t();')));
});

test('setup.sql is built in PGlite after the roles and auth schema a Supabase database has, and the database is closed', async () => {
 const ran = [];
 class PGlite {
  async exec(sql) { ran.push(sql); if (sql === 'broken') throw Error('syntax error'); }
  async query(sql) { ran.push(sql); return { rows: [{ shape: made }] }; }
  async close() { ran.push('closed'); }
 }
 assert.deepEqual(await expectedFingerprint('CREATE TABLE t();', async () => ({ PGlite })), made);
 assert.match(ran[0], /CREATE ROLE anon;CREATE ROLE authenticated;CREATE ROLE service_role;CREATE SCHEMA auth;/);
 assert.deepEqual(ran.slice(1), ['CREATE TABLE t();', 'SELECT public.finance_schema_fingerprint() AS shape', 'closed']);
 ran.length = 0;
 await assert.rejects(expectedFingerprint('broken', async () => ({ PGlite })), /syntax error/);
 assert.equal(ran.at(-1), 'closed');
});

test('drift names what is missing, different and extra; a missing or extra table or function stands for its parts', () => {
 assert.deepEqual(schemaDrift(made, copy(made)), { missing: [], different: [], extra: [] });
 const live = copy(made);
 delete live.triggers['finance_records.guard_category_bill_move'];
 live.constraints['user_preferences.user_preferences_language_check'] = '0'.repeat(32);
 live.columns['user_preferences.timezone'] = '1'.repeat(32);
 live.table_grants.finance_records = 'anon SELECT, authenticated DELETE,INSERT,SELECT,UPDATE';
 // A table the database lacks: named once, not again for its column and grants.
 delete live.tables.telegram_updates; delete live.columns['telegram_updates.chat_id']; delete live.table_grants.telegram_updates;
 // A table and a function only the database has, with their parts.
 live.tables.scratch = 'row security false, forced false'; live.columns['scratch.id'] = '2'.repeat(32); live.table_grants.scratch = 'anon nothing, authenticated nothing';
 live.functions['old_helper()'] = '3'.repeat(32); live.function_grants['old_helper()'] = 'anon true, authenticated true';
 // A function the database lacks, and Supabase's own, which is never drift.
 delete live.functions['record_trade_with_holding(p_record jsonb, p_data jsonb)']; delete live.function_grants['record_trade_with_holding(p_record jsonb, p_data jsonb)'];
 live.functions['rls_auto_enable()'] = '4'.repeat(32); live.function_grants['rls_auto_enable()'] = 'anon false, authenticated false';
 // A kind this script does not know yet is still compared.
 live.views = { summary: 'x' };
 const drift = schemaDrift(made, live);
 assert.deepEqual(drift.missing, ['table telegram_updates', 'trigger finance_records.guard_category_bill_move', 'function record_trade_with_holding(p_record jsonb, p_data jsonb)']);
 assert.deepEqual(drift.different, ['constraint user_preferences.user_preferences_language_check', 'grants on table finance_records (database: anon SELECT, authenticated DELETE,INSERT,SELECT,UPDATE; setup.sql: anon nothing, authenticated DELETE,INSERT,SELECT,UPDATE)']);
 assert.deepEqual(drift.extra, ['table scratch', 'column user_preferences.timezone', 'function old_helper()', 'views summary']);
});

test('the drift report fails on what is missing or different, and only lists what is extra', () => {
 assert.deepEqual(driftReport({ missing: [], different: [], extra: [] }), { lines: ['migrations: the database has the shape database/setup.sql makes.'], drifted: false });
 const extra = driftReport({ missing: [], different: [], extra: ['column user_preferences.timezone'] });
 assert.deepEqual(extra, { lines: ['migrations: the database has what database/setup.sql makes, and more:', '  on the database only: column user_preferences.timezone'], drifted: false });
 const drifted = driftReport({ missing: ['trigger finance_records.guard_category_bill_move'], different: ['function finance_capabilities()'], extra: ['table scratch'] });
 assert.equal(drifted.drifted, true);
 assert.deepEqual(drifted.lines, ['migrations: the database differs from what database/setup.sql makes:', '  missing on the database: trigger finance_records.guard_category_bill_move', '  different on the database: function finance_capabilities()', '  on the database only: table scratch']);
});

test('check compares the shape once the version matches: drift refuses a strict check, extras only warn, and every way it cannot compare is skipped with a line', async () => {
 const env = { SUPABASE_URL: 'https://a.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'service-secret' }, source = 'const requiredSchemaVersion = 139;';
 const database = (live, version = 139) => { const asked = []; const fetcher = async url => { asked.push(url.split('/').at(-1)); return url.endsWith('/finance_capabilities') ? reply(200, { schema_version: version }) : live === null ? reply(404, {}) : reply(200, live); }; return { fetcher, asked }; };
 const base = { env, names, source, setup: () => setupAt(139), shape: async () => made };
 const run = async (options, db) => { const io = capture(); const code = await check({ ...base, ...options, fetcher: db.fetcher, ...io }); return { code, ...io, text: [...io.out, ...io.err].join('\n') }; };
 // The same shape: said so, on stdout.
 let db = database(copy(made)), result = await run({ strict: true }, db);
 assert.deepEqual([result.code, result.err, result.out.at(-1)], [0, [], 'migrations: the database has the shape database/setup.sql makes.']);
 assert.deepEqual(db.asked, ['finance_capabilities', 'finance_schema_fingerprint']);
 // Something setup.sql makes is missing: named on stderr; refused only in strict mode.
 const lacking = copy(made); delete lacking.triggers['finance_records.guard_category_bill_move'];
 result = await run({}, database(lacking));
 assert.equal(result.code, 0);
 assert.ok(result.err.includes('  missing on the database: trigger finance_records.guard_category_bill_move'));
 result = await run({ strict: true }, database(lacking));
 assert.equal(result.code, 1);
 assert.match(result.err.at(-1), /refused until the database matches database\/setup\.sql/);
 // Only more than setup.sql makes: listed, never refused.
 const more = copy(made); more.columns['user_preferences.timezone'] = '1'.repeat(32);
 result = await run({ strict: true }, database(more));
 assert.deepEqual([result.code, result.err], [0, []]);
 assert.ok(result.out.includes('  on the database only: column user_preferences.timezone'));
 // A database that is behind is reported as before, and its shape is not asked for.
 db = database(lacking, 137); result = await run({ strict: true }, db);
 assert.equal(result.code, 1);
 assert.deepEqual(db.asked, ['finance_capabilities']);
 assert.ok(!result.text.includes('differs'));
 // No fingerprint function yet (a database below 189).
 result = await run({ strict: true }, database(null));
 assert.deepEqual([result.code, result.err], [0, []]);
 assert.match(result.out.at(-1), /no finance_schema_fingerprint\(\) yet \(migration 189\); skipped the shape comparison/);
 // A database at 189 or later without the function has lost it: that is drift, refused in strict mode, never a quiet skip.
 result = await run({ strict: true, names: [], source: 'const requiredSchemaVersion = 189;', setup: () => setupAt(189) }, database(null, 189));
 assert.equal(result.code, 1);
 assert.ok(result.err.some(line => line.includes('missing on the database: function finance_schema_fingerprint()')));
 // setup.sql holds a migration the database does not have yet (another session's): nothing to compare with.
 db = database(lacking); result = await run({ strict: true, setup: () => setupAt(140) }, db);
 assert.deepEqual([result.code, result.err, db.asked], [0, [], ['finance_capabilities']]);
 assert.match(result.out.at(-1), /setup\.sql is at version 140 and the database at 139; skipped the shape comparison/);
 // PGlite cannot be loaded, or setup.sql does not build.
 result = await run({ strict: true, shape: async () => { throw Error("Cannot find package '@electric-sql/pglite'\nimported from somewhere"); } }, database(lacking));
 assert.equal(result.code, 0);
 assert.equal(result.err.at(-1), "migrations: could not build database/setup.sql in PGlite (Cannot find package '@electric-sql/pglite'); skipped the shape comparison.");
 // The shape cannot be read.
 result = await run({ strict: true }, { fetcher: async url => url.endsWith('/finance_capabilities') ? reply(200, { schema_version: 139 }) : reply(500, {}) });
 assert.equal(result.code, 0);
 assert.match(result.err.at(-1), /could not read the database's shape \(the database answered HTTP 500\); skipped/);
 // Without credentials nothing is asked.
 result = await run({ env: {}, strict: true }, database(lacking));
 assert.deepEqual([result.code, result.out.length], [0, 1]);
 // The key is sent, never written.
 for (const options of [{}, { strict: true }]) for (const live of [made, lacking, more, null]) assert.ok(!(await run(options, database(live && copy(live)))).text.includes('service-secret'));
});
