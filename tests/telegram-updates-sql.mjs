import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
// Migration 188: three earlier changes stated again, the last Telegram update handled per chat, and the account a
// stopped sign-up left behind. Skipped without PGlite, like the other SQL tests.
const pglite=process.env.PGLITE_MODULE;
const setup=fs.readFileSync('database/setup.sql','utf8');
const migration=fs.readFileSync('migrations/188_reassert_schema_and_telegram_updates.sql','utf8');
const id=n=>`88000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
async function database(){
 const {PGlite}=await import(pglite);
 const db=new PGlite();
 // auth.users as Supabase Auth keeps it for these purposes: the number without its plus, and what sign-up stored about the person.
 await db.exec(`CREATE ROLE anon;CREATE ROLE authenticated;CREATE ROLE service_role;CREATE SCHEMA auth;CREATE TABLE auth.users(id uuid PRIMARY KEY,phone text UNIQUE,email text,raw_user_meta_data jsonb,raw_app_meta_data jsonb,phone_confirmed_at timestamptz,email_confirmed_at timestamptz,last_sign_in_at timestamptz);CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;GRANT USAGE ON SCHEMA auth TO authenticated;`);
 await db.exec(setup);
 return db;
}
const one=async(db,sql,params)=>(await db.query(sql,params)).rows[0];
const functions=db=>one(db,`SELECT md5(string_agg(pg_get_functiondef(p.oid),'' ORDER BY p.oid::regprocedure::text)) AS sum FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.prokind='f'`).then(row=>row.sum);
const shape=db=>db.query(`SELECT conname AS name,pg_get_constraintdef(oid) AS definition FROM pg_constraint WHERE conname IN ('holding_accounts_kind_check','user_preferences_language_check')
 UNION ALL SELECT tgname,pg_get_triggerdef(oid) FROM pg_trigger WHERE tgname='guard_category_bill_move' ORDER BY 1`).then(result=>result.rows);

test('migration 188 is in setup.sql, moves the schema version and changes nothing when applied twice',{skip:!pglite},async()=>{
 assert.ok(setup.includes(migration));
 assert.match(fs.readFileSync('lib/database-capabilities.ts','utf8'),/requiredSchemaVersion = 189/);
 const db=await database();
 try{
  const before=[await functions(db),await shape(db)];
  assert.equal(before[1].length,3);
  await db.exec(migration);await db.exec(migration);
  assert.equal((await one(db,'SELECT finance_capabilities() AS c')).c.schema_version,188);
  // A later migration (189) has moved the version on, so it is applied again after this one.
  await db.exec(fs.readFileSync('migrations/189_schema_fingerprint_and_trade_with_holding.sql','utf8'));
  assert.deepEqual([await functions(db),await shape(db)],before,'a database that already has all three is left as it was');
 }finally{await db.close();}
});

test('a database missing the three earlier changes gets them back, exactly as a fresh one has them',{skip:!pglite},async()=>{
 const db=await database();
 try{
  const fresh=[await functions(db),await shape(db)];
  // As the live database was found: cash accounts refused, sixteen languages, no check on a second bill in a category.
  await db.exec(`ALTER TABLE public.holding_accounts DROP CONSTRAINT holding_accounts_kind_check;
   ALTER TABLE public.holding_accounts ADD CONSTRAINT holding_accounts_kind_check CHECK(kind IN ('Stock','Crypto'));
   ALTER TABLE public.user_preferences DROP CONSTRAINT user_preferences_language_check;
   ALTER TABLE public.user_preferences ADD CONSTRAINT user_preferences_language_check CHECK (language IN ('en','es','es-MX','pt','fr','ru','ar','ur','hi','bn','zh','ja','ko','th','vi','uz'));
   DROP TRIGGER guard_category_bill_move ON public.finance_records;DROP FUNCTION public.guard_category_bill_move();`);
  await db.exec(`INSERT INTO auth.users(id) VALUES('${id(1)}')`);
  await assert.rejects(db.query(`INSERT INTO public.holding_accounts(user_id,name,kind,currency) VALUES('${id(1)}','Wallet','Cash','USD')`),/holding_accounts_kind_check/);
  await assert.rejects(db.query(`INSERT INTO public.user_preferences(user_id,language) VALUES('${id(1)}','de')`),/user_preferences_language_check/);
  await db.exec(migration);
  await db.exec(fs.readFileSync('migrations/189_schema_fingerprint_and_trade_with_holding.sql','utf8'));
  assert.deepEqual([await functions(db),await shape(db)],fresh);
  await db.query(`INSERT INTO public.holding_accounts(user_id,name,kind,currency) VALUES('${id(1)}','Wallet','Cash','USD')`);
  await db.query(`INSERT INTO public.user_preferences(user_id,language) VALUES('${id(1)}','de')`);
  await assert.rejects(db.query(`UPDATE public.user_preferences SET language='xx' WHERE user_id='${id(1)}'`),/user_preferences_language_check/);
  assert.equal((await one(db,`SELECT has_function_privilege('authenticated','public.guard_category_bill_move()','EXECUTE') AS open`)).open,false);
 }finally{await db.close();}
});

test('an update is taken once per chat; an older one is refused, and a chat left for days starts again',{skip:!pglite},async()=>{
 const db=await database();
 try{
  const claim=(chat,update)=>one(db,'SELECT public.claim_telegram_update($1,$2) AS taken',[chat,update]).then(row=>row.taken);
  const handled=(chat,update)=>db.query('UPDATE public.telegram_updates SET handled=true WHERE chat_id=$1 AND update_id=$2',[chat,update]);
  assert.equal(await claim(500,10),'new','a chat with no row yet');
  await handled(500,10);
  assert.equal(await claim(500,10),'done','delivered again');
  assert.equal(await claim(500,9),'done','an older one arriving late');
  assert.equal(await claim(500,11),'new');
  assert.equal((await one(db,'SELECT handled FROM public.telegram_updates WHERE chat_id=500')).handled,false,'a new update starts unhandled');
  assert.equal(await claim(501,10),'new','each chat keeps its own');
  assert.equal(await claim(-1001234567890,3),'new','a chat id is not an account: any chat has a row');
  // Telegram starts from a random number after a week without updates; a recent row still refuses a lower one.
  await handled(500,11);
  await db.query(`UPDATE public.telegram_updates SET updated_at=now()-interval '2 days' WHERE chat_id=500`);
  assert.equal(await claim(500,4),'done');
  await db.query(`UPDATE public.telegram_updates SET updated_at=now()-interval '4 days' WHERE chat_id=500`);
  assert.equal(await claim(500,4),'new');
  assert.deepEqual(await one(db,'SELECT update_id::int AS last,handled FROM public.telegram_updates WHERE chat_id=500'),{last:4,handled:false});
 }finally{await db.close();}
});

test('an update taken and never marked handled is held for a minute, then given out again',{skip:!pglite},async()=>{
 const db=await database();
 try{
  const claim=(chat,update)=>one(db,'SELECT public.claim_telegram_update($1,$2) AS taken',[chat,update]).then(row=>row.taken);
  const lease=()=>one(db,`SELECT round(extract(epoch FROM lease_until-now()))::int AS seconds FROM public.telegram_updates WHERE chat_id=500`).then(row=>row.seconds);
  assert.equal(await claim(500,10),'new');
  assert.ok(await lease()>30&&await lease()<=60,'held longer than the webhook may run (30 s)');
  // The webhook was killed, or failed and could not give the update back: inside the minute a redelivery waits.
  assert.equal(await claim(500,10),'busy');assert.equal(await claim(500,10),'busy');
  assert.equal(await claim(500,9),'done','an older one is still refused');
  await db.query(`UPDATE public.telegram_updates SET lease_until=now()-interval '1 second' WHERE chat_id=500`);
  assert.equal(await claim(500,10),'new','after the minute it is handled after all');
  assert.equal(await claim(500,10),'busy','and held again by whoever took it');
  // The webhook gives an update back at once when handling failed: the redelivery need not wait.
  await db.query(`UPDATE public.telegram_updates SET lease_until='epoch' WHERE chat_id=500 AND update_id=10 AND handled IS false`);
  assert.equal(await claim(500,10),'new');
  // Once marked, no passing of time gives it out again (short of the three days a silent chat is kept).
  await db.query(`UPDATE public.telegram_updates SET handled=true,lease_until=now()-interval '1 hour' WHERE chat_id=500`);
  assert.equal(await claim(500,10),'done');
  // A newer update takes the chat even while an older one is unfinished.
  assert.equal(await claim(501,20),'new');assert.equal(await claim(501,21),'new');assert.equal(await claim(501,20),'done');
  // The daily run forgets rows by age, on an index.
  await db.query(`UPDATE public.telegram_updates SET updated_at=now()-interval '4 days' WHERE chat_id=500`);
  await db.query(`DELETE FROM public.telegram_updates WHERE updated_at<now()-interval '3 days'`);
  assert.deepEqual((await db.query('SELECT chat_id::int AS chat FROM public.telegram_updates')).rows,[{chat:501}]);
  assert.equal((await one(db,`SELECT count(*)::int AS n FROM pg_indexes WHERE indexname='telegram_updates_updated_at'`)).n,1);
 }finally{await db.close();}
});

test('the update table and both helpers are for the server only',{skip:!pglite},async()=>{
 const db=await database();
 try{
  const access=await one(db,`SELECT relrowsecurity AS rls,
   has_table_privilege('anon','public.telegram_updates','SELECT') OR has_table_privilege('authenticated','public.telegram_updates','SELECT,INSERT,UPDATE,DELETE') AS open_table,
   has_table_privilege('service_role','public.telegram_updates','SELECT,INSERT,UPDATE,DELETE') AS server_table,
   has_function_privilege('anon','public.claim_telegram_update(bigint,bigint)','EXECUTE') OR has_function_privilege('authenticated','public.claim_telegram_update(bigint,bigint)','EXECUTE') AS open_claim,
   has_function_privilege('anon','public.telegram_unlinked_account(text)','EXECUTE') OR has_function_privilege('authenticated','public.telegram_unlinked_account(text)','EXECUTE') AS open_lookup,
   has_function_privilege('service_role','public.claim_telegram_update(bigint,bigint)','EXECUTE') AND has_function_privilege('service_role','public.telegram_unlinked_account(text)','EXECUTE') AS server_functions
   FROM pg_class WHERE oid='public.telegram_updates'::regclass`);
  assert.deepEqual(access,{rls:true,open_table:false,server_table:true,open_claim:false,open_lookup:false,server_functions:true});
  // A signed-in person can neither read which chats exist nor take an update.
  await db.exec(`INSERT INTO auth.users(id) VALUES('${id(1)}');SELECT public.claim_telegram_update(500,1);SET request.jwt.claim.sub='${id(1)}';SET ROLE authenticated`);
  await assert.rejects(db.query('SELECT * FROM public.telegram_updates'),/permission denied/);
  await assert.rejects(db.query('SELECT public.claim_telegram_update(500,2)'),/permission denied/);
  await assert.rejects(db.query(`SELECT * FROM public.telegram_unlinked_account('+998901234567')`),/permission denied/);
  await db.exec('RESET ROLE');
 }finally{await db.close();}
});

test('only a sign-up the server itself left unfinished is found by its number',{skip:!pglite},async()=>{
 const db=await database();
 try{
  // As the admin call creates a Telegram account: number confirmed, no email, never signed in, and the Telegram user
  // in app_metadata beside what Supabase Auth writes there itself.
  const user=(n,phone,over={})=>{
   const row={email:null,raw_user_meta_data:{telegram_user_id:777,first_name:'Aziz'},raw_app_meta_data:{provider:'phone',providers:['phone'],telegram_user_id:777},phone_confirmed_at:'2026-10-01T09:00:00Z',email_confirmed_at:null,last_sign_in_at:null,...over};
   return db.query('INSERT INTO auth.users(id,phone,email,raw_user_meta_data,raw_app_meta_data,phone_confirmed_at,email_confirmed_at,last_sign_in_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',[id(n),phone,row.email,row.raw_user_meta_data,row.raw_app_meta_data,row.phone_confirmed_at,row.email_confirmed_at,row.last_sign_in_at]);
  };
  const found=phone=>db.query('SELECT user_id,telegram_user_id FROM public.telegram_unlinked_account($1)',[phone]).then(result=>result.rows);
  await user(1,'998901234567');
  assert.deepEqual(await found('+998901234567'),[{user_id:id(1),telegram_user_id:'777'}]);
  assert.deepEqual(await found('998901234567'),[{user_id:id(1),telegram_user_id:'777'}],'with or without the plus');
  assert.deepEqual(await found('+998900000000'),[]);
  for(const empty of ['','+'])assert.deepEqual(await found(empty),[],'no number never matches an account without one');
  // What a person can arrange for themselves through Supabase Auth proves nothing, so none of these is ever handed back:
  const prepared={
   'the Telegram user only in user_metadata, which its owner can edit':{raw_app_meta_data:{provider:'phone',providers:['phone']}},
   'an account somebody has signed in to':{last_sign_in_at:'2026-10-02T09:00:00Z'},
   'an account with an email':{email:'someone@example.com'},
   'an account whose email was confirmed':{email_confirmed_at:'2026-10-02T09:00:00Z'},
   'a number nobody confirmed':{phone_confirmed_at:null},
   'an account with no app_metadata at all':{raw_app_meta_data:null},
  };
  let n=10;
  for(const [name,over] of Object.entries(prepared)){
   const phone='99890111'+String(++n).padStart(4,'0');
   await user(n,phone,over);
   assert.deepEqual(await found('+'+phone),[],name);
  }
  // Once a chat is linked the account is finished, and its number says nothing more.
  await user(2,'998907654321',{raw_app_meta_data:{provider:'phone',telegram_user_id:888}});
  await db.query(`INSERT INTO public.telegram_subscriptions(user_id,chat_id) VALUES('${id(1)}',777)`);
  assert.deepEqual(await found('+998901234567'),[]);
  assert.deepEqual(await found('+998907654321'),[{user_id:id(2),telegram_user_id:'888'}],'another person\'s unfinished sign-up is untouched by it');
 }finally{await db.close();}
});
