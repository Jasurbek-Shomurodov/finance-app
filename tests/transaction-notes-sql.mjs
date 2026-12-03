import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const id=n=>`17600000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const [owner,stranger]=[1,2].map(id);
const setup=fs.readFileSync('database/setup.sql','utf8');
const migration=fs.readFileSync('migrations/176_transaction_notes.sql','utf8');
const skip=!process.env.PGLITE_MODULE;
async function database(sql=setup){
 const {PGlite}=await import(process.env.PGLITE_MODULE);const db=new PGlite();
 await db.exec(`CREATE ROLE anon;CREATE ROLE authenticated;CREATE SCHEMA auth;CREATE TABLE auth.users(id uuid PRIMARY KEY);CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;GRANT USAGE ON SCHEMA auth TO authenticated;INSERT INTO auth.users VALUES('${owner}'),('${stranger}');`);
 await db.exec(sql);
 return db;
}

test('migration 176 is in setup.sql, moves the schema version and is safe to re-run',{skip},async()=>{
 assert.ok(setup.includes(migration.trimEnd()));
 assert.match(fs.readFileSync('lib/database-capabilities.ts','utf8'),/requiredSchemaVersion = 177/);
 const db=await database(setup.slice(0,setup.indexOf(migration.trimEnd())));
 try{
  await db.exec(migration);await db.exec(migration);
  assert.equal((await db.query('SELECT finance_capabilities() AS c')).rows[0].c.schema_version,176);
  const run=(await db.query("SELECT has_function_privilege('authenticated','public.set_transaction_note(uuid,text)','EXECUTE') AS run, has_function_privilege('anon','public.set_transaction_note(uuid,text)','EXECUTE') AS anon")).rows[0];
  assert.deepEqual([run.run,run.anon],[true,false]);
 }finally{await db.close();}
});

test('a transaction takes a comment, a linked one too, and nothing else about it changes',{skip},async()=>{
 const db=await database();
 try{
  const as=user=>db.exec(`RESET ROLE;SET request.jwt.claim.sub='${user}';SET request.headers='{}';SET ROLE authenticated;`);
  await as(owner);
  const rows=async(sql,params=[])=>(await db.query(sql,params)).rows;
  const today=(await rows("SELECT (now() AT TIME ZONE 'Asia/Tashkent')::date::text AS day"))[0].day;
  const note=(n,text)=>rows('SELECT set_transaction_note($1,$2) AS n',[typeof n==='number'?id(n):n,text]).then(r=>r[0].n);
  const read=n=>rows('SELECT notes,amount::float8 AS amount,kind FROM finance_records WHERE id=$1',[typeof n==='number'?id(n):n]).then(r=>r[0]);
  await db.query("INSERT INTO finance_records(id,user_id,name,kind,currency,amount,date) VALUES($1,$2,'Wallet','Cash','USD',5000,$3),($4,$2,'Savings','Cash','USD',900,$3),($5,$2,'Home','Mortgage','USD',100000,$3)",[id(10),owner,today,id(11),id(12)]);
  await db.query("INSERT INTO finance_records(id,user_id,name,kind,currency,amount,date,frequency,account_id) VALUES($1,$2,'Groceries','Living expense','USD',42.5,$3,'Once',$4)",[id(20),owner,today,id(10)]);
  const wallet=async()=>(await read(10)).amount;
  const before=await wallet();

  // A plain expense: written, kept when it is already that text, and cleared.
  assert.equal(await note(20,'Weekly shop at the market'),1);
  assert.deepEqual(await read(20),{notes:'Weekly shop at the market',amount:42.5,kind:'Living expense'});
  assert.equal(await note(20,'Weekly shop at the market'),0);
  assert.equal(await note(20,''),1);
  assert.equal((await read(20)).notes,'');
  assert.equal(await wallet(),before);

  // A transfer fee, written by the transfer, takes a comment; its amount stays guarded.
  await db.query("SELECT planning_action('transfer',$1)",[{id:id(21),account_id:id(10),target_id:id(11),amount:100,received:100,fee:5,date:today,notes:''}]);
  const fee=(await rows('SELECT id FROM finance_records WHERE operation_id=$1',[id(21)]))[0].id;
  assert.equal(await note(fee,'Bank fee'),1);
  assert.equal((await read(fee)).notes,'Bank fee');
  await assert.rejects(db.query("UPDATE finance_records SET amount=1,notes='x' WHERE id=$1",[fee]),/Account operation fees cannot be edited or deleted/);

  // A mortgage payment keeps its comment on the payment, changed through its own Edit.
  await db.query("SELECT planning_action('mortgage',$1)",[{id:id(22),account_id:id(10),target_id:id(12),amount:400,received:0,fee:100,date:today,notes:'November'}]);
  await assert.rejects(note(22,'Changed'),/Choose one of your transactions/);
  // Only transactions: an account is not one.
  await assert.rejects(note(10,'Main'),/Choose one of your transactions/);
  // Too long, or missing.
  await assert.rejects(note(20,'x'.repeat(2001)),/Notes are too long/);
  assert.equal(await note(20,'x'.repeat(2000)),1);
  await assert.rejects(note(20,null),/Check the record fields/);

  // Someone else's workspace never sees or changes it.
  await as(stranger);
  await assert.rejects(note(20,'Mine now'),/Choose one of your transactions/);
  await as(owner);
  assert.equal((await read(20)).notes,'x'.repeat(2000));
 }finally{await db.close();}
});
