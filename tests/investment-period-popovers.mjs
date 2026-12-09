import test from 'node:test';
import assert from 'node:assert/strict';
import {loadTS} from './helpers/load-ts.mjs';

test('summary opens only one popup and ignores delayed closes from the previous popup',()=>{
 let active=null;
 const {InvestmentPeriodSummary}=loadTS('components/investment-period-summary.tsx',{
  react:{useState:()=>[active,update=>{active=update(active);}]},
  '@/components/language-provider':{useLanguage:()=>({t:value=>value,locale:'en'})},
  '@/components/ui/popover':{},
  '@/lib/investment-period':{investmentPeriodTotals:()=>({invested:100,expenses:20,income:30,missing:[]})},
 });
 const render=()=>InvestmentPeriodSummary({input:{currency:'USD'},start:'2026-09-01'}).props.children[0].props.children.flat().filter(Boolean);
 const initial=render();
 assert.deepEqual(initial.map(item=>item.props.open),[false,false,false]);
 initial[1].props.onOpenChange(true);
 assert.deepEqual(render().map(item=>item.props.open),[false,true,false]);
 initial[2].props.onOpenChange(true);
 assert.deepEqual(render().map(item=>item.props.open),[false,false,true]);
 initial[1].props.onOpenChange(false);
 assert.deepEqual(render().map(item=>item.props.open),[false,false,true]);
 initial[2].props.onOpenChange(false);
 assert.deepEqual(render().map(item=>item.props.open),[false,false,false]);
});

test('closing hover-opened details never draws a focus ring on the amount; keyboard focus inside still returns',()=>{
 const refs=[];
 const {InvestmentPeriodSummary}=loadTS('components/investment-period-summary.tsx',{
  react:{useState:()=>[null,()=>{}],useRef:initial=>{const ref={current:initial};refs.push(ref);return ref;},useEffect:()=>{}},
  '@/components/language-provider':{useLanguage:()=>({t:value=>value,locale:'en'})},
  '@/components/ui/popover':{Popover:'Popover',PopoverTrigger:'PopoverTrigger',PopoverContent:'PopoverContent'},
  '@/lib/investment-period':{investmentPeriodTotals:()=>({invested:100,expenses:20,income:30,missing:[]})},
 });
 const amount=InvestmentPeriodSummary({input:{currency:'USD'},start:'2026-09-01'}).props.children[0].props.children.flat().filter(Boolean)[0];
 const content=amount.type(amount.props).props.children[1].props.children[1].props;
 const event=()=>({prevented:false,preventDefault(){this.prevented=true;}});
 const open=event();content.onOpenAutoFocus(open);assert.equal(open.prevented,true);
 const hovered=event();content.onCloseAutoFocus(hovered);assert.equal(hovered.prevented,true);
 content.onOpenAutoFocus(event());content.onFocus();
 const focused=event();content.onCloseAutoFocus(focused);assert.equal(focused.prevented,false);
});

test('a repeated entry reads as one line with its count and date range, and opens to each dated entry',()=>{
 let open=false;
 const {DetailsGroupForTest}=(()=>{
  const mod=loadTS('components/investment-period-summary.tsx',{
   react:{useState:initial=>[initial===false?open:initial,update=>{open=typeof update==='function'?update(open):update;}],useRef:value=>({current:value}),useEffect:()=>{}},
   '@/components/language-provider':{useLanguage:()=>({t:(value,vars={})=>value.replace(/\{(\w+)\}/g,(_,key)=>vars[key]),locale:'en'})},
   '@/components/ui/popover':{Popover:'Popover',PopoverTrigger:'PopoverTrigger',PopoverContent:'PopoverContent'},
   '@/lib/investment-period':loadTS('lib/investment-period.ts'),
  });
  return {DetailsGroupForTest:mod.DetailsGroup};
 })();
 assert.ok(DetailsGroupForTest,'DetailsGroup is exposed for tests');
 const rows=[{name:'Debt for car',date:'2026-11-02',amount:23,category:'Debt'},{name:'Debt for car',date:'2026-11-27',amount:23,category:'Debt'}];
 const group={name:'Debt for car',rows,amount:46,from:'2026-11-02',to:'2026-11-27'};
 const text=node=>node==null||typeof node==='boolean'?'':typeof node!=='object'?String(node):Array.isArray(node)?node.map(text).join(''):text(node.props?.children);
 const render=()=>DetailsGroupForTest({group,money:value=>value===null?'—':'$'+value});
 let tree=render();
 const button=tree.props.children[0];
 assert.equal(button.props['aria-expanded'],false);
 assert.match(text(button),/Debt for car2 entries · 2 November 2026 – 27 November 2026\$46/);
 assert.equal(tree.props.children[1],false);
 button.props.onClick();
 tree=render();
 assert.equal(tree.props.children[0].props['aria-expanded'],true);
 const nested=tree.props.children[1].props.children;
 assert.equal(nested.length,2);
 assert.equal(nested[0].props.nested,true);
 // A single entry is an ordinary line, not a group.
 const single=DetailsGroupForTest({group:{...group,rows:[rows[0]],amount:23,to:group.from},money:String});
 assert.equal(single.props.row,rows[0]);
});
