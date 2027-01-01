import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { driftReport, expectedFingerprint, schemaDrift } from '../scripts/check-migrations.mjs';

// Migration 189, the shape of the schema: finance_schema_fingerprint() and the comparison scripts/check-migrations.mjs
// makes with it (the review of 31 December 2026: a database at the right version that lacked a constraint value, a
// trigger and fourteen languages). Skipped without PGlite, like the other SQL tests.
const pglite = process.env.PGLITE_MODULE;
const setup = fs.readFileSync('database/setup.sql', 'utf8');
const migration = fs.readFileSync('migrations/189_schema_fingerprint_and_trade_with_holding.sql', 'utf8');
async function database() {
 const { PGlite } = await import(pglite);
 const db = new PGlite();
 await db.exec("CREATE ROLE anon;CREATE ROLE authenticated;CREATE ROLE service_role;CREATE SCHEMA auth;CREATE TABLE auth.users(id uuid PRIMARY KEY);CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;GRANT USAGE ON SCHEMA auth TO authenticated;");
 await db.exec(setup);
 return db;
}
const one = async (db, sql) => (await db.query(sql)).rows[0];
const fingerprint = async db => (await one(db, 'SELECT public.finance_schema_fingerprint() AS shape')).shape;

test('migration 189 is in setup.sql, moves the schema version and changes nothing when applied twice', { skip: !pglite }, async () => {
 assert.ok(setup.includes(migration));
 assert.match(fs.readFileSync('lib/database-capabilities.ts', 'utf8'), /requiredSchemaVersion = 189/);
 const db = await database();
 try {
  const functions = () => one(db, "SELECT md5(string_agg(pg_get_functiondef(p.oid),'' ORDER BY p.oid::regprocedure::text)) AS sum FROM pg_proc p WHERE p.pronamespace='public'::regnamespace AND p.prokind='f'").then(row => row.sum);
  const before = [await functions(), await fingerprint(db)];
  await db.exec(migration); await db.exec(migration);
  assert.deepEqual([await functions(), await fingerprint(db)], before);
  assert.equal((await one(db, 'SELECT finance_capabilities() AS c')).c.schema_version, 189);
 } finally { await db.close(); }
});

test('the fingerprint is for the server only, and covers every kind of object', { skip: !pglite }, async () => {
 const db = await database();
 try {
  const rights = await one(db, `SELECT has_function_privilege('anon','public.finance_schema_fingerprint()','EXECUTE') AS anon,
   has_function_privilege('authenticated','public.finance_schema_fingerprint()','EXECUTE') AS member,
   has_function_privilege('service_role','public.finance_schema_fingerprint()','EXECUTE') AS server`);
  assert.deepEqual(rights, { anon: false, member: false, server: true });
  await db.exec('SET ROLE authenticated');
  await assert.rejects(db.query('SELECT public.finance_schema_fingerprint()'), /permission denied/);
  await db.exec('RESET ROLE;SET ROLE service_role');
  const shape = await fingerprint(db);
  await db.exec('RESET ROLE');
  assert.deepEqual(Object.keys(shape).sort(), ['columns', 'constraints', 'function_grants', 'functions', 'indexes', 'policies', 'table_grants', 'tables', 'triggers']);
  assert.equal(shape.tables.finance_records, 'row security true, forced false');
  assert.match(shape.columns['finance_records.amount'], /^[0-9a-f]{32}$/);
  assert.ok(shape.constraints['user_preferences.user_preferences_language_check'] && shape.triggers['finance_records.guard_category_bill_move'] && shape.indexes['finance_records.finance_records_pkey']);
  assert.equal(shape.function_grants['record_trade_with_holding(p_record jsonb, p_data jsonb)'], 'anon false, authenticated true');
  assert.equal(shape.function_grants['finance_schema_fingerprint()'], 'anon false, authenticated false');
  assert.equal(shape.table_grants.user_preferences, 'anon nothing, authenticated INSERT,SELECT,UPDATE');
  // A long signature is kept whole: names are text, not Postgres's 63-character identifiers.
  assert.ok(Object.keys(shape.functions).some(name => name.length > 63));
  // What the live comparison found (stated again by 189): helpers a signed-in person cannot call directly.
  for (const helper of ['finance_backup_state()', 'finance_backup_tables()', 'schedule_day_in(p_day integer, p_month date)', 'linked_category_change(o finance_records, n finance_records)']) assert.equal(shape.function_grants[helper], 'anon false, authenticated false', helper);
 } finally { await db.close(); }
});

