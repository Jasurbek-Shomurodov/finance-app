"use client";
import { showSaved } from '@/lib/feedback';
import { useEffect,useRef,useState } from 'react';
import { refreshRead } from '@/lib/refresh-read';
import { requestJson } from '@/lib/api-client';
import { dropReplies,forgetReplies,keepReply,keptReply,repliesVersion } from '@/lib/kept-replies';

type SharedRead={url:string;/** `repliesVersion` when it started: after a save, a new reader asks again. */version:number;controller:AbortController;readers:number;answered?:boolean;reply:Promise<{ok:boolean;text:string}>};
const sharedReads=new Map<string,SharedRead>();
/** How long an early read (`warmRead`) stays shared once answered, for the card that shows it to find. */
const keepAnsweredMs=20_000;
/** The key of one read: the owner, the URL, the revision and the retry the reader asks for. */
export const ownerReadKey=(owner:string,url:string,revision:number,retry=0)=>`${owner}:${url}:${revision}:${retry}`;
/** Identical reads share one request, and each reader parses its own copy of the reply. The key names the owner, the URL
 * and the revision the reader asks for, so two cards of one screen share a read whenever they start, while a read started
 * after a save (a new revision, a retry, or a save to the same URL) asks again. The request is cancelled once every
 * reader has let go of it, and forgotten when it answers; an early read (`keep`) keeps a good answer for `keepAnsweredMs`. */
export function sharedRead(key:string,url:string,signal:AbortSignal,keep=false):Promise<{ok:boolean;text:string}>{
 let read=sharedReads.get(key);
 if(!read||read.version!==repliesVersion()){
  const controller=new AbortController(),started:SharedRead={url,version:repliesVersion(),controller,readers:0,reply:refreshRead(url,{signal:controller.signal}).then(async response=>({ok:response.ok,text:await response.text()}))};
  sharedReads.set(key,started);read=started;
  const forget=()=>{if(sharedReads.get(key)===started)sharedReads.delete(key);};
  started.reply.then(reply=>{if(!keep||!reply.ok)return forget();started.answered=true;setTimeout(forget,keepAnsweredMs);},forget);
 }
 const joined=read;joined.readers++;
 // An answered read stays for the next reader until it expires; one still under way stops when nobody waits for it.
 const leave=()=>{if(--joined.readers>0||joined.answered)return;joined.controller.abort();if(sharedReads.get(key)===joined)sharedReads.delete(key);};
 signal.addEventListener('abort',leave,{once:true});
 return joined.reply;
}
/** Signing out forgets every read kept or under way: a later account on this page never finds the last one's reply. */
export function forgetSharedReads(){for(const read of sharedReads.values())read.controller.abort();sharedReads.clear();forgetReplies();}
/** Starts a read before the card that shows it mounts (the dashboard's reads, as soon as the owner is known), so the card
 * finds the reply under way or answered. The read is never cancelled by a reader leaving. */
export function warmRead(owner:string,url:string,revision:number){void sharedRead(ownerReadKey(owner,url,revision),url,new AbortController().signal,true).catch(()=>undefined);}
/** A save to an address makes the reads of it already under way, whatever their query, out of date: later readers ask again. */
function forgetReads(url:string){const path=url.split('?')[0];for(const [key,read] of sharedReads)if(read.url.split('?')[0]===path)sharedReads.delete(key);}
type Resource<T>={url:string;owner:string|null;enabled:boolean;revision:number;empty:T;fallback?:string};
/** A reply without a JSON body (a proxy's HTML error page) reads as the fallback, never as a parse error; a reply that is OK must be JSON. */
function parseReply<T>(reply:{ok:boolean;text:string},fallback:string):T{
 let result:T&{error?:string};
 try{result=JSON.parse(reply.text) as T&{error?:string};}catch(error){if(reply.ok)throw error;result={} as T&{error?:string};}
 if(!reply.ok)throw Error(result.error||fallback);
 return result;
}
function useResource<T>({url,owner,enabled,revision,empty,fallback='Could not load data.'}:Resource<T>){
 const request=useRef<AbortController|null>(null);
 const current=useRef('');
 const scope=`${owner}:${url}`;
 useEffect(()=>{current.current=enabled&&owner?scope:'';return()=>{current.current='';};},[scope,enabled,owner]);
 const [retryCount,setRetry]=useState(0);
 const key=ownerReadKey(owner??'',url,revision,retryCount);
 const [state,setState]=useState<{scope:string;key:string;data:T;error:string;/** The read a kept reply stands in for while it runs. */keptFor?:string}>({scope:'',key:'',data:empty,error:''});
 useEffect(()=>{
  if(!owner)return dropReplies();
  if(!enabled)return;
  const controller=new AbortController(),version=repliesVersion();request.current=controller;
  sharedRead(key,url,controller.signal).then(reply=>{
   const result=parseReply<T>(reply,fallback);
   if(controller.signal.aborted)return;
   keepReply(scope,reply.text,version);setState({scope,key,data:result,error:''});
  }).catch(error=>{if(!controller.signal.aborted)setState(previous=>({scope,key,data:previous.scope===scope?previous.data:empty,error:error.message}));});
  return()=>controller.abort();
 },[url,owner,enabled,key,scope,empty,fallback]);
 if((!owner||!enabled)&&state.scope)setState({scope:'',key:'',data:empty,error:''});
 // Opened again: the last reply shows at once (`initialLoading` is false) while the read above runs again (`loading`).
 else if(owner&&enabled&&state.scope!==scope){const kept=keptReply<T>(scope);if(kept!==undefined)setState({scope,key:'',data:kept,error:'',keptFor:key});}
 const asking=enabled&&!!owner,unanswered=asking&&state.key!==key;
 return {
  data:enabled&&state.scope===scope?state.data:empty,
  error:enabled&&state.key===key?state.error:'',
  loading:unanswered,
  initialLoading:asking&&state.scope!==scope,
  // Like `loading`, except while a screen opened again shows its kept reply: after a save it is true until the new answer,
  // so a figure that adds several reads never mixes one from before the save with one from after it.
  awaiting:unanswered&&state.keptFor!==key,
  retry:()=>setRetry(count=>count+1),
  update:(change:(data:T)=>T)=>{if(current.current===scope)setState(previous=>({scope,key,data:change(previous.scope===scope?previous.data:empty),error:''}));},
  invalidate:()=>{if(current.current===scope){request.current?.abort();setRetry(count=>count+1);}},
 };
}
/** A resource of one owner (a workspace's records, budget, planning): the read is scoped to the owner, so another owner never sees it. */
export function useOwnerResource<T>(url:string,owner:string|null,enabled:boolean,revision:number,empty:T){
 return useResource({url,owner,enabled,revision,empty});
}
/** A resource of the signed-in session rather than of a workspace owner (settings, the Telegram link, deleted items, a day's
 * exchange rate): the one GET-parse-set loader for every such read, with `refreshRead`'s retries and `sharedRead`'s dedupe.
 * `empty` stands in until the read answers; a failure keeps the data already shown and reports `error` (`fallback` when the
 * reply names none). `revision` asks again. */
export function useSessionResource<T>(url:string,enabled:boolean,revision:number,empty:T,fallback?:string){
 return useResource({url,owner:'session',enabled,revision,empty,fallback});
}
/** Posts `{action,data}` and confirms the save; a failure keeps `confirmedFailure` from `requestJson`. */
export async function saveOwnerResource<T=Record<string,never>>(url:string,action:string,data:unknown){const result=await requestJson<T>(url,{body:{action,data},fallback:'Could not save changes.'});forgetReads(url);showSaved();return result;}
