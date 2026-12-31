// Each Telegram update is handled once. Telegram delivers an update again when the webhook dies or answers with an
// error; by then the conversation may have moved on, and a typed answer ("50") would answer the next question too.
// The last update taken for each chat is kept in telegram_updates (migration 188), in its own row, so a chat with no
// draft and a chat with no account are covered alike.
//
// An update is taken for a minute (longer than the webhook may run) and marked handled when the bot has dealt with it:
//  - handled: every later delivery is answered and ignored.
//  - taken, never marked (the webhook died first, or handling failed and could not be given back): the next delivery
//    after the minute is handled. A delivery inside the minute is turned away so Telegram tries again later.
// One corner is left on purpose. If the webhook is killed in the instant between the bot's last write and the mark,
// the update is handled again after the minute. The mark is written straight after handling, before any reply is
// sent, to keep that instant as short as one request; a mark the database refuses does not ask Telegram to retry.
import {reportError} from '../monitoring';
import type {ServiceDatabase} from '../service-role';
import type {BotOutcome,TelegramUpdate} from './types';

const table='/rest/v1/telegram_updates';
/** Rows older than this are forgotten; the same window after which a chat's row gives way to any update number. */
export const updateDays=3;
type Known={chat:number;id:number};
/** The chat an update belongs to and its number, or null when it carries neither: then there is nothing to remember. */
function identity(update:TelegramUpdate):Known|null{
 const chat=update.callback_query?update.callback_query.message?.chat.id:update.message?.chat.id,id=update.update_id;
 return typeof chat==='number'&&Number.isSafeInteger(chat)&&typeof id==='number'&&Number.isSafeInteger(id)?{chat,id}:null;
}
const row=(known:Known)=>`${table}?chat_id=eq.${known.chat}&update_id=eq.${known.id}`;
export type Claim='new'|'done'|'busy';
/** Takes the update for its chat: `new` to handle it, `done` when it was handled before (or is older than the chat's
 * last), `busy` when it was taken under a minute ago and not finished. One statement in the database decides, so two
 * deliveries of one update cannot both win. Throws when the database does not answer; anything unexpected is `busy`. */
export async function claimUpdate(db:ServiceDatabase,update:TelegramUpdate):Promise<Claim>{
 const known=identity(update);
 if(!known)return 'new';
 const response=await db.write('/rest/v1/rpc/claim_telegram_update',{method:'POST',body:JSON.stringify({p_chat_id:known.chat,p_update_id:known.id})});
 if(!response.ok)throw Error('Database request failed.');
 const answer:unknown=await response.json();
 return answer==='new'||answer==='done'?answer:'busy';
}
/** Gives a taken update back at once, so Telegram's next delivery of it is handled without waiting out the minute.
 * Only while it is still the chat's last and unhandled. Never throws: when it fails, the minute does the same. */
export async function releaseUpdate(db:ServiceDatabase,update:TelegramUpdate):Promise<boolean>{
 const known=identity(update);
 if(!known)return true;
 return db.write(row(known)+'&handled=is.false',{method:'PATCH',body:JSON.stringify({lease_until:new Date(0).toISOString()})}).then(response=>response.ok,()=>false);
}
/** Marks a taken update handled, trying twice. False when the database would not take it. */
async function markHandled(db:ServiceDatabase,known:Known):Promise<boolean>{
 const mark=()=>db.write(row(known),{method:'PATCH',body:JSON.stringify({handled:true})}).then(response=>response.ok,()=>false);
 return await mark()||await mark();
}
export type Handled={status:'handled';outcome:BotOutcome}|{status:'seen'}|{status:'busy'};
/** Handles an update the first time it arrives. `seen`: handled before, nothing to do. `busy`: another delivery holds
 * it, so the webhook asks Telegram to come back. When handling fails nothing was said: the update is given back and
 * the error thrown on, so the redelivery is handled. When handling worked but the mark could not be written, the
 * result is still `handled` (the webhook answers 200, so Telegram does not deliver it again) and the failure is reported. */
export async function handleOnce(db:ServiceDatabase,update:TelegramUpdate,handle:(update:TelegramUpdate,db:ServiceDatabase)=>Promise<BotOutcome>):Promise<Handled>{
 const claim=await claimUpdate(db,update);
 if(claim!=='new')return {status:claim==='done'?'seen':'busy'};
 let outcome:BotOutcome;
 try{outcome=await handle(update,db);}
 catch(error){await releaseUpdate(db,update);throw error;}
 const known=identity(update);
 if(known&&!await markHandled(db,known))await reportError('telegram-webhook',Object.assign(new Error('A handled Telegram update could not be marked handled.'),{name:'TelegramUpdateMark',stack:''}),{route:'/api/telegram/webhook',status:200},{alert:true});
 return {status:'handled',outcome};
}
/** Forgets chats whose last update is older than the window: the rows belong to chats, not accounts, so nothing else
 * removes them. Run daily. Never throws; false when the database refused. */
export async function forgetOldUpdates(db:ServiceDatabase,now:Date):Promise<boolean>{
 const before=new Date(now.getTime()-updateDays*86400000).toISOString();
 return db.write(`${table}?updated_at=lt.${encodeURIComponent(before)}`,{method:'DELETE'}).then(response=>response.ok,()=>false);
}
