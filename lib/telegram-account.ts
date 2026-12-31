// Accounts created in Telegram. A person who shares their own number gets a
// Supabase user with the phone already confirmed. Nothing here sends SMS: the
// sign-in code travels through the Telegram chat, and the password below is
// derived from a server secret so "Open in browser" and the Mini App can sign
// the same person in without ever storing or showing a credential. That secret
// is TELEGRAM_LOGIN_SECRET; before it is set, the webhook secret stands in, and
// accounts made then move to the login secret on their next sign-in.
import {createHash,createHmac,randomBytes} from 'node:crypto';
import {reportError} from './monitoring';
import {serviceKeyHeaders,type ServiceDatabase} from './service-role';
export const loginTokenMinutes=5;
/** The password of an account created in Telegram. Derived, never stored or shown, and recomputed whenever the server signs that person in. */
export const derivedPassword=(secret:string,telegramUserId:number)=>createHmac('sha256',secret).update('hoggish-telegram-login:'+telegramUserId).digest('hex');
/** The secret new derived passwords use, and the earlier one accounts may still have. */
export type LoginSecrets={current:string;legacy:string|null};
/** TELEGRAM_LOGIN_SECRET when set, with the webhook secret as the legacy one; until then the webhook secret alone, as before.
 * The webhook secret travels in a header on every webhook call, so it should not stay the key of everyone's password. */
export function loginSecrets(env:Record<string,string|undefined>=process.env):LoginSecrets|null{
 const login=env.TELEGRAM_LOGIN_SECRET?.trim()||null,webhook=env.TELEGRAM_WEBHOOK_SECRET?.trim()||null;
 if(login)return {current:login,legacy:webhook&&webhook!==login?webhook:null};
 return webhook?{current:webhook,legacy:null}:null;
}
/** `appMetadata` is written by the server alone; `metadata` (user_metadata) can be changed by the person once signed in, so nothing is proved by it. */
export type NewPhoneUser={phone:string;password:string;metadata:Record<string,unknown>;appMetadata?:Record<string,unknown>};
export type AdminAccounts={
 createPhoneUser:(input:NewPhoneUser)=>Promise<{id:string}|{exists:true}>;
 /** Replace the password, as moving an account to a new derived password does. */
 setUserPassword:(userId:string,password:string)=>Promise<void>;
 deleteUser:(userId:string)=>Promise<void>;
};
const failureCode=async(response:Response)=>(await response.json().catch(()=>({})) as {error_code?:string}).error_code;
/** The Supabase Auth admin calls the bot needs, or null when the server key is not configured. */
export function adminAccounts(env:Record<string,string|undefined>=process.env,fetcher:typeof fetch=fetch):AdminAccounts|null{
 const key=env.SUPABASE_SERVICE_ROLE_KEY,url=env.SUPABASE_URL;
 if(!key||!url)return null;
 const headers={...serviceKeyHeaders(key),'Content-Type':'application/json'};
 const call=(path:string,method:string,body?:unknown)=>fetcher(url+path,{method,headers,...(body===undefined?{}:{body:JSON.stringify(body)}),cache:'no-store',signal:AbortSignal.timeout(15000)});
 return {
  async createPhoneUser({phone,password,metadata,appMetadata}){
   const response=await call('/auth/v1/admin/users','POST',{phone,password,phone_confirm:true,user_metadata:metadata,...(appMetadata?{app_metadata:appMetadata}:{})});
   if(response.ok){const user=await response.json() as {id?:string};if(!user.id)throw Error('Account creation failed.');return {id:user.id};}
   if(response.status===422&&await failureCode(response)==='phone_exists')return {exists:true as const};
   throw Error('Account creation failed.');
  },
  async setUserPassword(userId,password){
   const response=await call('/auth/v1/admin/users/'+userId,'PUT',{password});
   if(!response.ok)throw Error('Could not update the password.');
  },
  async deleteUser(userId){
   const response=await call('/auth/v1/admin/users/'+userId,'DELETE').catch(()=>null);
   if(!response?.ok)throw Error('Could not remove the account.');
  },
 };
}
export type TelegramPerson={chatId:number;telegramUserId:number;phone:string;firstName:string;language:string;now:Date};
/** The preferences and the linked chat of an account made here. */
async function linkAccount(db:ServiceDatabase,userId:string,person:TelegramPerson){
 const at=person.now.toISOString();
 const preferences=await db.write('/rest/v1/user_preferences?on_conflict=user_id',{method:'POST',headers:{Prefer:'resolution=merge-duplicates'},body:JSON.stringify({user_id:userId,language:person.language,currencies:['USD']})});
 if(!preferences.ok)throw Error('Database request failed.');
 const subscription=await db.write('/rest/v1/telegram_subscriptions?on_conflict=user_id',{method:'POST',headers:{Prefer:'resolution=merge-duplicates'},body:JSON.stringify({user_id:userId,chat_id:person.chatId,telegram_user_id:person.telegramUserId,phone:person.phone,first_name:person.firstName.trim().slice(0,80)||null,linked_at:at,consented_at:at,digest_enabled:true,actions_enabled:true,updated_at:at})});
 if(!subscription.ok)throw Error('Database request failed.');
}
/** The account a sign-up left behind: the webhook stopped after the account was created and before its chat was linked,
 * so the number is held by an account nobody can reach. It is this person's only by what the server itself wrote
 * (telegram_unlinked_account, migration 188): the same Telegram user in app_metadata, a number the server confirmed,
 * no email, never signed in, no linked chat. user_metadata proves nothing, since anyone signed in can edit their own,
 * so an account stranded before app_metadata was written stays taken and alerts. Null for anyone else's account. */
