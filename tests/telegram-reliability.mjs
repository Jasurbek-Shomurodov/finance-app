import test from 'node:test';
import assert from 'node:assert/strict';
import {loadTS} from './helpers/load-ts.mjs';
import {botDb,ownerId,subscription} from './helpers/bot-db.mjs';
import {tagOf} from './helpers/flow-tags.mjs';
import {recordsFor} from './helpers/telegram-cron.mjs';
// The bot when things go wrong around it: an update Telegram delivers twice, a button on a card that is no longer the
// current one, a sign-up that stopped halfway, and background messages that fail.
const reported=[];
const monitoring={reportError:async(...args)=>{reported.push(args);}};
const quiet={'../monitoring':monitoring,'./monitoring':monitoring,'@/lib/monitoring':monitoring};
const {handleTelegramUpdate}=loadTS('lib/telegram-bot.ts',quiet);
const {handleOnce,claimUpdate,releaseUpdate}=loadTS('lib/telegram-bot/updates.ts',quiet);
const {advance,prompt,retryKeyboard,mainMenu}=loadTS('lib/telegram-flow.ts');
const now=new Date('2026-10-01T09:00:00Z');
const id=n=>`77000000-0000-4000-8000-0000000000${String(n).padStart(2,'0')}`;
let made=0;
const clock={now,today:'2026-10-01',newId:()=>id(40+made++)};
const wallet={id:id(1),user_id:ownerId,name:'Wallet',kind:'Cash',amount:900,currency:'USD',quantity:0,cost:0,rate:0,date:'2026-01-01',frequency:'Once',notes:''};
const typed=(text,update_id,chat=500)=>({update_id,message:{chat:{id:chat},text,from:{id:chat}}});
const press=(data,update_id,chat=500)=>({update_id,callback_query:{id:'cb'+update_id,data,message:{chat:{id:chat}},from:{id:chat}}});
/** A linked chat in the middle of an expense, at the amount question. */
const midExpense=()=>botDb({telegram_subscriptions:[subscription()],user_preferences:[{user_id:ownerId,language:'en',currencies:['USD']}],finance_records:[wallet],transaction_rules:[],
 telegram_drafts:[{user_id:ownerId,step:'expense:amount',data:{id:id(30),category:'Living expense',custom_category_id:null,category_name:'Living expense',account_id:wallet.id},updated_at:now.toISOString()}]});
const env={appOrigin:null,loginSecret:null,admin:null};
/** The owner's records are read in pages with filters the small stand-in does not parse; they are answered here. */
const reading=db=>({...db,read:async path=>{
 if(!path.startsWith('/rest/v1/finance_records'))return db.read(path);
 const params=new URLSearchParams(path.split('?')[1]),after=params.get('id')?.slice(3);
 return recordsFor(db.tables.finance_records,path).sort((a,b)=>a.id.localeCompare(b.id)).filter(row=>!after||row.id>after).slice(0,Number(params.get('limit')??1000));
}});
const handle=(update,db)=>handleTelegramUpdate(update,reading(db),clock,env);

const seen={status:'seen'},busy={status:'busy'};
const last=(db,chat=500)=>db.tables.telegram_updates.find(row=>row.chat_id===chat);
/** The minute an update is held for has passed. */
const expire=(db,chat=500)=>{last(db,chat).lease_until=new Date(Date.now()-1000).toISOString();};

