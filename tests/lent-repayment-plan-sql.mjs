import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const id=n=>`17900000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const [owner]=[1].map(id);
const setup=fs.readFileSync('database/setup.sql','utf8');
const migration=fs.readFileSync('migrations/179_lent_repayment_plan.sql','utf8');
const skip=!process.env.PGLITE_MODULE;
async function database(sql=setup){
 const {PGlite}=await import(process.env.PGLITE_MODULE);const db=new PGlite();
 await db.exec(`CREATE ROLE anon;CREATE ROLE authenticated;CREATE SCHEMA auth;CREATE TABLE auth.users(id uuid PRIMARY KEY);CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;GRANT USAGE ON SCHEMA auth TO authenticated;INSERT INTO auth.users VALUES('${owner}');`);
 await db.exec(sql);
 return db;
}

test('migration 179 is in setup.sql, moves the schema version and is safe to re-run',{skip},async()=>{
 assert.ok(setup.includes(migration.trimEnd()));
 assert.match(fs.readFileSync('lib/database-capabilities.ts','utf8'),/requiredSchemaVersion = 179/);
 const db=await database(setup.slice(0,setup.indexOf(migration.trimEnd())));
 try{
  await db.exec(migration);await db.exec(migration);
  assert.equal((await db.query('SELECT finance_capabilities() AS c')).rows[0].c.schema_version,179);
 }finally{await db.close();}
});

test('money lent saves a repayment plan with the record, changes and clears it; nothing else may carry one',{skip},async()=>{
 const db=await database();
 try{
  await db.exec(`SET request.jwt.claim.sub='${owner}';SET request.headers='{}';SET ROLE authenticated;`);
  const save=(record,revision=null)=>db.query('SELECT save_finance_record($1::jsonb,$2) AS r',[JSON.stringify({quantity:1,cost:0,rate:0,frequency:'Once',notes:'',currency:'USD',date:'2027-12-01',...record}),revision]).then(r=>r.rows[0].r);
  const plan=async n=>(await db.query('SELECT repay_amount::float8 AS amount,repay_every AS every,revision::int AS revision FROM finance_records WHERE id=$1',[id(n)])).rows[0];
  await save({id:id(10),name:'Uncle Sherzod',kind:'Money lent',amount:2075.5,lent_date:'2026-10-31',repay_amount:100.25,repay_every:'month'});
  assert.deepEqual(await plan(10),{amount:100.25,every:'month',revision:1},'the plan keeps its cents');
  await save({id:id(10),name:'Uncle Sherzod',kind:'Money lent',amount:2075.5,lent_date:'2026-10-31',repay_amount:20,repay_every:'day'},1);
  assert.deepEqual(await plan(10),{amount:20,every:'day',revision:2});
  await save({id:id(10),name:'Uncle Sherzod',kind:'Money lent',amount:2075.5,lent_date:'2026-10-31',repay_amount:null,repay_every:null},2);
  assert.deepEqual(await plan(10),{amount:null,every:null,revision:3},'a plan is cleared');
  await save({id:id(11),name:'No plan',kind:'Money lent',amount:50,lent_date:'2026-10-31'});
  assert.deepEqual(await plan(11),{amount:null,every:null,revision:1},'money lent without a plan stays as before');
  for(const record of [
   {id:id(12),name:'Card',kind:'Debt',amount:50,repay_amount:10,repay_every:'month'},
   {id:id(13),name:'Half',kind:'Money lent',amount:50,lent_date:'2026-10-31',repay_amount:10,repay_every:null},
   {id:id(14),name:'Zero',kind:'Money lent',amount:50,lent_date:'2026-10-31',repay_amount:0,repay_every:'week'},
   {id:id(15),name:'Yearly',kind:'Money lent',amount:50,lent_date:'2026-10-31',repay_amount:10,repay_every:'year'},
  ])await assert.rejects(save(record),/repay_plan_check/,record.name);
 }finally{await db.close();}
});
