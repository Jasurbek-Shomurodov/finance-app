import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
// Migration 187: a schedule's new amount counts from a month; the months before keep what they had.
const id=n=>`87000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const setup=fs.readFileSync('database/setup.sql','utf8');
const migration=fs.readFileSync('migrations/187_schedule_amount_from_month.sql','utf8');
async function workspace(){
 const db=new PGlite();
 await db.exec(`CREATE ROLE anon;CREATE ROLE authenticated;CREATE ROLE service_role;CREATE SCHEMA auth;CREATE TABLE auth.users(id uuid PRIMARY KEY);CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;GRANT USAGE ON SCHEMA auth TO authenticated;INSERT INTO auth.users VALUES('${id(1)}'),('${id(2)}');`);
 await db.exec(setup);
 const as=n=>db.exec(`SET request.jwt.claim.sub='${id(n)}'`);
 await as(1);
 const insert=(n,fields,owner=1)=>{const keys=Object.keys(fields);return db.query(`INSERT INTO finance_records(id,user_id,${keys.join(',')}) VALUES($1,$2,${keys.map((_,i)=>'$'+(i+3)).join(',')})`,[id(n),id(owner),...Object.values(fields)]);};
 const row=async n=>(await db.query('SELECT name,amount::float AS amount,revision::int AS revision,earlier_amounts AS earlier FROM finance_records WHERE id=$1',[id(n)])).rows[0];
 const edit=async(n,fields,revision)=>{
  const [{record}]=(await db.query('SELECT to_jsonb(r) AS record FROM finance_records r WHERE id=$1',[id(n)])).rows;
  const sent=Object.fromEntries(['id','name','kind','currency','amount','date','frequency'].map(key=>[key,record[key]]));
  return db.query('SELECT save_finance_record($1,$2)',[{...sent,...fields},revision??record.revision]);
 };
 return {db,as,insert,row,edit};
}
const was=(until,amount,currency='USD')=>({until,amount,currency});
const bill={name:'Gym',kind:'Living expense',currency:'USD',amount:1500,date:'2025-10-01',frequency:'Monthly'};

test('migration 187 is in setup.sql, moves the schema version and changes nothing when applied again',async()=>{
 assert.ok(setup.includes(migration));
 assert.match(fs.readFileSync('lib/database-capabilities.ts','utf8'),/requiredSchemaVersion = 189/);
 const {db}=await workspace();
 try{
  const functions=()=>db.query(`SELECT md5(string_agg(pg_get_functiondef(p.oid),'' ORDER BY p.oid::regprocedure::text)) AS sum FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.prokind='f'`).then(r=>r.rows[0].sum);
  const before=await functions();
  await db.exec(migration);
  // A later migration (189) has moved the version on, so it is applied again after this one.
  await db.exec(fs.readFileSync('migrations/189_schema_fingerprint_and_trade_with_holding.sql','utf8'));
  assert.equal(await functions(),before);
  assert.equal((await db.query('SELECT finance_capabilities() AS c')).rows[0].c.schema_version,189);
 }finally{await db.close();}
});

test('the record form names the month a new amount starts, and the months before keep theirs',async()=>{
 const {db,insert,row,edit,as}=await workspace();
 try{
  await insert(10,bill);await insert(11,{...bill,name:'Other'});
  await edit(10,{amount:1200.5,amount_from:'2026-01-01'});
  assert.deepEqual((await row(10)).earlier,[was('2026-01-01',1500)]);
  assert.equal((await row(10)).amount,1200.5);
  await edit(10,{name:'Gym club'});
  assert.deepEqual((await row(10)).earlier,[was('2026-01-01',1500)],'an edit without an amount keeps the list');
  await edit(10,{amount:1300,amount_from:'2026-03-01'});
  assert.deepEqual((await row(10)).earlier,[was('2026-01-01',1500),was('2026-03-01',1200.5)]);
  // The newest amount from an earlier month: the months between take it. The retry of a confirmed save changes nothing.
  await edit(10,{amount:1300,amount_from:'2026-02-01'});
  const saved=await row(10);
  assert.deepEqual(saved.earlier,[was('2026-01-01',1500),was('2026-02-01',1200.5)]);
  await edit(10,{amount:1300,amount_from:'2026-02-01'},saved.revision-1);
  assert.deepEqual(await row(10),saved);
  await edit(10,{amount:900,amount_from:'2025-10-01'});
  assert.equal((await row(10)).earlier,null,'from its first month every month changes');
  assert.deepEqual([(await row(11)).amount,(await row(11)).earlier],[1500,null],'no other schedule is touched');
  await as(2);
  await assert.rejects(edit(11,{amount:1,amount_from:'2026-01-01'}));
  await as(1);
  assert.equal((await row(11)).amount,1500);
 }finally{await db.close();}
});

test('a change that names no month counts from this month, a currency change too; one-time records keep no list',async()=>{
 const {db,insert,row}=await workspace();
 try{
  const [{month}]=(await db.query("SELECT date_trunc('month',now() AT TIME ZONE 'Asia/Tashkent')::date::text AS month")).rows;
  await insert(10,bill);await insert(12,{...bill,name:'Cash',kind:'Cash',frequency:'Once'});
  await db.query("UPDATE finance_records SET amount=20000000,currency='UZS' WHERE id=$1",[id(10)]);
  assert.deepEqual((await row(10)).earlier,[was(month,1500)]);
  await db.query('UPDATE finance_records SET amount=5 WHERE id=$1',[id(12)]);
  assert.equal((await row(12)).earlier,null);
 }finally{await db.close();}
});

test('an income source changes its schedule from the month named, with payments recorded',async()=>{
 const {db,insert,row}=await workspace();
 try{
  await insert(20,{name:'Club',kind:'Business',currency:'USD',amount:60000,date:'2025-10-01',frequency:'Once'});
  const source={id:id(21),name:'Club',kind:'Business income',currency:'USD',mode:'fixed',amount:1500,frequency:'Monthly',recurrence_days:null,start_date:'2025-10-01',end_date:null,archived:false,linked_record_id:id(20)};
  const save=fields=>db.query('SELECT save_income_source($1) AS s',[{...source,...fields}]);
  await save({});
  await insert(22,{name:'Wallet',kind:'Cash',currency:'USD',amount:10,date:'2025-10-01'});
  await insert(23,{name:'Club',kind:'Business income',business_id:id(20),currency:'USD',amount:0,date:'2025-12-01',frequency:'Once',account_id:id(22),occurrence_record_id:id(21),occurrence_due_on:'2025-12-01'});
  for(let retry=0;retry<2;retry++){
   await save({amount:1200,amount_from:'2026-01-01'});
   assert.deepEqual([(await row(21)).amount,(await row(21)).earlier],[1200,[was('2026-01-01',1500)]]);
  }
  await save({amount:1200,name:'Renamed'});
  assert.deepEqual((await row(21)).earlier,[was('2026-01-01',1500)]);
  assert.equal(Number((await db.query('SELECT amount FROM income_sources WHERE id=$1',[id(21)])).rows[0].amount),1200);
 }finally{await db.close();}
});