test('a typed answer delivered twice answers one question, and the next update is handled',async()=>{
 const db=midExpense(),draft=()=>db.tables.telegram_drafts[0];
 const first=await handleOnce(db,typed('50',10),handle);
 assert.equal(first.status,'handled');
 assert.equal(draft().step,'expense:name');assert.equal(draft().data.amount,50);
 assert.match(first.outcome.replies[0].text,/Type a name/);
 assert.equal(last(db).handled,true);
 // Telegram delivers update 10 again (the webhook died after the draft moved on): "50" must not become the name.
 assert.deepEqual(await handleOnce(db,typed('50',10),handle),seen);
 assert.equal(draft().step,'expense:name');assert.equal(draft().data.name,undefined);
 // However long ago it was handled, it stays handled.
 expire(db);assert.deepEqual(await handleOnce(db,typed('50',10),handle),seen);assert.equal(draft().data.name,undefined);
 // An older update arriving late is not applied either.
 assert.deepEqual(await handleOnce(db,typed('7',9),handle),seen);assert.equal(draft().data.amount,50);
 const next=await handleOnce(db,typed('Lunch',11),handle);
 assert.equal(draft().step,'expense:date');assert.equal(draft().data.name,'Lunch');assert.equal(next.outcome.replies.length,1);
 assert.deepEqual([last(db).update_id,last(db).handled,db.tables.telegram_updates.length],[11,true,1]);
});

test('each chat is counted on its own, with or without an account or a draft',async()=>{
 const db=midExpense(),handled=[];
 const note=async update=>{handled.push(update.update_id);return {replies:[]};};
 const status=update=>handleOnce(db,update,note).then(result=>result.status);
 // A chat nobody has linked, and one with no draft row, are remembered like any other.
 assert.equal(await status(typed('hi',10,900)),'handled');
 assert.equal(await status(typed('hi',10,900)),'seen');
 assert.equal(await status(typed('hi',10,901)),'handled','the same number in another chat is another update');
 assert.equal(await status(press('f:save',12,900)),'handled','a button counts by the chat of its message');
 assert.equal(await status(press('f:save',12,900)),'seen');
 assert.deepEqual(handled,[10,10,12]);
 // Without a number or a chat there is nothing to remember, so the update is handled as before.
 for(const update of [{message:{chat:{id:900},text:'hi'}},{update_id:13},{update_id:14,callback_query:{id:'cb'}}]){assert.equal(await status(update),'handled');assert.equal(await status(update),'handled');}
 assert.equal(last(db,900).update_id,12);
});

test('an update that failed before it was handled is given back, so Telegram\'s retry is handled at once',async()=>{
 const db=midExpense();
 db.fail('telegram_drafts');
 await assert.rejects(handleOnce(db,typed('50',10),handle),/Database request failed/);
 assert.deepEqual([last(db).update_id,last(db).handled],[10,false]);
 const healthy=midExpense();healthy.tables.telegram_updates.push(...db.tables.telegram_updates);
 assert.equal((await handleOnce(healthy,typed('50',10),handle)).status,'handled');
 assert.equal(healthy.tables.telegram_drafts[0].step,'expense:name');
 // The database not answering the claim itself is a failure before anything was handled: it throws, and nothing ran.
 const down=midExpense();let ran=0;down.fail('telegram_updates');
 await assert.rejects(handleOnce(down,typed('50',10),async()=>{ran++;return {replies:[]};}),/Database request failed/);
 assert.equal(ran,0);assert.deepEqual(down.tables.telegram_updates,[]);
 // Giving back never throws, and never touches a later update's claim or a handled one.
 const later=midExpense();await claimUpdate(later,typed('a',10));await claimUpdate(later,typed('b',11));const held=last(later).lease_until;
 assert.equal(await releaseUpdate(later,typed('a',10)),true);assert.deepEqual([last(later).update_id,last(later).lease_until],[11,held]);
 assert.equal(await releaseUpdate({write:async()=>{throw Error('offline');}},typed('a',10)),false);
});

test('when handling fails and the update cannot be given back either, it is retried once its minute has passed',async()=>{
 // The database goes away mid-update: the handler throws and the release fails too.
 const db=midExpense(),ran=[];
 const flaky={...db,write:(path,init)=>init?.method==='PATCH'&&path.startsWith('/rest/v1/telegram_updates')?Promise.reject(Error('offline')):db.write(path,init)};
 await assert.rejects(handleOnce(flaky,typed('50',10),async()=>{ran.push('failed');throw Error('Database request failed.');}),/Database request failed/);
 const note=async()=>{ran.push('handled');return {replies:[]};};
 // Inside the minute the redelivery is turned away, not swallowed: Telegram will come back.
 assert.deepEqual(await handleOnce(db,typed('50',10),note),busy);assert.deepEqual(ran,['failed']);
 expire(db);
 assert.equal((await handleOnce(db,typed('50',10),note)).status,'handled');assert.deepEqual(ran,['failed','handled']);
 assert.deepEqual(await handleOnce(db,typed('50',10),note),seen);
});

