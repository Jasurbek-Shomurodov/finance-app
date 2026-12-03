import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {loadTS} from './helpers/load-ts.mjs';
import {byType,createRenderer,host,hostModule} from './helpers/component-tree.mjs';

const {countTransactionNames,suggestedTransactionNames}=loadTS('lib/transaction-names.ts');
const tx=(name,kind='Living expense',frequency='Once')=>({name,kind,frequency});

test('names are counted per direction across one-time transactions, spacing and case folded, most used first',()=>{
 const names=countTransactionNames([
  tx('Dildora Wife'),tx('  dildora   wife '),tx('Dildora Wife','Other income'),tx('Korzinka'),
  // Not names anyone typed, or not transactions: a category standing in, an empty name, a schedule, an account.
  tx('Living expense'),tx('   '),tx('Netflix','Living expense','Monthly'),tx('Main card','Cash'),
 ]);
 assert.deepEqual(names,[{name:'Dildora Wife',expense:2,income:1},{name:'Korzinka',expense:1,income:0}]);
});

test('suggestions contain what was typed, follow the rule direction, put the exact name first and stop at the limit',()=>{
 const names=[{name:'Dildora Wife',expense:5,income:1},{name:'Dildora',expense:1,income:0},{name:'Salary from Dildora',expense:0,income:3},{name:'Korzinka',expense:9,income:0}];
 assert.deepEqual(suggestedTransactionNames(names,'Dildora W','expense'),[{name:'Dildora Wife',count:5}]);
 assert.deepEqual(suggestedTransactionNames(names,' dildora ','expense'),[{name:'Dildora',count:1},{name:'Dildora Wife',count:5}],'the exact name comes first');
 assert.deepEqual(suggestedTransactionNames(names,'dildora','income'),[{name:'Salary from Dildora',count:3},{name:'Dildora Wife',count:1}]);
 assert.deepEqual(suggestedTransactionNames(names,'dildora','any').map(item=>item.count),[1,6,3]);
 assert.deepEqual(suggestedTransactionNames(names,'   ','any'),[],'nothing until something is typed');
 assert.deepEqual(suggestedTransactionNames(names,'zzz','any'),[]);
 assert.equal(suggestedTransactionNames(names,'a','any',2).length,2);
});

function routeHarness(){
 const state={auth:{token:'member-token',user:{id:'member'},owner:'owner'},reads:[],rows:[],fail:false};
 const api=loadTS('app/api/transaction-names/route.ts',{
  '@/lib/supabase':{session:async()=>state.auth},
  '@/lib/server-records':{readOwnerRows:async(table,token,extra)=>{state.reads.push({table,token,extra});if(state.fail)throw Error('down');return state.rows;}},
 });
 return {api,state};
}

test('the route reads only names and kinds of the open workspace owner, with the caller token, never cached',async()=>{
 const {api,state}=routeHarness();
 state.rows=[{name:'Dildora Wife',kind:'Living expense'},{name:'Dildora Wife',kind:'Living expense'}];
 const response=await api.GET();
 assert.equal(response.status,200);
 assert.equal(response.headers.get('cache-control'),'no-store');
 assert.deepEqual(await response.json(),{names:[{name:'Dildora Wife',expense:2,income:0}]});
 const [read]=state.reads;
 assert.equal(read.table,'finance_records');
 assert.equal(read.token,'member-token');
 // A household member reads the workspace owner's transactions, never their own or anyone else's.
 assert.equal(read.extra.user_id,'eq.owner');
 assert.equal(read.extra.select,'name,kind');
 assert.equal(read.extra.frequency,'eq.Once');
 assert.equal(read.extra.kind,'in.("Salary","Rent income","Business income","Other income","Rent expense","Living expense","Charity","Other expense")');
});

test('the route asks to sign in again without a session and answers 503 when the read fails',async()=>{
 let {api,state}=routeHarness();
 state.auth=null;
 assert.equal((await api.GET()).status,401);
 assert.equal(state.reads.length,0);
 ({api,state}=routeHarness());
 state.auth={token:'t',user:{id:'solo'}};state.fail=true;
 const response=await api.GET();
 assert.equal(response.status,503);
 assert.equal(state.reads[0].extra.user_id,'eq.solo','without a household the person is the owner');
});

