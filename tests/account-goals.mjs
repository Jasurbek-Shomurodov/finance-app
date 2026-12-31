import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { loadTS } from './helpers/load-ts.mjs';

const { accountGoal, goalPercent, hasOwnGoal } = loadTS('lib/account-goal.ts');
const { recordSchema } = loadTS('lib/record-schema.ts');
const { changeRecordKind } = loadTS('lib/record-kind.ts');
const { recordChanges } = loadTS('lib/record-edit-history.ts');
const id = n => `18400000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const account = (extra = {}) => ({ id: id(1), name: 'Savings account', kind: 'Deposit', currency: 'UZS', amount: 12_000_000, quantity: 1, cost: 0, rate: 0, date: '2026-12-30', frequency: 'Once', notes: '', ...extra });

test('progress is never rounded up to the goal, passes 100, and is unknown without a balance', () => {
 assert.equal(goalPercent(20_000_000, 12_000_000), 60);
 assert.equal(goalPercent(1000, 999.99), 99, 'a goal one cent away is not reached');
 assert.equal(goalPercent(100, 29), 29, 'no floating-point tail takes a percent off');
 assert.equal(goalPercent(1000, 1000), 100);
 assert.equal(goalPercent(1000, 1285), 128);
 assert.equal(goalPercent(1000, -50), 0);
 assert.equal(goalPercent(1000, 0), 0);
 assert.equal(goalPercent(1000, null), null);
 assert.equal(goalPercent(0, 10), null);
});

test('the amount reads in the display currency, the progress in the account’s own, and no rate keeps its own label', () => {
 const saved = account({ goal_amount: 20_000_000 });
 const at = rate => accountGoal(saved, 12_000_000, { currency: 'USD', locale: 'en-US', rates: { USD: 1, UZS: rate } });
 assert.deepEqual(at(12_500), { amount: '$1,600', percent: 60 });
 assert.deepEqual(at(10_000), { amount: '$2,000', percent: 60 }, 'a rate change moves no progress');
 const bare = accountGoal(saved, 12_000_000, { currency: 'USD', locale: 'en-US' });
 assert.match(bare.amount, /UZS/); assert.match(bare.amount, /20,000,000/); assert.equal(bare.percent, 60);
 assert.equal(accountGoal(account(), 5, { currency: 'USD', locale: 'en-US' }), undefined);
 assert.equal(accountGoal(account({ goal_amount: null }), 5, { currency: 'USD', locale: 'en-US' }), undefined);
 assert.equal(accountGoal({ currency: 'USD', goal_amount: 500 }, null, { currency: 'USD', locale: 'en-US' }).percent, null);
});

test('cash accounts and deposits carry a goal; other kinds are refused one and lose it when the kind changes', () => {
 assert.ok(hasOwnGoal({ kind: 'Cash' })); assert.ok(hasOwnGoal({ kind: 'Deposit' }));
 assert.ok(!hasOwnGoal({ kind: 'Cash', holding_account_id: id(2) })); assert.ok(!hasOwnGoal({ kind: 'Bond' }));
 for (const kind of ['Cash', 'Deposit']) assert.equal(recordSchema.parse(account({ kind, goal_amount: 100.25 })).goal_amount, 100.25);
 assert.equal(recordSchema.parse(account({ goal_amount: null })).goal_amount, null);
 assert.ok(!('goal_amount' in recordSchema.parse(account())), 'a save that does not mention the goal leaves it alone');
 for (const bad of [{ goal_amount: 0 }, { goal_amount: -1 }, { goal_amount: 1e16 }, { kind: 'Bond', goal_amount: 100 }]) assert.ok(!recordSchema.safeParse(account(bad)).success, JSON.stringify(bad));
 assert.equal(changeRecordKind(account({ goal_amount: 100 }), 'Cash', '2026-12-30').goal_amount, 100);
 assert.equal(changeRecordKind(account({ goal_amount: 100 }), 'Bond', '2026-12-30').goal_amount, null);
 assert.equal(changeRecordKind(account(), 'Bond', '2026-12-30').goal_amount, undefined);
});

test('the change history names a changed goal, and none where an older entry lacks the column', () => {
 const edit = (before, after) => recordChanges({ id: 'e', changed_at: '', before_record: account(before), after_record: account(after) });
 assert.deepEqual(edit({ goal_amount: 100 }, { goal_amount: 200 }), ['goal_amount']);
 assert.deepEqual(edit({}, { goal_amount: null }), []);
});

const language = { useLanguage: () => ({ locale: 'en-US', t: (key, values) => key.replace(/\{(\w+)\}/g, (_, name) => values[name]) }) };
test('the card’s bar shows the goal in place of the share, clamped, beside its amount', () => {
 const { AssetCard } = loadTS('components/presentation-foundation/asset-card.tsx', { '@/components/language-provider': language });
 const card = props => renderToStaticMarkup(React.createElement(AssetCard, { record: { kind: 'Stock', name: 'Stock account' }, label: 'Stock account', worth: '$600', share: 12, detailsLabel: 'Holdings', details: null, ...props }));
 const half = card({ goal: { amount: '$1,000', percent: 60 } });
 assert.match(half, /<dt>Goal<\/dt><dd>60% of \$1,000<\/dd>/);
 assert.match(half, /aria-label="Goal progress: 60%"/); assert.match(half, /style="width:60%"/); assert.doesNotMatch(half, /Share of holdings/);
 const passed = card({ goal: { amount: '$1,000', percent: 128 } });
 assert.match(passed, /<dd class="positive">128% of \$1,000<\/dd>/); assert.match(passed, /style="width:100%"/);
 const unknown = card({ goal: { amount: '$1,000', percent: null } });
 assert.match(unknown, /— of \$1,000/); assert.match(unknown, /style="width:0%"/);
 assert.doesNotMatch(card({}), /Goal/);
});

const setup = fs.readFileSync('database/setup.sql', 'utf8'), migration = fs.readFileSync('migrations/184_account_goals.sql', 'utf8');
const skip = !process.env.PGLITE_MODULE;
async function database(sql = setup) {
 const { PGlite } = await import(process.env.PGLITE_MODULE); const db = new PGlite();
 await db.exec(`CREATE ROLE anon;CREATE ROLE authenticated;CREATE SCHEMA auth;CREATE TABLE auth.users(id uuid PRIMARY KEY);CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;GRANT USAGE ON SCHEMA auth TO authenticated;INSERT INTO auth.users VALUES('${id(1)}'),('${id(2)}');`);
 await db.exec(sql);
 return db;
}

test('migration 184 is in setup.sql, moves the schema version and is safe to re-run', { skip }, async () => {
 assert.ok(setup.includes(migration.trimEnd()));
 assert.match(fs.readFileSync('lib/database-capabilities.ts', 'utf8'), /requiredSchemaVersion = 187/);
 const db = await database(setup.slice(0, setup.indexOf(migration.trimEnd())));
 try {
  await db.exec(migration); await db.exec(migration);
  assert.equal((await db.query('SELECT finance_capabilities() AS c')).rows[0].c.schema_version, 184);
 } finally { await db.close(); }
});

test('an account saves, keeps and clears its goal; other kinds and other owners cannot', { skip }, async () => {
 const db = await database();
 try {
  await db.exec(`SET request.jwt.claim.sub='${id(1)}';SET request.headers='{}';SET ROLE authenticated;`);
  const save = (extra, revision = null) => db.query('SELECT save_finance_record($1::jsonb,$2) AS r', [JSON.stringify(account({ id: id(10), ...extra })), revision]);
  const read = async () => (await db.query('SELECT goal_amount::float8 AS goal,amount::float8 AS amount,revision::int AS revision FROM finance_records WHERE id=$1', [id(10)])).rows[0];
  await save({ goal_amount: 20000000.5 });
  assert.deepEqual(await read(), { goal: 20000000.5, amount: 12000000, revision: 1 });
  await save({ name: 'Renamed' }, 1);
  assert.equal((await read()).goal, 20000000.5, 'a save without the field, as from an older tab, keeps the goal');
  await save({ name: 'Renamed', goal_amount: null }, 2);
  assert.deepEqual(await read(), { goal: null, amount: 12000000, revision: 3 });
  await assert.rejects(save({ id: id(11), kind: 'Bond', goal_amount: 5 }), /goal_amount_check/);
  await assert.rejects(save({ id: id(12), goal_amount: 0 }), /goal_amount_check/);
  await db.query("INSERT INTO holding_accounts(id,user_id,name,kind,currency,goal_amount) VALUES($1,$2,'Stock account','Stock','USD',50000)", [id(20), id(1)]);
  await assert.rejects(db.query('UPDATE holding_accounts SET goal_amount=-1 WHERE id=$1', [id(20)]), /goal_amount_check/);
  await db.exec(`SET request.jwt.claim.sub='${id(2)}'`);
  assert.equal((await db.query('UPDATE holding_accounts SET goal_amount=1 WHERE id=$1 RETURNING id', [id(20)])).rows.length, 0);
  assert.equal((await db.query('SELECT goal_amount FROM finance_records')).rows.length, 0);
 } finally { await db.close(); }
});