test('a webhook killed before it handled anything leaves the update to be handled after its minute',async()=>{
 const db=midExpense();
 // Taken, then the function is killed: no handling, no release, no mark.
 assert.equal(await claimUpdate(db,typed('50',10)),'new');
 assert.equal(db.tables.telegram_drafts[0].step,'expense:amount');
 assert.deepEqual(await handleOnce(db,typed('50',10),handle),busy);
 assert.equal(db.tables.telegram_drafts[0].step,'expense:amount','nothing is applied while the first delivery may still be running');
 expire(db);
 assert.equal((await handleOnce(db,typed('50',10),handle)).status,'handled');
 assert.equal(db.tables.telegram_drafts[0].step,'expense:name');assert.equal(db.tables.telegram_drafts[0].data.amount,50);
 assert.deepEqual(await handleOnce(db,typed('50',10),handle),seen);
});

test('a handled update whose mark cannot be written is still answered as handled, and reported',async()=>{
 const db=midExpense();let marks=0;
 const unmarkable={...db,write:(path,init)=>init?.method==='PATCH'&&path.startsWith('/rest/v1/telegram_updates')?(marks++,Promise.resolve(new Response(null,{status:500}))):db.write(path,init)};
 reported.length=0;
 const result=await handleOnce(unmarkable,typed('50',10),(update,through)=>handleTelegramUpdate(update,reading(through),clock,env));
 // The webhook answers 200 to this, so Telegram does not deliver the update again and "50" is applied once.
 assert.equal(result.status,'handled');assert.equal(db.tables.telegram_drafts[0].step,'expense:name');
 assert.equal(marks,2,'the mark is tried twice');
 assert.equal(reported.length,1);assert.equal(reported[0][1].name,'TelegramUpdateMark');assert.deepEqual(reported[0][3],{alert:true});
 // A mark that fails once and then lands is not a failure.
 const again=midExpense();let first=true;reported.length=0;
 const hiccup={...again,write:(path,init)=>init?.method==='PATCH'&&path.startsWith('/rest/v1/telegram_updates')&&first?(first=false,Promise.reject(Error('timeout'))):again.write(path,init)};
 await handleOnce(hiccup,typed('50',10),async()=>({replies:[]}));
 assert.equal(last(again).handled,true);assert.equal(reported.length,0);
});