test('the field offers values as typed, walks them with the arrow keys, takes one with Enter or a click, and then closes',()=>{
 const r=createRenderer();
 const {SuggestInput}=r.load('components/presentation-foundation/suggest-input.tsx',{'@/components/ui/popover':hostModule(),'@/components/ui/input':{Input:host('input')}});
 let value='Dil';
 const suggestions=[{value:'Dildora Wife',detail:'5'},{value:'Dildora',detail:'1'}];
 const draw=()=>r.render(React.createElement(SuggestInput,{value,onValueChange:next=>{value=next;},suggestions,listLabel:'Names','aria-label':'Name'}));
 draw();
 const input=()=>r.find(byType('input'));
 const key=name=>{let prevented=false;r.fire(input(),'onKeyDown',{key:name,defaultPrevented:false,preventDefault(){prevented=true;this.defaultPrevented=true;}});draw();return prevented;};
 assert.equal(input().props.autoComplete,'off');
 assert.equal(input().props['aria-expanded'],false,'closed until the field has focus');
 r.fire(input(),'onFocus',{});draw();
 assert.equal(input().props['aria-expanded'],true);
 assert.equal(input().props.role,'combobox');
 assert.equal(r.all(byType('li')).length,2);
 assert.equal(input().props['aria-activedescendant'],undefined,'no option is active until the arrows move');
 assert.equal(key('Enter'),false,'Enter without an active option submits the form as usual');
 key('ArrowDown');key('ArrowDown');
 assert.equal(input().props['aria-activedescendant'],r.all(byType('li'))[1].props.id);
 key('ArrowDown');
 assert.equal(input().props['aria-activedescendant'],r.all(byType('li'))[0].props.id,'the arrows wrap around');
 key('ArrowUp');
 assert.equal(input().props['aria-activedescendant'],r.all(byType('li'))[1].props.id);
 assert.equal(key('Enter'),true);
 assert.equal(value,'Dildora');
 assert.equal(input().props['aria-expanded'],false,'a taken value closes the list');
 r.fire(input(),'onChange',{currentTarget:{value:'Dildora '}});value='Dildora ';draw();
 assert.equal(input().props['aria-expanded'],true,'typing again opens it');
 r.fire(r.find(byType('Popover')),'onOpenChange',false);draw();
 assert.equal(input().props['aria-expanded'],false,'Escape or a click outside closes it');
 r.fire(input(),'onChange',{currentTarget:{value:'Dildora W'}});value='Dildora W';draw();
 r.fire(r.all(byType('li'))[0],'onClick');draw();
 assert.equal(value,'Dildora Wife');
 r.fire(input(),'onBlur',{});draw();
 assert.equal(input().props['aria-expanded'],false);
});

test('the hook reads names only while a rule dialog is open, from the server signed in and from the sample records in demo',()=>{
 const r=createRenderer();const asked=[];
 const {useTransactionNames}=r.load('hooks/use-transaction-names.ts',{'@/hooks/use-owner-resource':{useOwnerResource:(url,owner,enabled,revision,empty)=>{asked.push({url,owner,enabled,revision});return {data:enabled?{names:[{name:'Coffee',expense:2,income:0}]}:empty};}}});
 let result;
 const Probe=props=>{result=useTransactionNames(props.owner,props.demo,props.enabled,3,props.records);return null;};
 r.mount(React.createElement(Probe,{owner:'u1',demo:false,enabled:false,records:[]}));
 assert.deepEqual([result,asked.at(-1)],[[],{url:'/api/transaction-names',owner:'u1',enabled:false,revision:3}]);
 r.render(React.createElement(Probe,{owner:'u1',demo:false,enabled:true,records:[]}));
 assert.deepEqual(result,[{name:'Coffee',expense:2,income:0}]);
 r.render(React.createElement(Probe,{owner:null,demo:true,enabled:true,records:[tx('Bakery'),tx('Bakery')]}));
 assert.equal(asked.at(-1).enabled,false,'the sample workspace never asks the server');
 assert.deepEqual(result,[{name:'Bakery',expense:2,income:0}]);
});
