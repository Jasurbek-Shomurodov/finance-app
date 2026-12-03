import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
const id=n=>`77000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const setup=fs.readFileSync('database/setup.sql','utf8');
const migration=fs.readFileSync('migrations/177_loan_accounts.sql','utf8');
async function db(sql){const d=new PGlite();await d.exec(`CREATE ROLE anon;CREATE ROLE authenticated;CREATE ROLE service_role;CREATE SCHEMA auth;CREATE TABLE auth.users(id uuid PRIMARY KEY);CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;GRANT USAGE ON SCHEMA auth TO authenticated;INSERT INTO auth.users VALUES('${id(1)}'),('${id(2)}');`);await d.exec(sql);return d;}
const daysAgo=async(d,n)=>(await d.query(`SELECT ((now() AT TIME ZONE 'Asia/Tashkent')::date-${n})::text AS day`)).rows[0].day;
const amount=async(d,n)=>{const row=(await d.query('SELECT amount FROM finance_records WHERE id=$1',[id(n)])).rows[0];return row?Number(row.amount):null;};
const as=async(d,user)=>d.exec(`SET ROLE authenticated;SET request.jwt.claim.sub='${id(user)}';`);
/** A UZS wallet and a USD wallet for the first person, a UZS wallet for the second. */
async function workspace(d,{uzs=2000000,usd=500}={}){
 await d.query("INSERT INTO finance_records(id,user_id,name,kind,currency,amount,date,opened_on) VALUES($1,$2,'UZS wallet','Cash','UZS',$3,'2026-01-01','2026-01-01'),($4,$2,'USD wallet','Cash','USD',$5,'2026-01-01','2026-01-01'),($6,$7,'Other wallet','Cash','UZS',9000000,'2026-01-01','2026-01-01')",[id(10),id(1),uzs,id(11),usd,id(12),id(2)]);
 await as(d,1);
}
const loan=(extra={})=>({id:id(20),name:'Umurzoq Bro',kind:'Money lent',currency:'UZS',amount:1300000,quantity:1,cost:0,rate:0,date:null,lent_date:null,frequency:'Once',notes:'',...extra});
const save=(d,record,revision=null)=>d.query('SELECT save_finance_record($1::jsonb,$2) AS saved',[JSON.stringify(record),revision]);
const link=(d,record,account,rate=1,day=null,accountCurrency='UZS',recordCurrency='UZS')=>d.query('SELECT link_loan_account($1,$2,$3,$4::date,$5,$6) AS saved',[id(record),id(account),rate,day,accountCurrency,recordCurrency]);
const history=async(d,n)=>(await d.query('SELECT id,event_type,occurred_on::text AS day,amount,balance FROM investment_history WHERE record_id=$1 ORDER BY occurred_on,created_at,id',[id(n)])).rows.map(row=>[row.event_type,row.day,Number(row.amount),row.balance===null?null:Number(row.balance)]);

test('migration 177 is in setup.sql, moves the schema version and is safe to re-run',async()=>{
 assert.ok(setup.includes(migration),'setup.sql includes migration 177');
 assert.match(fs.readFileSync('lib/database-capabilities.ts','utf8'),/requiredSchemaVersion = 177/);
 const d=await db(setup.slice(0,setup.indexOf(migration)));
 try{await d.exec(migration);await d.exec(migration);assert.equal((await d.query('SELECT finance_capabilities() AS c')).rows[0].c.schema_version,177);}finally{await d.close();}
});

test('money lent saved without an account is linked later: the opening amount leaves the account on its day, the loan keeps its balance, once',async()=>{
 const d=await db(setup);
 try{
  await workspace(d);
  const lentOn=await daysAgo(d,10);
  await save(d,loan({lent_date:lentOn}));
  // Two days later he paid 300,000 back without an account.
  await d.query("SELECT record_investment_event($1,$2,'withdrawal',$3::date,300000,NULL,'')",[id(21),id(20),await daysAgo(d,8)]);
  assert.equal(await amount(d,20),1000000);
  const saved=(await link(d,20,10,1,lentOn)).rows[0].saved;
  assert.equal(Number(saved[0].amount),1000000,'the loan still has 1,000,000 to come back');
  assert.equal(await amount(d,10),700000,'1,300,000 left the wallet');
  assert.deepEqual((await history(d,20)).map(([type,day,value,balance])=>[type,day===lentOn,value,balance]),
   [['baseline',true,0,0],['contribution',true,1300000,1300000],['withdrawal',false,300000,1000000]]);
  const row=(await d.query('SELECT account_id,amount FROM investment_account_links WHERE id=$1',[id(20)])).rows[0];
  assert.deepEqual([row.account_id,Number(row.amount)],[id(10),-1300000]);
  // A retry moves no more cash; another account is refused.
  await link(d,20,10,1,lentOn);
  assert.equal(await amount(d,10),700000);
  await assert.rejects(link(d,20,11,12000,lentOn,'USD','UZS'),/already linked to an account/);
 }finally{await d.close();}
});

test('a debt taken is received into an account when it is saved, and an edit can link one too',async()=>{
 const d=await db(setup);
 try{
  await workspace(d);
  const opened=await daysAgo(d,5),debt={id:id(30),name:'Car debt',kind:'Debt',currency:'UZS',amount:5000000,quantity:1,cost:0,rate:0,date:'2030-01-01',opened_on:opened,frequency:'Once',notes:''};
  const saved=(await d.query('SELECT save_loan_with_account($1::jsonb,NULL,$2,1,$3::date,$4,$5) AS saved',[JSON.stringify(debt),id(10),opened,'UZS','UZS'])).rows[0].saved;
  assert.equal(Number(saved[0].amount),5000000);
  assert.equal(await amount(d,10),7000000,'the borrowed money landed in the wallet');
  // A retry after a lost response saves and moves nothing more.
  await d.query('SELECT save_loan_with_account($1::jsonb,NULL,$2,1,$3::date,$4,$5)',[JSON.stringify(debt),id(10),opened,'UZS','UZS']);
  assert.equal(await amount(d,10),7000000);
  // Money lent edited with an account: saved and linked together, at the USD wallet's dated rate.
  const lentOn=await daysAgo(d,3);
  const first=(await save(d,loan({id:id(40),amount:600000,lent_date:lentOn}))).rows[0].saved;
  await d.query('SELECT save_loan_with_account($1::jsonb,$2,$3,12000,$4::date,$5,$6)',[JSON.stringify(loan({id:id(40),amount:600000,lent_date:lentOn,name:'Umurzoq'})),first[0].revision,id(11),lentOn,'USD','UZS']);
  assert.equal(await amount(d,11),450,'600,000 UZS at 12,000 is 50 dollars');
  assert.equal((await d.query('SELECT name FROM finance_records WHERE id=$1',[id(40)])).rows[0].name,'Umurzoq');
 }finally{await d.close();}
});

test('a link beyond the balance, to another person\'s account or of a record opened at zero changes nothing',async()=>{
 const d=await db(setup);
 try{
  await workspace(d,{uzs:100000});
  const lentOn=await daysAgo(d,2);
  await save(d,loan({lent_date:lentOn}));
  await assert.rejects(link(d,20,10,1,lentOn),/Not enough money in the selected cash account/);
  assert.deepEqual([await amount(d,10),await amount(d,20)],[100000,1300000]);
  assert.equal((await history(d,20))[0][3],1300000,'the opening balance is untouched');
  // Another person's wallet is not one of yours, and you cannot link their loans either.
  await assert.rejects(link(d,20,12,1,lentOn),/Choose one of your cash accounts/);
  await as(d,2);
  await assert.rejects(link(d,20,12,1,lentOn),/Choose one of your cash accounts/);
  await as(d,1);
  // The rate must match the account's currency, and be dated no later than the opening.
  await assert.rejects(link(d,20,11,12000,lentOn,'EUR','UZS'),/Check the dated exchange rate/);
  await assert.rejects(link(d,20,11,12000,await daysAgo(d,0),'USD','UZS'),/Check the dated exchange rate/);
  await save(d,loan({id:id(50),amount:0,lent_date:lentOn}));
  await assert.rejects(link(d,50,10,1,lentOn),/no opening amount to link/);
  assert.equal(await amount(d,10),100000);
 }finally{await d.close();}
});

test('money lent with lend_from_account is already linked: the same account changes nothing, another is refused',async()=>{
 const d=await db(setup);
 try{
  await workspace(d);
  const lentOn=await daysAgo(d,1);
  await d.query('SELECT lend_from_account($1::jsonb,$2)',[JSON.stringify(loan({lent_date:lentOn})),id(10)]);
  assert.equal(await amount(d,10),700000);
  await link(d,20,10,1,lentOn);
  assert.equal(await amount(d,10),700000);
  await assert.rejects(link(d,20,11,12000,lentOn,'USD','UZS'),/already linked to an account/);
 }finally{await d.close();}
});
