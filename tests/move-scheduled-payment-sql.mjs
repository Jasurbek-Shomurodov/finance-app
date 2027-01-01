import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
// Migration 186: a salary that came early can be moved from this month's due date to the one it was paid for.
const id=n=>`86000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const setup=fs.readFileSync('database/setup.sql','utf8');
const migration=fs.readFileSync('migrations/186_move_scheduled_payment.sql','utf8');
const [epam,plan,rent,gym]=[30,12,13,14].map(id);
async function workspace(){
 const db=new PGlite();
 await db.exec(`CREATE ROLE anon;CREATE ROLE authenticated;CREATE ROLE service_role;CREATE SCHEMA auth;CREATE TABLE auth.users(id uuid PRIMARY KEY);CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;GRANT USAGE ON SCHEMA auth TO authenticated;INSERT INTO auth.users VALUES('${id(1)}'),('${id(2)}');`);
 await db.exec(setup);
 const as=n=>db.exec(`SET request.jwt.claim.sub='${id(n)}'`);
 await as(1);
 const insert=(n,fields,owner=1)=>{const keys=Object.keys(fields);return db.query(`INSERT INTO finance_records(id,user_id,${keys.join(',')}) VALUES($1,$2,${keys.map((_,i)=>'$'+(i+3)).join(',')})`,[id(n),id(owner),...Object.values(fields)]);};
 await insert(10,{name:'Wallet',kind:'Cash',currency:'USD',amount:1000,date:'2026-01-01'});
 await insert(12,{name:'Day job',kind:'Salary',currency:'USD',amount:3450,date:'2026-01-05',frequency:'Monthly'});
 await insert(13,{name:'Consulting',kind:'Other income',currency:'USD',amount:500,date:'2026-01-05',frequency:'Monthly'});
 await insert(14,{name:'Gym',kind:'Other expense',currency:'USD',amount:40,date:'2026-01-05',frequency:'Monthly'});
 await db.query('SELECT save_income_source($1)',[{id:epam,name:'EPAM',kind:'Salary',currency:'USD',mode:'fixed',amount:3000,frequency:'Monthly',recurrence_days:null,start_date:'2026-01-05',end_date:'2027-06-30',archived:false,linked_record_id:null}]);
 const row=async n=>(await db.query('SELECT revision,amount::text,date::text,occurrence_record_id AS schedule,occurrence_due_on::text AS due,earning_due_on::text AS earning,income_due_on::text AS income FROM finance_records WHERE id=$1',[id(n)])).rows[0];
 const settled=async schedule=>(await db.query('SELECT due_on::text AS due,status,transaction_id AS payment FROM payment_occurrences WHERE record_id=$1 ORDER BY due_on',[schedule])).rows.map(item=>[item.due,item.status,item.payment]);
 const wallet=async()=>Number((await db.query('SELECT amount FROM finance_records WHERE id=$1',[id(10)])).rows[0].amount);
 // An edit as the record form sends it: the whole save function with the revision it opened.
 const edit=async(n,fields)=>{
  const [{record,revision}]=(await db.query('SELECT to_jsonb(r) AS record,revision FROM finance_records r WHERE id=$1',[id(n)])).rows;
  const sent=Object.fromEntries(['id','name','kind','currency','amount','date','frequency','account_id','payment_type','earning_source_id','earning_due_on','income_source_id','income_due_on','occurrence_record_id','occurrence_due_on'].map(key=>[key,record[key]]));
  return db.query('SELECT save_finance_record($1,$2)',[{...sent,...fields},revision]);
 };
 return {db,as,insert,row,settled,wallet,edit};
}
const receipt={name:'EPAM',kind:'Salary',currency:'USD',amount:3000,date:'2026-12-30',frequency:'Once',earning_source_id:epam,earning_due_on:'2026-12-05',payment_type:'regular',account_id:id(10)};

test('migration 186 is in setup.sql, moves the schema version and changes nothing when applied again',async()=>{
 assert.ok(setup.includes(migration));
 assert.match(fs.readFileSync('lib/database-capabilities.ts','utf8'),/requiredSchemaVersion = 189/);
 const {db}=await workspace();
 try{
  const functions=()=>db.query(`SELECT md5(string_agg(pg_get_functiondef(p.oid),'' ORDER BY p.oid::regprocedure::text)) AS sum FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.prokind='f'`).then(r=>r.rows[0].sum);
  const before=await functions();
  await db.exec(migration);
  await db.exec(fs.readFileSync('migrations/187_schedule_amount_from_month.sql','utf8'));
  await db.exec(fs.readFileSync('migrations/189_schema_fingerprint_and_trade_with_holding.sql','utf8'));
  assert.equal(await functions(),before);
  assert.equal((await db.query('SELECT finance_capabilities() AS c')).rows[0].c.schema_version,189);
 }finally{await db.close();}
});

test('a salary paid early moves to next month: December opens, January is paid, the money stays as it was',async()=>{
 const {db,insert,row,settled,wallet,edit}=await workspace();
 try{
  await insert(20,receipt);
  assert.deepEqual(await settled(epam),[['2026-12-05','paid',id(20)]]);
  const cash=await wallet();
  await edit(20,{earning_due_on:'2027-01-05',occurrence_due_on:'2027-01-05'});
  const moved=await row(20);
  assert.deepEqual([moved.schedule,moved.due,moved.earning,moved.amount,moved.date],[epam,'2027-01-05','2027-01-05','3000','2026-12-30']);
  assert.deepEqual(await settled(epam),[['2027-01-05','paid',id(20)]]);
  assert.equal(await wallet(),cash,'no money moves');
  // December's own salary then settles December, and a later edit changes neither.
  await insert(21,{...receipt,date:'2026-12-31'});
  await edit(20,{amount:3100});
  assert.deepEqual(await settled(epam),[['2026-12-05','paid',id(21)],['2027-01-05','paid',id(20)]]);
  // The source's own column alone names the date too (an app opened before this change).
  await edit(20,{earning_due_on:'2027-02-05'});
  assert.deepEqual([(await row(20)).due,(await settled(epam)).at(-1)[0]],['2027-02-05','2027-02-05']);
 }finally{await db.close();}
});

test('a date paid in parts stays paid when one part moves, and a move onto a paid date adds to it',async()=>{
 const {db,insert,settled,edit}=await workspace();
 try{
  await insert(20,{...receipt,date:'2026-12-01'});await insert(21,{...receipt,date:'2026-12-30'});await insert(22,{...receipt,date:'2026-12-31'});
  assert.deepEqual(await settled(epam),[['2026-12-05','paid',id(20)]]);
  // The settling payment moves away: the earliest other part settles December.
  await edit(20,{earning_due_on:'2026-11-05',occurrence_due_on:'2026-11-05'});
  assert.deepEqual(await settled(epam),[['2026-11-05','paid',id(20)],['2026-12-05','paid',id(21)]]);
  // A later part moves away: December stays as it is, January is paid.
  await edit(22,{earning_due_on:'2027-01-05',occurrence_due_on:'2027-01-05'});
  assert.deepEqual(await settled(epam),[['2026-11-05','paid',id(20)],['2026-12-05','paid',id(21)],['2027-01-05','paid',id(22)]]);
  // Onto January, already paid: a further part of it, and December opens.
  await edit(21,{earning_due_on:'2027-01-05',occurrence_due_on:'2027-01-05'});
  assert.deepEqual(await settled(epam),[['2026-11-05','paid',id(20)],['2027-01-05','paid',id(22)]]);
 }finally{await db.close();}
});

test('a salary plan, a recorded scheduled income and a bill move the same way',async()=>{
 const {db,insert,row,settled,edit}=await workspace();
 try{
  await insert(20,{name:'Day job',kind:'Salary',currency:'USD',amount:3450,date:'2026-12-30',frequency:'Once',income_source_id:plan,income_due_on:'2026-12-05'});
  await edit(20,{income_due_on:'2027-01-05',occurrence_due_on:'2027-01-05'});
  assert.deepEqual([(await row(20)).due,(await row(20)).income,await settled(plan)],['2027-01-05','2027-01-05',[['2027-01-05','paid',id(20)]]]);
  for(const [n,schedule,kind] of [[21,rent,'Other income'],[22,gym,'Other expense']]){
   await insert(n,{name:'Paid',kind,currency:'USD',amount:40,date:'2026-12-30',frequency:'Once',occurrence_record_id:schedule});
   assert.equal((await row(n)).due,'2026-12-05');
   await edit(n,{occurrence_due_on:'2027-01-05'});
   assert.deepEqual([(await row(n)).due,(await row(n)).earning,(await row(n)).income,await settled(schedule)],['2027-01-05',null,null,[['2027-01-05','paid',id(n)]]]);
  }
 }finally{await db.close();}
});

test('a moved salary keeps its date through delete and restore, and follows the schedule to another day',async()=>{
 const {db,insert,row,settled,edit}=await workspace();
 try{
  await insert(20,receipt);
  await edit(20,{earning_due_on:'2027-01-05',occurrence_due_on:'2027-01-05'});
  await db.query("SELECT move_item_to_deleted($1,'finance_records')",[id(20)]);
  assert.deepEqual(await settled(epam),[]);
  await db.query('SELECT restore_deleted_item((SELECT id FROM deleted_items WHERE user_id=$1))',[id(1)]);
  assert.deepEqual([(await row(20)).due,(await row(20)).earning,await settled(epam)],['2027-01-05','2027-01-05',[['2027-01-05','paid',id(20)]]]);
  await db.query('SELECT save_income_source($1)',[{id:epam,name:'EPAM',kind:'Salary',currency:'USD',mode:'fixed',amount:3000,frequency:'Monthly',recurrence_days:null,start_date:'2026-01-07',end_date:'2027-06-30',archived:false,linked_record_id:null}]);
  assert.deepEqual([(await row(20)).due,(await row(20)).earning,(await settled(epam))[0][0]],['2027-01-07','2027-01-07','2027-01-07']);
 }finally{await db.close();}
});

test('a move is refused off the schedule, onto a skipped date, to another schedule, and by another owner',async()=>{
 const {db,as,insert,row,settled,edit}=await workspace();
 try{
  await insert(20,receipt);
  await db.query("INSERT INTO payment_occurrences(id,user_id,record_id,due_on,status) VALUES($1,$2,$3,'2027-02-05','dismissed')",[id(50),id(1),epam]);
  const before=[await row(20),await settled(epam)];
  const refused=async(fields,message)=>{await assert.rejects(edit(20,fields),message);assert.deepEqual([await row(20),await settled(epam)],before);};
  await refused({earning_due_on:'2027-01-06',occurrence_due_on:'2027-01-06'},/Choose a scheduled payment date/);
  await refused({occurrence_due_on:'2027-01-06'},/Choose a scheduled payment date/);
  await refused({earning_due_on:'2027-07-05',occurrence_due_on:'2027-07-05'},/Choose a scheduled payment date/);
  await refused({earning_due_on:'2027-02-05',occurrence_due_on:'2027-02-05'},/Choose a scheduled payment date/);
  await refused({earning_due_on:'2027-01-05',occurrence_due_on:'2027-03-05'},/keeps its schedule/);
  await assert.rejects(db.query('UPDATE finance_records SET occurrence_due_on=NULL WHERE id=$1',[id(20)]),/keeps its schedule/);
  await refused({occurrence_record_id:rent,occurrence_due_on:'2027-01-05'},/keeps its schedule/);
  await refused({payment_type:'bonus',earning_due_on:null},/keeps its schedule/);
  const {revision}=await row(20);
  await as(2);
  await assert.rejects(db.query('SELECT save_finance_record($1,$2)',[{...receipt,id:id(20),earning_due_on:'2027-01-05',occurrence_due_on:'2027-01-05'},revision]),/not found/i);
  await as(1);
  assert.deepEqual([await row(20),await settled(epam)],before);
 }finally{await db.close();}
});
