import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const id=n=>`69000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
/** A database with the trades function (migrations 025 and 069), signed in as the first owner. */
async function tradesDb(db){
  await db.exec(`CREATE ROLE anon;CREATE ROLE authenticated;CREATE SCHEMA auth;CREATE TABLE auth.users(id uuid PRIMARY KEY);CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;GRANT USAGE ON SCHEMA auth TO authenticated;INSERT INTO auth.users VALUES('${id(1)}'),('${id(2)}');`);
  await db.exec(fs.readFileSync('database/setup.sql','utf8').split('-- Trades, deposit transfers and compounding settings.')[0]);
  await db.exec(fs.readFileSync('migrations/025_asset_movements.sql','utf8'));
  await db.exec(fs.readFileSync('migrations/069_investment_account_conversions.sql','utf8'));
 await db.exec(`SET ROLE authenticated;SET request.jwt.claim.sub='${id(1)}';`);
}
test('direct deposit and security conversions remain atomic, idempotent and owner scoped',{skip:!process.env.PGLITE_MODULE},async()=>{
 const {PGlite}=await import(process.env.PGLITE_MODULE);const db=new PGlite();
 try{
  await tradesDb(db);
  const day=(await db.query("SELECT (now() AT TIME ZONE 'Asia/Tashkent')::date::text AS day")).rows[0].day;
  for(const [n,kind,amount,quantity] of [[10,'Deposit',2000,1],[11,'Crypto',1000,0],[12,'Stock',100,0]])await db.query('INSERT INTO finance_records(id,user_id,name,kind,currency,amount,quantity,date) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',[id(n),id(1),kind,kind,'USD',amount,quantity,day]);
  const move={id:id(100),kind:'buy',source_id:id(10),target_id:id(11),sent:1000,received:1,source_value:1000,target_value:1000,fee:0,date:day,notes:''};
  await db.query('SELECT record_asset_movement($1)',[move]);await db.query('SELECT record_asset_movement($1)',[move]);
  assert.equal(Number((await db.query('SELECT amount FROM finance_records WHERE id=$1',[id(10)])).rows[0].amount),1000);
  const convert={...move,id:id(101),source_id:id(11),target_id:id(12),sent:1,received:10};
  await db.query('SELECT record_asset_movement($1)',[convert]);
  assert.equal(Number((await db.query('SELECT quantity FROM finance_records WHERE id=$1',[id(12)])).rows[0].quantity),10);
  assert.equal(Number((await db.query('SELECT count(*) FROM asset_movements')).rows[0].count),2);
  await assert.rejects(db.query('SELECT record_asset_movement($1)',[{...convert,id:id(102)}]),/Insufficient/);
  await db.exec(`SET request.jwt.claim.sub='${id(2)}';`);
  await assert.rejects(db.query('SELECT record_asset_movement($1)',[{...move,id:id(103)}]),/own source/);
  assert.equal((await db.query('SELECT * FROM asset_movements')).rows.length,0);
 }finally{await db.close();}
});

test('a holding bought in lots and sold out in parts ends at exactly zero units, with no dust and no cost left (3.457281 BTC)',{skip:!process.env.PGLITE_MODULE},async()=>{
 const {PGlite}=await import(process.env.PGLITE_MODULE);const db=new PGlite();
 try{
  await tradesDb(db);
  const day=(await db.query("SELECT (now() AT TIME ZONE 'Asia/Tashkent')::date::text AS day")).rows[0].day;
  for(const [n,kind,amount,quantity] of [[20,'Deposit',500000,1],[21,'Crypto',90000,0]])await db.query('INSERT INTO finance_records(id,user_id,name,kind,currency,amount,quantity,date) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',[id(n),id(1),kind,kind,'USD',amount,quantity,day]);
  const trade=(n,kind,units,value)=>db.query('SELECT record_asset_movement($1)',[{id:id(n),kind,source_id:kind==='buy'?id(20):id(21),target_id:kind==='buy'?id(21):id(20),sent:kind==='buy'?value:units,received:kind==='buy'?units:value,source_value:value,target_value:value,fee:0,date:day,notes:''}]);
  const btc=async()=>(await db.query('SELECT quantity::text AS quantity,(quantity*cost)::text AS basis FROM finance_records WHERE id=$1',[id(21)])).rows[0];
  // Two lots, 1.2 + 2.257281 = 3.457281.
  await trade(200,'buy',1.2,108000);await trade(201,'buy',2.257281,203155.29);
  assert.equal(Number((await btc()).quantity),3.457281);
  // Two sales that add up to the whole: 3.457281 - 1.5 - 1.957281 leaves no 4.4e-16 behind.
  await trade(202,'sell',1.5,140000);
  await assert.rejects(trade(203,'sell',1.957282,180000),/Insufficient/,'selling more than is held is refused, never a negative holding');
  await trade(204,'sell',1.957281,180000);
  const sold=await btc();
  assert.equal(Number(sold.quantity),0,'sold out: '+sold.quantity);
  assert.equal(Number(sold.basis),0,'no cost basis is left on a sold-out holding');
  await assert.rejects(trade(205,'sell',0.00000001,1),/Insufficient/,'nothing is left to sell');
  // Lots whose sum leaves floating-point dust in JavaScript (0.1 + 0.2 - 0.3 is 5.55e-17 there) still sell out to 0.
  assert.notEqual(0.1+0.2-0.3,0);
  await trade(207,'buy',0.1,9000);await trade(208,'buy',0.2,18000);await trade(209,'sell',0.3,27000);
  assert.equal((await btc()).quantity.replace(/\.?0+$/,''),'0','no dust after 0.1 + 0.2 - 0.3');
  // Buying again starts a fresh average cost from the new lot alone.
  await trade(210,'buy',0.5,45000);
  assert.equal(Number((await db.query('SELECT cost FROM finance_records WHERE id=$1',[id(21)])).rows[0].cost),90000);
 }finally{await db.close();}
});
