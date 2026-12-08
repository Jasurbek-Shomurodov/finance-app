import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {loadTS} from './helpers/load-ts.mjs';
import {stylesheet} from './helpers/stylesheet.mjs';

const language={useLanguage:()=>({locale:'en-US',t:(text,values={})=>text.replace(/\{(\w+)\}/g,(_,key)=>values[key]??key)})};
const render=(component,props,...children)=>renderToStaticMarkup(React.createElement(component,props,...children));

test('page header shows its eyebrow, hint and actions only when they are provided',()=>{
 const hint={InfoHint:({children})=>React.createElement('i',null,children)};
 const {PageHeader}=loadTS('components/presentation-foundation/page-header.tsx',{'@/components/presentation-foundation/info-hint':hint});
 // No subtitle line: explanations sit behind the ⓘ next to the title.
 assert.equal(render(PageHeader,{title:'Accounts'}),'<header class="page-heading"><div><h1>Accounts</h1></div></header>');
 assert.equal(render(PageHeader,{title:'Upcoming payments',hint:'Reminders never move money.'}),'<header class="page-heading"><div><h1>Upcoming payments<i>Reminders never move money.</i></h1></div></header>');
 // Views of the page sit right after the title.
 assert.equal(render(PageHeader,{title:'Goals',tabs:React.createElement('nav',{className:'segmented page-tabs'},'Overview')}),'<header class="page-heading"><div><h1>Goals</h1><nav class="segmented page-tabs">Overview</nav></div></header>');
 const full=render(PageHeader,{title:'Hi there!',eyebrow:'29 September 2026'},React.createElement('button',null,'Add'));
 assert.match(full,/<p class="page-eyebrow">29 September 2026<\/p><h1>Hi there!<\/h1>/);
 assert.match(full,/<div class="entry-actions"><button>Add<\/button><\/div>/);
});

test('stat tiles keep the value text intact, roll its digits and colour it only for a stated tone',()=>{
 const {StatTile,StatTiles}=loadTS('components/presentation-foundation/stat-tile.tsx');
 const html=render(StatTiles,{columns:3,label:'Debts'},
  React.createElement(StatTile,{label:'Money you owe',value:'$92,726'}),
  React.createElement(StatTile,{label:'Net lending position',value:'-$80,507',tone:'negative'},React.createElement('p',null,'Shortfall')));
 assert.match(html,/^<div class="stat-tiles" data-columns="3" role="group" aria-label="Debts">/);
 assert.match(html,/<h3>Money you owe<\/h3><strong><roll-text><roll-chars aria-hidden="true"><roll-char>\$<\/roll-char><roll-digit>.*?<span class="sr-only">\$92,726<\/span><\/roll-text><\/strong><\/article>/);
 assert.match(html,/<strong class="negative"><roll-text>.*?<span class="sr-only">-\$80,507<\/span><\/roll-text><\/strong><p>Shortfall<\/p>/);
 assert.equal(render(StatTile,{label:'Target date',value:'28 January 2027',rolling:false}),'<article class="stat-tile"><h3>Target date</h3><strong>28 January 2027</strong></article>','a date does not roll');
 assert.doesNotMatch(render(StatTiles,{},null),/role=|aria-label=/);
 // An explanation sits behind the ⓘ in the heading, never as a sentence under the figure.
 const hinted=loadTS('components/presentation-foundation/stat-tile.tsx',{'@/components/presentation-foundation/info-hint':{InfoHint:({children})=>React.createElement('i',{className:'info-hint'},children)}});
 assert.equal(render(hinted.StatTile,{label:'Age of Money',value:'12 days',hint:'How long money waits.'},React.createElement('p',null,'+3 days vs 30 days ago')),'<article class="stat-tile"><h3>Age of Money<i class="info-hint">How long money waits.</i></h3><strong>12 days</strong><p>+3 days vs 30 days ago</p></article>'.replace('<strong>12 days</strong>',render(hinted.StatTile,{label:'x',value:'12 days'}).match(/<strong>.*<\/strong>/)[0]));
 assert.match(render(hinted.StatTile,{label:'x',value:'12 days'}),/<span class="sr-only">12 days<\/span>/);
});