async function unfinishedAccount(db:ServiceDatabase,person:TelegramPerson):Promise<string|null>{
 const response=await db.write('/rest/v1/rpc/telegram_unlinked_account',{method:'POST',body:JSON.stringify({p_phone:person.phone})});
 if(!response.ok)throw Error('Account lookup failed.');
 const rows=await response.json() as Array<{user_id?:string;telegram_user_id?:string|number|null}>;
 const [only]=rows;
 return rows.length===1&&only.user_id&&String(only.telegram_user_id??'')===String(person.telegramUserId)?only.user_id:null;
}
/** Create the account, its preferences and its linked chat, and remove the new user again if a later write fails. When
 * the number already has an account, a sign-up of this same person that stopped halfway is finished; otherwise it
 * resolves to `exists` and the operator is told, since a number held by an unreachable account locks its owner out. */
export async function createTelegramAccount(deps:{db:ServiceDatabase;admin:AdminAccounts;secret:string},person:TelegramPerson):Promise<{userId:string}|{exists:true}>{
 const password=derivedPassword(deps.secret,person.telegramUserId);
 const created=await deps.admin.createPhoneUser({phone:person.phone,password,metadata:{telegram_user_id:person.telegramUserId,first_name:person.firstName.slice(0,80)},appMetadata:{telegram_user_id:person.telegramUserId}});
 if('exists' in created){
  const unfinished=await unfinishedAccount(deps.db,person).catch(async(reason:unknown)=>{await reportError('telegram-signup',reason,{status:503},{alert:true});return undefined;});
  if(unfinished){
   // The password is derived again, in case the secret changed since the first try. A failure here is retried by Telegram.
   await deps.admin.setUserPassword(unfinished,password);
   await linkAccount(deps.db,unfinished,person);
   return {userId:unfinished};
  }
  // Only that it happened travels, never the number or the chat.
  if(unfinished===null)await reportError('telegram-signup',Object.assign(new Error('A phone number is held by an account this Telegram user cannot finish.'),{name:'TelegramSignupBlocked',stack:''}),{status:409},{alert:true});
  return created;
 }
 const userId=created.id;
 try{await linkAccount(deps.db,userId,person);}
 catch(error){
  // An account left behind holds the number, so the person could not sign up again: the operator is alerted to remove it.
  await deps.admin.deleteUser(userId).catch(undo=>reportError('telegram-signup',undo,{userId},{alert:true}));
  throw error;
 }
 return {userId};
}
/** Single-use tokens are stored only as this hash. */
export const hashToken=(token:string)=>createHash('sha256').update(token).digest('hex');
/** A single-use token for the "Open in browser" button. Only its hash is stored. */
export async function createLoginToken(db:ServiceDatabase,userId:string,now:Date){
 const token=randomBytes(32).toString('hex');
 const response=await db.write('/rest/v1/telegram_login_tokens',{method:'POST',body:JSON.stringify({token_hash:hashToken(token),user_id:userId,expires_at:new Date(now.getTime()+loginTokenMinutes*60000).toISOString()})});
 if(!response.ok)throw Error('Database request failed.');
 return token;
}
/** Spend a token. Returns the owner it belonged to, or null when it is unknown, expired or already used. The update is atomic, so two requests cannot both win. */
export async function consumeLoginToken(db:ServiceDatabase,token:unknown,now:Date):Promise<string|null>{
 if(typeof token!=='string'||!/^[0-9a-f]{64}$/.test(token))return null;
 const response=await db.write(`/rest/v1/telegram_login_tokens?token_hash=eq.${hashToken(token)}&used_at=is.null&expires_at=gt.${encodeURIComponent(now.toISOString())}`,{method:'PATCH',headers:{Prefer:'return=representation'},body:JSON.stringify({used_at:now.toISOString()})});
 if(!response.ok)throw Error('Database request failed.');
 const rows=await response.json() as Array<{user_id:string}>;
 return rows[0]?.user_id??null;
}
export type PasswordSignIn=(phone:string,password:string)=>Promise<Response>;
export type TelegramSignIn={ok:true;session:unknown}|{ok:false;code?:string};
/** Sign in an account created in Telegram with its derived password: the one sign-in every one-tap link and the Mini App use.
 * An account still on the legacy secret is signed in with it and then moved to the current one, so the webhook secret stops
 * being a password key one sign-in at a time. A failed move never fails the sign-in; it is tried again next time. */
export async function signInTelegramAccount(deps:{secrets:LoginSecrets;signIn:PasswordSignIn;admin:AdminAccounts|null},account:{user_id:string;phone:string;telegram_user_id:number}):Promise<TelegramSignIn>{
 const attempt=async(secret:string):Promise<TelegramSignIn>=>{
  const response=await deps.signIn(account.phone,derivedPassword(secret,account.telegram_user_id));
  if(response.ok)return {ok:true,session:await response.json().catch(()=>null)};
  return {ok:false,code:await failureCode(response)};
 };
 const first=await attempt(deps.secrets.current);
 // A switched-off phone provider fails every password alike, so there is nothing to fall back to.
 if(first.ok||!deps.secrets.legacy||first.code==='phone_provider_disabled')return first;
 const legacy=await attempt(deps.secrets.legacy);
 if(!legacy.ok)return first;
 await deps.admin?.setUserPassword(account.user_id,derivedPassword(deps.secrets.current,account.telegram_user_id)).catch(()=>undefined);
 return legacy;
}
