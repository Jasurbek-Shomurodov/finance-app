import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { loadTS } from './helpers/load-ts.mjs';

// A trade into a coin the account does not hold yet is one request and one transaction (migration 189,
// `record_trade_with_holding`): the empty holding and the trade that fills it are saved together or not at all. Before,
// the holding was saved by one request and the trade by the next, and a tab closed in between left a 0-unit holding.
const { newCoin } = loadTS('lib/account-trade.ts');
const { plainRecordPayload, recordSchema } = loadTS('lib/record-schema.ts');
const id = n => `31000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [owner, partner, viewer, stranger] = [1, 2, 3, 4].map(id), wallet = { id: id(5), kind: 'Crypto' };
const skip = !process.env.PGLITE_MODULE;

async function database() {
 const { PGlite } = await import(process.env.PGLITE_MODULE); const db = new PGlite();
 await db.exec(`CREATE ROLE anon;CREATE ROLE authenticated;CREATE SCHEMA auth;CREATE TABLE auth.users(id uuid PRIMARY KEY,email text);CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;GRANT USAGE ON SCHEMA auth TO authenticated;
  INSERT INTO auth.users VALUES('${owner}','owner@example.com'),('${partner}','partner@example.com'),('${viewer}','viewer@example.com'),('${stranger}','stranger@example.com');`);
 await db.exec(fs.readFileSync('database/setup.sql', 'utf8'));
 const today = (await db.query("SELECT (now() AT TIME ZONE 'Asia/Tashkent')::date::text AS day")).rows[0].day;
 await db.query("INSERT INTO holding_accounts(id,user_id,name,kind,currency) VALUES($1,$2,'Wallet','Crypto','USD')", [wallet.id, owner]);
 await db.query('INSERT INTO finance_records(id,user_id,name,kind,amount,quantity,currency,cost,date) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)', [id(13), owner, 'Wallet cash', 'Cash', 5000, 1, 'USD', 0, today]);
 await db.exec('SET ROLE authenticated');
 /** Signs in as a person, in their own workspace or in the one named. */
 const as = (user, workspace = null) => db.exec(`SET request.jwt.claim.sub='${user}';SET request.headers='${JSON.stringify(workspace ? { 'x-workspace-owner': workspace } : {})}';`);
 await as(owner);
 const one = async (sql, params) => (await db.query(sql, params)).rows[0];
 const count = async (table, where = 'true') => { await db.exec('RESET ROLE'); try { return (await one(`SELECT count(*)::int AS n FROM ${table} WHERE ${where}`)).n; } finally { await db.exec('SET ROLE authenticated'); } };
 const row = async n => { await db.exec('RESET ROLE'); try { return await one('SELECT * FROM finance_records WHERE id=$1', [id(n)]); } finally { await db.exec('SET ROLE authenticated'); } };
 /** The route's call: the holding as /api/asset-movements hands it over, and the trade. */
 const trade = (created, movement) => db.query('SELECT record_trade_with_holding($1,$2) AS saved', [plainRecordPayload(recordSchema.parse(created)), movement]).then(result => result.rows[0].saved);
 const coin = (n, name = 'Cardano (ADA)', owned) => newCoin(wallet, { name, currency: 'USD', id: id(n), date: today }, owned);
 const buy = (n, target, change = {}) => ({ id: id(n), kind: 'buy', source_id: id(13), target_id: id(target), sent: 100, received: 200, source_value: 100, target_value: 100, fee: 0, date: today, notes: '', target_quoted: true, ...change });
 return { db, today, as, one, count, row, trade, coin, buy };
}

test('a trade into a coin not held saves the holding and the trade together', { skip }, async () => {
 const { db, today, as, count, row, trade, coin, buy } = await database();
 try {
  assert.deepEqual(await trade(coin(20), buy(30, 20)), { ok: true });
  const held = await row(20);
  assert.deepEqual([held.user_id, held.kind, held.name, held.holding_account_id, Number(held.quantity), Number(held.cost), Number(held.amount)], [owner, 'Crypto', 'Cardano (ADA)', wallet.id, 200, 0.5, 0.5]);
  assert.equal(Number((await row(13)).amount), 4900);
  assert.equal(await count('asset_movements', `id='${id(30)}' AND target_id='${id(20)}'`), 1);
  assert.equal(await count('investment_history', `record_id='${id(20)}' AND event_type='contribution'`), 1);
  // A swap into another coin not held is a sale that receives a holding: the same call.
  assert.deepEqual(await trade(coin(21, 'Solana (SOL)'), { id: id(31), kind: 'sell', source_id: id(20), target_id: id(21), sent: 50, received: 0.5, source_value: 30, target_value: 30, fee: 0, date: today, notes: '', source_quoted: true, target_quoted: true }), { ok: true });
  assert.deepEqual([Number((await row(20)).quantity), Number((await row(21)).quantity), Number((await row(21)).cost)], [150, 0.5, 60]);
  // Signed out, or without the right to call it, nothing is saved.
  await db.exec('RESET ROLE;SET ROLE anon');
  await assert.rejects(db.query('SELECT record_trade_with_holding($1,$2)', [{}, {}]), /permission denied/);
  await db.exec('RESET ROLE;SET ROLE authenticated');
  await db.exec("SET request.jwt.claim.sub=''");
  await assert.rejects(trade(coin(22, 'Polkadot (DOT)'), buy(32, 22)), /Please sign in again\./);
  await as(owner);
  assert.equal(await row(22), undefined);
 } finally { await db.close(); }
});

test('a refused trade leaves no holding behind', { skip }, async () => {
 const { db, count, row, trade, coin, buy, one } = await database();
 try {
  const tomorrow = (await one("SELECT ((now() AT TIME ZONE 'Asia/Tashkent')::date+1)::text AS day")).day;
  // The trade's own refusals come after the holding is written inside the transaction: it is taken back with it.
  await assert.rejects(trade(coin(20), buy(30, 20, { date: tomorrow })), /Check the movement fields\./);
  await assert.rejects(trade(coin(20), buy(30, 20, { sent: 6000, source_value: 6000, target_value: 6000 })), /Insufficient balance or holding quantity\./);
  await assert.rejects(trade(coin(20), buy(30, 20, { target_value: 90 })), /Use the same net trade value in both holdings\./);
  await assert.rejects(trade(coin(20), buy(30, 20, { fee: 150 })), /The purchase fee cannot exceed its total cost\./);
  // What is not an empty holding of an investment account for this trade to fill is refused before anything is written.
  await assert.rejects(trade(coin(20), buy(30, 21)), /Check the movement fields\./);
  await assert.rejects(trade({ ...coin(20), quantity: 5 }, buy(30, 20)), /Check the movement fields\./);
  await assert.rejects(trade({ ...coin(20), amount: 3 }, buy(30, 20)), /Check the movement fields\./);
  await assert.rejects(trade({ ...coin(20), kind: 'Cash' }, buy(30, 20)), /Check the movement fields\./);
  await assert.rejects(trade({ ...coin(20), holding_account_id: null }, buy(30, 20)), /Check the movement fields\./);
  await assert.rejects(trade(coin(20), buy(30, 20, { kind: 'transfer' })), /Check the movement fields\./);
  // The record's own rules still speak: an account that is not the person's.
  await assert.rejects(trade({ ...coin(20), holding_account_id: id(99) }, buy(30, 20)), /Choose one of your matching stock or crypto accounts\./);
  assert.equal(await row(20), undefined);
  assert.deepEqual([await count('finance_records', "kind='Crypto'"), await count('asset_movements'), await count('deleted_items'), Number((await row(13)).amount)], [0, 0, 0, 5000]);
  // The amounts corrected, the same ids save.
  assert.deepEqual(await trade(coin(20), buy(30, 20)), { ok: true });
  assert.equal(Number((await row(20)).quantity), 200);
 } finally { await db.close(); }
});

test('the same request sent again is answered as saved, with one holding and one trade', { skip }, async () => {
 const { db, count, row, trade, coin, buy } = await database();
 try {
  await trade(coin(20), buy(30, 20));
  const first = await row(20);
  // The answer was lost and the request is sent again, exactly.
  assert.deepEqual(await trade(coin(20), buy(30, 20)), { ok: true });
  assert.deepEqual([await count('finance_records', `id='${id(20)}'`), await count('asset_movements'), Number((await row(13)).amount)], [1, 1, 4900]);
  assert.deepEqual([Number((await row(20)).quantity), (await row(20)).revision], [200, first.revision]);
  // The same trade with other amounts is not taken for a retry.
  await assert.rejects(trade(coin(20), buy(30, 20, { received: 300 })), /This operation was already saved with different details\./);
  // Another trade cannot bring a holding that is on file and filled: it is refused whole.
  await assert.rejects(trade(coin(20), buy(33, 20)), /This record changed since you opened it\. Reload it before saving\./);
  assert.deepEqual([await count('asset_movements'), Number((await row(20)).quantity)], [1, 200]);
  // An empty holding an earlier, two-request save left on file is filled by the trade sent with it.
  await db.query('SELECT save_finance_record($1,NULL)', [plainRecordPayload(recordSchema.parse(coin(21, 'Solana (SOL)')))]);
  assert.deepEqual(await trade(coin(21, 'Solana (SOL)'), buy(34, 21)), { ok: true });
  assert.deepEqual([await count('finance_records', `id='${id(21)}'`), Number((await row(21)).quantity)], [1, 200]);
 } finally { await db.close(); }
});

test('a household member trades in the shared workspace, a viewer and a stranger cannot', { skip }, async () => {
 const { db, as, one, count, row, trade, coin, buy } = await database();
 try {
  const join = async (person, role) => { await as(owner); const invite = (await one('SELECT create_household_invite($1) AS r', [role])).r; await as(person); await db.query('SELECT accept_household_invite($1)', [invite.token]); };
  await join(partner, 'member'); await join(viewer, 'viewer');
  // The member, in the owner's workspace: the holding is the workspace's, added by the member.
  await as(partner, owner);
  assert.deepEqual(await trade(coin(20), buy(30, 20)), { ok: true });
  const held = await row(20);
  assert.deepEqual([held.user_id, Number(held.quantity)], [owner, 200]);
  // The viewer may read, not write: neither the holding nor the trade is saved.
  await as(viewer, owner);
  await assert.rejects(trade(coin(21, 'Solana (SOL)'), buy(31, 21)));
  assert.equal(await row(21), undefined);
  // Someone outside the household cannot open the workspace at all, and in their own cannot reach its account or cash.
  await as(stranger, owner);
  await assert.rejects(trade(coin(22, 'Polkadot (DOT)'), buy(32, 22)));
  await as(stranger);
  await assert.rejects(trade(coin(22, 'Polkadot (DOT)'), buy(32, 22)), /Choose one of your matching stock or crypto accounts\./);
  // With an account of their own, the owner's cash still cannot pay: the trade is refused and their holding is not kept.
  await db.exec('RESET ROLE');
  await db.query("INSERT INTO holding_accounts(id,user_id,name,kind,currency) VALUES($1,$2,'Theirs','Crypto','USD')", [id(6), stranger]);
  await db.exec('SET ROLE authenticated');
  await assert.rejects(trade({ ...coin(22, 'Polkadot (DOT)'), holding_account_id: id(6) }, buy(32, 22)), /Choose your own source and destination\./);
  assert.equal(await row(22), undefined);
  assert.deepEqual([await count('asset_movements'), await count('finance_records', "kind='Crypto'"), Number((await row(13)).amount)], [1, 1, 4900]);
 } finally { await db.close(); }
});