test('debt summary totals stay whole amounts, money you owe and a net shortfall are marked negative',()=>{
 const {DebtSummary}=loadTS('components/debt-summary.tsx',{'@/components/language-provider':language});
 const entry=(id,kind,amount)=>({id,name:id,kind,amount,quantity:1,cost:0,rate:0,currency:'USD',frequency:'Once',date:'2026-09-01'});
 const owing=render(DebtSummary,{currency:'USD',entries:[entry('lent','Money lent',1200.75),entry('loan','Loan',5000.4)]});
 // Figures roll their digits; the whole amount is the text screen readers get.
 assert.match(owing,/<strong><roll-text>(?:(?!<\/strong>).)*<span class="sr-only">\$1,201<\/span><\/roll-text><\/strong>/);
 assert.match(owing,/<strong class="negative"><roll-text>(?:(?!<\/strong>).)*<span class="sr-only">\$5,000<\/span><\/roll-text><\/strong>/);
 assert.match(owing,/<strong class="negative"><roll-text>(?:(?!<\/strong>).)*<span class="sr-only">\u2212\$3,800<\/span><\/roll-text><\/strong>/);
 assert.doesNotMatch(owing.replace(/<roll-chars aria-hidden="true">.*?<\/roll-chars>/g,''),/\.\d/);
 const ahead=render(DebtSummary,{currency:'USD',entries:[entry('lent','Money lent',900)]});
 assert.doesNotMatch(ahead,/class="(?:positive|negative)"/);
});

test('asset card names its share on the bar with one decimal, a dash without a total, and clamps the bar',()=>{
 const {AssetCard}=loadTS('components/presentation-foundation/asset-card.tsx',{'@/components/language-provider':language});
 const base={record:{kind:'Stock',name:'ACME'},label:'Stock',worth:'$1,500',detailsLabel:'Asset details',details:null};
 const html=render(AssetCard,{...base,share:12.345,fact:{label:'Gain/loss',value:'-$20',tone:'negative'}},'actions');
 assert.match(html,/<h3>ACME<\/h3>/);
 assert.match(html,/<dt>Gain\/loss<\/dt><dd class="negative">-\$20<\/dd>/);
 assert.match(html,/role="img" aria-label="Share of holdings: 12\.3%"/);
 assert.match(html,/style="width:12\.345%"/);
 const unknown=render(AssetCard,{...base,share:null},'actions');
 assert.match(unknown,/aria-label="Share of holdings: —"/);
 assert.doesNotMatch(unknown,/<dl/);
 assert.match(unknown,/style="width:0%"/);
 assert.doesNotMatch(unknown,/Gain\/loss/);
 assert.match(render(AssetCard,{...base,share:140},'actions'),/style="width:100%"/);
});

test('every dropdown is the shared NativeSelect, with its padded chevron',()=>{
 const walk=dir=>fs.readdirSync(dir,{withFileTypes:true}).flatMap(entry=>entry.isDirectory()?walk(`${dir}/${entry.name}`):/\.tsx$/.test(entry.name)?[`${dir}/${entry.name}`]:[]);
 const raw=[...walk('components'),...walk('app')].filter(file=>file!=='components/ui/native-select.tsx'&&/<select[\s>]/.test(fs.readFileSync(file,'utf8')));
 assert.deepEqual(raw,[],'a raw <select> draws the browser arrow against the edge');
});

