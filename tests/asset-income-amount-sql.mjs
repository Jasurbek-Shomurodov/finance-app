import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
const id=n=>`18100000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const owner=id(1),other=id(2);
const setup=fs.readFileSync('database/setup.sql','utf8');
const migration=fs.readFileSync('migrations/181_asset_income_amount.sql','utf8');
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

test('migration 181 is in setup.sql, moves the schema version and is safe to re-run',async()=>{
 assert.ok(setup.includes(migration));
 assert.match(fs.readFileSync('lib/database-capabilities.ts','utf8'),/requiredSchemaVersion = 181/);
 const {db}=await database(setup.slice(0,setup.indexOf(migration)));
 try{await db.exec('RESET ROLE');await db.exec(migration);await db.exec(migration);assert.equal((await db.query('SELECT finance_capabilities() AS c')).rows[0].c.schema_version,181);}finally{await db.close();}
});

test('the estimate and its monthly plan stay one amount, whichever is edited',async()=>{
 const {db,as,asset,source,save,estimate,amounts}=await database();
 try{
  await asset(10);await asset(11,{kind:'Property',estimate:450.125});
  assert.deepEqual(await amounts(11),[450.125,450.125,450.125]);
  await save(await source(10),{amount:1});
  assert.deepEqual(await amounts(10),[1,1,1],'a plan edited in Recurring reaches the estimate');
  await estimate(10,1200.55);
  assert.deepEqual(await amounts(10),[1200.55,1200.55,1200.55],'an estimate edited on the asset reaches the plan');
  assert.deepEqual(await amounts(11),[450.125,450.125,450.125],'another asset keeps its own');
  await assert.rejects(db.query('UPDATE finance_records SET amount=5 WHERE id=$1',[(await source(10)).schedule_id]),/Edit this schedule in Income sources/,'the schedule is still protected afterwards');
  assert.equal((await db.query('SELECT count(*)::int AS n FROM investment_history WHERE record_id=$1',[id(10)])).rows[0].n,1,'no value of the business is recorded');
  // A recorded payment does not stop the amount from changing, and keeps its own amount.
  const plan=await source(10);
  await db.query("INSERT INTO finance_records(id,user_id,name,kind,currency,amount,date,frequency,earning_source_id,earning_due_on,business_id) VALUES($1,$2,'Cafe 10','Business income','USD',900,'2026-02-01','Once',$3,'2026-02-01',$4)",[id(30),owner,plan.id,id(10)]);
  await estimate(10,800);await save(await source(10),{amount:700});
  assert.deepEqual(await amounts(10),[700,700,700]);
  assert.equal(Number((await db.query('SELECT amount FROM finance_records WHERE id=$1',[id(30)])).rows[0].amount),900);
  // Another person's asset is out of reach.
  await as(other);await estimate(10,5);
  await assert.rejects(save(plan,{amount:5}));
  await as(owner);assert.deepEqual(await amounts(10),[700,700,700]);
 }finally{await db.close();}
});

test('a cleared estimate, a paused plan, another rhythm, several plans and a closed asset are left alone',async()=>{
 const {db,asset,source,save,estimate,amounts}=await database();
 try{
  for(const n of [10,11,12,13,14])await asset(n);
  await estimate(10,0);assert.deepEqual(await amounts(10),[0,1000,1000]);
  await save(await source(10),{amount:600});assert.deepEqual(await amounts(10),[0,600,600],'no estimate is made from a plan');
  await save(await source(11),{archived:true,amount:300});assert.deepEqual(await amounts(11),[1000,300,300]);
  await estimate(11,900);assert.deepEqual(await amounts(11),[900,300,300]);
  await save(await source(12),{frequency:'Yearly',amount:9000});assert.deepEqual(await amounts(12),[1000,9000,9000]);
  await save(await source(13),{id:id(40),schedule_id:null,name:'Second',amount:200});
  await estimate(13,1500);
  assert.deepEqual((await db.query('SELECT amount FROM income_sources WHERE linked_record_id=$1 ORDER BY amount',[id(13)])).rows.map(row=>Number(row.amount)),[200,1000]);
  await db.query('UPDATE finance_records SET amount=0 WHERE id=$1',[id(14)]);await db.query("UPDATE finance_records SET closed_on='2026-06-01' WHERE id=$1",[id(14)]);
  await save(await source(14),{amount:50});assert.deepEqual(await amounts(14),[1000,50,50]);
 }finally{await db.close();}
});

test('a plan that becomes the one active monthly plan gives the estimate its amount',async()=>{
 const {db,asset,source,save,estimate,amounts}=await database();
 const newest=async n=>Number((await db.query('SELECT estimated_monthly_income AS e FROM finance_records WHERE id=$1',[id(n)])).rows[0].e);
 try{
  for(const n of [10,11,12,13,14])await asset(n);
  await save(await source(10),{archived:true});await estimate(10,900);assert.deepEqual(await amounts(10),[900,1000,1000],'paused');
  await save(await source(10),{archived:false});assert.deepEqual(await amounts(10),[1000,1000,1000],'resumed');
  const plan=await source(11);await save(plan,{archived:true});
  await save(plan,{id:id(41),schedule_id:null,name:'New rent',amount:1300});assert.equal(await newest(11),1300,'a new plan after the old one was stopped');
  await save(await source(12),{frequency:'Yearly',amount:9000});assert.equal(await newest(12),1000);
  await save(await source(12),{frequency:'Monthly',amount:9000});assert.deepEqual(await amounts(12),[9000,9000,9000]);
  // A rent that goes up: the old plan ends, the new one starts after it, in either order.
  const old=await source(13);await save(old,{end_date:'2026-06-30'});
  await db.query('SELECT save_income_source($1)',[{...old,id:id(43),schedule_id:null,name:'From July',amount:1400,start_date:'2026-07-01',end_date:null}]);
  assert.equal(await newest(13),1400);
  await estimate(13,1500);
  assert.deepEqual((await db.query('SELECT amount FROM income_sources WHERE linked_record_id=$1 ORDER BY amount',[id(13)])).rows.map(row=>Number(row.amount)),[1000,1500],'the ended plan keeps its amount');
  const open=await source(14);
  await db.query('SELECT save_income_source($1)',[{...open,id:id(44),schedule_id:null,name:'From July',amount:1600,start_date:'2026-07-01',end_date:null}]);
  assert.equal(await newest(14),1000,'two plans at once');
  await save(open,{end_date:'2026-06-30'});assert.equal(await newest(14),1600,'the old one ended afterwards');
 }finally{await db.close();}
});

test('dates never carry an old amount, and a replacement plan keeps its own start when the asset is saved',async()=>{
 const {db,asset,source,save,estimate,amounts}=await database();
 const day=value=>new Date(value).toISOString().slice(0,10);
 const plans=async n=>(await db.query('SELECT s.amount,s.start_date,r.date,r.amount AS schedule FROM income_sources s JOIN finance_records r ON r.id=s.schedule_id WHERE s.linked_record_id=$1 ORDER BY s.start_date',[id(n)])).rows.map(row=>[Number(row.amount),day(row.start_date),day(row.date),Number(row.schedule)]);
 const saveAsset=async(n,change)=>{const row=(await db.query('SELECT revision,date,estimated_monthly_income::float AS e FROM finance_records WHERE id=$1',[id(n)])).rows[0];await db.query('SELECT save_finance_record($1,$2)',[{id:id(n),name:'Cafe '+n,kind:'Business',currency:'USD',amount:50000,date:day(row.date),frequency:'Once',estimated_monthly_income:row.e,...change},row.revision]);};
 try{
  // A pair the repair leaves apart: the estimate was the later edit.
  await asset(10);await db.exec('RESET ROLE;SET session_replication_role=replica');await estimate(10,2000);await db.exec('SET session_replication_role=origin;SET ROLE authenticated');
  await saveAsset(10,{date:'2025-12-01'});assert.deepEqual(await amounts(10),[2000,1000,1000],'the asset date');
  assert.equal((await plans(10))[0][1],'2025-12-01','its only plan still follows the date');
  await save(await source(10),{start_date:'2025-12-01',end_date:'2026-12-31'});assert.deepEqual(await amounts(10),[2000,1000,1000],'the plan end date');
  // A rent that went up.
  await asset(11);const old=await source(11);await save(old,{end_date:'2026-06-30'});
  await db.query('SELECT save_income_source($1)',[{...old,id:id(41),schedule_id:null,name:'From July',amount:1400,start_date:'2026-07-01',end_date:null}]);
  await saveAsset(11,{notes:'Painted'});
  assert.deepEqual(await plans(11),[[1000,'2026-01-01','2026-01-01',1000],[1400,'2026-07-01','2026-07-01',1400]]);
  await saveAsset(11,{estimated_monthly_income:1500});
  assert.deepEqual(await plans(11),[[1000,'2026-01-01','2026-01-01',1000],[1500,'2026-07-01','2026-07-01',1500]]);
 }finally{await db.close();}
});

test('the repair follows a plan edited after the estimate, and no other pair',async()=>{
 const {db,as,asset,source,save,estimate,amounts}=await database(setup.slice(0,setup.indexOf(migration)));
 try{
  for(const n of [10,11,12,13])await asset(n);
  await save(await source(10),{amount:1});
  await save(await source(11),{amount:300});await estimate(11,2000);
  await estimate(12,2000);
  await db.exec('RESET ROLE');
  const untouched=(await db.query('SELECT revision FROM finance_records WHERE id=$1',[id(13)])).rows[0].revision;
  await db.exec(migration);await db.exec(migration);
  await as(owner);
  assert.deepEqual(await amounts(10),[1,1,1]);
  assert.deepEqual(await amounts(11),[2000,300,300],'the estimate was edited last: nothing says which one is right');
  assert.deepEqual(await amounts(12),[2000,1000,1000]);
  assert.equal((await db.query('SELECT revision FROM finance_records WHERE id=$1',[id(13)])).rows[0].revision,untouched);
 }finally{await db.close();}
});