test('the webhook answers 200 to a redelivery without handling it, and 503 only when nothing was handled',async()=>{
 const db=botDb(),sent=[],handled=[];
 const webhook=loadTS('app/api/telegram/webhook/route.ts',{...quiet,
  '@/lib/telegram':{telegramConfig:()=>({token:'TOKEN',webhookSecret:'SECRET',botUsername:'bot'}),deliverTelegramMessage:async message=>{sent.push(message);return message.text==='lost'?'failed':'sent';},answerCallback:async callback=>{sent.push({callback});return true;}},
  '@/lib/service-role':{serviceDatabase:()=>db},
  '@/lib/telegram-bot':{handleTelegramUpdate:async update=>{handled.push(update.update_id);if(update.message?.text==='fail')throw Error('Database request failed.');return {replies:[{chat_id:1,text:update.message?.text??'ok'}],callbackId:update.callback_query?.id};}},
 });
 const post=update=>webhook.POST(new Request('https://app.local/api/telegram/webhook',{method:'POST',headers:{'x-telegram-bot-api-secret-token':'SECRET'},body:JSON.stringify(update)})).then(response=>response.status);
 assert.equal(await post(typed('50',20)),200);assert.equal(await post(typed('50',20)),200);
 assert.deepEqual(handled,[20]);assert.equal(sent.length,1,'the reply is sent once');
 // A button delivered again is still acknowledged, so Telegram stops its spinner, but it is not pressed twice.
 assert.equal(await post(press('f:save',21)),200);assert.equal(await post(press('f:save',21)),200);
 assert.deepEqual(handled,[20,21]);assert.deepEqual(sent.slice(1),[{callback:'cb21'},{chat_id:1,text:'ok'},{callback:'cb21'}]);
 // Nothing handled: 503, the update is given back, and the retry is handled.
 reported.length=0;
 assert.equal(await post(typed('fail',22)),503);assert.equal(reported[0][0],'telegram-webhook');assert.deepEqual(reported[0][3],{alert:true});
 assert.equal(await post(typed('retry',22)),200);assert.deepEqual(handled,[20,21,22,22]);
 // A reply Telegram refuses does not undo the handling: the answer is 200 and a redelivery is ignored.
 assert.equal(await post(typed('lost',23)),200);assert.equal(await post(typed('lost',23)),200);
 assert.deepEqual(handled,[20,21,22,22,23]);
 // An update another delivery took within the last minute and has not finished: Telegram is asked to come back, quietly.
 reported.length=0;sent.length=0;
 await claimUpdate(db,typed('slow',24));
 assert.equal(await post(typed('slow',24)),503);assert.deepEqual(handled,[20,21,22,22,23]);assert.equal(reported.length,0,'being asked to wait is not a failure');assert.equal(sent.length,0);
 expire(db);
 assert.equal(await post(typed('slow',24)),200);assert.deepEqual(handled,[20,21,22,22,23,24]);
});

test('chats silent for three days are forgotten by the daily run; recent ones are kept',async()=>{
 const {forgetOldUpdates,updateDays}=loadTS('lib/telegram-bot/updates.ts',quiet);
 const at=new Date('2026-10-10T04:00:00Z'),ago=days=>new Date(at.getTime()-days*86400000).toISOString();
 const db=botDb({telegram_updates:[{chat_id:1,update_id:5,handled:true,updated_at:ago(4)},{chat_id:2,update_id:6,handled:false,updated_at:ago(3.01)},{chat_id:3,update_id:7,handled:true,updated_at:ago(2.9)},{chat_id:4,update_id:8,handled:false,updated_at:ago(0)}]});
 assert.equal(updateDays,3);
 assert.equal(await forgetOldUpdates(db,at),true);
 assert.deepEqual(db.tables.telegram_updates.map(row=>row.chat_id),[3,4]);
 const [{path,method}]=db.writes;assert.equal(method,'DELETE');assert.equal(path,'/rest/v1/telegram_updates?updated_at=lt.'+encodeURIComponent(ago(3)));
 // It never throws: the digest it runs beside is not held back.
 assert.equal(await forgetOldUpdates({write:async()=>new Response(null,{status:500})},at),false);
 assert.equal(await forgetOldUpdates({write:async()=>{throw Error('offline');}},at),false);
});

const entry=(n,name,kind,amount,currency='USD')=>({id:id(n),name,kind,amount,currency,quantity:0,cost:0,rate:0,date:'2026-01-01',frequency:'Once',notes:''});
const ctx=(newId=id(90))=>({language:'en',today:'2026-10-01',newId,currencies:['USD'],categories:[{id:id(20),name:'Groceries',direction:'expense'}],accounts:[entry(1,'Wallet','Cash',900)],liabilities:[entry(10,'Car loan','Loan',2000)],records:[],rules:[]});
const callbacks=reply=>reply.keyboard.inline.flat().map(button=>button.callback_data);

