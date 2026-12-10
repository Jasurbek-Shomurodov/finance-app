import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {loadTS} from './helpers/load-ts.mjs';
import {byType,createRenderer,hostModule} from './helpers/component-tree.mjs';

const dir='components/presentation-foundation';
const language={useLanguage:()=>({locale:'en-US',t:(text,values={})=>text.replace(/\{(\w+)\}/g,(_,key)=>values[key]??key)})};
const element=tag=>function Element(all){const props={...all};delete props.asChild;delete props.variant;delete props.size;return React.createElement(tag,props);};
const overrides={'@/components/language-provider':language,'@/components/ui/button':{Button:element('button')}};
const load=(name,extra={})=>loadTS(`${dir}/${name}`,{...overrides,...extra});
const render=(component,props,...children)=>renderToStaticMarkup(React.createElement(component,props,...children));
const files=fs.readdirSync(dir).filter(file=>file!=='index.ts');
const imports=source=>[...source.matchAll(/^import\s+(?!type\s)[^'"]*from\s+['"]([^'"]+)['"]/gm)].map(match=>match[1]);

test('foundation pieces are pure: no workspace state, data hooks, screens or network',()=>{
 for(const file of files){
  const source=fs.readFileSync(`${dir}/${file}`,'utf8');
  for(const name of imports(source))assert.ok(!/workspace-provider|\/screens\/|\/hooks\/|records-table|screen-notices|next\/navigation/.test(name),`${file}: ${name}`);
  assert.ok(!/\bfetch\(/.test(source),file);
  assert.ok(!/new Intl\.|toLocaleString|toFixed\(/.test(source),file);
 }
});

test('the module index lists every piece exactly once',()=>{
 const index=fs.readFileSync(`${dir}/index.ts`,'utf8');
 const listed=[...index.matchAll(/from '\.\/([^']+)'/g)].map(match=>match[1]);
 assert.deepEqual([...listed].sort(),files.map(file=>file.replace(/\.tsx?$/,'')).sort());
 assert.equal(new Set(listed).size,listed.length);
});

test('today button is off with its reason while the current period is shown',()=>{
 const {TodayButton}=load('today-button.tsx');
 assert.equal(render(TodayButton,{current:true,onClick(){}}),'<span title="Today is already shown."><button disabled="">Today</button></span>');
 assert.equal(render(TodayButton,{current:false,onClick(){}}),'<span><button>Today</button></span>');
});

test('empty state renders the icon, heading, guidance and actions in order',()=>{
 const {EmptyState}=load('empty-state.tsx');
 const html=render(EmptyState,{icon:React.createElement('svg'),title:'A fresh start',description:'Add a record to begin.'},React.createElement('button',null,'Add'));
 assert.equal(html,'<div class="empty"><svg></svg><h3>A fresh start</h3><p>Add a record to begin.</p><button>Add</button></div>');
 assert.equal(render(EmptyState,{icon:null,description:'Nothing due.',as:'section',className:'panel'}),'<section class="empty panel"><p>Nothing due.</p></section>');
 assert.equal(render(EmptyState,{icon:null,id:'why',description:'Sign in first.'}),'<div id="why" class="empty"><p>Sign in first.</p></div>');
});

test('inline error is announced and only offers Retry when a retry exists',()=>{
 const {InlineError}=load('inline-error.tsx');
 assert.equal(render(InlineError,{message:'Could not load.'}),'<p role="alert" class="error">Could not load. </p>');
 assert.match(render(InlineError,{message:'Could not load.',onRetry:()=>{}}),/^<p role="alert" class="error">Could not load\. <button type="button">Retry<\/button><\/p>$/);
 assert.match(render(InlineError,{message:'x',as:'div',className:'wide'}),/^<div role="alert" class="error wide">/);
});

test('resource state shows loading, then the error with retry, then the content',()=>{
 const {ResourceState}=load('resource-state.tsx',{'@/components/ui/skeleton':{Skeleton:element('span')}});
 const child=React.createElement('p',null,'ready');
 assert.match(render(ResourceState,{loading:true},child),/role="status" aria-busy="true".*Loading records…/);
 assert.match(render(ResourceState,{loading:false,error:'Planning failed.',onRetry:()=>{}},child),/^<p role="alert" class="error">Planning failed\. <button type="button">Retry<\/button><\/p>$/);
 assert.equal(render(ResourceState,{loading:false,error:null},child),'<p>ready</p>');
 assert.equal(render(ResourceState,{loading:true,error:'x'},child).includes('ready'),false);
});

test('loading skeletons keep the shape of the content they replace, so the page does not jump',()=>{
 const {StatTilesSkeleton,PanelSkeleton,CashflowPreviewSkeleton,WorkspaceSkeleton}=load('loading-placeholder.tsx',{'@/components/ui/skeleton':{Skeleton:element('span')}});
 const tiles=render(StatTilesSkeleton,{label:'Loading records…'});
 assert.match(tiles,/^<div role="status" aria-busy="true"><span class="sr-only">Loading records…<\/span><div aria-hidden="true" class="stat-tiles" data-columns="3">/);
 assert.equal(tiles.match(/class="stat-tile"/g).length,3);
 assert.equal(render(StatTilesSkeleton,{columns:4}).match(/class="stat-tile"/g).length,4);
 assert.match(render(PanelSkeleton,{label:'Loading records…',rows:2,className:'tools-panel'}),/^<section class="panel tools-panel">.*role="status" aria-busy="true".*Loading records…/);
 const preview=render(CashflowPreviewSkeleton,{label:'Loading records…'});
 assert.match(preview,/class="cashflow-preview-grid"/);
 for(const block of ['panel cashflow-income-preview','panel cashflow-still-to-come'])assert.equal(preview.match(new RegExp(`class="${block}"`,'g')).length,1,block);
 const {NetWorthBodySkeleton,ChartSkeleton,SankeySkeleton}=load('loading-placeholder.tsx',{'@/components/ui/skeleton':{Skeleton:element('span')}});
 const body=render(NetWorthBodySkeleton,{label:'Loading history…'});
 assert.match(body,/^<div role="status" aria-busy="true"><span class="sr-only">Loading history…<\/span><div aria-hidden="true">/);
 const order=['overview-chart-heading','comparison-legend','chart-skeleton','portfolio-headline','overview-details'].map(name=>body.indexOf(name));
 assert.ok(order.every((at,i)=>at>0&&(i===0||at>order[i-1])),'heading, legend, chart, the three totals and the settings row, in the card\'s order');
 assert.equal(body.match(/role="status"/g).length,1,'one announcement for the whole card');
 assert.match(render(ChartSkeleton,{}),/^<div aria-hidden="true" class="chart-skeleton skeleton-sheen"/);
 // A Sankey shimmers as a Sankey: bands between nodes, and the transaction rows it lists below it.
 const sankey=render(SankeySkeleton,{label:'Loading chart…',rows:3});
 assert.match(sankey,/^<div role="status" aria-busy="true"><span class="sr-only">Loading chart…<\/span><div class="sankey-skeleton skeleton-sheen"/);
 assert.equal(sankey.match(/<path /g).length,8);assert.equal(sankey.match(/<rect /g).length,17);
 assert.equal(sankey.match(/drill-skeleton-row/g).length,3);
 assert.ok(!render(SankeySkeleton,{}).includes('drill-transactions'),'no rows unless asked');
 const board=render(WorkspaceSkeleton,{label:'Loading'});
 assert.match(board,/class="dashboard-grid"><div class="dashboard-column"><section class="panel overview-hero">.*portfolio-headline.*overview-details/,'Net worth leads the left column in its full shape');
 assert.equal(board.match(/class="dashboard-column"/g).length,2);
 const [, rightColumn]=board.split('class="dashboard-column"').slice(1);
 assert.match(rightColumn,/^><div class="dashboard-lead"><div aria-hidden="true" class="stat-tiles" data-columns="2">(<article class="stat-tile">.*?<\/article>){4}<\/div><\/div>/,'the four key figures, two by two, atop the column beside Net worth over time');
 assert.ok(board.indexOf('class="dashboard-headline" data-beside="true"')<board.indexOf('dashboard-grid'),'and above the board for one column, where CSS shows that copy instead');
 assert.match(render(WorkspaceSkeleton,{label:'Loading',columns:{left:['goals'],right:['budget']}}),/class="dashboard-headline"><div aria-hidden="true" class="stat-tiles" data-columns="4">/,'no net worth card: one row of four above the board');
 const custom=render(WorkspaceSkeleton,{label:'Loading',columns:{left:['goals'],right:['net_worth','a','b','c']}});
 const [left,right]=custom.split('class="dashboard-column"').slice(1);
 assert.ok(!left.includes('overview-hero')&&right.includes('overview-hero'),'follows the saved layout');
 // Every shown card stands in its place (the loaded board draws them all), so nothing appears from nowhere.
 assert.equal(right.match(/<section/g).length,4,'every card in the column');
 assert.ok(right.indexOf('overview-hero')<right.indexOf('data-card="a"')&&right.indexOf('data-card="a"')<right.indexOf('data-card="b"')&&right.indexOf('data-card="b"')<right.indexOf('data-card="c"'),'in the saved order');
 const {AccountsSkeleton}=load('loading-placeholder.tsx',{'@/components/ui/skeleton':{Skeleton:element('span')}});
 const accounts=render(AccountsSkeleton,{label:'Loading records…'});
 assert.match(accounts,/^<div role="status" aria-busy="true" class="overview-content-loading"><span class="sr-only">Loading records…<\/span>/);
 assert.ok(accounts.indexOf('accounts-hero-figure')<accounts.indexOf('accounts-mix')&&accounts.indexOf('accounts-mix')<accounts.indexOf('accounts-master-detail'),'the total, its mix bar, then the list');
 assert.ok(accounts.indexOf('account-group')<accounts.indexOf('account-selected-panel'),'the account list with the selected account beside it');
 assert.equal(accounts.match(/class="account-list-row"/g).length,5);
 assert.ok(!accounts.includes('accounts-hero-tools'));assert.ok(render(AccountsSkeleton,{label:'L',filters:true}).includes('accounts-hero-tools'),'filters only for a shared workspace');
});

test('every drawer destination shimmers in its own layout',()=>{
 // A phone's top bar has no room for a page's actions, so PageHeader opens the page with them; the shimmer reserves
 // that row there (page-heading-skeleton.tsx), and draws nothing for it where the bar holds them.
 let slot={title:{},actions:null,tabsInBar:false};
 const skeleton={'@/components/ui/skeleton':{Skeleton:element('span')},'./top-bar-slot':{useTopBarSlot:()=>slot}};
 const {screenSkeletons,NavigationShimmer,TransactionsSkeleton,ReportsSkeleton,RecoveryRowsSkeleton,PreferencesSkeleton}=load('screen-skeletons.tsx',{...skeleton,'./loading-placeholder':load('loading-placeholder.tsx',skeleton)});
 const paths=[...fs.readFileSync('components/workspace/navigation.ts','utf8').matchAll(/path: '([^']+)'/g)].map(match=>match[1]);
 assert.deepEqual(Object.keys(screenSkeletons).sort(),[...paths].sort(),'one skeleton per destination');
 // What each loaded screen is built from, so its shimmer stands where the records will.
 // Each loaded screen's blocks in page order (docs/agents/interface.md, Shimmer follows the screen), so its shimmer
 // stands where the records will.
 const shapes={'/':['stat-tiles','dashboard-grid','dashboard-column','overview-hero','dashboard-lead'],'/assistant':['assistant-layout','assistant-panel','assistant-log','assistant-form'],
  '/accounts':['accounts-hero','accounts-mix','accounts-master-detail','account-directory','account-selected-panel'],
  '/transactions':['transactions-tools','transactions-layout','transactions-table','transaction-day-row','transaction-row','transaction-category-cell','records-pagination','transactions-aside','transactions-summary','transactions-net','transactions-flow','transactions-top'],
  '/income-expenses':['cashflow-month-bar','cashflow-summary','cash-flow-report-grid','cash-flow-trend','cash-flow-where','cashflow-income-preview','cashflow-still-to-come'],
  '/reports':['page-heading-actions','data-columns="4"','sankey-skeleton','report-transactions','transactions-summary'],
  '/budget':['budget-layout','budget-section','panel-title','budget-section-header','budget-category-row','budget-total-row','budget-side','budget-left','budget-left-figure','budget-pace','stat-tile'],
  '/upcoming':['recurring-summary','recurring-bar','recurring-left','recurring-layout','recurring-main','recurring-list-tools','transaction-day-heading','recurring-row','row-actions','recurring-side','recurring-coming','tools-panel'],
  '/goals':['goals-split','goals-list','goal-row','goal-row-main','goal-detail','goal-detail-head','goal-detail-chart','stat-tiles','goal-funding-panel','goal-funding-figures'],
  '/assets':['portfolio-summary','portfolio-summary-metrics','portfolio-allocation-body','asset-account-section','asset-card-grid','asset-card-details','asset-holdings','asset-card-grid'],
  '/loans-debts':['data-columns="4"','loans-layout','panel loans-list','record-filters','loans-table','loan-group','loan-row','loans-side','owed-breakdown','payoff-plan-card'],
  '/recently-deleted':['recovery-layout','recovery-tools','recovery-day','recovery-row','recovery-side','recovery-detail'],'/settings':['settings-columns','settings-nav','settings-nav-group','settings-sections','preferences-card','setting-label','setting-control']};
 // The review suggestions moved to Recurring (50e87c48), and their shimmer with them.
 assert.ok(!render(NavigationShimmer,{label:'L',path:'/transactions'}).includes('tools-panel'),'Transactions has no suggestions panel');
 for(const path of paths){
  const html=render(NavigationShimmer,{label:'Loading records…',path});
  assert.match(html,/^<div class="content page-loading"><div role="status" aria-busy="true"[^>]*><span class="sr-only">Loading records…<\/span>/,path);
  assert.equal(html.match(/role="status"/g).length,1,path+': one announcement');
  let at=-1;for(const name of shapes[path]){const next=html.indexOf(name,at+1);assert.ok(next>at,`${path}: ${name} in order`);at=next;}
 }
 assert.equal(render(NavigationShimmer,{label:'L',path:'/nowhere'}),render(NavigationShimmer,{label:'L',path:'/'}),'an unknown path shimmers as the dashboard');
 slot={title:{},actions:{},tabsInBar:true};
 assert.ok(!render(NavigationShimmer,{label:'L',path:'/reports'}).includes('page-heading'),'with room in the bar the heading row is not reserved');
 slot=null;
 assert.ok(!render(NavigationShimmer,{label:'L',path:'/reports'}).includes('page-heading'),'nor outside a workspace');
 // A screen that already drew its filters asks for the rest; the drawer draws them too.
 assert.ok(!render(TransactionsSkeleton,{label:'L',tools:false}).includes('transactions-tools'));
 const donut=render(ReportsSkeleton,{label:'L',donut:true});
 assert.ok(donut.includes('portfolio-allocation-body')&&!donut.includes('sankey-skeleton')&&donut.match(/class="stat-tile"/g).length===2,'Spending and Income: two figures and a donut');
 assert.equal(render(RecoveryRowsSkeleton,{label:'L',rows:3}).match(/class="recovery-row skeleton-row"/g).length,3);
 assert.equal(render(PreferencesSkeleton,{label:'L'}).match(/class="panel preferences-card"/g).length,3);assert.equal(render(PreferencesSkeleton,{label:'L'}).match(/class="setting-row"/g).length,7,'rows of label and control, as the loaded cards have');
});

test('row menu keeps rare actions behind one labelled ⋯ button and disappears when there are none',()=>{
 const passthrough=tag=>function Part({children,...props}){delete props.asChild;delete props.align;delete props.onSelect;delete props.variant;return React.createElement(tag,props,children);};
 const menu={DropdownMenu:({children})=>React.createElement(React.Fragment,null,children),DropdownMenuTrigger:passthrough('span'),DropdownMenuContent:passthrough('div'),DropdownMenuItem:passthrough('button')};
 const {RowMenu}=load('row-menu.tsx',{'@/components/ui/dropdown-menu':menu});
 const html=render(RowMenu,{label:'Actions for Rent',items:[false,{label:'Edit',onSelect:()=>{}},null,{label:'Delete',deletes:true,onSelect:()=>{}}]});
 assert.match(html,/aria-label="Actions for Rent"/);
 assert.deepEqual([...html.replace(/<svg[^>]*>.*?<\/svg>/g,'').matchAll(/<button[^>]*>(Edit|Delete)<\/button>/g)].map(match=>match[1]),['Edit','Delete']);
 assert.match(html,/<button[^>]*><svg[^>]*lucide-trash[^]*?<\/svg>Delete<\/button>/,'a delete carries the bin');
 assert.doesNotMatch(html,/<svg[^>]*lucide-trash[^]*?<\/svg>Edit/);
 assert.equal(render(RowMenu,{label:'Actions',items:[false,null]}),'');
});

test('every delete button is a labelled bin with no text',()=>{
 const {DeleteButton}=load('delete-button.tsx');
 const html=render(DeleteButton,{label:'Delete Insurance',onClick:()=>{}});
 assert.match(html,/aria-label="Delete Insurance"/);assert.match(html,/title="Delete Insurance"/);assert.match(html,/lucide-trash/);
 assert.doesNotMatch(html.replace(/<[^>]*>/g,''),/\S/,'no visible text');
 const fixed=render(DeleteButton,{label:'Delete Charity',reason:'Keep at least one category of this type.'});
 assert.match(fixed,/<span[^>]*title="Keep at least one category of this type."><button[^>]*disabled=""/,'an undeletable item keeps a disabled bin with its reason');
 assert.match(fixed,/aria-label="Delete Charity. Keep at least one category of this type."/);
});

test('segmented control presses exactly the current option and reports the chosen value',()=>{
 const {Segmented}=load('segmented.tsx');
 const options=[{value:30,label:'30 days'},{value:null,label:'All history'}];
 const html=render(Segmented,{label:'History period',options,value:null,onChange:()=>{}});
 assert.equal(html,'<div class="segmented" role="group" aria-label="History period"><button type="button" aria-pressed="false">30 days</button><button type="button" aria-pressed="true">All history</button></div>');
 assert.match(render(Segmented,{label:'Cash flow',options,value:30,onChange:()=>{},as:'nav',className:'cashflow-tabs'}),/^<nav class="segmented cashflow-tabs" aria-label="Cash flow">/);
 const chosen=[];
 Segmented({label:'x',options,value:30,onChange:value=>chosen.push(value)}).props.children[1].props.onClick();
 assert.deepEqual(chosen,[null]);
});

test('series legend presses the visible series and toggles a key in or out of the hidden list',()=>{
 const {SeriesLegend,toggleKey}=load('series-legend.tsx');
 const items=[{key:'salary',label:'Salary',swatch:React.createElement('i')},{key:'estimate',label:'Estimate',swatch:React.createElement('i',{className:'chart-planned-key'})}];
 assert.equal(render(SeriesLegend,{items,hidden:['estimate'],onToggle:()=>{}}),'<div class="comparison-legend"><button type="button" aria-pressed="true"><i></i>Salary</button><button type="button" aria-pressed="false"><i class="chart-planned-key"></i>Estimate</button></div>');
 assert.match(render(SeriesLegend,{items,hidden:[],onToggle:()=>{},className:'goal-chart-legend'}),/^<div class="comparison-legend goal-chart-legend">/);
 const toggled=[];
 SeriesLegend({items,hidden:[],onToggle:key=>toggled.push(key)}).props.children[1].props.onClick();
 assert.deepEqual(toggled,['estimate']);
 const list=['a'];
 assert.deepEqual(toggleKey(list,'b'),['a','b']);assert.deepEqual(toggleKey(['a','b'],'a'),['b']);assert.deepEqual(list,['a'],'the list is never changed in place');
});

test('panel title keeps the heading, count and hint on one line and the aside on the right',()=>{
 const {PanelTitle}=load('panel-title.tsx',{'@/components/presentation-foundation/info-hint':{InfoHint:({children})=>React.createElement('i',null,children)}});
 const {Count}=load('count.tsx');
 const html=render(PanelTitle,{title:'Recent transactions',count:React.createElement(Count,{value:1234}),hint:'Recorded income and expenses'},React.createElement('a',null,'View all'));
 assert.equal(html,'<div class="panel-title"><h2>Recent transactions<span class="count">1,234</span><i>Recorded income and expenses</i></h2><a>View all</a></div>');
 assert.equal(render(PanelTitle,{title:'Asset allocation'}),'<div class="panel-title"><h2>Asset allocation</h2></div>');
 assert.equal(render(Count,{value:12,loading:true}),'<span class="count">—</span>');
 // Beside a heading the pill says what it counts, so a screen reader never hears "22 October 202614".
 assert.equal(render(Count,{value:14,label:'14 payments'}),'<span class="count"><span aria-hidden="true">14</span><span class="sr-only">14 payments</span></span>');
 assert.equal(render(Count,{value:14,label:'14 payments',loading:true}),'<span class="count">—</span>');
});

test('animated money draws each digit at its value, ready to roll, and keeps the amount whole for screen readers',()=>{
 const {AnimatedMoney}=load('animated-money.tsx',{'@/lib/format':{formatMoney:value=>(value<0?'-$':'$')+Math.abs(value).toLocaleString('en-US')}});
 const {rollingColumns}=load('rolling-text.tsx');
 const html=render(AnimatedMoney,{value:-20631,currency:'USD'});
 assert.match(html,/<span class="sr-only">-\$20,631<\/span><\/roll-text>$/,'the whole amount for screen readers');
 assert.match(html,/^<roll-text><roll-chars aria-hidden="true"><roll-char>-<\/roll-char><roll-char>\$<\/roll-char><roll-digit>/,'signs and separators stay put');
 assert.equal(html.match(/<roll-digit>/g).length,5,'one column per digit');
 assert.ok(html.includes('<roll-digit><roll-char>2</roll-char></roll-digit><roll-digit><roll-char>0</roll-char></roll-digit>'),'drawn at their values');
 assert.doesNotMatch(html.replace('<span class="sr-only">',''),/<span/,'no spans for page rules to restyle');
 assert.doesNotMatch(html,/<roll-strip/,'nothing counts up from 0 when the figure appears');
 // Keys count from the right, so units stay units when the amount gains a digit and roll instead of jumping.
 assert.deepEqual(rollingColumns('$9').map(item=>item.key),[2,1]);
 assert.deepEqual(rollingColumns('$10').map(item=>[item.key,item.digit]),[[3,null],[2,1],[1,0]]);
 // A right-to-left amount's isolate marks take no column of their own.
 assert.deepEqual(rollingColumns('\u20665 US$\u2069').map(item=>item.char),['5',' ','U','S','$']);
 assert.deepEqual(rollingColumns('€1,655').filter(item=>item.digit===null).map(item=>item.char),['€',',']);
});

test('a headline figure (countUp) arrives as strips at 0 that roll up, and still reads whole to screen readers',()=>{
 const {RollingText}=load('rolling-text.tsx');
 const html=render(RollingText,{text:'$1,205',countUp:true});
 assert.equal(html.match(/<roll-strip/g).length,4,'every digit starts as a strip');
 assert.match(html,/transform:translateY\(-0%\)/,'drawn at 0 before it rolls');
 assert.match(html,/<span class="sr-only">\$1,205<\/span>/);
 assert.doesNotMatch(render(RollingText,{text:'$1,205'}),/<roll-strip/,'other figures still appear at their value');
});

test('a rolling digit appears at its value, and on a change moves only after its strip is drawn, then rests as plain text',()=>{
 const slots=[];let cursor=0,effects=[],frames=[];
 const react={useState:initial=>{const i=cursor++;if(!(i in slots))slots[i]=initial;return [slots[i],value=>{slots[i]=value;}];},
  // The strip's element: it reports the end of its slide the way a browser does.
  useRef:initial=>{const i=cursor++;return slots[i]??(slots[i]={current:initial===null?node:initial});},
  useLayoutEffect:(effect,deps)=>{const i=cursor++;if(!slots[i]||deps.some((d,k)=>!Object.is(d,slots[i][k]))){slots[i]=deps;effects.push(effect);}}};
 const listeners={},node={addEventListener:(name,listener)=>{listeners[name]=listener;},removeEventListener:(name,listener)=>{if(listeners[name]===listener)delete listeners[name];}};
 const saved={raf:globalThis.requestAnimationFrame,caf:globalThis.cancelAnimationFrame};
 globalThis.requestAnimationFrame=cb=>frames.push(cb);globalThis.cancelAnimationFrame=()=>{frames=[];};
 try{
  const {RollingText}=load('rolling-text.tsx',{react});
  let text='7';
  const draw=()=>{cursor=0;const element=RollingText({text}).props.children[0].props.children[0];const tree=element.type(element.props);effects.splice(0).forEach(effect=>effect());return tree.props.children;};
  const frame=()=>frames.splice(0).forEach(cb=>cb());
  const first=draw();assert.equal(first.type,'roll-char','the first draw is the plain digit');assert.equal(first.props.children,7);
  assert.equal(frames.length,0,'and nothing is scheduled to roll');
  // React re-renders after the layout effect and before painting; the second draw is that render.
  text='3';draw();assert.equal(draw().props.style.transform,'translateY(-70%)','a change rolls from where it rests');
  frame();assert.equal(draw().props.style.transform,'translateY(-70%)','not on the first frame');
  frame();const strip=draw();assert.equal(strip.props.style.transform,'translateY(-30%)','rolls to 3 on the second');
  listeners.transitionend();
  const rest=draw();assert.equal(rest.type,'roll-char','at rest the strip gives way to the plain digit');assert.equal(rest.props.children,3);
 }finally{globalThis.requestAnimationFrame=saved.raf;globalThis.cancelAnimationFrame=saved.caf;}
});

test('info hint keeps its explanation behind a labelled ⓘ button',()=>{
 const popover={Popover:element('span'),PopoverTrigger:element('button'),PopoverContent:({children,className})=>React.createElement('div',{className},children)};
 const {InfoHint}=load('info-hint.tsx',{'@/components/ui/popover':popover});
 const html=render(InfoHint,{},'Yearly records are divided by 12.');
 assert.match(html,/<button class="info-hint" data-field-skip="" aria-label="Details"><svg[^>]*aria-hidden="true"/);
 assert.match(html,/<div class="info-hint-content">Yearly records are divided by 12\.<\/div>/);
 assert.match(render(InfoHint,{label:'About totals'},'x'),/aria-label="About totals"/);
});

test('every category has its own emoji and colour, and badges never repeat an emoji the name already starts with',()=>{
 const {categoryEmoji,categoryEmojis}=loadTS('lib/category-icons.ts');
 const {categoryHues}=loadTS('lib/category-colors.ts');
 const {kinds}=loadTS('lib/finance.ts');
 assert.deepEqual(Object.keys(categoryEmojis).sort(),Object.keys(categoryHues).sort());
 // Asset kinds sit side by side in the allocation bar: their hues stay at least 30° apart on the colour wheel.
 const assetKinds=['Cash','Stock','Crypto','Deposit','Treasury bill','Property','Business','Valuables','Money lent'];
 for(const [i,a] of assetKinds.entries())for(const b of assetKinds.slice(i+1)){const gap=Math.abs(categoryHues[a]-categoryHues[b]);assert.ok(Math.min(gap,360-gap)>=30,`${a} and ${b} hues are too close`);}
 for(const kind of kinds)assert.ok(categoryEmoji(kind),kind);
 // Lending and borrowing stay visually distinct.
 assert.equal(new Set(['Money lent','Mortgage','Loan','Debt'].map(categoryEmoji)).size,4);
 assert.equal(categoryEmoji('🏋️ Gym'),'🏋️');
 assert.equal(categoryEmoji('Gym'),categoryEmojis.Other);
 const {CategoryBadge}=load('category-badge.tsx');
 assert.equal(render(CategoryBadge,{kind:'Salary',label:'Salary'}),'<span class="badge category-badge" style="--category-hue:120"><span aria-hidden="true">💰</span>Salary</span>');
 assert.doesNotMatch(render(CategoryBadge,{kind:'🏋️ Gym',label:'🏋️ Gym'}),/aria-hidden/);
 const {CategoryIcon}=load('category-icon.tsx');
 assert.equal(render(CategoryIcon,{kind:'Mortgage',size:'sm'}),'<span class="category-icon" data-size="sm" style="--category-hue:350" aria-hidden="true">🏡</span>');
});

test('record icons draw holdings and show the category emoji for income, spending and debts',()=>{
 const {RecordIcon}=load('record-icon.tsx');
 assert.match(render(RecordIcon,{record:{kind:'Stock',name:'AAPL'}}),/<svg class="asset-symbol"/);
 assert.match(render(RecordIcon,{record:{kind:'Living expense',name:'Groceries'}}),/^<span class="record-icon category-record-icon" data-emoji="" style="--category-hue:48" aria-hidden="true">🛒<\/span>$/);
 assert.match(render(RecordIcon,{record:{kind:'Money lent',name:'Loan to a friend'}}),/>🤝<\/span>$/);
});

test('goal covers follow the goal name, then its kind',()=>{
 const {goalEmoji}=loadTS('lib/goal-emoji.ts');
 assert.equal(goalEmoji({name:'Emergency fund',kind:'savings'}),'🧯');
 assert.equal(goalEmoji({name:'Отпуск в Турции',kind:'savings'}),'🏖️');
 assert.equal(goalEmoji({name:'Uy uchun',kind:'net_worth'}),'🏡');
 assert.equal(goalEmoji({name:'Freedom',kind:'net_worth'}),'🎯');
 assert.equal(goalEmoji({name:'Rainy',kind:'savings'}),'🧯');
 assert.equal(goalEmoji({name:'Stack',kind:'investment'},true),'🪙');
 assert.equal(goalEmoji({name:'Stack',kind:'investment'}),'📈');
 assert.equal(goalEmoji({name:'Something',kind:'savings'}),'🐷');
});

test('form footer cancels through its callback and honours the busy state',()=>{
 const {FormFooter}=load('form-footer.tsx');
 assert.equal(render(FormFooter,{onCancel:()=>{}},React.createElement('button',null,'Save')),'<div class="record-form-footer"><button type="button">Cancel</button><button>Save</button></div>');
 assert.match(render(FormFooter,{busy:true,onCancel:()=>{},cancelLabel:'Close'}),/<button type="button" disabled="">Close<\/button>/);
});

test('confirm dialog blocks closing while busy, never submits a form and styles destructive actions',()=>{
 const dialog={};
 for(const name of ['AlertDialog','AlertDialogContent','AlertDialogTitle','AlertDialogDescription','AlertDialogFooter','AlertDialogCancel','AlertDialogAction'])dialog[name]=element('div');
 dialog.AlertDialogAction=function AlertDialogAction({variant,...props}){return React.createElement('div',{...props,'data-variant':variant});};
 const shown=[];
 const {ConfirmDialog}=load('confirm-dialog.tsx',{'@/components/ui/alert-dialog':dialog,'@/lib/feedback':{showError:message=>shown.push(message)}});
 const confirmed=[];let closed=0;
 const props={open:true,onClose:()=>closed++,title:'Delete this record?',description:'It moves to Recently deleted.',confirmLabel:'Delete record',onConfirm:()=>confirmed.push(1)};
 const html=render(ConfirmDialog,{...props,destructive:true});
 assert.match(html,/Delete this record\?[\s\S]*It moves to Recently deleted\.[\s\S]*Cancel[\s\S]*data-variant="destructive"[\s\S]*Delete record/);
 assert.doesNotMatch(render(ConfirmDialog,props),/data-variant="destructive"|disabled=""/);
 // The red comes from the Button variant; a bg-destructive class on the action loses to the default bg-primary (COMP-039).
 assert.doesNotMatch(fs.readFileSync('components/presentation-foundation/confirm-dialog.tsx','utf8'),/bg-destructive/);
 assert.match(render(ConfirmDialog,{...props,busy:true,cancelLabel:'Keep record'}),/<div disabled="">Keep record<\/div>/);
 const tree=ConfirmDialog({...props,busy:true});
 tree.props.onOpenChange(false);assert.equal(closed,0);
 ConfirmDialog(props).props.onOpenChange(false);assert.equal(closed,1);
 let prevented=0;
 const action=ConfirmDialog(props).props.children.props.children[3].props.children[1];
 action.props.onClick({preventDefault:()=>prevented++});
 assert.deepEqual([prevented,confirmed],[1,[1]]);
});

test('sign tone colours losses, treats surpluses as positive unless told otherwise, and ignores unknowns',()=>{
 const {signTone}=load('tone.ts');
 assert.equal(signTone(-1),'negative');
 assert.equal(signTone(0),undefined);
 assert.equal(signTone(250),'positive');
 assert.equal(signTone(250,true),undefined);
 assert.equal(signTone(-250,true),'negative');
 assert.equal(signTone(null),undefined);
 assert.equal(signTone(NaN),undefined);
});

test('liability tone marks any amount owed as negative and leaves no debt and unknowns uncoloured',()=>{
 const {liabilityTone}=load('tone.ts');
 assert.equal(liabilityTone(92035),'negative');
 assert.equal(liabilityTone(0),undefined);
 assert.equal(liabilityTone(null),undefined);
 assert.equal(liabilityTone(undefined),undefined);
 assert.equal(liabilityTone(NaN),undefined);
});

test('sortable items carry a named six-dot handle, and sortable lists render their items in order',()=>{
 const {SortableList,SortableItem}=load('sortable.tsx');
 const html=render(SortableList,{id:'goals',items:['a','b'],nameOf:id=>id,onMove(){}},React.createElement(SortableItem,{id:'a',label:'Emergency fund',as:'li',className:'goal-row'},'A'),React.createElement(SortableItem,{id:'b',label:'Car'},'B'));
 assert.match(html,/^<li class="sortable-item goal-row"[^>]*><button type="button" class="drag-handle" aria-label="Move Emergency fund"[^>]*aria-roledescription="sortable"[^>]*><svg/);
 assert.ok(html.indexOf('Move Emergency fund')<html.indexOf('Move Car'));
 assert.match(html,/<div class="sortable-item"[^>]*><button[^>]*aria-label="Move Car"/);
 // Wrapping badges (categories) use the grid layout and render the same handles.
 const grid=render(SortableList,{id:'categories',layout:'grid',items:['a'],nameOf:id=>id,onMove(){}},React.createElement(SortableItem,{id:'a',label:'Charity',as:'li'},'A'));
 assert.match(grid,/^<li class="sortable-item"[^>]*><button type="button" class="drag-handle" aria-label="Move Charity"/);
});

test('number fields fill in the maximum and say so instead of ignoring an over-limit entry',()=>{
 globalThis.requestAnimationFrame??=()=>0;
 // A tiny hook store that keeps state between two renders, like React does.
 const state=[];let cursor=0;
 const fakeReact={...React,useState:initial=>{const slot=cursor++;if(slot>=state.length)state.push(typeof initial==='function'?initial():initial);return [state[slot],next=>{state[slot]=next;}];},useRef:current=>({current}),useEffect:()=>{}};
 const {FormattedNumberInput}=load('formatted-number-input.tsx',{react:fakeReact,'@/components/ui/input':{Input:'input'}});
 const calls=[];const props={value:0,max:2.5,maxMessage:'Only 2.5 units available',onValueChange:(value,blank)=>calls.push([value,blank])};
 const field=FormattedNumberInput(props).props.children[0];
 field.props.onChange({currentTarget:{value:'3',selectionStart:1,setSelectionRange(){}}});
 assert.deepEqual(calls,[[2.5,false]]);assert.deepEqual(state,['2.5',true]);
 // Re-render with the state the keystroke left behind: the clamped value and the message.
 cursor=0;
 const shown=FormattedNumberInput({...props,value:2.5});
 const [input,message]=shown.props.children;
 assert.equal(input.props.value,'2.5');
 assert.equal(renderToStaticMarkup(message),'<small role="alert" class="muted">Only 2.5 units available</small>');
 // A later entry within the limit clears the message.
 cursor=0;FormattedNumberInput({...props,value:2.5}).props.children[0].props.onChange({currentTarget:{value:'2',selectionStart:1,setSelectionRange(){}}});
 cursor=0;assert.equal(FormattedNumberInput({...props,value:2}).props.children[1],false);
 // Without a custom message the limit itself is shown.
 state.length=0;cursor=0;
 FormattedNumberInput({value:0,max:100,onValueChange(){}}).props.children[0].props.onChange({currentTarget:{value:'250',selectionStart:3,setSelectionRange(){}}});
 cursor=0;assert.equal(renderToStaticMarkup(FormattedNumberInput({value:100,max:100,onValueChange(){}}).props.children[1]),'<small role="alert" class="muted">Enter 100 or less</small>');
});

test('pagination numbers its pages, hides itself when there is no other page, and moves to the page clicked',()=>{
 const {Pagination,pageNumbers}=load('pagination.tsx');
 assert.deepEqual(pageNumbers(1,4),[1,2,3,4]);
 assert.deepEqual(pageNumbers(1,12),[1,2,3,4,5,'gap',12]);
 assert.deepEqual(pageNumbers(6,12),[1,'gap',5,6,7,'gap',12]);
 assert.deepEqual(pageNumbers(12,12),[1,'gap',8,9,10,11,12]);
 const pages=[];const props={label:'Record pages',summary:'Page 1',page:1,hasNext:false,onPage:page=>pages.push(page)};
 assert.equal(render(Pagination,props),'');
 const html=render(Pagination,{...props,pageCount:3,hasNext:true});
 assert.match(html,/^<nav class="records-pagination" aria-label="Record pages"><span>Page 1<\/span><div><button type="button" class="page-step" aria-label="Previous" disabled="">/);
 assert.match(html,/aria-label="Page 1" aria-current="page">1<\/button>.*aria-label="Page 2">2<\/button>.*aria-label="Page 3">3<\/button>/);
 // A list read a page at a time knows only whether one more page follows.
 assert.match(render(Pagination,{...props,page:2,hasNext:true}),/>1<\/button>.*aria-current="page">2<\/button>.*>3<\/button>/);
 // A later page stays reachable back even when it came up empty.
 assert.match(render(Pagination,{...props,page:2,summary:'Page 2'}),/aria-label="Next" disabled=""/);
 const tree=Pagination({...props,page:2,pageCount:4,hasNext:true});
 const [previous,numbers,next]=tree.props.children[1].props.children;previous.props.onClick();next.props.onClick();numbers[3].props.onClick();numbers[1].props.onClick();
 assert.deepEqual(pages,[1,3,4],'clicking the current page does nothing');
 assert.match(render(Pagination,{...props,page:2,hasNext:true,disabled:true}),/aria-label="Previous" disabled="".*aria-label="Next" disabled=""/);
});

test('the range picker applies a preset at once, takes a custom range from two clicks in either order, and closes',()=>{
 const r=createRenderer();
 const {DateRangePicker}=r.load(`${dir}/date-range-picker.tsx`,{...overrides,'@/components/ui/popover':hostModule(),'@/components/presentation-foundation/date-picker':hostModule(),'lucide-react':hostModule()});
 const chosen=[];let props={label:'Period',presets:['this_month','last_month'],presetLabels:{this_month:'This month',last_month:'Last month'},preset:'this_month',range:{from:'2026-10-01',to:'2026-10-09'},max:'2026-10-09',onPreset:preset=>chosen.push(preset),onRange:range=>chosen.push(range)};
 r.mount(React.createElement(DateRangePicker,props));
 const popover=()=>r.find(byType('Popover'));const calendar=()=>r.find(byType('MonthCalendar'));
 assert.match(r.html(),/aria-label="Period: This month"/);
 r.fire(popover(),'onOpenChange',true);
 assert.deepEqual([calendar().props.draft,calendar().props.rangeTo,calendar().props.max],['2026-10-01','2026-10-09','2026-10-09'],'the calendar marks the chosen days');
 r.fire(calendar(),'onSelect','2026-10-07');
 assert.deepEqual([calendar().props.draft,calendar().props.rangeTo,popover().props.open],['2026-10-07',undefined,true],'the first click waits for the last day');
 assert.match(r.html(),/7 October 2026 – pick the last day/);
 r.fire(calendar(),'onSelect','2026-10-02');
 assert.deepEqual(chosen.pop(),{from:'2026-10-02',to:'2026-10-07'});
 assert.equal(popover().props.open,false);
 r.fire(popover(),'onOpenChange',true);
 const lastMonth=r.find(node=>node.type===overrides['@/components/ui/button'].Button&&node.props['aria-pressed']===false);
 r.fire(lastMonth,'onClick');
 assert.deepEqual([chosen.pop(),popover().props.open],['last_month',false]);
 r.mount(React.createElement(DateRangePicker,{...props,preset:'custom',range:{from:'2026-10-02',to:'2026-10-07'}}));
 assert.match(r.html(),/<span>2 October 2026 – 7 October 2026<\/span>/,'a custom range shows its days through the date formatter');
});

test('the owner filter lists what is shared and each person; nothing selected shows everyone',()=>{
 const pass=({children})=>React.createElement(React.Fragment,null,children);
 const {OwnerFilter}=load('owner-filter.tsx',{'@/components/ui/popover':{Popover:pass,PopoverTrigger:pass,PopoverContent:({children})=>React.createElement('div',null,children)}});
 const owners=[{id:'shared',name:'Shared'},{id:'p1',name:'Alex'},{id:'p2',name:'Sam'}];
 let html=render(OwnerFilter,{owners,value:[],onChange:()=>{}});
 assert.match(html,/<button type="button" class="business-filter-trigger" aria-label="Filter by owner"><svg[^>]*>.*?<\/svg><span>All owners<\/span>/);
 assert.match(html,/<ul role="listbox" aria-multiselectable="true" aria-label="Filter by owner"><li role="option" aria-selected="true">/);
 assert.equal((html.match(/role="option"/g)??[]).length,4);
 html=render(OwnerFilter,{owners,value:['p2'],onChange:()=>{}});
 assert.match(html,/data-active="true"[^>]*>.*?<span>Sam<\/span>/);
 assert.match(render(OwnerFilter,{owners,value:['p1','shared'],onChange:()=>{}}),/<span>2 selected<\/span>/);
});

test('a person avatar shows initials, named on hover and for screen readers',()=>{
 const {PersonAvatar,OwnerAvatar}=load('person-avatar.tsx');
 // An owner is one person, or the household's shared mark.
 assert.equal(render(OwnerAvatar,{owner:{id:'p1',name:'Alex Morgan'},size:'sm'}),render(PersonAvatar,{name:'Alex Morgan',size:'sm'}));
 assert.match(render(OwnerAvatar,{owner:{id:'shared',name:'Shared'}}),/^<span class="person-avatar" data-shared="" data-size="md" role="img" aria-label="Shared" title="Shared"><svg/);
 assert.equal(render(PersonAvatar,{name:'Alex Morgan'}),'<span class="person-avatar" data-size="md" role="img" aria-label="Alex Morgan" title="Alex Morgan">AM</span>');
 assert.match(render(PersonAvatar,{name:'sam@example.com',size:'sm'}),/data-size="sm"[^>]*>S<\/span>$/);
});

test('progress line shows the share over a capped line; only spending past its plan is marked over',()=>{
 const {ProgressLine}=load('progress-line.tsx');
 assert.equal(render(ProgressLine,{value:100,target:400,tone:'expense'}),'<span class="progress-line" data-tone="expense"><small>25%</small><span class="progress-track"><span style="width:25%"></span></span></span>');
 assert.match(render(ProgressLine,{value:300,target:200,tone:'expense'}),/data-over="true"><small>150%<\/small>.*width:100%/);
 assert.equal(render(ProgressLine,{value:1600,target:1500,tone:'income',label:'Received'}),'<span class="progress-line" data-tone="income"><small>Received · 107%</small><span class="progress-track"><span style="width:100%"></span></span></span>');
 assert.match(render(ProgressLine,{value:0,target:0,tone:'income'}),/<small>0%<\/small>.*width:0%/);
});

test('done tick marks a settled row and keeps the same space on an open one',()=>{
 const {DoneTick}=load('done-tick.tsx');
 assert.match(render(DoneTick,{done:true}),/^<span class="done-tick" data-done="true" aria-hidden="true"><svg/);
 assert.equal(render(DoneTick,{done:false}),'<span class="done-tick" aria-hidden="true"></span>');
});

test('the scheduled payment field offers each schedule by id, with its amount and how often it repeats',()=>{
 const {ScheduledPaymentField}=load('scheduled-payment-field.tsx',{'@/components/ui/native-select':{NativeSelect:element('select')}});
 const rent={id:'r1',name:'Flat rent',kind:'Rent expense',currency:'USD',amount:700,frequency:'Monthly',date:'2026-01-10',quantity:1,cost:0,rate:0,notes:''};
 const html=render(ScheduledPaymentField,{schedules:[rent],value:'r1',onChange(){}});
 assert.equal(html,'<label>Scheduled payment<select><option value="">Not a scheduled payment</option><option value="r1" selected="">Flat rent · $700 · Every month</option></select></label>');
 // Nothing to offer: no field at all.
 assert.equal(render(ScheduledPaymentField,{schedules:[],value:null,onChange(){}}),'');
});

test('the day-of-month field offers the start month\'s days and moves the date within that month',()=>{
 const {MonthDayField}=load('month-day-field.tsx',{'@/components/ui/native-select':{NativeSelect:element('select')}});
 const html=render(MonthDayField,{date:'2026-09-05',onChange(){}});
 assert.match(html,/^<label>Day of the month<select><option value="1">1<\/option>/);
 assert.match(html,/<option value="5" selected="">5<\/option>/);
 assert.match(html,/<option value="30">30<\/option><\/select><\/label>$/,'September has 30 days');
 const moved=[];
 const tree=MonthDayField({date:'2026-09-05',onChange:date=>moved.push(date)});
 tree.props.children[1].props.onChange({target:{value:'20'}});
 assert.deepEqual(moved,['2026-09-20']);
 assert.equal(render(MonthDayField,{date:'',onChange(){}}),'','no date, no field');
});

test('every chart takes its look from the shared chart kit, never inline styles', () => {
 const charts = fs.globSync('components/**/*.tsx').filter(file => /from 'recharts'/.test(fs.readFileSync(file, 'utf8')));
 assert.ok(charts.length >= 10, 'finds the charts');
 for (const file of charts) {
  const source = fs.readFileSync(file, 'utf8');
  assert.match(source, /from '@\/components\/presentation-foundation\/chart'/, file + ' imports the chart kit');
  assert.match(source, /<CartesianGrid \{\.\.\.chartGrid\}\/>|<Sankey|<PieChart/, file + ' uses the shared grid');
  // Styling the kit owns: grid dashes, axis lines, tooltip boxes, bar widths, animation and gradients.
  assert.doesNotMatch(source, /strokeDasharray="(2 6|3 3|3 5)"|contentStyle=|axisLine=\{false\}|tickLine=\{false\}|maxBarSize=|isAnimationActive=\{false\}|<linearGradient/, file + ' keeps chart styling in the kit');
 }
});

test('interval labels name a month, quarter or year through the shared formatters in every language', () => {
 const {intervalLabel}=load('chart.tsx');
 const {translate,locales}=loadTS('lib/i18n.ts');
 const labels=language=>{
  const t=(key,values)=>translate(language,key,values),locale=locales[language];
  return [intervalLabel('month',locale,t)('2026-07'),intervalLabel('month',locale,t,true)('2026-07'),intervalLabel('quarter',locale,t)('2026-Q3'),intervalLabel('year',locale,t)('2026')];
 };
 assert.deepEqual(labels('en'),['Jul','July 2026','Q3 2026','2026']);
 const [ruShort,ruLong,ruQuarter,ruYear]=labels('ru');
 assert.match(ruShort,/^июл/i);assert.match(ruLong,/^июль 2026$/i);assert.equal(ruQuarter,'3 кв. 2026');assert.equal(ruYear,'2026');
 const [,uzLong,uzQuarter,uzYear]=labels('uz');
 assert.match(uzLong,/^iyul 2026$/i);assert.equal(uzQuarter,'2026, 3-chorak');assert.equal(uzYear,'2026');
 assert.ok(labels('en').every(label=>!/^\d{4}-\d{2}$/.test(label)),'never the stored key');
});

test('the history chart draws what was recorded inside an outline named by its caller, and hides a series from its legend',()=>{
 const h=React.createElement,pass=name=>Object.assign(({children})=>h('div',{'data-part':name},children),{displayName:name});
 const Bar=Object.assign(({dataKey})=>h('span',{'data-bar':dataKey}),{displayName:'Bar'});
 const recharts={...Object.fromEntries(['ResponsiveContainer','BarChart','CartesianGrid','XAxis','YAxis','Tooltip'].map(name=>[name,pass(name)])),Bar};
 const r=createRenderer();
 const {HistoryChart}=r.load(`${dir}/history-chart.tsx`,{...overrides,recharts});
 const points=[{month:'2026-09',scheduled:700,recorded:70},{month:'2026-10',scheduled:700,recorded:630}];
 r.mount(h(HistoryChart,{points,currency:'USD',fill:'var(--foreground)',done:'Spent',outline:'Planned'}));
 assert.deepEqual(r.all(byType(Bar)).map(bar=>bar.props.dataKey),['scheduled','recorded']);
 const legend=r.find(node=>Array.isArray(node.props?.items)&&node.props.onToggle);
 assert.deepEqual(legend.props.items.map(item=>item.label),['Spent','Planned']);
 legend.props.onToggle('scheduled');r.update();
 assert.deepEqual(r.all(byType(Bar)).map(bar=>bar.props.dataKey),['recorded']);
 r.mount(h(HistoryChart,{points,currency:'USD',fill:'red',done:'Paid'}));
 assert.equal(r.find(node=>Array.isArray(node.props?.items)&&node.props.onToggle).props.items[1].label,'Scheduled payment','a schedule is the outline by default');
});

test('a hinted field keeps its explanation behind an ⓘ on the label line, after the control so the label still focuses it',()=>{
 const {HintedLabel}=load('hinted-label.tsx',{'@/components/presentation-foundation/info-hint':{InfoHint:({children})=>React.createElement('i',{className:'info-hint'},children)}});
 const html=render(HintedLabel,{label:'Start date',hint:'When this debt began.'},React.createElement('input'));
 assert.equal(html,'<label class="hinted-label"><span class="hinted-label-text">Start date</span><input/><i class="info-hint">When this debt began.</i></label>');
 assert.match(render(HintedLabel,{label:'Rate',hint:'x',className:'record-amount'},React.createElement('input')),/^<label class="hinted-label record-amount">/);
});

test('a grouped picker names the chosen item, lists groups with counts, and searches names and group labels',()=>{
 const popover={Popover:({children})=>React.createElement('span',null,children),PopoverTrigger:({children})=>children,PopoverContent:({children,className})=>React.createElement('div',{className},children)};
 const {GroupedPicker}=load('grouped-picker.tsx',{'@/components/ui/popover':popover,'@/components/ui/input':{Input:element('input')}});
 const items=[{id:'',name:'Not linked',group:''},{id:'b:1',name:'Café',group:'Business'},{id:'p:1',name:'Flat',group:'Property'},{id:'p:2',name:'Garage',group:'Property'}];
 const props={label:'Linked to',placeholder:'Not linked',searchLabel:'Business or property',allLabel:'All',emptyText:'None',groups:['Business','Property'],groupLabel:group=>group,items,value:'p:1',onChange:()=>{}};
 const html=render(GroupedPicker,props);
 assert.match(html,/<span>Flat<\/span>/,'the trigger names the chosen item');
 assert.match(html,/<span>All<\/span><small>4<\/small>.*<span>Business<\/span><small>1<\/small>.*<span>Property<\/span><small>2<\/small>/);
 assert.match(render(GroupedPicker,{...props,value:'x'}),/<span>Not linked<\/span><svg/,'nothing chosen shows the placeholder');
});

test('a headline tile with href is one link to its page; right-to-left words are never split into rolling characters',()=>{
 const {StatTile}=load('stat-tile.tsx',{'@/components/presentation-foundation/drawer-link':{DrawerLink:({href,className,children})=>React.createElement('a',{href,className},children)},'@/components/presentation-foundation/rolling-text':{RollingText:({text})=>React.createElement('b',null,text)}});
 assert.equal(render(StatTile,{label:'Net worth',value:'$10',href:'/assets'}),'<a href="/assets" class="stat-tile stat-tile-link"><h3>Net worth</h3><strong><b>$10</b></strong></a>');
 assert.match(render(StatTile,{label:'Net worth',value:'$10'}),/^<article class="stat-tile">/);
 const {RollingText}=load('rolling-text.tsx');
 assert.equal(render(RollingText,{text:'المتبقي 2,376 US$'}),'<span>المتبقي 2,376 US$</span>','Arabic letters keep joining');
 assert.match(render(RollingText,{text:'2,376 US$'}),/^<roll-text>/,'a figure alone still rolls');
});

test('a dialog opens on its field marked data-autofocus, else its first editable field, never a read-only one',()=>{
 const {useReturnFocus}=loadTS('components/ui/return-focus.ts',{react:{...React,useState:initial=>[typeof initial==='function'?initial():initial],useRef:current=>({current})}});
 globalThis.document={activeElement:null,body:{},getElementById:()=>null};
 try{
  const focused=[];
  const field=name=>({focus(){focused.push(name);}});
  const useOpened=queries=>{const event={defaultPrevented:false,preventDefault(){this.defaultPrevented=true;},currentTarget:{querySelector:selector=>queries(selector)}};useReturnFocus().onOpenAutoFocus(event);return event;};
  useOpened(selector=>selector.startsWith('[data-autofocus]')?field('name'):field('first'));
  useOpened(selector=>selector.startsWith('[data-autofocus]')?null:(assert.match(selector,/:not\(\[readonly\]\)/),field('first')));
  assert.deepEqual(focused,['name','first']);
  assert.equal(useOpened(()=>null).defaultPrevented,false,'a dialog of choices keeps Radix\'s own focus');
 }finally{delete globalThis.document;}
});

test('colour choices mark the chosen swatch, offer Automatic only with a default colour, and report the pick',()=>{
 const {ColorChoices}=load('color-choices.tsx');
 const picked=[];
 const html=render(ColorChoices,{value:'green',colors:['blue','green'],automatic:'hsl(1 2% 3%)',onChange:color=>picked.push(color)});
 assert.match(html,/aria-checked="false" aria-label="Automatic" style="--swatch:hsl\(1 2% 3%\)"/);
 assert.match(html,/aria-checked="true" aria-label="Green"/);
 assert.doesNotMatch(render(ColorChoices,{value:null,colors:['blue'],onChange(){}}),/Automatic/);
 const tree=ColorChoices({value:null,colors:['blue'],automatic:'red',onChange:color=>picked.push(color)});
 const [automatic,swatches]=tree.props.children[1].props.children;
 automatic.props.onClick();swatches[0].props.onClick();
 assert.deepEqual(picked,[null,'blue']);
});

test('a tile aside sits at the end of the label line instead of adding a line under the figure',()=>{
 const {StatTile}=load('stat-tile.tsx',{'@/components/presentation-foundation/drawer-link':{DrawerLink:({href,className,children})=>React.createElement('a',{href,className},children)},'@/components/presentation-foundation/rolling-text':{RollingText:({text})=>React.createElement('b',null,text)}});
 assert.equal(render(StatTile,{label:'Due in 7 days',value:'$60',href:'/upcoming',aside:'1 due soon'}),'<a href="/upcoming" class="stat-tile stat-tile-link"><div class="stat-tile-head"><h3>Due in 7 days</h3><span>1 due soon</span></div><strong><b>$60</b></strong></a>');
 assert.equal(render(StatTile,{label:'Net worth',value:'$1'}),'<article class="stat-tile"><h3>Net worth</h3><strong><b>$1</b></strong></article>');
});

test('colour choices can add fixed colours and the system picker, whose changes arrive live',()=>{
 const {ColorChoices}=load('color-choices.tsx');
 const html=render(ColorChoices,{value:'#123456',colors:['blue'],presets:['#0ea5e9'],custom:true,onChange(){}});
 assert.match(html,/aria-checked="false" aria-label="#0ea5e9" style="--swatch:#0ea5e9"/);
 assert.match(html,/<label class="color-custom" data-chosen="true" style="--swatch:#123456" title="Custom colour"><input type="color" aria-label="Custom colour" value="#123456"\/>/);
 assert.match(render(ColorChoices,{value:'#0ea5e9',colors:[],presets:['#0ea5e9'],custom:true,onChange(){}}),/aria-checked="true" aria-label="#0ea5e9".*<label class="color-custom" title/);
 const picked=[];
 const tree=ColorChoices({value:null,colors:[],custom:true,onChange:(...args)=>picked.push(args)});
 const label=tree.props.children[1].props.children.at(-1);
 label.props.children.props.onChange({currentTarget:{value:'#abcdef'}});
 assert.deepEqual(picked,[['#abcdef',true]]);
});

test('value-axis money ticks never read the same: compact first, then more digits, then the whole amount', () => {
 const {distinctMoneyTick}=load('chart.tsx');
 const read=ticks=>ticks.map(distinctMoneyTick(ticks,'USD','en-US'));
 assert.deepEqual(read([0,1000000,2000000]),['$0','$1M','$2M']);
 assert.deepEqual(read([1400000,1425000,1450000,1475000]),['$1.4M','$1.43M','$1.45M','$1.48M']);
 assert.deepEqual(read([1400000,1405000,1410000]),['$1,400,000','$1,405,000','$1,410,000']);
});

test('the opening loader is a busy status that names itself and draws a left-to-right chart with twelve volume bars', () => {
 const { BootChart } = load('boot-chart.tsx');
 const html = render(BootChart, { label: 'Loading your workspace…' });
 assert.match(html, /^<div role="status" aria-busy="true" class="boot-chart"><span class="sr-only">Loading your workspace…<\/span>/);
 assert.match(html, /class="boot-chart-plot" dir="ltr"/);
 assert.match(html, /<path class="boot-chart-line" d="M0 70 L[^"]+ L240 20" pathLength="1"><\/path>/);
 assert.equal((html.match(/<line class="boot-chart-grid"/g) ?? []).length, 3);
 assert.equal((html.match(/<i style="height:/g) ?? []).length, 12);
 // The dot sits on the last point of the line.
 assert.match(html, /class="boot-chart-dot" style="left:100%;top:20\.8333/);
});

test('a side column beside a longer one stays on screen: it publishes its height for the sticky rule, and stops on unmount',()=>{
 const {StickySide,watchSideHeight}=load('sticky-side.tsx');
 assert.equal(render(StickySide,{as:'aside',className:'recurring-side','aria-label':'Coming up'},'x'),'<aside class="sticky-side recurring-side" aria-label="Coming up">x</aside>');
 assert.equal(render(StickySide,{},'x'),'<div class="sticky-side">x</div>');
 const seen=[];let disconnected=false;
 globalThis.ResizeObserver=class{constructor(callback){this.callback=callback;seen.push(this);}observe(){}disconnect(){disconnected=true;}};
 try{
  const style=new Map(),node={offsetHeight:640,style:{setProperty:(key,value)=>style.set(key,value)}};
  const stop=watchSideHeight(node);
  assert.equal(style.get('--side-height'),'640px','published at once');
  node.offsetHeight=1180;seen[0].callback();
  assert.equal(style.get('--side-height'),'1180px','and again when the column grows');
  stop();assert.ok(disconnected);
 }finally{delete globalThis.ResizeObserver;}
 assert.equal(watchSideHeight({}),undefined,'no observer, no pin height: the column keeps the top-bar offset');
 // The rule: a column that fits sits under the 60px top bar; a taller one holds its foot 24px above the screen's edge.
 const shell=fs.readFileSync('app/styles/shell.css','utf8');
 assert.match(shell,/\.sticky-side\{position:sticky;top:min\(84px,calc\(100dvh - var\(--side-height,0px\) - 24px\)\);align-self:start\}/);
 // One column: the dashboard's first column would ride over the second, so it stops pinning there and while cards move.
 const overview=fs.readFileSync('app/styles/overview-budget.css','utf8');
 assert.match(overview,/@container content \(max-width:900px\)\{\.dashboard-grid\{grid-template-columns:minmax\(0,1fr\)\}\.dashboard-grid>\.dashboard-column\{position:static\}\}/);
 assert.match(overview,/\.dashboard-grid\[data-arranging\]>\.dashboard-column\{position:static\}/);
});