test('redesigned pages translate every label and use the shared formatters',()=>{
 const files=['components/presentation-foundation/page-header.tsx','components/presentation-foundation/stat-tile.tsx','components/presentation-foundation/asset-card.tsx','components/presentation-foundation/brand.tsx','components/debt-summary.tsx','components/asset-dashboard.tsx','components/asset-accounts.tsx','components/recently-deleted.tsx','components/planning/upcoming-page.tsx','components/planning/accounts-page.tsx','components/planning/accounts/account-activity.tsx','components/planning/accounts/accounts-overview.tsx','components/planning/accounts/use-account-filters.tsx','components/planning/accounts/account-cards.tsx','components/planning/accounts/account-directory.tsx','components/planning/accounts/account-menu.tsx','components/planning/accounts/add-account-dialog.tsx','components/planning/accounts/business-holdings.tsx','components/planning/accounts/holding-rows.tsx','components/planning/goals-page.tsx','components/settings-layout.tsx','components/telegram-panel.tsx','components/phone-sign-in.tsx','app/auth/telegram/page.tsx','components/telegram-nudge.tsx','components/onboarding-screen.tsx','components/settings-panel.tsx','components/income-sources-panel.tsx','components/workspace/app-drawer.tsx','components/workspace/top-bar.tsx','components/workspace/workspace-shell.tsx','components/workspace/workspace-dialogs.tsx','components/workspace/records-table.tsx','components/workspace/screen-notices.tsx','components/budget/budget-rows.tsx','components/budget/planned-input.tsx','components/budget/left-to-budget-card.tsx','components/budget/settings-dialogs.tsx','components/transactions/pickers.tsx','components/transactions/tags.tsx','components/transactions/bulk-edit.tsx','components/transactions/transaction-row.tsx','components/transactions/rule-dialog.tsx','components/transactions/rules-list.tsx','components/dashboard-cards.tsx','components/cash-flow-report.tsx','components/planning/goal-detail.tsx','components/household-panel.tsx',...fs.readdirSync('components/workspace/screens').map(file=>'components/workspace/screens/'+file)];
 const sources=files.map(file=>[file,fs.readFileSync(file,'utf8')]);
 for(const language of ['en','ru','uz']){
  const labels=JSON.parse(fs.readFileSync(`lib/locales/${language}.json`,'utf8'));
  for(const [file,source] of sources)for(const [,,message] of source.matchAll(/\bt\((["'])((?:(?!\1).)+)\1[,)]/g))assert.ok(labels[message],`${language}: ${file}: ${message}`);
 }
 for(const [file,source] of sources.slice(0,9)){
  assert.ok(!/new Intl\.|toLocaleString|toFixed\(/.test(source),file);
  assert.ok(!source.includes('type="date"'),file);
 }
});

test('shared surfaces are defined once and the stylesheet has no unterminated comments',()=>{
 const css=stylesheet();
 for(const selector of ['.panel{','.stat-tile{','.page-heading{','.segmented{','.topbar{'])assert.equal(css.split('\n').filter(line=>line.startsWith(selector)).length,1,selector);
 const stripped=css.replace(/\/\*[\s\S]*?\*\//g,'');
 assert.ok(!stripped.includes('/*'));
 assert.equal((stripped.match(/\{/g)||[]).length,(stripped.match(/\}/g)||[]).length);
});

test('selectors that once had a later override keep one rule with the value that was in effect',()=>{
 const css=stylesheet().replace(/\/\*[\s\S]*?\*\//g,'').replace(/\s*([{};:])\s*/g,'$1');
 const rules=selector=>css.split('}').map(chunk=>chunk.split('{').slice(-2)).filter(([head])=>head.trim()===selector).map(([,body])=>body);
 for(const [selector,body] of [
  ['.goal-chart-canvas','width:100%;min-width:0;height:100%'],
  ['.import-preview','max-height:400px;overflow:auto;margin-block:16px;'],
  ['.record-dialog textarea','width:100%;resize:vertical;min-height:80px!important;max-height:180px'],
  ['.category-settings .category-rows','display:grid;list-style:none;padding:0;margin:0'],
 ])assert.deepEqual(rules(selector),[body],selector);
 assert.deepEqual(rules('.portfolio-editor-dialog'),[],'the dialog shell sizes and scrolls it');
 assert.deepEqual(rules('.budget-year thead th:first-child'),[],'the header corner takes the header tint from .budget-year thead th');
 assert.doesNotMatch(rules('.budget-year th[scope=row],.budget-year thead th:first-child')[0],/background/);
 assert.match(rules('.budget-year thead th')[0],/background:var\(--muted\)/);
 assert.match(rules('.budget-year th[scope=row]')[0],/background:var\(--card\)/);
});

test('the logo links to the main page from every screen that shows it',()=>{
 const element=tag=>function Element(all){const props={...all};return React.createElement(tag,props);};
 const {Brand}=loadTS('components/presentation-foundation/brand.tsx',{...{'@/components/language-provider':language},'@/components/presentation-foundation/drawer-link':{DrawerLink:element('a')}});
 const html=render(Brand,{});
 assert.match(html,/^<a href="\/" class="brand"><span class="mark">h<i>\.<\/i><\/span><span>HOGGISH<small class="block">PERSONAL FINANCE<\/small><\/span><\/a>$/);
 assert.match(render(Brand,{compact:true,badge:'Demo'}),/^<a href="\/" class="brand brand-compact" aria-label="Hoggish"><span class="mark">h<i>\.<\/i><\/span><span class="brand-badge">Demo<\/span><\/a>$/,'the drawer shows the mark alone');
 assert.match(render(Brand,{badge:'Demo'}),/<\/span><span class="brand-badge">Demo<\/span><\/a>$/,'the sample workspace is labelled beside the logo');
 // The drawer, sign-in, loading, setup and account pages all render the same mark.
 for(const file of ['components/workspace/app-drawer.tsx','components/workspace/workspace-shell.tsx','app/auth/access/page.tsx','app/auth/confirm/page.tsx'])assert.match(fs.readFileSync(file,'utf8'),/<Brand/,file);
 const css=stylesheet();
 assert.equal(css.split('\n').filter(line=>line.startsWith('.brand{')).length,1);
 assert.match(css,/\.brand\{[^}]*text-decoration:none/);
});

test('row lists keep their columns lined up from row to row',()=>{
 const css=stylesheet();
 const template=selector=>css.match(new RegExp(selector.replace(/[.*+?^${}()|[\]\\>]/g,'\\$&')+'\\{[^}]*?grid-template-columns:([^;}]+)'))?.[1];
 // Each of these rows is its own grid, so a bare `auto` column would size to that row's own amount and shift its neighbours.
 for(const row of ['.report-transaction-list>li>*','.account-holding-row','.tax-transactions li>button']){
  const columns=template(row);
  assert.ok(columns,`${row} has a column template`);
  assert.match(columns,/minmax\((?:max-content|[\d.]+rem),[\d.]+fr\)/,`${row}: its amount column takes a share of the row, not just its own width (${columns})`);
 }
 // Flow bars (which replaced the share bars) share one grid: every row is a subgrid of the list, so a long amount
 // widens the amount column for all rows alike and no row shifts against its neighbours.
 assert.match(css,/\.flow-bars\{display:grid;grid-template-columns:[^;}]*max-content[;}]/);
 assert.match(css,/\.flow-bars>li,\.flow-bar-row\{display:grid;grid-column:1\/-1;grid-template-columns:subgrid\}/);
 // The transactions ledger is a table, so every row shares its columns; amounts never wrap and sit at the end.
 assert.match(css,/\.transactions-table th\.num,\.transactions-table td\.num\{text-align:end\}/);
 assert.match(css,/\.transaction-amount\{[^}]*white-space:nowrap/);
 // Recurring and Coming up rows still place their amount beside both lines on a phone (the table change once dropped it).
 assert.match(css,/@container content \(max-width:600px\)\{\.transaction-amount\{grid-row:1\/3;grid-column:-2\}\}/);
 assert.match(css,/\.recurring-row\{display:grid;grid-template-columns:subgrid/,'recurring and subscription rows share one set of columns per list');
 assert.match(css,/\.recurring-list>ul,\.subscription-list\{display:grid;grid-template-columns:/);
});

test('page titles and actions sit in the top bar, as in a desktop app',()=>{
 const bar=fs.readFileSync('components/workspace/top-bar.tsx','utf8'),shell=fs.readFileSync('components/workspace/workspace-shell.tsx','utf8'),header=fs.readFileSync('components/presentation-foundation/page-header.tsx','utf8'),css=stylesheet();
 assert.match(shell,/<TopBarSlotProvider><main className="workspace" ref=\{arrivals\}>[\s\S]*<\/main><\/TopBarSlotProvider>/,'the bar and the routed screen share one slot');
 assert.match(bar,/<div className="topbar-page-title" ref=\{slot\?\.titleRef\}\/><span className="topbar-title">/,'the section name stands in until the page puts its title there');
 assert.match(bar,/\{roomy && !crowded && <div className="topbar-page-actions" ref=\{slot\?\.actionsRef\}\/>\}/,'actions join the bar only where it has room');
 assert.match(header,/createPortal\(<>\{heading\}/);
 assert.match(header,/slot\.actions \? actions && createPortal\(actions, slot\.actions\) : \(\(!tabsInBar && tabs\) \|\| actions\) && <header/,'actions stay on the page on phones');
 assert.match(css,/\.topbar-page-title:not\(:empty\)\+\.topbar-title\{display:none\}/);
 assert.match(fs.readFileSync('components/workspace/top-bar.tsx','utf8'),/\{!readOnly && <AddMenu onExpense=\{quickExpense\} onIncome=/,'Add sits in the bar on every screen');
 assert.doesNotMatch(fs.readFileSync('components/presentation-foundation/loading-placeholder.tsx','utf8'),/className="page-heading"/,'no heading placeholder under a bar that already names the page');
});

test('every control in the top bar shares one height, padding, radius and type, centred on the bar',()=>{
 const css=stylesheet();
 assert.match(css,/\.topbar\{--topbar-control:38px;/,'one height for the bar\'s controls');
 assert.match(css,/@media\(pointer:coarse\)\{\.topbar\{--topbar-control:44px\}\}/,'touch screens raise every control to the 44px floor together');
 assert.match(css,/\.topbar :is\(\.topbar-location,\.topbar-actions\) :is\(\[data-slot=button\],\[data-slot=dropdown-menu-trigger\],\[data-slot=popover-trigger\],\[data-slot=sidebar-trigger\],\.date-picker-trigger\):not\(\.info-hint\)\{height:var\(--topbar-control\);min-height:var\(--topbar-control\);padding-block:0;padding-inline:12px;border-radius:var\(--radius-control\);font-size:var\(--type-small\);font-weight:500;/,'buttons, menu triggers and the page\'s own actions alike');
 assert.match(css,/\.topbar :is\(\.topbar-location,\.topbar-actions\) :is\(\[data-size\^=icon\],\.drawer-toggle,\.theme-toggle\)\{width:var\(--topbar-control\);min-width:var\(--topbar-control\);padding:0\}/,'icon-only controls are square');
 assert.match(css,/\.topbar \.header-currency-switch\{box-sizing:border-box;height:var\(--topbar-control\);/,'the currency switch is as tall as the buttons beside it');
 assert.match(css,/\.topbar \.header-currency-switch>button\{height:100%;min-height:0!important;/);
 assert.doesNotMatch(css,/\.topbar-actions \[data-slot=button\]\{height:38px/,'no second height for the bar\'s own buttons');
});

test('the top bar switches between the two display currencies in place, and the rates credit sits in the footer',()=>{
 const bar=fs.readFileSync('components/workspace/top-bar.tsx','utf8'),shell=fs.readFileSync('components/workspace/workspace-shell.tsx','utf8'),css=stylesheet();
 assert.match(bar,/preferencesData\.currencies\.length > 1 && <Segmented className="header-currency-switch"/,'a one-tap switch, shown only when there is a second currency');
 assert.doesNotMatch(bar,/Popover/,'no pop-up for the display currency');
 assert.doesNotMatch(shell,/Rates By Exchange Rate API|fx-note|Updated \{date\}/,'no exchange-rate date or credit under the pages');
 assert.match(fs.readFileSync('components/settings-panel.tsx','utf8'),/\{!demo && ratesDate && <p className="preferences-rates-credit">[^\n]*formatDate\(ratesDate, locale\)[^\n]*Rates By Exchange Rate API/,'the rates credit sits with the currencies in Settings');
 assert.match(css,/\[data-slot=sidebar\]\[data-mobile=true\]::after\{[^}]*background:inherit/,'the phone drawer has no strip of backdrop under it');
});

test('Goals, Reports and Cash flow switch their views from tabs beside the title, which fall back to the page when the bar is full',()=>{
 for(const [file,label] of [['components/workspace/screens/reports-screen.tsx','Reports'],['components/workspace/screens/cash-flow-screen.tsx','Cash flow'],['components/planning/goals-page.tsx','Goals'],['components/planning/accounts-page.tsx','Accounts'],['components/workspace/screens/budget-screen.tsx','Budget'],['components/workspace/screens/assets-screen.tsx','Investments'],['components/workspace/screens/loans-debts-screen.tsx','Loans & debts'],['components/planning/upcoming-page.tsx','Recurring'],['components/workspace/screens/transactions-screen.tsx','Transactions']]){
  const source=fs.readFileSync(file,'utf8');
  assert.match(source,new RegExp(`<PageHeader title=\\{t\\('${label}'\\)\\} tabs=\\{<Segmented (as="nav" )?className="page-tabs"`),file);
  assert.doesNotMatch(source,/cashflow-tabs/,file);
 }
 // Settings opens one section at a time from a grouped sub-navigation; old anchors (#account) fall back to the first.
 const {sectionOf}=loadTS('components/settings-layout.tsx',{'@/components/language-provider':{useLanguage:()=>({t:text=>text})},'@/components/presentation-foundation/page-header':{PageHeader:()=>null}});
 for(const [hash,section] of [['','preferences'],['account','preferences'],['preferences','preferences'],['telegram','telegram'],['security','security'],['benchmarks','benchmarks'],['household','household'],['rules','rules'],['tags','tags'],['categories','categories'],['businesses','businesses'],['data-tools','data-tools'],['unknown','preferences']])assert.equal(sectionOf(hash),section,hash);
 const settingsLayout=fs.readFileSync('components/settings-layout.tsx','utf8');
 assert.match(settingsLayout,/<nav className="settings-nav" aria-label=\{t\('Settings'\)\}>/);
 assert.match(settingsLayout,/aria-current=\{active===section\.id\?'page':undefined\}/);
 assert.match(fs.readFileSync('components/planning/upcoming-page.tsx','utf8'),/\{skipped\.length > 0 && <details className="panel tools-panel">/,'no empty Skipped occurrences fold');
 assert.match(fs.readFileSync('components/planning/upcoming-page.tsx','utf8'),/const reminderGroup = reminders\.length > 0 && <ReminderGroup /,'no empty debt and maturity group');
 // Accounts keeps its operations behind a Recent activity tab; every screen adds money in, out or across from the bar's Add.
 assert.match(fs.readFileSync('components/planning/accounts-page.tsx','utf8'),/\{view==='activity'&&<AccountActivity /);
 assert.match(fs.readFileSync('components/planning/accounts/account-activity.tsx','utf8'),/<section className="panel account-activity">/);
 assert.doesNotMatch(fs.readFileSync('components/workspace/screens/cash-flow-screen.tsx','utf8'),/addCashFlow\('Other expense'\)/);
 // Recurring sets up schedules through Add recurring: income as a fixed income source, a bill already repeating, or a plan.
 const recurringScreen=fs.readFileSync('components/workspace/screens/upcoming-screen.tsx','utf8');
 assert.match(recurringScreen,/addRecurringIncome\(\)/);
 const budgetScreen=fs.readFileSync('components/workspace/screens/budget-screen.tsx','utf8');
 // A Budget row's ⋯ menu edits the category and makes it recurring or stops its bills; tapping the name opens its details.
 assert.match(budgetScreen,/\{ label: t\('Edit'\), onSelect: \(\) => edit\(row\) \}/,'a Budget row is edited from its ⋯ menu');
 assert.match(budgetScreen,/bills\.length \? \{ label: t\('Stop recurring'\), onSelect: \(\) => stopRecurring\(bills\) \} : \{ label: t\('Make recurring'\), onSelect: \(\) => makeRecurring\(row\) \}/,'a Budget row becomes recurring, or stops its bills');
 assert.match(budgetScreen,/archiveSchedule\(\{ source: 'record', record: bill \}, true\)/,'stopping archives the bills, as Recurring does');
 assert.match(budgetScreen,/onOpen: setViewing/);assert.match(budgetScreen,/<CategoryDetailsDialog /);assert.match(budgetScreen,/addCashFlow\([^\n]*'Monthly', \{ name: name\(row\), amount: Math\.round\(row\.budget \|\| row\.actual\)/);assert.match(recurringScreen,/addCashFlow\('Other expense', 'Monthly'\)/);assert.doesNotMatch(recurringScreen,/ExpensePlan/,'spending plans are Budget categories now');
 const header=fs.readFileSync('components/presentation-foundation/page-header.tsx','utf8'),bar=fs.readFileSync('components/workspace/top-bar.tsx','utf8'),css=stylesheet();
 assert.match(header,/\{tabsInBar && tabs\}<\/>, slot\.title\)/,'tabs join the title while the bar has room for them');
 assert.match(header,/const tabsInBar = slot\.tabsInBar \|\| !!slot\.actions;/,'tabs stay in the bar when only the actions are crowded out');
 assert.match(fs.readFileSync('components/workspace/top-bar.tsx','utf8'),/barWidthNeeded\(node, false\) \+ \(previous >= 2 \? 8 : 0\) > room \? 2/,'the tabs leave the bar only when they do not fit without the actions');
 assert.match(header,/\(\(!tabsInBar && tabs\) \|\| actions\) && <header className=\{`\$\{classes\} page-heading-actions`\}>\{!tabsInBar && tabs\}\{actions\}<\/header>/,'otherwise they open the page');
 assert.match(bar,/\{roomy && !crowded && <div className="topbar-page-actions"/,'a bar that overflowed keeps only the title');
 assert.match(bar,/setCrowded\(previous => barWidthNeeded\(node, false\) \+ \(previous >= 2 \? 8 : 0\) > room \? 2 : barWidthNeeded\(node\) \+ \(previous >= 1 \? 8 : 0\) > room \? 1 : 0\)/,'the same widths always give the same answer, with a little slack before each level clears');
 assert.match(css,/\.segmented:not\(\.page-tabs\)\{display:flex;width:100%;flex-wrap:wrap/,'page tabs stay on one scrolling line on phones');
 assert.match(css,/\.segmented\.page-tabs>button:focus-visible\{outline:2px solid var\(--ring\);outline-offset:-2px/,'focus shows inside the tab, never clipped to a line');
});

test('typed text is never spellchecked or autocorrected',()=>{
 const sources=['app','components'].flatMap(function walk(dir){return fs.readdirSync(dir,{withFileTypes:true}).flatMap(entry=>{const file=`${dir}/${entry.name}`;return entry.isDirectory()?walk(file):/\.tsx$/.test(file)?[file]:[];});});
 assert.match(fs.readFileSync('app/layout.tsx','utf8'),/<html [^>]*spellCheck=\{false\}/);
 for(const file of ['components/ui/input.tsx','components/ui/textarea.tsx','components/ui/command.tsx']){
  const source=fs.readFileSync(file,'utf8');
  assert.match(source,/spellCheck=\{false\}/,file);
  assert.match(source,/autoCorrect="off"/,file);
 }
 // Free text goes through Textarea, which carries both attributes.
 for(const file of sources.filter(file=>file!=='components/ui/textarea.tsx'))assert.doesNotMatch(fs.readFileSync(file,'utf8'),/<textarea\b/,file);
 const {Textarea}=loadTS('components/ui/textarea.tsx');
 assert.equal(render(Textarea,{rows:2}),'<textarea spellCheck="false" autoCorrect="off" rows="2"></textarea>');
});
