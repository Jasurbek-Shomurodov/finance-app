import test from 'node:test';
import assert from 'node:assert/strict';
import {harness} from './helpers/hooks.mjs';
import {loadTS} from './helpers/load-ts.mjs';
const flush=()=>new Promise(resolve=>setImmediate(resolve));
const setup=()=>{
 const requests=[];
 const fetch=(url,options={})=>new Promise(resolve=>requests.push({url,options,reply:(data,status=200)=>resolve(Response.json(data,{status}))}));
 const kept=loadTS('lib/kept-replies.ts'),empty={items:[]};
 // Two mounts of the same screen share what is kept, as in one page.
 const mount=()=>{const run=harness('hooks/use-owner-resource.ts','useOwnerResource',{fetch,kept});return (owner='one',url='/api/a',revision=0)=>run(url,owner,!!owner,revision,empty);};
 return {requests,kept,mount};
};
test('a screen opened again shows its last reply at once and reads again behind it',async()=>{
 const {requests,mount}=setup();
 const first=mount();assert.equal(first().initialLoading,true);requests[0].reply({items:['old']});await flush();assert.deepEqual(first().data.items,['old']);
 const again=mount();again();const shown=again();
 assert.deepEqual(shown.data.items,['old']);assert.equal(shown.initialLoading,false);assert.equal(shown.loading,true,'the refresh is under way');assert.equal(shown.awaiting,false);
 assert.equal(requests.length,2);requests[1].reply({items:['new']});await flush();
 assert.deepEqual(again().data.items,['new']);assert.equal(again().loading,false);
 // A failed refresh keeps what is shown and says so.
 const third=mount();third();requests[2].reply({error:'Offline'},503);await flush();assert.deepEqual(third().data.items,['new']);assert.equal(third().error,'Offline');
});
test('after a save nothing from before it is shown, not even a read that was under way',async()=>{
 const {requests,kept,mount}=setup();
 const first=mount();first();requests[0].reply({items:['before']});await flush();first();
 const slow=mount();slow('one','/api/b');
 kept.forgetReplies();
 const again=mount();again();assert.equal(again().initialLoading,true);assert.deepEqual(again().data.items,[]);
 requests[1].reply({items:['before']});await flush();
 const other=mount();other('one','/api/b');assert.equal(other('one','/api/b').initialLoading,true);
});
test('a card on screen while something is saved waits for the new answer, as does one still showing a kept reply',async()=>{
 const {requests,kept,mount}=setup();
 const card=mount();card();requests[0].reply({items:['old']});await flush();assert.equal(card().awaiting,false);
 const again=mount();again();assert.equal(again().awaiting,false,'opened again: the kept reply stands');
 kept.forgetReplies();
 for(const run of [card,again]){run('one','/api/a',1);assert.equal(run('one','/api/a',1).awaiting,true);}
 requests.at(-1).reply({items:['new']});requests.at(-2).reply({items:['new']});await flush();
 for(const run of [card,again]){const now=run('one','/api/a',1);assert.equal(now.awaiting,false);assert.deepEqual(now.data.items,['new']);}
});
test('another person never sees a kept reply, and signing out forgets them all',async()=>{
 const {requests,mount}=setup();
 const first=mount();first();requests[0].reply({items:['mine']});await flush();first();
 const other=mount();other('two');assert.equal(other('two').initialLoading,true);assert.deepEqual(other('two').data.items,[]);
 first(null);
 const back=mount();back();assert.equal(back().initialLoading,true,'the same person signing in again starts empty');
});
test('replies expire, the oldest leave first, and each reader has its own copy',()=>{
 const {keepReply,keptReply,repliesVersion,keptForMs}=loadTS('lib/kept-replies.ts');
 keepReply('a','{"n":[1]}',repliesVersion(),0);
 keptReply('a',1).n.push(2);assert.deepEqual(keptReply('a',1),{n:[1]});
 assert.equal(keptReply('a',keptForMs),undefined);
 for(let index=0;index<60;index++)keepReply('k'+index,'{}',repliesVersion(),1);
 assert.equal(keptReply('a',2),undefined);assert.deepEqual(keptReply('k0',2),{});
});
test('every save forgets the kept replies, whatever its answer; a GET and the daily snapshot do not',async()=>{
 const forgotten=[];const original=globalThis.fetch;
 const {requestJson}=loadTS('lib/api-client.ts',{'./kept-replies':{forgetReplies:()=>forgotten.push(1)}});
 try{
  globalThis.fetch=async()=>Response.json({});
  await requestJson('/api/x',{method:'GET'});await requestJson('/api/portfolio-snapshots',{savesNothing:true});assert.equal(forgotten.length,0);
  await requestJson('/api/x',{body:{}});assert.equal(forgotten.length,2,'before the request and after it');
  globalThis.fetch=async()=>{throw Error('offline');};
  await assert.rejects(requestJson('/api/x',{method:'DELETE'}));assert.equal(forgotten.length,4,'a lost answer may have saved');
 }finally{globalThis.fetch=original;}
});
test('signing in or out drops the pages kept for the person before; opening the app does not',()=>{
 let refreshed=0;const router={push(){},replace(){},refresh(){refreshed++;}};
 const run=harness('components/workspace/state/use-session-routing.ts','useSessionRouting',{window:{location:{search:'',origin:'http://localhost'},self:1,top:1},isPreviewFrame:()=>false,signInPath:'/sign-in'});
 const render=(ready,user)=>run({ready,user,demo:false,pathname:'/',router,pendingInvite:null,startDemo:async()=>{}});
 render(false,null);render(true,'one');render(true,'one');assert.equal(refreshed,0);
 render(true,null);assert.equal(refreshed,1);render(true,'two');assert.equal(refreshed,2);
});