test('Save on an older card saves nothing: the person is told and shown the current card',()=>{
 const coffee=advance(null,{text:'coffee 4500'},ctx(id(91)),7),tea=advance(null,{text:'tea 3000'},ctx(id(92)),7);
 const [saveCoffee]=callbacks(coffee.reply),[saveTea]=callbacks(tea.reply);
 assert.equal(saveCoffee,'f:save~000091');assert.equal(saveTea,'f:save~000092');
 // The chat now holds the tea draft; the coffee card is still on screen above it.
 const old=advance(tea.draft,{callback:saveCoffee},ctx(),7);
 assert.equal(old.commit,undefined);assert.equal(old.draft,tea.draft,'the current draft is untouched, so nothing is stored');
 assert.equal(old.reply.text,'That message is out of date.\n\n'+tea.reply.text);
 assert.deepEqual(callbacks(old.reply),callbacks(tea.reply));
 // The same goes for every other button of the old card, Cancel included.
 for(const data of callbacks(coffee.reply)){const result=advance(tea.draft,{callback:data},ctx(),7);assert.equal(result.draft,tea.draft,data);assert.equal(result.commit,undefined,data);}
 const saved=advance(tea.draft,{callback:saveTea},ctx(),7);
 assert.equal(saved.commit.record.id,id(92));assert.equal(saved.commit.record.name,'Tea');assert.equal(saved.commit.record.amount,3000);
});

test('a card sent before buttons named their draft is treated as out of date, never as the current one',()=>{
 const tea=advance(null,{text:'tea 3000'},ctx(id(92)),7);
 for(const data of ['f:save','f:chcat','f:chacc','f:cancel','f:back','f:cat:'+id(20)]){
  const result=advance(tea.draft,{callback:data},ctx(),7);
  assert.equal(result.commit,undefined,data);assert.equal(result.draft,tea.draft,data);assert.match(result.reply.text,/^That message is out of date\./,data);
 }
 // With nothing in progress an old card's button has nothing to change: a marked one says so, an unmarked one gets the menu as before.
 const gone=advance(null,{callback:'f:save~000091'},ctx(),7);
 assert.equal(gone.draft,null);assert.equal(gone.commit,undefined);
 assert.deepEqual(gone.reply,{chat_id:7,text:'That message is out of date. Choose what to add.',keyboard:mainMenu('en')});
 assert.equal(advance(null,{callback:'f:save'},ctx(),7).reply.text,'Choose what to add.');
 // The menu's own buttons and typed text are not card buttons.
 assert.equal(advance(tea.draft,{callback:'m:transfer'},ctx(),7).draft.kind,'transfer');
 assert.equal(advance(tea.draft,{text:'/cancel'},ctx(),7).draft,null);
 assert.equal(advance(tea.draft,{text:'Cancel'},ctx(),7).draft,null);
});

test('every card of a conversation names its draft from the first question, within Telegram\'s 64 bytes',()=>{
 const started=advance(null,{text:'Expense'},ctx(id(93)),7);
 assert.equal(started.draft.data.id,id(93),'the record id is fixed when the conversation starts');
 let result=started;
 const answers=[{callback:'f:cat:'+id(20)},{callback:'f:acc:'+id(1)},{text:'12'},{callback:'f:skip'},{callback:'f:date:today'}];
 for(const answer of answers){
  for(const data of callbacks(result.reply)){assert.match(data,/^f:.+~000093$/);assert.ok(Buffer.byteLength(data)<=64,data);}
  // A later turn hands out another id; the draft keeps its own.
  result=advance(result.draft,answer.callback?{callback:answer.callback+'~000093'}:answer,ctx(id(94)),7);
 }
 assert.equal(result.draft.step,'confirm');assert.equal(result.draft.data.id,id(93));
 assert.deepEqual(callbacks(result.reply),['f:save~000093','f:back~000093','f:cancel~000093']);
 // An older conversation's category button does not answer this one's question.
 const other=advance(null,{text:'Expense'},ctx(id(95)),7);
 const crossed=advance(other.draft,{callback:'f:cat:'+id(20)+'~000093'},ctx(),7);
 assert.equal(crossed.draft,other.draft);assert.match(crossed.reply.text,/^That message is out of date\.\n\nChoose an expense category$/);
 // Pages, a refused save's buttons and a prompt drawn again all carry the mark; a draft stored before ids were given at the start carries none.
 assert.ok(callbacks({keyboard:retryKeyboard(result.draft,ctx())}).every(data=>data.endsWith('~000093')));
 assert.ok(callbacks(prompt(result.draft,ctx(),7)).every(data=>data.endsWith('~000093')));
 assert.deepEqual(callbacks(prompt({kind:'repayment',step:'target',data:{}},ctx(),7)),['f:tgt:'+id(10),'f:cancel']);
 assert.equal(advance({kind:'repayment',step:'target',data:{}},{callback:'f:tgt:'+id(10)},ctx(),7).draft.step,'account','such a draft still takes its unmarked buttons');
 assert.equal(tagOf(result.draft),'000093');
});

