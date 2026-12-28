import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {loadTS} from './helpers/load-ts.mjs';
import {stylesheet} from './helpers/stylesheet.mjs';

// Rules from the 5 October 2026 design review (.claude/skills/dr/references/cases.md).

const channel=value=>{value/=255;return value<=.03928?value/12.92:((value+.055)/1.055)**2.4};
const luminance=([r,g,b])=>.2126*channel(r)+.7152*channel(g)+.0722*channel(b);
const hslToRgb=(h,s,l)=>{s/=100;l/=100;const k=n=>(n+h/30)%12,a=s*Math.min(l,1-l);return [0,8,4].map(n=>255*(l-a*Math.max(-1,Math.min(k(n)-3,9-k(n),1))));};
const hex=value=>[1,3,5].map(i=>parseInt(value.slice(i,i+2),16));
const contrast=(a,b)=>{const [x,y]=[luminance(a),luminance(b)].sort((m,n)=>n-m);return (x+.05)/(y+.05);};

test('business marks keep their initial readable on every palette colour (COMP-019)',()=>{
 const {paletteColors,paletteColor,paletteInk}=loadTS('lib/business.ts');
 const css=fs.readFileSync('app/styles/foundation.css','utf8');
 const ink={light:hex(css.match(/--on-palette-light: (#[0-9a-f]{3,6})/)[1].replace(/^#(\w)(\w)(\w)$/,'#$1$1$2$2$3$3')),dark:hex(css.match(/--on-palette-dark: (#[0-9a-f]{6})/)[1])};
 for(const color of paletteColors){
  const [h,s,l]=paletteColor(color).match(/[\d.]+/g).map(Number);
  const ratio=contrast(hslToRgb(h,s,l),ink[paletteInk(color)]);
  assert.ok(ratio>=4.5,`${color}: ${ratio.toFixed(2)}`);
 }
 assert.equal(paletteInk('teal'),'dark');assert.equal(paletteInk('indigo'),'light');assert.equal(paletteInk('unknown'),paletteInk('slate'));
 const mark=renderToStaticMarkup(React.createElement(loadTS('components/presentation-foundation/business-mark.tsx').BusinessMark,{name:'amber co',color:'amber'}));
 assert.match(mark,/data-ink="dark"/);assert.match(mark,/>A</);
 assert.doesNotMatch(fs.readFileSync('app/styles/goal-setup-business.css','utf8'),/\.business-mark\{[^}]*color:#fff/);
});

test('a menu or dialog that finishes closing leaves focus in the dialog it opened, so nothing typed there is replaced (SHELL-035)',()=>{
 const {focusMovedOn,keepFocusInDialog,useReturnFocus}=loadTS('components/ui/return-focus.ts',{react:{...React,useState:initial=>[typeof initial==='function'?initial():initial],useRef:current=>({current})}});
 const previous=globalThis.document,previousElement=globalThis.HTMLElement,focused=[];
 globalThis.HTMLElement=function HTMLElement(){};
 const trigger=Object.assign(Object.create(globalThis.HTMLElement.prototype),{isConnected:true,closest:()=>null,focus:()=>focused.push('trigger')});
 const field=holdsTrigger=>({closest:selector=>selector==='[role=menu]'?null:{contains:target=>holdsTrigger&&target===trigger}});
 globalThis.document={activeElement:null,body:{},getElementById:id=>id==='add'?trigger:null};
 const closing=(prevented=false)=>({defaultPrevented:prevented,preventDefault(){this.defaultPrevented=true;},currentTarget:{getAttribute:()=>'add'}});
 try{
  const menuKeeps=active=>{globalThis.document.activeElement=active;const event=closing();keepFocusInDialog(event);return event.defaultPrevented;};
  assert.equal(menuKeeps(field(false)),true,'its item opened a dialog: focus stays there');
  assert.equal(menuKeeps(field(true)),false,'a menu inside a dialog gives focus back to its own button');
  assert.equal(menuKeeps(globalThis.document.body),false,'nothing opened: focus returns to the button');
  assert.equal(focusMovedOn(trigger,null),false);
  // A dialog that opens another as it closes (the ⌘K menu, then Add expense) leaves the new one alone too.
  globalThis.document.activeElement=trigger;const dialog=useReturnFocus();
  globalThis.document.activeElement=field(false);dialog.onCloseAutoFocus(closing());assert.deepEqual(focused,[]);
  globalThis.document.activeElement=field(true);dialog.onCloseAutoFocus(closing());assert.deepEqual(focused,['trigger']);
 }finally{globalThis.document=previous;globalThis.HTMLElement=previousElement;}
 assert.match(fs.readFileSync('components/ui/dropdown-menu.tsx','utf8'),/onCloseAutoFocus=\{event => \{ onCloseAutoFocus\?\.\(event\); keepFocusInDialog\(event\) \}\}/);
});

test('a dialog opened from state returns focus to whatever opened it (DLG-018, DLG-020)',()=>{
 const focused=[];
 const element=(name,extra={})=>Object.assign(Object.create(globalThis.HTMLElement.prototype),{isConnected:true,focus:()=>focused.push(name),closest:()=>null},extra);
 const previous=globalThis.document,previousElement=globalThis.HTMLElement;
 globalThis.HTMLElement=function HTMLElement(){};
 const opener=element('opener');
 globalThis.document={activeElement:opener,body:{},getElementById:()=>null};
 try{
  const {useReturnFocus}=loadTS('components/ui/return-focus.ts',{react:{...React,useState:initial=>[typeof initial==='function'?initial():initial],useRef:current=>({current})}});
  const event=()=>({defaultPrevented:false,preventDefault(){this.defaultPrevented=true;}});
  const first=event();useReturnFocus().onCloseAutoFocus(first);
  assert.deepEqual(focused,['opener']);assert.ok(first.defaultPrevented,'Radix does not then move focus elsewhere');
  // A dialog that handles focus itself keeps that choice.
  useReturnFocus(event=>event.preventDefault()).onCloseAutoFocus(event());
  assert.deepEqual(focused,['opener']);
  // An opener that has gone is skipped rather than focused.
  opener.isConnected=false;useReturnFocus().onCloseAutoFocus(event());
  assert.deepEqual(focused,['opener']);
  // A dialog that stays mounted while closed (ConfirmDialog) first renders with nothing focused; it reads the opener each time it opens.
  globalThis.document.activeElement=globalThis.document.body;
  const mounted=useReturnFocus();
  // Opened from a menu item (Add transaction › Add expense, a row's ⋯ › Delete): focus goes back to the menu's button.
  const trigger=element('menu button');
  globalThis.document.activeElement=element('menu item',{isConnected:false,closest:selector=>selector==='[role=menu]'?{getAttribute:()=>'radix-trigger'}:null});
  globalThis.document.getElementById=id=>id==='radix-trigger'?trigger:null;
  const opened=[];useReturnFocus(undefined,()=>opened.push(true)).onOpenAutoFocus(event());
  assert.deepEqual(opened,[true],'the dialog\'s own onOpenAutoFocus still runs');
  mounted.onOpenAutoFocus(event());mounted.onCloseAutoFocus(event());
  assert.deepEqual(focused,['opener','menu button']);
 }finally{globalThis.document=previous;globalThis.HTMLElement=previousElement;}
 for(const file of ['components/ui/dialog.tsx','components/ui/alert-dialog.tsx']){
  const source=fs.readFileSync(file,'utf8');
  assert.match(source,/onOpenAutoFocus=\{returnFocus\.onOpenAutoFocus\}\s+onCloseAutoFocus=\{returnFocus\.onCloseAutoFocus\}/,file);
  assert.match(source,/useReturnFocus\(onCloseAutoFocus, onOpenAutoFocus\)/,file);
 }
});

test('a zero net carries no tone, so it is never green (FMT-014, COMP-018)',()=>{
 const {signTone}=loadTS('components/presentation-foundation/tone.ts');
 assert.equal(signTone(0),undefined);assert.equal(signTone(5),'positive');assert.equal(signTone(-5),'negative');
 const inline=fs.readdirSync('components',{recursive:true}).filter(file=>/\.tsx$/.test(file)).filter(file=>/<\s*0\s*\?\s*'negative'\s*:\s*'positive'/.test(fs.readFileSync('components/'+file,'utf8')));
 assert.deepEqual(inline,[]);
});

test('holdings name their ticker ("0.141089 BTC"), say "1 unit" without one, and transaction rows name their amount and category',()=>{
 const t=(text,values={})=>text.replace(/\{(\w+)\}/g,(_,key)=>values[key]??key);
 const {unitCount,holdingQuantity,holdingTicker}=loadTS('lib/asset-movements.ts');
 assert.equal(unitCount(t,1,'en-US'),'1 unit');assert.equal(unitCount(t,0.55,'en-US'),'0.55 units');assert.equal(unitCount(t,1200,'en-US'),'1,200 units');
 // A quoted coin or share reads by its ticker, whatever name it was saved under; full precision, Latin digits.
 assert.equal(holdingQuantity(t,{kind:'Crypto',name:'Bitcoin'},0.141089,'en-US'),'0.141089 BTC');
 assert.equal(holdingQuantity(t,{kind:'Crypto',name:'Tether (USDT)'},1500,'en-US'),'1,500 USDT');
 assert.equal(holdingQuantity(t,{kind:'Crypto',name:'btc'},1,'en-US'),'1 BTC');
 assert.equal(holdingQuantity(t,{kind:'Stock',name:'AAPL'},12.5,'de-DE'),'12,5 AAPL');
 assert.equal(holdingQuantity(t,{kind:'Equity compensation',name:'MSFT'},40,'en-US'),'40 MSFT');
 // Without a ticker it stays in units; a metal keeps its weight.
 assert.equal(holdingQuantity(t,{kind:'Stock',name:'Family fund'},3,'en-US'),'3 units');
 assert.equal(holdingQuantity(t,{kind:'Crypto',name:'My own token'},1,'en-US'),'1 unit');
 assert.equal(holdingTicker({kind:'Precious metals',name:'Gold',metal:'XAU'}),null);
 assert.equal(holdingQuantity(t,{kind:'Precious metals',name:'Gold',metal:'XAU',metal_unit:'g'},100,'en-US'),'100 g');
 for(const file of fs.readdirSync('lib/locales')){const locale=JSON.parse(fs.readFileSync('lib/locales/'+file,'utf8'));assert.ok(locale['1 unit'],file);assert.match(locale['{quantity} {symbol}'],/\{quantity\}.*\{symbol\}|\{symbol\}.*\{quantity\}/,file);assert.match(locale['{weight} · Gain/loss {amount}'],/\{weight\}[\s\S]*\{amount\}|\{amount\}[\s\S]*\{weight\}/,file);}
 assert.match(fs.readFileSync('components/workspace/records-table.tsx','utf8'),/t\('\{weight\} · Gain\/loss \{amount\}', \{ weight: holdingQuantity\(t, r, r\.quantity, locale\)/);
 const {transactionRowLabel}=loadTS('components/transactions/transaction-row.tsx');
 assert.equal(transactionRowLabel('View details for Coffee',{kind:'Living expense',amount:35,currency:'USD',frequency:'Once'},'Groceries','en-US'),'View details for Coffee · −$35 · Groceries');
});

test('right-to-left pages: the served root carries the request direction and styles use logical sides (RTL-004, RTL-010)',()=>{
 const layout=fs.readFileSync('app/layout.tsx','utf8');
 assert.match(layout,/<html lang=\{language\} dir=\{directionOf\(language\)\}/);
 assert.match(layout,/accept-language/);
 for(const folder of ['auth','connect']){
  const {default:PublicLayout}=loadTS(`app/${folder}/layout.tsx`,{'@/components/visitor-hint':{VisitorHint:({children})=>React.createElement('section',{'data-visitor':''},children)}});
  assert.equal(renderToStaticMarkup(React.createElement(PublicLayout,null,'page')),'<section data-visitor="">page</section>');
 }
 for(const file of ['app/terms/page.tsx','app/privacy/page.tsx'])assert.match(fs.readFileSync(file,'utf8'),/<VisitorHint><LegalPage/);
 const css=stylesheet()+fs.readdirSync('components').filter(file=>file.endsWith('.module.css')).map(file=>fs.readFileSync('components/'+file,'utf8')).join('\n');
 assert.deepEqual(css.match(/(?<![\w-])(margin|padding|border)-(left|right)(?=[\s:-])|text-align:\s*(left|right)\b/g),null);
});

test('public card titles are one h1 at one size, and phone tab strips wrap (HEAD-012, TYPE-008, RESP-021)',()=>{
 for(const file of ['app/connect/telegram/page.tsx','app/connect/app/page.tsx','app/auth/telegram/page.tsx'])assert.match(fs.readFileSync(file,'utf8'),/<h1>\{t\(/,file);
 assert.match(fs.readFileSync('components/sign-in-screen.module.css','utf8'),/\.cardHeading h1\{font-size:var\(--type-display\)/);
 assert.match(fs.readFileSync('components/auth-showcase.tsx','utf8'),/<p className=\{styles\.showcaseTitle\}>/);
 const css=stylesheet();
 assert.match(css,/\.auth-page \.panel :is\(h1,h2\)\{font-family:var\(--font-display\);font-size:var\(--type-display\)/);
 assert.match(css,/@container content \(max-width:520px\)\{[^\n]*\.segmented\.page-tabs\{flex-wrap:wrap/);
 // The drawer's user link, hints, chevrons, account rows and goal templates are stilled with every other transition by
 // the one reduced-motion catch-all in motion.css (21 November 2026); MOT-001 below checks nothing escapes it.
 for(const selector of ['.user-link','.info-hint','.account-group>summary>svg','.account-list-row','.goal-setup-progress>span','.goal-template'])assert.match(css,new RegExp(selector.replace(/[.*+?^${}()|[\]\\>]/g,'\\$&')+'[,)]?[^{]*\\{[^}]*transition:'),selector);
 assert.match(css,/@media\(prefers-reduced-motion:reduce\)\{[^@]*\*,\*::before,\*::after\{transition:none!important\}/);
});

test('every transition and animation is switched off under reduced motion, by the same selector (MOT-001, MOT-005, MOT-008)',()=>{
 // Transitions: one catch-all in motion.css (21 November 2026) stills every element and its ::before/::after with
 // !important, so no rule wins over it by specificity or cascade order. `*` does not reach other pseudo-elements
 // (::-webkit-progress-value), so a transition on one needs its own reduced rule with the same selector.
 // Animations: some become a fade instead of stopping, so each still needs a reduced rule with exactly its selector;
 // a broader reduce rule (summary::before) loses to a more specific moving rule (summary:not(:has(svg))::before).
 const moving=new Map(),still=new Set(),important=[];
 let catchAll=false;
 for(const file of fs.readdirSync('app/styles').filter(name=>name.endsWith('.css'))){
  const css=fs.readFileSync('app/styles/'+file,'utf8').replace(/\/\*[\s\S]*?\*\//g,'');
  const stack=[];let buffer='';
  for(const ch of css){
   if(ch==='{'){stack.push(buffer.trim());buffer='';continue;}
   if(ch==='}'){const selector=stack.pop(),body=buffer,media=stack.join(' ');buffer='';
    if(selector&&!selector.startsWith('@')){
     const reduce=/reduced-motion:\s*reduce/.test(media);
     if(reduce&&selector.replace(/\s+/g,'')==='*,*::before,*::after'&&/transition:none!important/.test(body))catchAll=true;
     if(!reduce&&/transition\s*:[^;]*!important/.test(body))important.push(selector);
     for(const one of selector.split(',').map(part=>part.trim().replace(/\s+/g,' '))){
      if(reduce){
       if(/transition\s*:\s*none/.test(body))still.add('transition '+one);
       if(/animation\s*:\s*(?:none|fade-only\b)/.test(body))still.add('animation '+one);
      }else if(!/reduced-motion/.test(media))for(const kind of ['transition','animation']){
       if(!new RegExp(`(?:^|;)\\s*${kind}\\s*:\\s*(?!none)[^;]+`).test(body))continue;
       const reached=kind==='transition'&&!/::(?!before\b|after\b)[\w-]/.test(one);
       if(!reached)moving.set(kind+' '+one,file);
      }
     }
    }
    continue;}
   if(ch===';'&&!stack.length)buffer='';else buffer+=ch;
  }
 }
 assert.ok(catchAll,'motion.css stills every transition under reduced motion');
 assert.deepEqual(important,[],'no moving transition is !important, so none can beat the catch-all');
 assert.ok(moving.size>5,'the parser finds the moving animations');
 assert.ok(moving.has('transition .goal-target-progress::-webkit-progress-value'),'the parser finds transitions the catch-all cannot reach');
 assert.deepEqual([...moving].filter(([selector])=>!still.has(selector)),[]);
 // A press never moves either: every :active scale reads the press tokens, which reduced motion sets to 1.
 const all=stylesheet();
 assert.deepEqual(all.match(/:active[^{]*\{[^}]*transform:scale\((?!var\(--press(?:-wide)?\)\))[^)]*\)/g),null,'every press scale is a token');
 assert.match(all,/@media\(prefers-reduced-motion:reduce\)\{[^@]*:root\{--press:1;--press-wide:1\}/);
 assert.match(all,/--press: \.97;\s*--press-wide: \.985;/);
});

test('panel links keep a 44px touch target (RESP-004, RESP-024)',()=>{
 const css=stylesheet();
 const coarse=css.slice(css.indexOf('@media(pointer:coarse){\n /* One floor'));
 assert.match(coarse,/\.panel-title :is\(a,\[data-variant=link\]\),\.panel-link\{display:inline-flex;align-items:center;min-height:44px\}/,'the same selector as the 24px rule in shell.css, so it wins');
});

test('names, chips and filters show their text instead of an ellipsis (LIST-018, LIST-019, RESP-023)',()=>{
 const css=stylesheet();
 // Transactions: the summary moves above the list before the list gets too narrow for owner, category and business chips.
 assert.match(css,/@container content \(max-width:1100px\)\{\.transactions-layout\{grid-template-columns:minmax\(0,1fr\)\}\.transactions-summary\{position:static;order:-1\}\.transactions-summary \.budget-left-summary\{display:grid;grid-template-columns:repeat\(auto-fit,minmax\(8rem,1fr\)\)/);
 // Record names and their detail line wrap.
 assert.match(css,/\.record-name strong\{[^}]*white-space:normal;overflow-wrap:break-word\}/);
 assert.match(css,/\.record-name small\{[^}]*white-space:normal;overflow-wrap:break-word\}/);
 // `anywhere` lets a table shrink the name column to one letter wide ("Mortg / age"); a minimum width keeps it readable.
 assert.doesNotMatch(css,/\.record-name[^{]*\{[^}]*overflow-wrap:anywhere/);
 // Record tables keep their columns and scroll sideways when they do not fit, with the name column frozen and at least 13rem wide;
 // no script measures them (that flickered). A phone shows each record as a two-line card.
 assert.doesNotMatch(fs.readFileSync('components/workspace/records-table.tsx','utf8'),/useColumnsFit/);
 assert.match(css,/\.records :is\(th,td\):first-child\{position:sticky;inset-inline-start:0;z-index:1;min-width:13rem;/);
 assert.match(css,/@container content \(max-width:560px\)\{\n \.records table thead/);
 assert.match(css,/\.records table td:first-child\{position:static;flex:1 1 max\(12rem,calc\(100% - 10rem\)\)/,'name and value share the card\'s first line');
 assert.match(css,/\.records table tbody tr::after\{content:"";order:1;flex-basis:100%;height:0\}/,'the category always starts the second line');
 assert.doesNotMatch(css,/\.record-name (?:strong|small)\{[^}]*text-overflow:ellipsis/);
 // Record filters: one line of Search, Sort and Filters; on a narrow page the search takes its own line, never a squeeze.
 assert.match(css,/\.record-filter-bar\{display:flex;align-items:center;gap:8px;min-width:0\}/);
 assert.match(css,/@container content \(max-width:720px\)\{\n \.record-filter-bar\{flex-wrap:wrap\}\n \.record-filter-search\{flex-basis:100%\}/);
 assert.doesNotMatch(css,/@media\(max-width:1200px\)\{\.workspace \.content \.records \.record-filters/,'a window-width guess, not the page width');
 // A loan, debt or mortgage leads with Record payment; its tracker waits in the ⋯ menu.
 const table=fs.readFileSync('components/workspace/records-table.tsx','utf8');
 assert.match(table,/trackedKinds\.includes\(r\.kind\) && !paidByPayment\(r\) && <Button/);
 assert.match(table,/trackedKinds\.includes\(r\.kind\) && paidByPayment\(r\) && \{ label: t\('Tracker'\)/);
});

test('budget rows never hide Actual: it moves under the name with its label when the row is narrow (LIST-020)',()=>{
 const css=stylesheet();
 assert.doesNotMatch(css,/\.budget-row>\.budget-cell:nth-child\(3\)\{display:none\}/);
 assert.match(css,/\.budget-row\{--budget-actions:28px;--budget-grip:20px;display:grid;grid-template-columns:var\(--budget-grip\) minmax\(9rem,3fr\) minmax\(88px,2fr\) repeat\(3,minmax\(104px,1fr\)\)/,'the name keeps 9rem before the figures grow');
 assert.doesNotMatch(css,/budget-category-name[^{]*\{[^}]*(?:overflow-wrap:anywhere|text-overflow:ellipsis)/,'names wrap at spaces');
 // Cells are placed by name, so a row with a handle and one without keep their figures in the same columns.
 assert.match(css,/grid-template-areas:"grip name state planned actual remaining end"/);
 for(const [cell,area] of [['.budget-row>.drag-handle','grip'],['.budget-state','state'],['.budget-planned','planned'],['.budget-actual','actual'],['.budget-remaining','remaining']])assert.ok(css.includes(`\n${cell}{grid-area:${area}}`),cell);
 assert.match(css,/@container content \(max-width:700px\)\{[^\n]*\.budget-row>\.budget-actual\{grid-area:planned;justify-self:start;[^}]*text-align:start;white-space:nowrap\}\.budget-row>\.budget-actual::before\{content:attr\(data-label\) " "\}/,'Actual keeps its label at the start of the Planned line');
 assert.match(css,/@container content \(max-width:700px\)\{[^\n]*\.budget-row>\.budget-planned\[data-label\]::before\{content:attr\(data-label\)/,'and Planned carries its own once the column names go');
 const rows=fs.readFileSync('components/budget/budget-rows.tsx','utf8');
 assert.equal((rows.match(/className="budget-cell budget-actual" data-label=\{t\('Actual'\)\}/g)||[]).length,3,'group, category and total rows label their Actual');
 // On a phone a record card keeps its actions whole: a table cell width of 1% must not squeeze them into a sliver.
 assert.match(css,/\.records table td:last-child\{order:4;flex:1 0 100%;width:auto;padding:0\}/,'actions on their own line on every card (LIST-022)');
});

test('cards line up on one edge, and summary tables keep their figures together (LIST-021, LIST-023)',()=>{
 const css=stylesheet();
 // The table's 24px first and last cell padding stays out of a record card; the second line starts under the name text.
 assert.match(css,/\.records table td:first-child\{position:static;flex:1 1 max\(12rem,calc\(100% - 10rem\)\);min-width:0;padding:0;/);
 assert.match(css,/\.records table td:nth-child\(2\)\{order:2;display:flex;flex-wrap:wrap;flex:0 1 auto;min-width:0;gap:6px;margin-inline-start:56px\}/,'category chips wrap first');
 assert.match(css,/\.records table td:nth-child\(3\)\{order:3;flex:1 0 auto;max-width:100%;/,'a date keeps its own width beside the category (it once collapsed to 8px and spilled out of the card)');
 // A visually hidden header is a block, so its overflow:hidden applies; table sections ignore it and widened the card scroller by 26px.
 for (const table of ['.records table thead','.upcoming-section thead','.stack-table thead','.label-table thead']) assert.match(css,new RegExp(table.replace(/[.]/g,'\\.')+'\\{position:absolute;display:block;'),table);
 // Summary tables (Income this month): name across two lines, figures side by side on the right.
 assert.match(css,/\.stack-table tbody tr\{display:grid;grid-template-columns:minmax\(0,1fr\) auto auto;/);
 assert.match(css,/\.stack-table tbody td:first-child\{grid-row:1\/3;/);
 assert.match(css,/\.stack-table tbody td:nth-child\(n\+3\)\{grid-row:2;/);
 assert.doesNotMatch(css,/\.stack-table tbody td:nth-child\(n\+3\)\{grid-column:1\/-1/,'no figure on a line of its own beside empty space');
});

// Rules from the 6 October 2026 review in 100 viewports (280 to 3840 px, light and dark, English, Arabic and German).
test('pages and dialogs never grow wider than the screen, and fit short screens (RESP-025, DLG-021, DLG-022, RESP-026, RESP-029)',()=>{
 const css=stylesheet(),dialog=fs.readFileSync('components/ui/dialog.tsx','utf8');
 // A grid with an implicit `auto` column grows to its widest child: German category names made Investments 1100px wide in a 1024px window.
 assert.match(css,/\.asset-dashboard\{[^}]*display:grid;grid-template-columns:minmax\(0,1fr\)/);
 assert.match(css,/\.segmented\.asset-category-filters\{flex-wrap:wrap;overflow:visible\}/);
 // Every dialog: one column that cannot outgrow it, a height within the screen, and its own scroll (Customize was cut off on phones).
 assert.match(dialog,/<div data-slot="dialog-body">\{children\}<\/div>/);
 assert.match(css,/\{--dialog-width:560px;position:fixed;[^}]*width:calc\(100vw - 2 \* var\(--dialog-edge\)\);max-width:var\(--dialog-width\);max-height:calc\(100dvh - 2 \* var\(--dialog-edge\)\);overflow:hidden;/);
 assert.match(css,/\[data-slot=dialog-body\]\{flex:1 1 auto;min-height:0;display:grid;grid-template-columns:minmax\(0,1fr\);[^}]*overflow-y:auto;/);
 assert.match(css,/\.expense-mode-tabs>\[data-slot="tabs-list"\]\{[^}]*height:auto;[^}]*flex-wrap:wrap/,'Plan, Expense and Debt or mortgage wrap at 280px');
 assert.match(fs.readFileSync('components/sign-in-screen.module.css','utf8'),/\.legal\{display:flex;flex-wrap:wrap/,'Terms and Privacy wrap in German at 280px');
 assert.match(fs.readFileSync('components/sign-in-screen.module.css','utf8'),/\.header>:first-child\{min-width:0\}\.header :global\(\.brand small\.block\)\{white-space:normal\}/,'the theme toggle stays on a 280px screen');
 // Record forms and the cash account field: a long option ("Everyday checking · $14,200") or source name never widens the dialog.
 assert.match(css,/\.record-form\{display:grid;grid-template-columns:minmax\(0,1fr\);/);
 assert.match(css,/\.cash-account-field\{display:grid;grid-template-columns:minmax\(0,1fr\);/);
 // Any dialog: a long option or a link label never widens it; the Customize buttons wrap (seen in German at 280–393px).
 assert.match(css,/\[data-slot=dialog-content\] \[data-slot="native-select-wrapper"\]\{width:100%;min-width:0\}/);
 assert.match(css,/\[data-slot=dialog-content\] form :is\(div,label\):not\(\[class\*="min-w-"\]\)\{min-width:0\}/);
 assert.match(css,/\[data-slot=dialog-content\] :is\(\[data-variant=link\],\.panel-link\)\{max-width:100%;height:auto;white-space:normal/);
 assert.match(css,/\.customize-footer\)\{position:sticky;[^}]*display:flex;flex-wrap:wrap;/);
 // Net worth and debt sit side by side only while both figures fit (Arabic at 280px cut "202,800 US$").
 assert.match(css,/\.portfolio-summary-metrics\{display:flex;/);
 assert.match(fs.readFileSync('components/ui/sidebar.tsx','utf8'),/SIDEBAR_WIDTH_MOBILE = "min\(18rem, 85vw\)"/);
 assert.match(css,/\.goal-setup-steps\{display:flex;flex-wrap:wrap;/,'the add-goal steps wrap so Close stays on screen');
});

test('switches, chips and names show their whole text (SCR-085, LIST-024, LIST-025, LIST-007)',()=>{
 const css=stylesheet();
 assert.match(css,/\.budget-left-tabs\{display:flex;width:100%;flex-wrap:wrap;overflow:visible\}/,'Summary, Income and Expenses never scroll');
 // Account cards are one compact line, icon, name and balance; the balance wraps under the name by itself
 // when the line is full, so the name keeps at least 7rem and never breaks between letters.
 assert.match(css,/\.account-list-row\{display:flex;flex-wrap:wrap;align-items:center;/);
 assert.match(css,/\.account-list-amount\{display:grid;justify-items:end;margin-inline-start:auto;max-width:100%;[^}]*white-space:nowrap\}/);
 assert.match(css,/\.account-list-name\{flex:1 1 7rem;min-width:0;font-weight:600;overflow-wrap:anywhere\}/);
 assert.match(css,/\.account-rows\{display:grid\}/);
 // The reorder handle is always there to find: quiet at rest, full under the pointer, focus or touch.
 assert.match(css,/\.account-sortable-row>\.drag-handle\{position:absolute;top:50%;inset-inline-start:10px;[^}]*opacity:\.45;/);
 assert.match(css,/\.account-group>summary\{display:flex;flex-wrap:wrap;/);
 // Transaction chips keep their equal columns, and a long name wraps inside its column.
 for(const chip of ['.transaction-category>span:last-child','.transaction-business>span:last-child','.report-transaction-list>li>*>span:nth-child(2)>*']){
  const rule=css.match(new RegExp(chip.replace(/[.*+?^${}()|[\]\\>]/g,'\\$&')+'\\{([^}]*)\\}'))?.[1];
  assert.ok(rule,chip);assert.doesNotMatch(rule,/ellipsis|nowrap/,chip);
 }
});

test('dark tooltips and menus stay readable, touch fields do not zoom, and primitives speak the page language (THEME-011, A11Y-016, RESP-027, RESP-028, RTL-004, TOK-010)',()=>{
 const css=stylesheet(),modules=fs.readdirSync('components').filter(file=>file.endsWith('.module.css')).map(file=>fs.readFileSync('components/'+file,'utf8')).join('\n');
 // Recharts writes a white background inline; with the dark theme's light text it read 1.12:1.
 assert.match(css,/\.recharts-default-tooltip \{[^}]*color: var\(--popover-foreground\); background: var\(--popover\) !important;/);
 assert.match(css,/\.recharts-default-tooltip \.recharts-tooltip-item \{ color: var\(--popover-foreground\) !important; \}/,'rows are never drawn in the series colour (1.31:1 in dark)');
 const menu=fs.readFileSync('components/ui/dropdown-menu.tsx','utf8');
 assert.doesNotMatch(menu,/text-destructive/,'red on the dark menu was 3.37:1');assert.match(menu,/data-\[variant=destructive\]:text-\(--negative\)/);
 const coarse=css.slice(css.indexOf('/* One floor for every tappable control'));
 assert.match(coarse,/:is\(input:not\(\[type=checkbox\],\[type=radio\],\[type=range\]\),select,textarea\)\{font-size:var\(--type-body\)!important\}/);
 assert.match(coarse,/\.nav-item,\.user-link,\.brand-compact\{min-height:44px!important\}/);
 assert.match(css,/\.auth-page \.panel>a\{display:inline-flex;align-items:center;min-height:44px;/);
 // Positions mirror in Arabic: only a centred toast (left:50%) and a full-screen sheet (left:0) keep a physical side.
 assert.deepEqual((css+modules).match(/(?<![\w-])right:\s*-?\d/g),null);
 assert.deepEqual((css+modules).match(/(?<![\w-])left:\s*(?!0[;}]|50%)-?\d/g),null);
 assert.doesNotMatch(css+modules,/font-size:10px/);
 // Close, the drawer's name and Toggle Sidebar are translated; no English-only description is read out.
 for(const file of ['components/ui/dialog.tsx','components/ui/sheet.tsx'])assert.match(fs.readFileSync(file,'utf8'),/<span className="sr-only">\{label\("Close"\)\}<\/span>/);
 const sidebar=fs.readFileSync('components/ui/sidebar.tsx','utf8');
 assert.match(sidebar,/<SheetTitle>\{label\("Menu"\)\}<\/SheetTitle>/);assert.doesNotMatch(sidebar,/Displays the mobile sidebar/);
 const {useUiLabel}=loadTS('components/ui/ui-label.ts',{react:{...React,useContext:()=>null}});
 assert.equal(useUiLabel()('Close'),'Close','without a provider a primitive falls back to English instead of throwing');
});

test('Reports keeps the 8 October 2026 review fixes (SCR-095, SCR-096, HEAD-011, TOK-013)', () => {
 const reports=fs.readFileSync('components/business-reports.tsx','utf8'),filters=fs.readFileSync('components/reports/report-filters.tsx','utf8'),css=stylesheet();
 assert.doesNotMatch(reports,/minWidth=\{columns/,'the Sankey width follows its labels and columns, not a fixed guess');
 assert.match(reports,/<PanelTitle title=\{t\('Transactions'\)\} count=\{<Count/,'the transactions panel opens with PanelTitle and a Count pill');
 assert.doesNotMatch(reports,/budget-left-empty/,'report charts use EmptyState');
 // Since 21 October 2026 the period is a month, quarter or year between arrows, not a free date range.
 assert.match(filters,/<Segmented label=\{t\('Interval'\)\}/,'the interval is a Segmented switch');
 assert.match(filters,/className="budget-month-nav"[\s\S]*<ChevronLeft[\s\S]*intervalLabel\([\s\S]*<ChevronRight[\s\S]*<TodayButton/,'the period sits between the arrows, labelled by the chart kit, with Today beside it');
 assert.doesNotMatch(filters,/DateRangePicker/,'no free date range');
 assert.doesNotMatch(filters,/NativeSelect/);
 assert.doesNotMatch(css,/\.business-mark[^{]*\{[^}]*border-radius:\d+px/,'business marks round in proportion to their size');
 const {sankeyColumns,sankeyMinWidth}=loadTS('lib/sankey-labels.ts');
 const flows={nodes:[{name:'a'},{name:'b'},{name:'c'},{name:'d'}],links:[{source:0,target:2,value:1},{source:1,target:2,value:1},{source:2,target:3,value:1}]};
 assert.equal(sankeyColumns(flows),3);assert.equal(sankeyMinWidth(flows,{left:150,right:140}),570);assert.equal(sankeyMinWidth(flows,{left:150,right:140,middle:180}),698,'a long middle label widens its gap');
});

test('every Sankey keeps room for its columns on a phone and scrolls instead of squeezing them (17 October 2026)', () => {
 // On Cash flow the label margins took the whole phone width: the flows bent into blobs and the middle label ran over the bars.
 for(const file of ['components/cash-flow-sankey.tsx','components/reports/business-sankey.tsx']){
  const source=fs.readFileSync(file,'utf8'),charts=source.match(/<ResponsiveContainer[^>]*>\s*<Sankey/g)??[];
  assert.ok(charts.length,file+' draws a Sankey');
  for(const chart of charts)assert.match(chart,/minWidth=\{sankeyMinWidth\(/,file+': the Sankey sets its narrowest width from its labels and columns');
 }
 const {sankeyMinWidth}=loadTS('lib/sankey-labels.ts');
 const flows={nodes:[{name:'Salary'},{name:'Rent income'},{name:'Income'},{name:'Savings'},{name:'Charity'}],links:[{source:0,target:2,value:5},{source:1,target:2,value:1},{source:2,target:3,value:4},{source:2,target:4,value:2}]};
 assert.ok(sankeyMinWidth(flows,{left:150,right:150,middle:130})>375,'a three-column Sankey with long labels is wider than a phone, so it scrolls');
});

test('the 9 October 2026 full review fixes stay fixed (SCR-097…SCR-104, HEAD-016, DLG-023, COMP-040, A11Y-017)', () => {
 const css=stylesheet(),read=file=>fs.readFileSync(file,'utf8');
 // Names and goal meta lines wrap instead of ellipsising (LIST-007).
 assert.match(css,/\.goal-row-line>strong:first-child\{flex:1 1 8rem;min-width:0;font-size:var\(--type-body\);font-weight:500;overflow-wrap:break-word\}/);
 assert.match(css,/\.goal-row-meta>span:first-child>span:last-child\{min-width:0;overflow-wrap:break-word\}/);
 assert.match(css,/\.recurring-edit\{[^}]*overflow-wrap:break-word/);assert.doesNotMatch(css,/\.recurring-edit\{[^}]*text-overflow:ellipsis/);
 assert.match(css,/\.transaction-merchant strong\{overflow-wrap:break-word;/);
 // Stacked recurring rows: the progress line shrinks to its column instead of running under the actions.
 assert.match(css,/\[data-layout=stacked\]>\.recurring-row>\.progress-line\{min-width:0;/);
 // The phone top bar wraps a long title (the greeting) rather than cutting it mid-letter; the h1 is a flex box, so ellipsis never applied.
 assert.match(css,/@media\(max-width:640px\)\{[^}]*\}[^@]*\.topbar-page-title h1\{white-space:normal;/);
 // The dashboard income table fits its card: headers wrap, amounts end-aligned.
 assert.match(css,/\.comparison-table th\{text-align:start;white-space:normal;/);assert.match(css,/\.comparison-table :is\(th,td\):not\(:first-child\)\{text-align:end\}/);
 // Small figure tables become labelled cards on a phone.
 assert.match(css,/\.label-table tbody td\[data-label\]::before\{content:attr\(data-label\)/);
 assert.match(read('components/portfolio-allocation-plan.tsx'),/<table className="label-table allocation-table">/);
 // Reminders: the explanation is behind the ⓘ, not a grey sentence under the heading.
 assert.match(read('components/reminder-panel.tsx'),/<PanelTitle title=\{t\('Reminders'\)\} hint=/);
 // Form dialogs keep their explanation behind the ⓘ and read it to screen readers only.
 for(const file of ['components/stop-schedule-dialog.tsx','components/investment-comparison-settings.tsx','components/financial-review.tsx','components/investment-tracker.tsx','components/transaction-tools-panel.tsx','components/income-sources-panel.tsx','components/planning/goals-page.tsx','components/planning/statement-reconciliation.tsx','components/planning/corporate-event-dialog.tsx','components/planning/holding-account-dialog.tsx','components/transaction-details-dialog.tsx','components/planning/accounts/add-account-dialog.tsx','components/account-owners-dialog.tsx','components/record-dialog/heading.tsx'])
  assert.doesNotMatch(read(file),/<DialogDescription>/,file);
 // Disabled controls say why.
 assert.match(read('components/cash-forecast.tsx'),/title=\{amount > 0 \? undefined : t\('Enter an amount greater than zero\.'\)\}/);
 assert.match(read('components/settings/add-category-dialog.tsx'),/title=\{name\.trim\(\) \? undefined : t\('Enter a name\.'\)\}/);
 assert.match(read('components/planning/goal-forecast.tsx'),/aria-describedby=\{`\$\{id\}-status`\} onClick=\{savePlan\}/);
 assert.match(read('components/import-history.tsx'),/batch\.result\.added>0&&<Button type="button" disabled=\{busy\}/,'an import that added nothing offers no Undo');
 // Full-screen steppers start on the step's question, and a standalone access page has its one h1.
 for(const file of ['components/planning/goal-setup-flow.tsx','components/business-setup-flow.tsx'])assert.match(read(file),/onOpenAutoFocus=\{focusStep\}[\s\S]*ref=\{stepRef\}/,file);
 assert.match(read('components/email-link-card.tsx'),/<AuthPage brand=\{brand\} preferences=\{preferences\} title=\{reset \? 'Change password' : 'Account access'\}/,'the emailed-link page has its one h1, from the sign-in frame');assert.match(read('components/account-access-panel.tsx'),/<h2>\{t\(mode==='add_email'/);
 assert.doesNotMatch(read('components/onboarding-screen.tsx'),/htmlFor="onboarding-target"/,'the target amount keeps its wrapping label');
});

test('the 9 October 2026 follow-up stays fixed (THEME-009, MOT-001, MOT-005, A11Y-019, RESP-018)', () => {
 const css=stylesheet(),read=file=>fs.readFileSync(file,'utf8');
 // The theme follows the device until the person picks one with the toggle.
 assert.match(read('components/theme-provider.tsx'),/defaultTheme="system" enableSystem storageKey="hoggish-theme"/);
 // The landing hero and pillar buttons stand still under reduced motion.
 assert.match(read('components/landing-page.module.css'),/@media\(prefers-reduced-motion:reduce\)\{[^@]*\.page \.pillars\{animation:none\}\.pillarList button\{transition:none\}/);
 // Every P&L drill button is named after its row (and its business), through ids safe for category names with spaces.
 const reports=read('components/reports/profit-loss-table.tsx');
 assert.match(reports,/rowId = \(key: string\) => `\$\{idBase\}\$\{encodeURIComponent\(key\)\}`/);
 assert.match(reports,/className="pnl-drill" id=\{rowId\(key\) \+ ":drill"\} aria-label=\{t\('Show transactions'\)\} aria-labelledby=/);
 // Small report-row controls keep their size but take a 44px tap on touch screens.
 assert.match(css,/:not\([^)]*\.pnl-toggle,\.pnl-drill,\.report-drill>button[^)]*\)\{min-height:44px!important\}/);
 assert.match(css,/:is\(\.pnl-toggle,\.pnl-drill\)::after\{content:"";position:absolute;inset:-11px\}/);
 assert.match(css,/\.report-drill>button::after\{content:"";position:absolute;inset:-12px\}/);
});

test('budget History reads on every bar and fits the window; the Year view marks this month (SCR-106 to SCR-110)',()=>{
 const css=stylesheet();
 assert.match(css,/\.budget-history-bars>li>div>i\{[^}]*border-top:2px dashed var\(--foreground\);box-shadow:0 0 0 1px var\(--card\)\}/,'the plan mark is ink with a card edge');
 assert.match(css,/\.budget-history-bars>li>div>span\{[^}]*background:var\(--muted-foreground\)\}/,'expense bars use the AA grey');
 assert.doesNotMatch(css,/\.budget-history-bars>li\[data-current\]>div>span\{opacity/,'the current bar is not dimmed');
 assert.match(css,/\.budget-history-popover\{[^}]*max-height:var\(--radix-popover-content-available-height\);overflow-y:auto/);
 assert.match(css,/@media\(pointer:coarse\)\{\.budget-history-forward\{min-height:44px\}\}/);
 assert.match(fs.readFileSync('components/budget/planned-input.tsx','utf8'),/className="budget-history-popover"[^>]*collisionPadding=\{16\}/);
 assert.match(css,/\.budget-year \[data-current\]\{background-image:/);
 const screen=fs.readFileSync('components/budget/budget-year.tsx','utf8');
 assert.equal((screen.match(/'data-current': months\[position\] === current/g)||[]).length,2,'category and overall cells mark the current month');
});

// 10 October 2026 size sweep (`.claude/skills/dr/scripts/size-sweep.mjs`): rows at 280–375 px squeezed names to one letter a line,
// covered them with fields and buttons, and ellipsised account names.
test('narrow rows keep names whole and never stack controls on them (RESP-030, RESP-031, RESP-041)',()=>{
 const css=stylesheet();
 const rule=selector=>{const at=css.indexOf(selector+'{');assert.ok(at>=0,`${selector} exists`);return css.slice(at,css.indexOf('}',at));};
 // Figures never break between digits; names and account lines wrap at spaces instead of being cut with an ellipsis.
 assert.doesNotMatch(rule('.portfolio-headline strong'),/overflow-wrap:anywhere/);
 for(const selector of ['.transaction-merchant small','.report-business-name>span:last-child','.goal-funding-figures>.goal-funding-share>dt']) assert.doesNotMatch(rule(selector),/text-overflow:ellipsis|white-space:nowrap/,selector);
 // A flow bar's label may wrap inside its column instead of running under the amount (the share bars it replaced
 // were removed with the old Cash flow report, November 2026).
 assert.doesNotMatch(rule('.flow-bar-name>span:last-child'),/min-width:max-content/);
 assert.match(rule('.flow-bar-name>span:last-child'),/min-width:0;overflow-wrap:break-word/);
 // Names keep a minimum beside their figures; the figures move to the next line below it.
 assert.match(rule('.goal-row-line>strong:first-child'),/flex:1 1 8rem/);
 assert.match(rule('.goal-row-line'),/flex-wrap:wrap/);
 assert.match(rule(' .records table td:first-child'),/flex:1 1 max\(12rem/);
 // Phone layouts: summary-table names, budget rows, business cards and recurring actions each take their own line.
 assert.match(css,/@container content \(max-width:420px\)\{\s*\.stack-table tbody td:first-child\{grid-row:1;grid-column:1\/-1\}/);
 assert.match(css,/@container content \(max-width:700px\)\{\.budget-row\{grid-template-columns:var\(--budget-grip\) minmax\(0,1fr\) auto var\(--budget-actions\);grid-template-areas:"grip name remaining end" "\. state state state" "\. planned planned planned"/);
 // The row menu has its own last column on every width, after Remaining.
 assert.match(css,/repeat\(3,minmax\(104px,1fr\)\) var\(--budget-actions\);grid-template-areas:"grip name state planned actual remaining end"/);
 // On touch the ⋯ column is as wide as the 44px ⋯ button, so it never covers Remaining, and the handle column as wide as the handle.
 assert.match(css,/@media\(pointer:coarse\)\{\.budget-row\{--budget-actions:44px;--budget-grip:32px\}\}/);
 assert.match(css,/@container recurring \(max-width:340px\)\{[^\n]*\.row-actions\{grid-area:3\/1\/4\/4\}/);
 // Long compound words in other languages hyphenate instead of overflowing a phone column (German budget and recurring rows).
 assert.match(css,/:root:not\(:lang\(en\)\) body\{hyphens:auto;hyphenate-limit-chars:12 5 5\}/);
 // Popovers never start above the screen or run past its bottom; menu items take the 44px touch floor (DLG-024).
 assert.match(css,/:where\(\[data-slot=popover-content\]\)\{max-height:var\(--radix-popover-content-available-height\);overflow-y:auto/);
 assert.match(css,/:is\(button,\[role=button\],\[role=tab\],\[role\^=menuitem\],/);
});

// Investments padding review, 3 November 2026 (SCR-127–SCR-130).
test('Investments spacing: allocation rows inset evenly, filters clear the cards, cards in a row share their lines, holding actions inline (SCR-127–SCR-130, SCR-134)',()=>{
 const css=stylesheet();
 assert.match(css,/\.portfolio-summary-allocation \.allocation-option\{[^}]*width:calc\(100% \+ 16px\);padding:8px;margin:0 -8px/,'the hover row bleeds 8px both sides, so the share ends at the list edge');
 assert.match(css,/\.portfolio-summary-allocation \.overview-list li\{display:block;padding:2px 0;/,'no list padding stacked on the row padding');
 assert.match(css,/\.portfolio-allocation-body:has\(\.overview-list>li:nth-child\(7\)\)\{align-items:start\}/);
 assert.match(css,/\.asset-category-filters\{margin-bottom:16px\}/);
 assert.match(css,/\.asset-card-grid:not\(\.asset-layout-list\)>\.asset-card\{display:grid;grid-row:span 6;grid-template-rows:subgrid;row-gap:0;margin-bottom:16px\}/,'cards in a row share their lines (SCR-134)');
 assert.match(css,/\.asset-card-grid:not\(\.asset-layout-list\):has\(>\.asset-card\)\{row-gap:0;align-items:stretch;margin-bottom:-16px\}/);
 for(const [part,row] of [['facts',3],['share',4],['details',5],['actions',6]])assert.match(css,new RegExp(`>\\.asset-card>\\.asset-card-${part}\\{grid-row:${row}\\}`),`${part} keeps its row when a line above is missing`);
 // An account's holdings are one line each, the actions behind ⋯ on that line (14 December 2026).
 assert.match(css,/\.asset-account-holdings>li\{display:grid;grid-template-columns:auto minmax\(0,1fr\) auto auto;/,'icon, name, value and ⋯ share one line');
 assert.match(css,/\.asset-account-empty\{display:flex;flex:1;/,'an empty account fills its details row with its panel');
});

// Full review, 3 November 2026 (SCR-131–SCR-133, COMP-049, DLG-033, DLG-034, TOK-018).
test('phone goal rows, transaction labels, square icon buttons, dialog Close and hint fit, filter options, colour tokens (3 November 2026)',()=>{
 const css=stylesheet();
 // Budget contribution rows at 320 px and below: the name takes its own line (it ran under $2,000 in an 82px track).
 assert.match(css,/@container content \(max-width:340px\)\{[^\n]*\.budget-contribution-row\{grid-template-areas:"grip name name name" "state state state state" "remaining remaining remaining remaining"\}/);
 assert.match(css,/@container content \(max-width:340px\)\{\.budget-category-row\{grid-template-areas:"grip name name end" "state state state state" "actual actual remaining remaining" "planned planned planned planned"\}/,'a category\'s figures stack under its name as well');
 // An icon button stays square when a min-height raises it (month arrows 36×42, Send 36×40).
 assert.match(css,/\[data-slot="button"\]\[data-size\^="icon"\] \{ width: auto; aspect-ratio: 1; \}/);
 // Dialog Close: logical end edge, 44px square on touch, and the title keeps clear of it.
 assert.match(css,/\[data-slot=dialog-content\]>\[data-slot=dialog-close\]\{position:absolute;top:18px;inset-inline-end:18px;/);
 assert.match(css,/@media\(pointer:coarse\)\{\[data-slot=dialog-content\]>\[data-slot=dialog-close\]\{width:44px;height:44px;/);
 assert.match(css,/:has\(>\[data-slot=dialog-close\]\) \[data-slot=dialog-body\]>:is\(\[data-slot=dialog-title\],\[data-slot=dialog-header\]\):first-of-type\{padding-inline-end:36px\}/);
 // A label's ⓘ keeps its own track, never narrower than the ⓘ (it sat past the dialog edge at 320 px: Add loan or debt
 // scrolled sideways), and that track takes the rest of the row so the label's text wraps only when it has to.
 // Its floor is the ⓘ's 22 px, not min-content: that counted the control under the label, and a date picker holding a
 // date squeezed "Start date" onto two lines in the loan dialog's Repayment grid.
 assert.match(css,/label\.hinted-label\{grid-template-columns:minmax\(0,max-content\) minmax\(22px,1fr\);/);
 assert.match(css,/\.business-filter-popover\{width:max-content;min-width:280px;max-width:min\(360px,calc\(100vw - 32px\)\);/);
 // No literal colours where a token exists.
 assert.doesNotMatch(css,/#c58b32|#79ac43/);
});

// Investments warmth and motion, 3 November 2026 (SCR-135).
test('Investments cards: colour wash, short entrance, hover lift only with a pointer, still under reduced motion (SCR-135)',()=>{
 const css=stylesheet();
 assert.match(css,/\.asset-card\{background:linear-gradient\(180deg,color-mix\(in srgb,var\(--asset-color\) 6%,var\(--card\)\),var\(--card\) 112px\)\}/);
 assert.match(css,/@keyframes rise-in\{from\{opacity:0;transform:translateY\(12px\)\}\}/,'entrance moves by transform and opacity only');
 assert.match(css,/animation:rise-in var\(--motion-settle\) var\(--ease-out\) var\(--rise\) backwards\}/,'backwards fill, so the finished entrance never holds transform over the hover lift');
 assert.match(css,/\[dir=rtl\] \.asset-card-share i,\[dir=rtl\] \.allocation-share>span\{transform-origin:right\}/,'bars grow from the start in RTL too');
 assert.match(css,/@media\(hover:hover\)\{\s*\.asset-card\{transition:[^}]*\}\s*\.asset-card:hover\{transform:translateY\(-2px\)/,'hover lift only where a pointer hovers');
 assert.match(css,/@media\(prefers-reduced-motion:reduce\)\{\.asset-card,\.asset-card-icon\{animation:none;transition:none\}\.asset-card-grid:not\(\.asset-layout-list\)>\.asset-card,\.allocation-donut \.recharts-wrapper\{animation:fade-only \.15s linear backwards;transition:none\}/,'reduced motion beats the more specific entrance rule: the cards only fade');
});

// Warmth and motion on every screen, 3 November 2026 (MOT-016).
test('every screen: floating panels and tiles, one short arrival, bars grow, still under reduced motion (MOT-016)',()=>{
 const css=stylesheet();
 assert.match(css,/\.panel\{[^}]*background:var\(--card\);box-shadow:var\(--shadow-card\);/,'panels float plainly on the canvas (design language, 29 November 2026), so a later `background:none` still flattens one');
 assert.match(css,/\.stat-tile\{[^}]*background:var\(--card\);box-shadow:var\(--shadow-card\);/);
 assert.match(css,/\.workspace \.content>\*,\.stat-tiles>\.stat-tile,\.dashboard-grid>\*\{--rise:0ms;animation:rise-in var\(--motion-settle\) [^}]*backwards\}/);
 assert.match(css,/:nth-child\(n\+6\)\{--rise:200ms\}/,'no block arrives more than 200ms late');
 for(const fill of ['.stat-tile-bar>i','.progress-track>*','.budget-progress>div'])assert.ok(css.includes(`[dir=rtl] ${fill}`),`${fill} grows from the right in RTL`);
 assert.match(css,/@media\(hover:hover\)\{\s*\.stat-tile-link\{transition:/,'tile links lift only where a pointer hovers');
 const order=fs.readFileSync('app/globals.css','utf8').match(/styles\/[\w-]+\.css/g);
 assert.equal(order.indexOf('styles/motion.css'),order.indexOf('styles/shell.css')+1,'motion follows the shell it animates');
});

// Motion borrowed from Stageshow, 3 November 2026 (MOT-017–MOT-020): shared timing tokens, overlays that leave as well
// as arrive, an effect that follows its cause, and reduced motion that fades rather than going silent.
test('motion tokens, overlay exits, cause before effect, reduced motion fades (MOT-017–MOT-020)',()=>{
 const css=stylesheet();
 for(const token of ['--ease-out:','--ease-in:','--motion-quick:','--motion-settle:','--motion-exit:','--motion-lead:'])assert.ok(css.includes(token),`${token} is a token`);
 const motion=fs.readFileSync('app/styles/motion.css','utf8');
 assert.doesNotMatch(motion,/cubic-bezier/,'motion.css times everything with the tokens');
 assert.match(motion,/\[data-state=closed\]\{--tw-animation-duration:var\(--motion-exit\);--tw-ease:var\(--ease-in\)\}/,'overlays leave sooner than they arrive, accelerating away');
 assert.match(motion,/:not\(\[data-state=closed\]\)\{--tw-animation-duration:var\(--motion-settle\);--tw-ease:var\(--ease-out\)\}/);
 assert.doesNotMatch(motion,/transition:[^;}]*width/,'fills never transition width (MOT-010)');
 assert.match(css,/roll-strip\{[^}]*calc\(var\(--motion-lead\) \+ var\(--roll-delay,0ms\)\)/,'a figure rolls once its cause has landed');
 assert.match(motion,/\n\[data-arrived\]\{animation:row-arrive /,'any row that arrives, on every screen');
 const reduce=motion.slice(motion.indexOf('@media(prefers-reduced-motion:reduce)'));
 assert.match(reduce,/,\[data-arrived\]\{animation:fade-only \.15s linear backwards;transition:none\}/,'reduced motion still shows an arrival, as a fade');
 assert.match(reduce,/--tw-enter-scale:1;--tw-exit-scale:1;[^}]*--tw-animation-duration:\.12s;--tw-ease:linear/,'overlays only fade under reduced motion');
 assert.match(css,/@keyframes fade-only\{from\{opacity:0\}\}/,'the reduced-motion fade moves nothing');
 assert.match(motion,/\.workspace \[data-settled\]\{animation:none!important\}/,'a skeleton swapped for content never replays the entrance (MOT-021)');
});

// Every screen answers the pointer, 14 November 2026 (MOT-022): press feedback, a sliding switch marker, the drawer's
// open-page bar, a pointer glow on key figures, and a top bar edge once the page scrolls.
test('controls answer a press and the pointer on every screen, and stand still under reduced motion (MOT-022)',()=>{
 const css=stylesheet(),layer=fs.readFileSync('app/styles/interaction.css','utf8');
 assert.match(layer,/:is\(\[data-slot=button\],\.segmented>button,\.nav-item,\.pos-day\):active:not\(:disabled,\[aria-disabled=true\]\)\{transform:scale\(var\(--press\)\)\}/,'a pressed control gives');
 assert.match(css,/--press: \.97;/,'by 3%');
 assert.match(layer,/\.nav-item::before\{[^}]*transform:scaleY\(0\);transition:transform var\(--motion-settle\) var\(--ease-out\)\}\n\.nav-item\[data-active=true\]::before\{transform:scaleY\(1\)\}/,'the drawer marks the open page');
 assert.match(layer,/@media\(hover:hover\)\{:is\(\.stat-tile,\.asset-card,[^)]*\.recurring-bar,\.choice-card,[^)]*\):hover::after\{opacity:1\}\}/,'the glow shows only where a pointer hovers');
 assert.match(layer,/@supports \(animation-timeline:scroll\(\)\)\{\.topbar\{animation:topbar-edge linear both/);
 assert.doesNotMatch(layer,/cubic-bezier|transition:[^;}]*\b(width|height|top|left|margin)\b/,'tokens only, and nothing but transform, opacity and colour moves');
 assert.match(layer,/@media\(prefers-reduced-motion:reduce\)\{\.topbar\{animation:none\}\}/);
 assert.match(css,/@media\(prefers-reduced-motion:reduce\)\{[^@]*:root\{--press:1;--press-wide:1\}\s*\*,\*::before,\*::after\{transition:none!important\}/,'presses and transitions are stilled in one place');
 // The pressed marker is a pseudo-element behind the label, so it can slide without moving the label.
 assert.match(css,/\.segmented>button::before\{content:"";position:absolute;inset:0;z-index:-1;[^}]*opacity:0;transform-origin:0 0;pointer-events:none\}/);
 assert.match(css,/\.segmented\.page-tabs>button::before\{inset:auto 0 -2px;height:2px;/,'page tabs slide their underline');
 const segmented=fs.readFileSync('components/presentation-foundation/segmented.tsx','utf8');
 assert.match(segmented,/prefers-reduced-motion: reduce\)'\)\.matches\) return;/);
 assert.match(segmented,/pseudoElement: '::before'/);
 assert.doesNotMatch(segmented,/cubic-bezier/,'the slide reads its timing from the tokens');
 assert.match(fs.readFileSync('hooks/use-pointer-glow.ts','utf8'),/matchMedia\('\(hover: hover\)'\)\.matches\) return;/,'touch screens are left alone');
});

test('phone top bar: the title has a row of its own under the controls, and wraps rather than hides (23 November 2026)', () => {
 const css=stylesheet();
 // The screenshot tests (e2e/screens.spec.mjs, phone) caught titles cut to "Investme" and "Transacti", and the Budget
 // ⓘ under the currency switch, because the controls left the title about 70px at 390px wide.
 assert.match(css,/@media\(max-width:640px\)\{\.topbar\{display:grid;grid-template-columns:auto minmax\(0,1fr\);grid-template-areas:"toggle actions" "title title";/);
 assert.match(css,/\.topbar-location\{display:contents\}\.drawer-toggle\{grid-area:toggle\}\.topbar-page-title,\.topbar-title\{grid-area:title;min-width:0\}/);
 assert.match(css,/\.topbar-location>span\.topbar-title\{white-space:normal;/,'the fallback title wraps like the page title');
});

test('a figure in a fixed box stays on one line and shrinks to fit: donut total, Settings font preview (23 November 2026)', async () => {
 const css=stylesheet();
 // The Arabic screenshot (e2e/screens.spec.mjs, settings rtl) caught "1,234,567 U / S$" broken inside the font tiles.
 assert.match(css,/\.fit-figure\{white-space:nowrap;font-size:min\(var\(--fit-max\),calc\(var\(--fit-room\) \/ var\(--chars, 6\)\)\)\}/);
 assert.match(css,/\.choice-card:has\(\.choice-card-figure\)\{container-type:inline-size\}/);
 assert.doesNotMatch(css,/\.choice-card-figure\{[^}]*overflow-wrap:anywhere/,'a preview amount never breaks mid-word');
 assert.match(fs.readFileSync('components/settings/appearance-choices.tsx','utf8'),/className="choice-card-figure fit-figure" style=\{fitFigure\(figure\)\}/);
 const {fitFigure}=await loadTS('components/presentation-foundation/fit-figure.ts');
 assert.deepEqual(fitFigure('1,234,567 US$'),{'--chars':13});
});

test('phone dialog footers: with three buttons the main one takes its own row (23 November 2026)', () => {
 // The phone dialog screenshot (e2e/screens.spec.mjs, add-expense phone) caught "Save and add another" running
 // under "Save expense": three buttons were held to one row at 390px.
 assert.match(stylesheet(),/@media\(max-width:640px\)\{[^}]*\{[^}]*\}[^@]*\[data-slot=dialog-content\] \.record-form-footer:has\(>button:nth-of-type\(3\)\) \.primary\{flex-basis:100%\}/);
});

test('a drawer shimmer reserves the page actions row when they will not fit the bar (23 November 2026)', () => {
 // The shimmer screenshots (e2e/screens.spec.mjs) caught Transactions, Budget, Recurring, Investments and Accounts
 // drawing no actions row while the loaded page opens with one: the bar looked roomy until the page arrived.
 const source=fs.readFileSync('components/presentation-foundation/page-heading-skeleton.tsx','utf8');
 assert.match(source,/if \(!slot\?\.title \|\| \(slot\.actions && !actionsInPage\)\) return null;/);
 assert.match(source,/useSyncExternalStore\(subscribe, \(\) => !!bar && actionsOverflow\(bar, heading\), \(\) => false\)/,'measured while rendering, so the first frame has the row');
 assert.match(source,/'\/transactions': \{ tabs: \[25, 57, 73\], actions: \[87, 132, 162\], hint: true \}/);
 assert.match(stylesheet(),/\.entry-actions>\.page-action-skeleton\{flex:1 1 auto\}/,'phone action blocks wrap at their widths, as the buttons do');
});

test('every dialog shares one shell: a size scale, a scrolling body, a footer in reach and phone sheets (27 November 2026)', () => {
 const css = stylesheet(), dialog = fs.readFileSync('components/ui/dialog.tsx', 'utf8'), alert = fs.readFileSync('components/ui/alert-dialog.tsx', 'utf8');
 // The width scale (DLG-025): questions 420, forms 560, several editors 760, tables 960; a dialog's own class never sets them.
 assert.match(css, /\[data-size=sm\]\{--dialog-width:420px\}/);
 assert.match(css, /\[data-slot=dialog-content\]\[data-size=lg\]\{--dialog-width:760px\}/);
 assert.match(css, /\[data-slot=dialog-content\]\[data-size=xl\]\{--dialog-width:960px\}/);
 assert.match(dialog, /size = "md"/); assert.match(alert, /size = "sm"/);
 const callers = fs.readdirSync('components', { recursive: true }).filter(file => /\.tsx$/.test(file)).map(file => fs.readFileSync('components/' + file, 'utf8'));
 assert.deepEqual(callers.filter(source => /<(Alert)?DialogContent[^>]*className="[^"]*\b(sm:max-w|max-w-|h-\[100dvh\]|translate-x-0)/.test(source)).length, 0, 'sizes come from size, not Tailwind classes');
 assert.doesNotMatch(css, /\.record-dialog[^{]*\{[^}]*max-width:[^}]*!important/);
 // The footer stays at the bottom of the dialog while the body scrolls (DLG-021, DLG-026).
 assert.match(css, /\[data-slot=dialog-body\] :is\(\.record-form-footer,\[data-slot=dialog-footer\],\[data-slot=alert-dialog-footer\][^)]*\)\{position:sticky;/);
 // Phones: a bottom sheet above the keyboard (DLG-028), its question buttons stacked with the action on top.
 assert.match(css, /@media\(max-width:640px\)\{\n :is\(\[data-slot=dialog-content\],\[data-slot=alert-dialog-content\]\):not\(\[data-size=full\],\[data-size=palette\]\)\{[^}]*bottom:var\(--keyboard-inset,0px\);left:0;translate:none;width:100%;/);
 assert.match(css, /\[data-slot=alert-dialog-footer\]\{flex-direction:column-reverse;align-items:stretch\}/);
});

test('a phone sheet closes when pulled far or fast enough, and not on a nudge (27 November 2026)', () => {
 const { dragCloses, PHONE_SHEET_QUERY } = loadTS('components/ui/dialog-sheet.ts', { react: React });
 assert.equal(PHONE_SHEET_QUERY, '(max-width: 640px)');
 assert.equal(dragCloses(0, 100, 600), false);
 assert.equal(dragCloses(-80, 50, 600), false, 'pulling up never closes');
 assert.equal(dragCloses(20, 10, 600), false, 'a quick nudge stays');
 assert.equal(dragCloses(100, 1000, 600), false, 'a slow pull short of the mark settles back');
 assert.equal(dragCloses(140, 1000, 800), true, 'past 140px it closes');
 assert.equal(dragCloses(80, 1000, 300), true, 'a short sheet closes past a quarter of its height');
 assert.equal(dragCloses(60, 60, 600), true, 'a flick closes');
});

test('the Recurring calendar marks today with a round 24px mark and keeps focus rings inside the day (SCR-139, SCR-140)',()=>{
 const css=stylesheet(),rule=selector=>css.split('\n').find(line=>line.startsWith(selector+'{'))??'';
 const date=rule('.recurring-calendar-date');
 // A day with nothing scheduled is a column whose items stretch: without its own alignment the number's box, and today's round mark, ran the cell's width.
 for(const part of ['align-self:flex-start','min-width:24px','height:24px'])assert.ok(date.includes(part),part);
 assert.match(rule('.recurring-calendar-day[data-today] .recurring-calendar-date'),/border-radius:50%/);
 assert.match(rule('.recurring-calendar-open:focus-visible'),/outline-offset:-2px/,'the ring stays inside the cell, where the card cannot cut it');
 assert.match(rule('.recurring-calendar-day[data-selected]>.recurring-calendar-open:focus-visible'),/outline-offset:-5px/,'and inside the picked day’s own ring');
 // Narrow: only a day's button (a wrapping row) gives the number a line of its own; in a day without one the same rule made the number as tall as the cell.
 assert.ok(css.includes('.recurring-calendar-open>.recurring-calendar-date{flex-basis:100%}'));
 assert.doesNotMatch(css,/(?<!>)\.recurring-calendar-date\{flex-basis:100%/);
 // SCR-141: a settled chip is muted text on the muted fill (5.8:1 light, 6.6:1 dark); only the phone's colour dots, which carry no text, are faded.
 const paid=css.split('\n').filter(line=>line.startsWith('.recurring-chip[data-status=paid]{'));
 assert.deepEqual(paid,['.recurring-chip[data-status=paid]{background:var(--muted);color:var(--muted-foreground)}']);
});
