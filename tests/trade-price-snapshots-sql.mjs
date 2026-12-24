import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const id=n=>`18000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const owner=id(1);
const setup=fs.readFileSync('database/setup.sql','utf8');
const migration=fs.readFileSync('migrations/180_trade_price_snapshots.sql','utf8');
const skip=!process.env.PGLITE_MODULE;
async function database(sql=setup){
 const {PGlite}=await import(process.env.PGLITE_MODULE);const db=new PGlite();
 await db.exec(`CREATE ROLE anon;CREATE ROLE authenticated;CREATE SCHEMA auth;CREATE TABLE auth.users(id uuid PRIMARY KEY);CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;GRANT USAGE ON SCHEMA auth TO authenticated;INSERT INTO auth.users VALUES('${owner}');`);
 await db.exec(sql);
 return db;
}

test('migration 180 is in setup.sql, moves the schema version and is safe to re-run',{skip},async()=>{
 assert.ok(setup.includes(migration.trimEnd()));
 assert.match(fs.readFileSync('lib/database-capabilities.ts','utf8'),/requiredSchemaVersion = 181/);
 const db=await database(setup.slice(0,setup.indexOf(migration.trimEnd())));
 try{
  await db.exec(migration);await db.exec(migration);
  assert.equal((await db.query('SELECT finance_capabilities() AS c')).rows[0].c.schema_version,180);
 }finally{await db.close();}
});

test('a trade values a quoted holding at the trade price, and deleting the trade adds no value at the old saved price',{skip},async()=>{
 const db=await database();
 try{
  await db.exec(`SET request.jwt.claim.sub='${owner}';SET request.headers='{}';SET ROLE authenticated;`);
  const today=(await db.query("SELECT (now() AT TIME ZONE 'Asia/Tashkent')::date::text AS day")).rows[0].day;
  const record=(n,name,kind,amount,quantity,cost)=>db.query('INSERT INTO finance_records(id,user_id,name,kind,amount,quantity,currency,cost,date) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',[id(n),owner,name,kind,amount,quantity,'USD',cost,today]);
  await record(10,'Bitcoin (BTC)','Crypto',52000,.1,52000);
  await record(11,'Tether (USDT)','Crypto',1,3000,1);
  await record(12,'Private shares','Stock',10,100,10);
  await record(13,'Wallet','Cash',5000,1,0);
  const move=data=>db.query('SELECT record_asset_movement($1)',[{fee:0,date:today,notes:'',...data}]);
  const history=async n=>(await db.query('SELECT balance FROM investment_history WHERE record_id=$1 ORDER BY created_at',[id(n)])).rows.map(row=>Number(row.balance));
  const saved=async n=>{const row=(await db.query('SELECT amount,quantity FROM finance_records WHERE id=$1',[id(n)])).rows[0];return [Number(row.amount),Number(row.quantity)];};
  const near=(actual,expected)=>{assert.equal(actual.length,expected.length);actual.forEach((value,index)=>assert.ok(Math.abs(value-expected[index])<1e-6,`${value} is not ${expected[index]}`));};
  // 880 USDT buy 0.02 BTC at 44,000 while BTC is saved at 52,000.
  await move({id:id(30),kind:'sell',source_id:id(11),target_id:id(10),sent:880,received:.02,source_value:880,target_value:880,source_quoted:true,target_quoted:true});
  near(await history(10),[5200,.12*44000]);near(await history(11),[3000,2120]);
  assert.deepEqual(await saved(10),[52000,.12],'the saved price stays');
  // Bought and sold with a fee: the fee is not part of the price.
  await move({id:id(31),kind:'buy',source_id:id(13),target_id:id(10),sent:910,received:.02,source_value:910,target_value:910,fee:10,target_quoted:true});
  near(await history(10),[5200,5280,.14*45000]);
  await move({id:id(32),kind:'sell',source_id:id(10),target_id:id(13),sent:.04,received:1790,source_value:1790,target_value:1790,fee:10,source_quoted:true});
  near(await history(10),[5200,5280,6300,.1*45000]);
  // Deleting the sale leaves the purchase's own value as the last one: nothing is added at 52,000.
  const fee=async n=>(await db.query('SELECT id FROM finance_records WHERE movement_id=$1',[id(n)])).rows[0].id;
  await db.query('SELECT delete_linked_transaction($1)',[await fee(32)]);
  near(await history(10),[5200,5280,6300]);assert.deepEqual(await saved(10),[52000,.14]);
  await db.query('SELECT delete_linked_transaction($1)',[await fee(31)]);
  near(await history(10),[5200,5280]);
  // A holding priced by hand, and a call that does not say, keep the saved price.
  await move({id:id(33),kind:'buy',source_id:id(13),target_id:id(12),sent:120,received:10,source_value:120,target_value:120,target_quoted:false});
  await move({id:id(34),kind:'buy',source_id:id(13),target_id:id(12),sent:120,received:10,source_value:120,target_value:120});
  near(await history(12),[1000,1100,1200]);
 }finally{await db.close();}
});