test('in the chat, an old card\'s Save leaves the stored draft and the records alone',async()=>{
 const db=botDb({telegram_subscriptions:[subscription()],user_preferences:[{user_id:ownerId,language:'en',currencies:['USD']}],finance_records:[wallet],transaction_rules:[]});
 made=0;
 const coffee=(await handle(typed('coffee 4500'),db)).replies[0],tea=(await handle(typed('tea 3000'),db)).replies[0];
 const stored=structuredClone(db.tables.telegram_drafts[0]),writes=db.writes.length;
 const old=await handle(press(callbacks(coffee)[0]),db);
 assert.match(old.replies[0].text,/^That message is out of date\.\n\n<b>Save this\?<\/b>\n.*\n<b>Tea<\/b>/);
 assert.deepEqual(db.tables.telegram_drafts[0],stored);assert.equal(db.writes.length,writes,'nothing was written');assert.equal(db.rpcs.length,0);
 await handle(press(callbacks(tea)[0]),db);
 assert.equal(db.rpcs.length,1);assert.equal(db.rpcs[0].name,'telegram_save_finance_record');assert.equal(db.rpcs[0].body.p_record.name,'Tea');
 assert.equal(db.tables.telegram_drafts.length,0);
});

const {createTelegramAccount,derivedPassword}=loadTS('lib/telegram-account.ts',quiet);
const person={chatId:777,telegramUserId:777,phone:'+998901234567',firstName:'Aziz',language:'en',now};
const orphan='33333333-3333-4333-8333-333333333333';
function signup(seed={},{phoneExists=true}={}){
 const db=botDb(seed),calls=[],created=[];
 const admin={createPhoneUser:async input=>{calls.push(['create',input.phone]);created.push(input);return phoneExists?{exists:true}:{id:orphan};},setUserPassword:async(user,password)=>{calls.push(['password',user,password]);},deleteUser:async user=>{calls.push(['delete',user]);}};
 return {db,calls,created,admin,env:{appOrigin:null,loginSecret:'s',admin}};
}

test('a sign-up that stopped after the account was created is finished by the same person',async()=>{
 const {db,calls,created,admin}=signup({auth_users:[{user_id:orphan,phone:person.phone,telegram_user_id:777}]});
 reported.length=0;
 assert.deepEqual(await createTelegramAccount({db,admin,secret:'s'},person),{userId:orphan});
 // Who an account was made for is written where only the server can write it.
 assert.deepEqual(created[0].appMetadata,{telegram_user_id:777});
 assert.deepEqual(calls,[['create',person.phone],['password',orphan,derivedPassword('s',777)]],'the account is kept, never deleted');
 assert.deepEqual(db.tables.user_preferences,[{user_id:orphan,language:'en',currencies:['USD']}]);
 const [row]=db.tables.telegram_subscriptions;
 assert.deepEqual([row.user_id,row.chat_id,row.telegram_user_id,row.phone,row.consented_at],[orphan,777,777,person.phone,now.toISOString()]);
 assert.equal(reported.length,0);
});