test('setup.sql compared with itself shows no drift; a lost trigger, constraint value, grant or function change is named', { skip: !pglite }, async () => {
 const expected = await expectedFingerprint(setup, () => import(pglite));
 const db = await database();
 try {
  assert.deepEqual(schemaDrift(expected, await fingerprint(db)), { missing: [], different: [], extra: [] });
  // A comment or white space inside a function is no difference: the live database keeps some functions without theirs.
  await db.exec(`CREATE OR REPLACE FUNCTION public.finance_capabilities() RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=public AS $$
   -- the version this database is at
   SELECT   jsonb_build_object('schema_version',189,'record_revisions',true, /* both kept */ 'verified_restore',true)
  $$;`);
  assert.deepEqual(schemaDrift(expected, await fingerprint(db)), { missing: [], different: [], extra: [] });
  // As the live database was found on 31 December 2026, and a few more ways to drift.
  await db.exec(`ALTER TABLE public.holding_accounts DROP CONSTRAINT holding_accounts_kind_check;
   ALTER TABLE public.holding_accounts ADD CONSTRAINT holding_accounts_kind_check CHECK(kind IN ('Stock','Crypto'));
   DROP TRIGGER guard_category_bill_move ON public.finance_records;
   ALTER TABLE public.user_preferences ADD COLUMN timezone text;
   ALTER TABLE public.user_preferences ADD CONSTRAINT user_preferences_timezone_check CHECK(length(timezone)<=64);
   ALTER TABLE public.telegram_updates ALTER COLUMN handled DROP NOT NULL;
   ALTER TABLE public.telegram_updates DISABLE ROW LEVEL SECURITY;
   DROP INDEX public.telegram_updates_updated_at;
   DROP POLICY "Owners update preferences" ON public.user_preferences;
   GRANT DELETE ON public.user_preferences TO authenticated;
   GRANT EXECUTE ON FUNCTION public.finance_backup_tables() TO authenticated;
   CREATE OR REPLACE FUNCTION public.finance_capabilities() RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=public AS $$ SELECT jsonb_build_object('schema_version',189,'record_revisions',false,'verified_restore',true) $$;
   DROP FUNCTION public.record_trade_with_holding(jsonb,jsonb);
   CREATE TABLE public.scratch(id int PRIMARY KEY, note text);
   CREATE FUNCTION public.rls_auto_enable() RETURNS int LANGUAGE sql AS 'SELECT 1';`);
  const drift = schemaDrift(expected, await fingerprint(db));
  assert.deepEqual(drift.missing, ['index telegram_updates.telegram_updates_updated_at', 'policy user_preferences.Owners update preferences', 'trigger finance_records.guard_category_bill_move', 'function record_trade_with_holding(p_record jsonb, p_data jsonb)']);
  assert.deepEqual(drift.different, ['table telegram_updates (database: row security false, forced false; setup.sql: row security true, forced false)', 'column telegram_updates.handled', 'constraint holding_accounts.holding_accounts_kind_check', 'function finance_capabilities()',
   'grants on function finance_backup_tables() (database: anon false, authenticated true; setup.sql: anon false, authenticated false)',
   'grants on table user_preferences (database: anon nothing, authenticated DELETE,INSERT,SELECT,UPDATE; setup.sql: anon nothing, authenticated INSERT,SELECT,UPDATE)']);
  // A whole table that is extra is named once, without its columns and key; Supabase's own function is not drift.
  assert.deepEqual(drift.extra, ['table scratch', 'column user_preferences.timezone', 'constraint user_preferences.user_preferences_timezone_check']);
  const report = driftReport(drift);
  assert.equal(report.drifted, true);
  assert.ok(report.lines.includes('  missing on the database: trigger finance_records.guard_category_bill_move'));
  assert.ok(report.lines.includes('  different on the database: constraint holding_accounts.holding_accounts_kind_check'));
  assert.ok(report.lines.includes('  on the database only: column user_preferences.timezone'));
 } finally { await db.close(); }
});
