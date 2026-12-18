import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const id=n=>`17800000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const [owner,stranger]=[1,2].map(id);
const setup=fs.readFileSync('database/setup.sql','utf8');
const migration=fs.readFileSync('migrations/178_rename_loan_person.sql','utf8');
const skip=!process.env.PGLITE_MODULE;
async function database(sql=setup){
 const {PGlite}=await import(process.env.PGLITE_MODULE);const db=new PGlite();
 await db.exec(`CREATE ROLE anon;CREATE ROLE authenticated;CREATE SCHEMA auth;CREATE TABLE auth.users(id uuid PRIMARY KEY);CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;GRANT USAGE ON SCHEMA auth TO authenticated;INSERT INTO auth.users VALUES('${owner}'),('${stranger}');`);
 await db.exec(sql);
 return db;
}

test('migration 178 is in setup.sql, moves the schema version and is safe to re-run',{skip},async()=>{
 assert.ok(setup.includes(migration.trimEnd()));
 assert.match(fs.readFileSync('lib/database-capabilities.ts','utf8'),/requiredSchemaVersion = 178/);
 const db=await database(setup.slice(0,setup.indexOf(migration.trimEnd())));
 try{
  await db.exec(migration);await db.exec(migration);
  assert.equal((await db.query('SELECT finance_capabilities() AS c')).rows[0].c.schema_version,178);
  const run=(await db.query("SELECT has_function_privilege('authenticated','public.rename_loan_person(text,text,text)','EXECUTE') AS run, has_function_privilege('anon','public.rename_loan_person(text,text,text)','EXECUTE') AS anon")).rows[0];
  assert.deepEqual([run.run,run.anon],[true,false]);
 }finally{await db.close();}
});

test('one person\'s loans of one kind are renamed together, and nothing else is',{skip},async()=>{
 const db=await database();
 try{
  const as=user=>db.exec(`RESET ROLE;SET request.jwt.claim.sub='${user}';SET request.headers='{}';SET ROLE authenticated;`);
  const rows=async(sql,params=[])=>(await db.query(sql,params)).rows;
  const rename=(kind,from,to)=>rows('SELECT rename_loan_person($1,$2,$3) AS n',[kind,from,to]).then(r=>r[0].n);
  const lent=(n,user,name,amount=100)=>db.query("INSERT INTO finance_records(id,user_id,name,kind,currency,amount,date,lent_date,notes) VALUES($1,$2,$3,'Money lent','USD',$4,'2026-12-01','2026-01-01','Rent')",[id(n),user,name,amount]);
  await db.exec('RESET ROLE');
  await lent(10,owner,'Uncle Sherzod',2075);await lent(11,owner,' uncle  sherzod',1500.25);await lent(12,owner,'Uncle Sherzot');await lent(13,owner,'Izzat aka');
  await db.query("INSERT INTO finance_records(id,user_id,name,kind,currency,amount,date) VALUES($1,$2,'Uncle Sherzod','Debt','USD',50,'2026-12-01')",[id(14),owner]);
  await lent(20,stranger,'Uncle Sherzod');
  await as(owner);
  const names=async()=>Object.fromEntries((await rows('SELECT id,name,amount::float8 AS amount,notes FROM finance_records WHERE user_id=$1 ORDER BY id',[owner])).map(r=>[r.id.slice(-2),[r.name,r.amount,r.notes]]));
  const before=await names();
  assert.equal(await rename('Money lent','UNCLE sherzod','  Uncle   Sherzod Aka '),2,'spaces and case are ignored, the new name is squeezed');
  const after=await names();
  assert.deepEqual(after['10'],['Uncle Sherzod Aka',2075,'Rent']);
  assert.deepEqual(after['11'],['Uncle Sherzod Aka',1500.25,'Rent'],'the amount keeps its precision');
  assert.deepEqual([after['12'],after['13'],after['14']],[before['12'],before['13'],before['14']],'another name and another kind stay as they were');
  assert.equal(await rename('Money lent','Uncle Sherzot','Uncle Sherzod Aka'),1,'a typo joins the right person');
  assert.equal(await rename('Money lent','Uncle Sherzod Aka','Uncle Sherzod Aka'),0,'nothing changes when the name is already that');
  await db.exec('RESET ROLE');
  assert.equal((await rows('SELECT name FROM finance_records WHERE id=$1',[id(20)]))[0].name,'Uncle Sherzod','another person\'s workspace is untouched');
  await as(stranger);
  assert.equal(await rename('Money lent','Uncle Sherzod Aka','Mine'),0,'nobody renames records outside their workspace');
  await as(owner);
  for(const [kind,from,to,message] of [['Cash','Izzat aka','x',/Check the record fields/],['Money lent','  ','x',/Check the record fields/],['Money lent','Izzat aka','   ',/Enter a name/],['Money lent','Izzat aka','x'.repeat(121),/Enter a name/]])
   await assert.rejects(rename(kind,from,to),message);
  await db.exec("RESET ROLE;SET request.jwt.claim.sub='';SET ROLE authenticated;");
  await assert.rejects(rename('Money lent','Izzat aka','x'),/sign in again/);
 }finally{await db.close();}
});