test('a number held by anyone else\'s account stays taken, and the operator is told',async()=>{
 const cases={
  'made for another Telegram user':{auth_users:[{user_id:orphan,phone:person.phone,telegram_user_id:778}]},
  'made on the web, naming no Telegram user':{auth_users:[{user_id:orphan,phone:person.phone,telegram_user_id:null}]},
  'already signed in to':{auth_users:[{user_id:orphan,phone:person.phone,telegram_user_id:777,signed_in:true}]},
  'holding an email':{auth_users:[{user_id:orphan,phone:person.phone,telegram_user_id:777,email:'someone@example.com'}]},
  'with a number nobody confirmed':{auth_users:[{user_id:orphan,phone:person.phone,telegram_user_id:777,phone_confirmed:false}]},
  'already linked to a chat':{auth_users:[{user_id:orphan,phone:person.phone,telegram_user_id:777}],telegram_subscriptions:[subscription({user_id:orphan,chat_id:42})]},
  'not found at all':{},
  'two accounts answering for one number':{auth_users:[{user_id:orphan,phone:person.phone,telegram_user_id:777},{user_id:ownerId,phone:person.phone,telegram_user_id:777}]},
 };
 for(const [name,seed] of Object.entries(cases)){
  const {db,calls,admin}=signup(seed),before=structuredClone(db.tables.telegram_subscriptions);
  reported.length=0;
  assert.deepEqual(await createTelegramAccount({db,admin,secret:'s'},person),{exists:true},name);
  assert.deepEqual(calls,[['create',person.phone]],name);
  assert.deepEqual(db.tables.telegram_subscriptions,before,name);assert.deepEqual(db.tables.user_preferences,[],name);
  assert.equal(reported.length,1,name);assert.equal(reported[0][0],'telegram-signup');assert.equal(reported[0][1].name,'TelegramSignupBlocked');assert.deepEqual(reported[0][3],{alert:true});
  assert.doesNotMatch(JSON.stringify([reported[0][1].message,reported[0][2]]),/998901234567|777/,'neither the number nor the chat travels');
 }
 // The lookup failing keeps the same answer and reports the failure itself.
 const {db,admin}=signup({auth_users:[{user_id:orphan,phone:person.phone,telegram_user_id:777}],__fail:['telegram_unlinked_account']});
 reported.length=0;
 assert.deepEqual(await createTelegramAccount({db,admin,secret:'s'},person),{exists:true});
 assert.equal(reported.length,1);assert.match(reported[0][1].message,/Account lookup failed/);assert.equal(db.tables.telegram_subscriptions.length,0);
});

test('finishing a stopped sign-up that fails again is retried, and the account is not removed',async()=>{
 for(const failing of ['user_preferences','telegram_subscriptions']){
  const {db,calls,admin}=signup({auth_users:[{user_id:orphan,phone:person.phone,telegram_user_id:777}],__fail:[failing]});
  await assert.rejects(createTelegramAccount({db,admin,secret:'s'},person),/Database request failed/,failing);
  assert.ok(!calls.some(([kind])=>kind==='delete'),failing);
 }
 const refused={...signup().admin,setUserPassword:async()=>{throw Error('Could not update the password.');}};
 const db=botDb({auth_users:[{user_id:orphan,phone:person.phone,telegram_user_id:777}]});
 await assert.rejects(createTelegramAccount({db,admin:refused,secret:'s'},person),/Could not update the password/);
 assert.equal(db.tables.telegram_subscriptions.length,0);
});

test('sharing the number again after a stopped sign-up links the chat and starts the setup questions',async()=>{
 const contact=(user=777)=>({message:{chat:{id:user},from:{id:user,first_name:'Aziz',language_code:'en'},contact:{phone_number:'998901234567',user_id:user,first_name:'Aziz'}}});
 const mine=signup({auth_users:[{user_id:orphan,phone:person.phone,telegram_user_id:777}]});
 const outcome=await handleTelegramUpdate(contact(),mine.db,clock,mine.env);
 assert.equal(outcome.replies[0].text,'Account created. Let us set up a few things.');
 assert.equal(mine.db.tables.telegram_subscriptions[0].user_id,orphan);assert.equal(mine.db.tables.telegram_drafts[0].step.split(':')[0],'onboard');
 // Someone else sharing the same number through their own Telegram is still refused.
 const theirs=signup({auth_users:[{user_id:orphan,phone:person.phone,telegram_user_id:777}]});
 const refused=await handleTelegramUpdate(contact(778),theirs.db,clock,theirs.env);
 assert.equal(refused.replies[0].text,'This number is already used with another Telegram account.');
 assert.equal(theirs.db.tables.telegram_subscriptions.length,0);
});

