import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
const id=n=>`18500000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const owner=id(1),other=id(2),member=id(3),viewer=id(4),rate=12263.69;
// The accounts' opening balances are dated today, and a transfer cannot come before them.
const today=new Date(Date.now()+5*36e5).toISOString().slice(0,10);
const setup=fs.readFileSync('database/setup.sql','utf8');
const migration=fs.readFileSync('migrations/185_transfer_received_amount.sql','utf8');
async function database(){
 const db=new PGlite();
 await db.exec(`CREATE ROLE anon;CREATE ROLE authenticated;CREATE ROLE service_role;CREATE SCHEMA auth;CREATE TABLE auth.users(id uuid PRIMARY KEY);CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;GRANT USAGE ON SCHEMA auth TO authenticated;INSERT INTO auth.users VALUES('${owner}'),('${other}'),('${member}'),('${viewer}');`);
 await db.exec(setup);await db.exec(migration);
 const as=(user,workspace)=>db.exec(`SET ROLE authenticated;SET request.jwt.claim.sub='${user}';SET request.headers='${JSON.stringify(workspace?{'x-workspace-owner':workspace}:{})}';`);
 await as(owner);
 const account=(n,kind,currency,amount)=>db.query('INSERT INTO finance_records(id,user_id,name,kind,currency,amount,date) VALUES($1,$2,$3,$4,$5,$6,$7)',[id(n),owner,'Account '+n,kind,currency,amount,today]);
 await account(10,'Cash','USD',3750);await account(11,'Deposit','UZS',0);
 const amount=async n=>(await db.query('SELECT amount::text AS a FROM finance_records WHERE id=$1',[id(n)])).rows[0].a;
 const move=(n,data,fx=rate)=>db.query('SELECT record_transfer_with_fx($1,$2,$3,$4,$5)',[{id:id(n),kind:'transfer',source_id:id(10),target_id:id(11),sent:1,received:1,source_value:1,target_value:1,fee:0,date:today,notes:'',...data},fx,today,'USD','UZS']);
 const saved=async n=>(await db.query('SELECT sent::text,received::text,source_value::text,fee::text,exchange_rate::text FROM asset_movements WHERE id=$1',[id(n)])).rows[0];
 return {db,as,amount,move,saved};
}
test('migration 185 is in setup.sql, moves the schema version and is safe to re-run',async()=>{
 assert.ok(setup.includes(migration));
 assert.match(fs.readFileSync('lib/database-capabilities.ts','utf8'),/requiredSchemaVersion = 186/);
 const {db}=await database();
 try{assert.equal((await db.query('SELECT finance_capabilities() AS c')).rows[0].c.schema_version,185);}finally{await db.close();}
});
test('the amount that arrives is kept exactly as typed and the rate and fee decide what leaves',async()=>{
 const {db,as,amount,move,saved}=await database();
 try{
  await move(20,{entered:'received',received:5000000,fee:2});
  assert.equal(await amount(11),'5000000');
  const row=await saved(20);
  assert.equal(row.received,'5000000');assert.equal(Number(row.exchange_rate),rate);
  assert.ok(Math.abs(Number(row.sent)-(5000000/rate+2))<1e-9);assert.equal(row.source_value,row.sent);
  assert.ok(Math.abs(Number(await amount(10))-(3750-5000000/rate-2))<1e-9);
  // A retry changes nothing; the same id with another amount is refused.
  const before=await amount(10);
  await move(20,{entered:'received',received:5000000,fee:2});
  assert.equal(await amount(10),before);assert.equal(await amount(11),'5000000');
  await assert.rejects(move(20,{entered:'received',received:5000001,fee:2}),/different details/);
  // Too much, nothing and another person's accounts are refused, and nothing moves.
  await assert.rejects(move(21,{entered:'received',received:50000000}),/Insufficient balance/);
  await assert.rejects(move(22,{entered:'received',received:0}),/Check the movement fields|different destination/);
  await as(other);await assert.rejects(move(23,{entered:'received',received:1000}),/your own source/);
  await as(owner);assert.equal(await amount(10),before);assert.equal(await amount(11),'5000000');
 }finally{await db.close();}
});
test('emptying the account by the amount that arrives leaves exactly zero, also on a retry',async()=>{
 const {db,amount,move}=await database();
 try{
  const awkward=11838.923456789,all=3750*awkward;
  await move(30,{entered:'received',received:all},awkward);
  assert.equal(Number(await amount(10)),0);assert.equal(Number(await amount(11)),all);
  await move(30,{entered:'received',received:all},awkward);
  assert.equal(Number(await amount(10)),0);assert.equal(Number(await amount(11)),all);
 }finally{await db.close();}
});
test('a transfer typed as the amount sent still ignores a submitted received amount',async()=>{
 const {db,amount,move}=await database();
 try{
  await move(40,{sent:100,fee:1,received:1e9});
  assert.equal(Number(await amount(10)),3650);assert.equal(Number(await amount(11)),99*rate);
 }finally{await db.close();}
});
test('a household member can transfer in the shared workspace, typed on either side; a viewer cannot',async()=>{
 const {db,as,amount,move}=await database();
 try{
  await db.exec(`RESET ROLE;INSERT INTO household_members(owner_id,member_id,role) VALUES('${owner}','${member}','member'),('${owner}','${viewer}','viewer');`);
  await as(member,owner);
  await move(50,{sent:100});
  await move(51,{entered:'received',received:1000000});
  await as(viewer,owner);
  await assert.rejects(move(52,{entered:'received',received:1000}),/view-only/);
  await as(owner);
  assert.equal(Number(await amount(11)),100*rate+1000000);
  assert.ok(Math.abs(Number(await amount(10))-(3650-1000000/rate))<1e-9);
 }finally{await db.close();}
});
