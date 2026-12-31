import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { loadTS } from './helpers/load-ts.mjs';

// What the Trade dialog relies on when it saves a coin the account does not hold and then its trade, as two requests
// (lib/account-trade.ts, review of 31 December 2026): how the database answers the same new record sent again, and
// what it lets the dialog take back when the trade is given up.
const { newCoin, recordOnFileMessage, untouchedCoin } = loadTS('lib/account-trade.ts');
const { recordSchema } = loadTS('lib/record-schema.ts');
const id = n => `31000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const owner = id(1), wallet = { id: id(5), kind: 'Crypto' };
const skip = !process.env.PGLITE_MODULE;

async function database() {
 const { PGlite } = await import(process.env.PGLITE_MODULE); const db = new PGlite();
 await db.exec(`CREATE ROLE anon;CREATE ROLE authenticated;CREATE SCHEMA auth;CREATE TABLE auth.users(id uuid PRIMARY KEY);CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;GRANT USAGE ON SCHEMA auth TO authenticated;INSERT INTO auth.users VALUES('${owner}');`);
 await db.exec(fs.readFileSync('database/setup.sql', 'utf8'));
 await db.exec(`SET request.jwt.claim.sub='${owner}';SET request.headers='{}';SET ROLE authenticated;`);
 return db;
}
/** The record as /api/records hands it to `save_finance_record` for a new holding. */
function sentRecord(created) {
 const { revision, lent_from, occurrence_due_on, lent_exchange_rate, ...sent } = recordSchema.parse(created);
 void revision; void lent_from; void occurrence_due_on; void lent_exchange_rate;
 return { ...sent, account_exchange_rate: null, account_rate_date: null, account_currency: null, business_id: sent.business_id || null, lent_date: null, borrower_group: null };
}

test('a new coin sent again is answered as saved; a changed one is named as on file; only an empty one can be taken back', { skip }, async () => {
 const db = await database();
 try {
  const today = (await db.query("SELECT (now() AT TIME ZONE 'Asia/Tashkent')::date::text AS day")).rows[0].day;
  await db.query("INSERT INTO holding_accounts(id,user_id,name,kind,currency) VALUES($1,$2,'Wallet','Crypto','USD')", [wallet.id, owner]);
  await db.query('INSERT INTO finance_records(id,user_id,name,kind,amount,quantity,currency,cost,date) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)', [id(13), owner, 'Wallet cash', 'Cash', 5000, 1, 'USD', 0, today]);
  const created = newCoin(wallet, { name: 'Cardano (ADA)', currency: 'USD', id: id(20), date: today });
  const save = record => db.query('SELECT save_finance_record($1,NULL) AS saved', [sentRecord(record)]);
  const row = async n => (await db.query('SELECT * FROM finance_records WHERE id=$1', [id(n)])).rows[0];
  const first = (await save(created)).rows[0].saved[0];
  // The reply was lost and the same record is sent again: answered with the saved record, nothing written twice.
  const again = (await save(created)).rows[0].saved[0];
  assert.deepEqual([again.id, again.revision], [first.id, first.revision]);
  assert.equal(Number((await db.query('SELECT count(*) AS n FROM finance_records WHERE id=$1', [id(20)])).rows[0].n), 1);
  assert.equal(untouchedCoin(await row(20), created), true);
  // Any other version under the same id is refused in the words the dialog reads as "it is there already".
  await assert.rejects(save({ ...created, date: '2026-01-05', opened_on: '2026-01-05' }), error => error.message === recordOnFileMessage);
  // A second coin, saved and never traded: the delete path takes it away, into Recently deleted.
  const spare = newCoin(wallet, { name: 'Solana (SOL)', currency: 'USD', id: id(21), date: today });
  await save(spare);
  await db.query("SELECT move_item_to_deleted($1,'finance_records')", [id(21)]);
  assert.equal(await row(21), undefined);
  // A coin that was never saved: removing it changes nothing and refuses nothing.
  await db.query("SELECT move_item_to_deleted($1,'finance_records')", [id(99)]);
  // The trade reached the first coin (its answer was lost): it is no longer the empty holding, the same record sent
  // again is refused, and the database will not delete it.
  await db.query('SELECT record_asset_movement($1)', [{ id: id(30), kind: 'buy', source_id: id(13), target_id: id(20), sent: 100, received: 200, source_value: 100, target_value: 100, fee: 0, date: today, notes: '' }]);
  assert.equal(untouchedCoin(await row(20), created), false);
  await assert.rejects(save(created), error => error.message === recordOnFileMessage);
  await assert.rejects(db.query("SELECT move_item_to_deleted($1,'finance_records')", [id(20)]), /still has linked items/);
  assert.equal(Number((await row(20)).quantity), 200);
 } finally { await db.close(); }
});