const owner=ownerId,auth={token:'owner-token',user:{id:owner}};
const record={type:'record',created:true,kind:'Other expense',name:'Coffee',amount:5,currency:'USD',date:'2026-10-01',frequency:'Once'};
/** The milestone tables, with the workspace read made with the person's token failing `failures` times first. */
function celebrations(failures=0){
 const claimed=[],sent=[],order=[];
 const db={
  read:async path=>path.startsWith('/rest/v1/telegram_subscriptions')?[{chat_id:500,actions_enabled:true}]:path.startsWith('/rest/v1/user_preferences')?[{user_id:owner,language:'en',currencies:['USD'],display_name:'Aziz'}]:[],
  write:async(path,init)=>{order.push('claim');const fresh=JSON.parse(init.body).filter(row=>!claimed.includes(row.key));claimed.push(...fresh.map(row=>row.key));return Response.json(fresh);},
 };
 const read=async()=>{order.push('read');return failures-->0?new Response(null,{status:500}):Response.json([{id:'r1'}]);};
 return {claimed,sent,order,deps:{db,config:{token:'T',webhookSecret:'S',botUsername:'b'},read,send:async message=>{sent.push(message);return true;}}};
}

test('the first record is read before its milestone is claimed, so a failed read does not use the celebration up',async()=>{
 const {sendActionMilestone}=loadTS('lib/telegram-milestones.ts',quiet);
 const w=celebrations(1);
 await assert.rejects(sendActionMilestone(auth,record,w.deps),/Milestone lookup failed/);
 assert.deepEqual(w.claimed,[],'nothing is claimed by a save whose read failed');assert.deepEqual(w.order,['read']);
 assert.equal(await sendActionMilestone(auth,record,w.deps),true);
 assert.deepEqual(w.order,['read','read','claim']);assert.deepEqual(w.claimed,['first_record']);assert.equal(w.sent.length,1);
 assert.equal(await sendActionMilestone(auth,record,w.deps),false,'and it is celebrated once');assert.equal(w.sent.length,1);
});

test('a background Telegram message that fails is reported, repeated failures alert, and the save is not failed',async()=>{
 const ran=[];
 const load=(milestone,menu)=>loadTS('lib/notify-action.ts',{...quiet,'next/server':{after:run=>{ran.push(run());}},'./telegram-milestones':{sendActionMilestone:milestone},'./supabase':{supa:menu},'./telegram':{telegramConfig:()=>({token:'T',webhookSecret:'S',botUsername:'b'}),sendTelegramMessage:async()=>true}});
 reported.length=0;
 const broken=load(async()=>{throw Error('Milestone lookup failed.');},async()=>new Response(null,{status:500}));
 assert.doesNotThrow(()=>broken.queueMilestoneCheck(auth,record));
 assert.doesNotThrow(()=>broken.queueLanguageMenu(auth,'ru'));
 assert.deepEqual(await Promise.all(ran),[false,false]);
 assert.deepEqual(reported.map(([source,error,context,options])=>[source,error.message,context,options]),[
  ['telegram-milestone','Milestone lookup failed.',{userId:owner},{alert:'repeated'}],
  ['telegram-language-menu','Notification lookup failed.',{userId:owner},{alert:'repeated'}]]);
 // A message that simply was not due reports nothing.
 reported.length=0;ran.length=0;
 const fine=load(async()=>false,async()=>Response.json([]));
 fine.queueMilestoneCheck(auth,record);fine.queueLanguageMenu(auth,'ru');
 assert.deepEqual(await Promise.all(ran),[false,false]);assert.equal(reported.length,0);
});
