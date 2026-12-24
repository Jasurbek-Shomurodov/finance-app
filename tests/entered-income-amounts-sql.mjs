import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
const id=n=>`18200000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const owner=id(1),other=id(2);
const setup=fs.readFileSync('database/setup.sql','utf8');
const migration=fs.readFileSync('migrations/182_keep_entered_income_amounts.sql','utf8');
async function database(sql=setup){
 const db=new PGlite();
 await db.exec(`CREATE ROLE anon;CREATE ROLE authenticated;CREATE ROLE service_role;CREATE SCHEMA auth;CREATE TABLE auth.users(id uuid PRIMARY KEY);CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;GRANT USAGE ON SCHEMA auth TO authenticated;INSERT INTO auth.users VALUES('${owner}'),('${other}');`);
 await db.exec(sql);
 const as=user=>db.exec(`SET ROLE authenticated;SET request.jwt.claim.sub='${user}';SET request.headers='{}';`);
 await as(owner);
 const asset=(n,values={},user=owner)=>db.query('INSERT INTO finance_records(id,user_id,name,kind,currency,amount,date,frequency,estimated_monthly_income) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',[id(n),user,'Cafe '+n,values.kind??'Business',values.currency??'USD',50000,'2026-01-01','Once',values.estimate??1000]);
 const source=async n=>(await db.query('SELECT * FROM income_sources WHERE linked_record_id=$1 ORDER BY name LIMIT 1',[id(n)])).rows[0];
 const save=(row,change)=>db.query('SELECT save_income_source($1)',[{...row,start_date:'2026-01-01',...change}]);
 const estimate=(n,value)=>db.query('UPDATE finance_records SET estimated_monthly_income=$2 WHERE id=$1',[id(n),value]);
 /** The three stored copies: the asset's estimate, the source's amount and its schedule's. */
 const amounts=async n=>{const row=(await db.query('SELECT a.estimated_monthly_income AS e,s.amount AS s,r.amount AS r FROM finance_records a JOIN income_sources s ON s.linked_record_id=a.id JOIN finance_records r ON r.id=s.schedule_id WHERE a.id=$1 ORDER BY s.name LIMIT 1',[id(n)])).rows[0];return [row.e,row.s,row.r].map(Number);};
 return {db,as,asset,source,save,estimate,amounts};
}

test('migration 182 is in setup.sql, moves the schema version, is safe to re-run and changes no saved amount',async()=>{
 assert.ok(setup.includes(migration));
 assert.match(fs.readFileSync('lib/database-capabilities.ts','utf8'),/requiredSchemaVersion = 182/);
 const {db,asset,amounts,estimate}=await database(setup.slice(0,setup.indexOf(migration)));
 try{
  // A pair that differs before the migration still differs after it.
  await asset(10);await db.exec('RESET ROLE;SET session_replication_role=replica');await estimate(10,2000);await db.exec('SET session_replication_role=origin');
  await db.exec(migration);await db.exec(migration);
  assert.equal((await db.query('SELECT finance_capabilities() AS c')).rows[0].c.schema_version,182);
  assert.deepEqual(await amounts(10),[2000,1000,1000]);
  assert.equal((await db.query("SELECT count(*)::int AS n FROM pg_proc WHERE proname IN ('asset_income_plan','sync_income_plan_amount','sync_asset_income_amount')")).rows[0].n,0);
 }finally{await db.close();}
});

test('an entered amount is never changed by the other one',async()=>{
 const {db,asset,source,save,estimate,amounts}=await database();
 try{
  await asset(10);assert.deepEqual(await amounts(10),[1000,1000,1000],'a new estimate still makes its plan');
  await save(await source(10),{amount:1});assert.deepEqual(await amounts(10),[1000,1,1],'the plan edited');
  await estimate(10,1200.5);assert.deepEqual(await amounts(10),[1200.5,1,1],'the estimate edited');
  await save(await source(10),{archived:true});await save(await source(10),{archived:false});assert.deepEqual(await amounts(10),[1200.5,1,1],'paused and resumed');
  await estimate(10,0);await estimate(10,700);assert.deepEqual(await amounts(10),[700,1,1],'cleared and entered again');
 }finally{await db.close();}
});

test('a replacement plan keeps its own start and amount when the asset is saved',async()=>{
 const {db,asset,source,save}=await database();
 const day=value=>new Date(value).toISOString().slice(0,10);
 const plans=async n=>(await db.query('SELECT s.amount,s.start_date,r.date,r.amount AS schedule FROM income_sources s JOIN finance_records r ON r.id=s.schedule_id WHERE s.linked_record_id=$1 ORDER BY s.start_date',[id(n)])).rows.map(row=>[Number(row.amount),day(row.start_date),day(row.date),Number(row.schedule)]);
 const saveAsset=async(n,change)=>{const row=(await db.query('SELECT revision,date,estimated_monthly_income::float AS e FROM finance_records WHERE id=$1',[id(n)])).rows[0];await db.query('SELECT save_finance_record($1,$2)',[{id:id(n),name:'Cafe '+n,kind:'Business',currency:'USD',amount:50000,date:day(row.date),frequency:'Once',estimated_monthly_income:row.e,...change},row.revision]);};
 try{
  await asset(11);const old=await source(11);await save(old,{end_date:'2026-06-30'});
  await db.query('SELECT save_income_source($1)',[{...old,id:id(41),schedule_id:null,name:'From July',amount:1400,start_date:'2026-07-01',end_date:null}]);
  await saveAsset(11,{notes:'Painted'});await saveAsset(11,{estimated_monthly_income:1500});
  assert.deepEqual(await plans(11),[[1000,'2026-01-01','2026-01-01',1000],[1400,'2026-07-01','2026-07-01',1400]]);
  await asset(12);await saveAsset(12,{date:'2025-12-01'});assert.equal((await plans(12))[0][1],'2025-12-01','an only plan still follows the asset date');
 }finally{await db.close();}
});
