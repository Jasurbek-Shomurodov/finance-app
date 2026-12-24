import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {loadTS} from './helpers/load-ts.mjs';

const stale=loadTS('lib/stale-build.ts');
const {isMissingCode,reloadForNewVersion,reloadPauseMs,reloadWaitMs}=stale;
const chunkError=()=>Object.assign(new Error('Loading chunk 4066 failed.\n(error: https://app.local/_next/static/chunks/4066-4be9.js)'),{name:'ChunkLoadError'});
/** A browser tab: how often it reloaded, and what its session storage holds. */
function tab({online=true,storage=new Map()}={}){
 const page={reloads:0,navigator:{onLine:online},location:{reload(){page.reloads++;}},sessionStorage:{getItem:key=>storage.get(key)??null,setItem:(key,value)=>{storage.set(key,value);}}};
 return page;
}

test('only a script or style file that did not load counts as missing code',()=>{
 assert.ok(isMissingCode(chunkError()));
 assert.ok(isMissingCode(new Error('Loading CSS chunk 12 failed.\n(/_next/static/css/a.css)')));
 assert.ok(isMissingCode(new Error('Failed to load chunk /_next/static/chunks/a.js from module 1')));
 for(const other of [new TypeError('Cannot read properties of undefined'),new Error('Could not load data.'),'Loading chunk 1 failed.',null,undefined])assert.ok(!isMissingCode(other),String(other));
});

test('the page reloads once, not again while the same failure can repeat, and again after a later update',()=>{
 const page=tab(),now=1_800_000_000_000;
 assert.equal(reloadForNewVersion(page,now),true);
 assert.equal(reloadForNewVersion(page,now+1000),false,'a file that is really missing never reloads forever');
 assert.equal(reloadForNewVersion(page,now+125_000),false,'a file that never answers fails after two minutes: no second reload');
 assert.equal(page.reloads,1);
 assert.equal(reloadForNewVersion(page,now+reloadPauseMs),true);assert.equal(page.reloads,2);
});

test('nothing reloads offline or where the browser keeps no session storage',()=>{
 const offline=tab({online:false});assert.equal(reloadForNewVersion(offline,1),false);assert.equal(offline.reloads,0);
 const blocked=tab();Object.defineProperty(blocked,'sessionStorage',{get(){throw new Error('denied');}});
 assert.equal(reloadForNewVersion(blocked,1),false);assert.equal(blocked.reloads,0);
});

/** The error screen with its state and effects run by hand: what it draws first, and after its effects. */
function screen(t,error,page,{reset=()=>{},wait=0}={}){
 t.mock.timers.enable({apis:['setTimeout']});
 const reports=[];let state,effects=[];
 const react={...React,useState:initial=>[state===undefined?state=initial:state,next=>{state=next;}],useEffect:effect=>{effects.push(effect);}};
 const language={LanguageProvider:({children})=>children,useLanguage:()=>({language:'en',locale:'en-US',t:key=>key})};
 let retry;
 const {ErrorScreen}=loadTS('components/error-screen.tsx',{react,'@/components/language-provider':language,'next/link':{__esModule:true,default:props=>React.createElement('a',props)},
  '@/components/presentation-foundation/inline-error':{InlineError:({message,onRetry})=>{retry=onRetry;return React.createElement('p',null,message);}},
  '@/lib/client-errors':{...loadTS('lib/client-errors.ts'),reportClientError:report=>{reports.push(report);return true;}}});
 const draw=()=>{effects=[];return renderToStaticMarkup(React.createElement(ErrorScreen,{error,reset}));};
 const first=draw(),previous=globalThis.window;
 globalThis.window=Object.assign(page,{location:Object.assign(page.location,{pathname:'/upcoming'})});
 try{effects.forEach(effect=>effect());t.mock.timers.tick(wait);const after=draw();return {first,after,reports,retry:()=>retry()};}
 finally{if(previous===undefined)delete globalThis.window;else globalThis.window=previous;}
}

test('a tab left open across an update reloads by itself without showing the error card, and still reports it',t=>{
 const page=tab(),{first,after,reports}=screen(t,chunkError(),page,{wait:reloadWaitMs-1});
 assert.ok(!first.includes('Please try again.'));assert.ok(!after.includes('Please try again.'));assert.match(first,/aria-busy="true"/);
 assert.equal(page.reloads,1);assert.deepEqual(reports.map(report=>[report.kind,report.path]),[['boundary','/upcoming']]);
});

test('a reload that does not get through gives way to the card',t=>{
 const page=tab(),{after}=screen(t,chunkError(),page,{wait:reloadWaitMs});
 assert.match(after,/Please try again\./);assert.equal(page.reloads,1);
});

test('when the reload did not help the card shows, and its Retry loads the page afresh',t=>{
 const storage=new Map(),page=tab({storage});reloadForNewVersion(page);
 let reset=0;const {after,retry}=screen(t,chunkError(),page,{reset:()=>{reset++;}});
 assert.match(after,/Please try again\./);assert.equal(page.reloads,1);
 const previous=globalThis.window;globalThis.window=page;try{retry();}finally{if(previous===undefined)delete globalThis.window;else globalThis.window=previous;}
 assert.equal(page.reloads,2);assert.equal(reset,0);
});

test('any other error keeps the card and its Retry, and never reloads',t=>{
 let reset=0;const page=tab(),{first,after,retry}=screen(t,new TypeError('x is undefined'),page,{reset:()=>{reset++;}});
 assert.match(first,/Please try again\./);assert.match(after,/Please try again\./);
 retry();assert.equal(reset,1);assert.equal(page.reloads,0);
});
