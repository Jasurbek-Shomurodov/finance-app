// The morning Telegram digest, in the owner's language: a greeting with one
// line of encouragement, what was spent and earned yesterday, this month's income
// and expenses so far against the same days of last month, how net worth moved,
// what the budget leaves for each day, where the money went, and what is overdue
// or due soon. Pure.
// It is sent as a picture (digestCard); the text is for languages the card's
// font cannot draw.
import {categoryColor} from './category-colors';
import type {MoneyDestination} from './digest-flow';
import {income} from './finance';
import {daysBetween,monthEnd,shiftDay} from './calendar-days';
import type {DigestDays} from './digest-day';
import {formatDate,formatNumber,formatPercent} from './format';
import type {Language} from './i18n';
import type {RateTable} from './money';
import type {DueItem} from './planning';
import type {CardChart,CardHero,CardList,CardMeter,CardPanel,CardRow,CardTile,FlowNode,ReportCard} from './report-card';
import {color} from './report-card-kit';
import {kindIcon,type CardIcon} from './report-card-icons';
import {escapeHtml} from './telegram';
import {messageKit} from './telegram-kit';
const motivation=['Small steps add up to big results.','A clear view of your money is the first step to calm.','Every record you add makes tomorrow easier to plan.','Progress beats perfection. Keep going.'];
export type DigestExtras={
 name?:string;currency?:string;
 /** Units of each currency per US dollar (the latest snapshot's rates), to show every payment in `currency`. */
 rates?:RateTable|null;
 /** Net worth in `currency` today, and at the last snapshot before this month began, for how it moved this month. */
 netWorth?:{amount:number;start?:number};
 /** Income and expenses from the 1st of this month to today, with expenses by category, largest first; `previous` is the
  * same days of last month, left out when it is incomplete. `missing` when an amount had no rate, so no total is complete. */
 cashflow?:{income:number;spending:number;missing?:boolean;categories:{key:string;label:string;amount:number}[];previous?:{income:number;spending:number;categories:{key:string;amount:number}[]};
  /** Income by source, largest first, named like the categories; and the cash moved this month into investments, a
   * mortgage's principal, other debts and money lent (lib/digest-flow.ts). Both left out when a rate was missing. */
  sources?:{key:string;label:string;amount:number}[];moved?:Partial<Record<MoneyDestination,number>>};
 /** What the investments earned this month so far, in `currency` (lib/digest-investments.ts); left out when unknown. */
 investments?:{monthPnl:number};
 /** The month ahead (lib/digest-plan.ts): the budget against what was spent in its categories, the savings goal funded
  * first, and the cash on hand in `currency` with what is still to pay from it this month; each left out when it is
  * not known. */
 plan?:{budget?:{total:number;spent:number};goal?:{name:string;saved:number;target:number;currency:string};cash?:{balance:number;due?:number}};
 /** Yesterday's spending, income and largest transactions, and each day's spending this month (lib/digest-day.ts). */
 days?:DigestDays;
};
/** The days the digest covers: this month from the 1st to `today`, and the same days of last month, cut at its end. */
export function digestPeriods(today:string){
 const from=today.slice(0,8)+'01',previousTo=shiftDay(from,-1),previousFrom=previousTo.slice(0,8)+'01';
 const sameDay=previousFrom.slice(0,8)+today.slice(8);
 return {from,to:today,previousFrom,previousTo:sameDay<previousTo?sameDay:previousTo};
}
/** Snapshots the digest reads: enough to reach back past the 1st of any month. */
export const digestSnapshots=33;
/** Categories drawn as their own flow; the rest are one "Other" flow. */
const flowsShown=5;
/** Characters of payment lines one message can hold beside the digest's greeting and figures. */
const paymentsSectionBudget=3200;
const overdueShown=10;
/** Payment rows one card shows, so the list stays a glance; a longer one ends with how many were left out. */
const cardRows=6;
/** Overdue rows the card shows at most, so a backlog still leaves room for what is due next. */
const cardOverdue=3;
type Kit=ReturnType<typeof messageKit>;
/** What kind of payment an item is, when it is not a plain bill: a repayment, a maturity or income. */
function paymentKind(item:DueItem,t:Kit['t']){
 return item.type==='repayment'||item.type==='installment'?t('repayment'):item.type==='maturity'?t(item.record.kind==='Treasury bill'?'Treasury bill maturity':item.record.kind==='Bond'?'bond maturity':'deposit maturity'):income.includes(item.record.kind)?t('income'):null;
}
/** The overdue items, the most recent ten, newest first, so a long backlog never hides what is due next; then each day. */
function paymentGroups<T>(items:DueItem[],today:string,{t,locale}:Kit,line:(item:DueItem,overdue:boolean)=>T){
 const groups:{title:string;overdue:boolean;lines:T[]}[]=[];
 const overdue=items.filter(item=>item.overdue);
 if(overdue.length)groups.push({title:t('Overdue'),overdue:true,lines:[...overdue].sort((a,b)=>b.date.localeCompare(a.date)).slice(0,overdueShown).map(item=>line(item,true))});
 const byDay=new Map<string,DueItem[]>();
 for(const item of items.filter(item=>!item.overdue))byDay.set(item.date,[...(byDay.get(item.date)??[]),item]);
 for(const [date,dayItems] of byDay)groups.push({title:date===today?t('Today'):formatDate(date,locale),overdue:false,lines:dayItems.map(item=>line(item,false))});
 return groups;
}
const greetingOf=({t}:Kit,name:string|undefined,today:string)=>({title:name?t('Good morning, {name}',{name}):t('Good morning'),note:t(motivation[Math.floor(Date.parse(today)/86400000)%motivation.length])});
/** The overdue and upcoming payments, grouped by day, each as it was entered (its own amount and currency, so no rate is
 * needed); null when there are none. Also the bot's Upcoming payments answer. */
export function paymentsSection(items:DueItem[],language:Language,today:string):string|null{
 if(!items.length)return null;
 const kit=messageKit(language),{locale,t,money}=kit;
 const line=(item:DueItem,overdue:boolean)=>{
  // One payment: its amount as entered, in its own currency (AGENTS.md, entered or converted).
  const kind=paymentKind(item,t);
  return `• ${escapeHtml(item.record.name)} · ${income.includes(item.record.kind)?'+':''}${money(item.amount,item.record.currency)}${kind?' · '+kind:''}${overdue?' · '+formatDate(item.date,locale):''}`;
 };
 const groups=paymentGroups(items,today,kit,line);
 // Telegram refuses messages over 4,096 characters, so a long list stops early and says how many items are left.
 const sections:string[]=[];let length=0,shown=0;
 for(const group of groups){
  const lines:string[]=[];
  for(const text of group.lines){if(length+text.length+group.title.length>paymentsSectionBudget)break;lines.push(text);length+=text.length+1;shown++;}
  if(!lines.length)break;
  sections.push(`<b>${group.title}</b>\n${lines.join('\n')}`);length+=group.title.length+2;
 }
 const hidden=items.length-shown;
 return `<b>${t('Upcoming payments')}</b> · ${formatDate(today,locale)}\n\n${sections.join('\n\n')}${hidden?`\n• ${t('{count} more',{count:formatNumber(hidden,locale,0)})}`:''}`;
}
/** Net worth's change this month; null without a value from before it began. */
const grown=(netWorth:DigestExtras['netWorth'])=>netWorth&&netWorth.start!==undefined?netWorth.amount-netWorth.start:null;
/** The digest's figures as lines of text, each when it is known: yesterday, the month so far, net worth, the
 * investments and the budget. */
function digestFacts(kit:Kit,extras:DigestExtras,today:string):string[]{
 const {t}=kit,money=(value:number)=>kit.money(value,extras.currency??'USD');
 const signed=(value:number)=>(value<0?'−':'+')+money(Math.abs(value));
 const facts:string[]=[];
 const day=extras.days?.yesterday;
 if(day?.count&&!day.missing)facts.push(`🗓 ${t('Yesterday: spent {spent}, income {income}.',{spent:money(day.spent),income:money(day.income)})}`);
 // An incomplete total is never shown as if it were the whole month.
 if(extras.cashflow?.missing)facts.push(`🧾 ${t('This month')}: ${t('Exchange rate unavailable.')}`);
 else if(extras.cashflow)facts.push(`🧾 ${t('This month: income {income}, expenses {expenses}.',{income:money(extras.cashflow.income),expenses:money(extras.cashflow.spending)})}`);
 if(extras.netWorth){
  const change=grown(extras.netWorth);
  facts.push(`📈 ${t('Net worth')}: ${money(extras.netWorth.amount)}${change!==null&&Math.round(change)!==0?' · '+t('{change} this month',{change:signed(change)}):''}`);
 }
 if(extras.investments&&Math.round(extras.investments.monthPnl)!==0)facts.push(`💼 ${t('Investments')}: ${t('{change} this month',{change:signed(extras.investments.monthPnl)})}`);
 const cash=extras.plan?.cash;
 if(cash)facts.push(`💵 ${[t('Total cash')+': '+money(cash.balance),...(cashDue(cash)?[t('{amount} still due this month',{amount:money(cash.due!)})]:[])].join(' · ')}`);
 const budget=digestMeter(kit,extras,today);
 if(budget)facts.push(`🎯 ${[t('Monthly budget')+': '+budget.remaining,budget.note].filter(Boolean).join(' · ')}`);
 return facts;
}
export function digestMessage(items:DueItem[],language:Language,today:string,extras:DigestExtras={}):string{
 const kit=messageKit(language),{t}=kit;
 const {title,note}=greetingOf(kit,extras.name?.trim()&&escapeHtml(extras.name.trim()),today);
 const greeting=`☀️ <b>${title}</b>\n<i>${note}</i>`;
 const payments=paymentsSection(items,language,today)??t('Nothing is due soon.');
 const facts=digestFacts(kit,extras,today);
 return [greeting,facts.join('\n'),payments].filter(Boolean).join('\n\n');
}
/** What was spent this month, against the same days of last month in plain words: spending more or less is never
 * coloured as good or bad news, and the arrow only says which way. Beside it, a bar for each day's spending with
 * yesterday's drawn solid, and the average a day. */
function spendingHero(kit:Kit,extras:DigestExtras,flow:NonNullable<DigestExtras['cashflow']>):CardHero{
 const {t}=kit,money=(value:number)=>kit.money(value,extras.currency??'USD'),label=t('Spent this month');
 if(flow.missing)return {label,value:'—',detail:t('Exchange rate unavailable.')};
 const {spending,previous}=flow,difference=previous?Math.abs(spending-previous.spending):0,daily=extras.days?.daily;
 const spark=daily?.length?{spark:{values:daily,...(daily.length>1?{highlight:daily.length-2}:{}),caption:`${t('Average a day')}: ${money(spending/daily.length)}`}}:{};
 if(!previous?.spending)return {label,value:money(spending),...spark};
 if(Math.round(difference)===0)return {label,value:money(spending),detail:t('Same as last month by this day'),...spark};
 const less=spending<previous.spending;
 return {label,value:money(spending),detail:t(less?'{amount} less than last month by this day':'{amount} more than last month by this day',{amount:money(difference)}),direction:less?'down':'up',...spark};
}
function digestFigures(kit:Kit,extras:DigestExtras):{hero?:CardHero;figures:CardTile[]}{
 const {t,locale}=kit,currency=extras.currency??'USD',money=(value:number)=>kit.money(value,currency);
 const signed=(value:number)=>(value<0?'−':'+')+money(Math.abs(value));
 const figures:CardTile[]=[],flow=extras.cashflow,hero=flow&&spendingHero(kit,extras,flow);
 if(flow&&!flow.missing){
  const {spending,previous}=flow,net=flow.income-spending;
  figures.push(
   {label:t('Income'),value:money(flow.income),icon:'wallet',...(previous?{detail:`${t('Last month')}: ${money(previous.income)}`}:{})},
   {label:t('Net cash flow'),value:(net<0?'−':'')+money(Math.abs(net)),icon:'arrowUpDown',...(net>0&&flow.income>0?{detail:t('{percent} of income',{percent:formatPercent(net/flow.income*100,locale,0)}),tone:'good' as const}:{})},
  );
 }
 if(extras.netWorth){
  const change=grown(extras.netWorth),moved=change!==null&&Math.round(change)!==0;
  figures.push({label:t('Net worth'),value:money(extras.netWorth.amount),icon:'chart',...(moved?{detail:t('{change} this month',{change:signed(change)}),tone:change<0?'bad' as const:'good' as const}:{})});
 }
 // The investments' own result this month, apart from the money put into them.
 const earned=extras.investments?.monthPnl;
 if(earned!==undefined&&Math.round(earned)!==0)figures.push({label:t('Investments'),value:signed(earned),icon:'trendingUp',detail:t('Profit and loss this month'),tone:earned<0?'bad' as const:'good' as const});
 return {...(hero?{hero}:{}),figures};
}
/** The month's budget as a bar: what is left of it or how far spending went over, its total, and what the rest allows
 * for each day left in the month, today included, in whole amounts rounded down. */
function digestMeter(kit:Kit,extras:DigestExtras,today:string):CardMeter|undefined{
 const budget=extras.plan?.budget,{t}=kit,money=(value:number)=>kit.money(value,extras.currency??'USD');
 if(!budget)return undefined;
 const left=budget.total-budget.spent,daily=Math.floor(left/(daysBetween(today,monthEnd(today.slice(0,7)))+1));
 return {title:t('Monthly budget'),total:t('{amount} total',{amount:money(budget.total)}),remaining:t(left<0?'{amount} over':'{amount} left',{amount:money(Math.abs(left))}),share:budget.spent/budget.total,tone:left<0?'bad':'good',...(daily>0?{note:t('{amount} a day to stay on budget',{amount:money(daily)})}:{})};
}
/** Yesterday in one card: what was spent and earned beside the title, in the display currency, and the largest
 * transactions as they were entered. */
function digestActivity(kit:Kit,extras:DigestExtras):CardList|undefined{
 const day=extras.days?.yesterday,{t}=kit,money=(value:number)=>kit.money(value,extras.currency??'USD');
 if(!day)return undefined;
 if(!day.count)return {title:t('Yesterday'),sections:[],empty:t('Nothing was recorded yesterday.')};
 // A total with an amount no rate converts is not shown as if it were the whole day.
 const aside=day.missing?t('Exchange rate unavailable.'):[`${t('Spent')}: ${money(day.spent)}`,...(day.income>0?[`${t('Income')}: ${money(day.income)}`]:[])].join(' · ');
 const rows=day.items.map((item):CardRow=>({label:item.name,value:(item.income?'+':'')+kit.money(item.amount,item.currency),...(item.label!==item.name?{detail:item.label}:{}),icon:kindIcon(item.key),color:categoryColor(item.key),...(item.income?{tone:'good' as const}:{})}));
 return {title:t('Yesterday'),aside,sections:[{rows}]};
}
/** The next payments in one list, each as it was entered with when it is due: at most three overdue ones, newest first,
 * then the days ahead until the card holds `cardRows`. */
function digestPayments(kit:Kit,items:DueItem[],today:string):{list:CardList;hidden:number}{
 const {t,locale}=kit;
 const groups=paymentGroups(items,today,kit,(item,overdue):CardRow=>{
  const incoming=income.includes(item.record.kind),kind=paymentKind(item,t),date=formatDate(item.date,locale);
  const when=overdue?`${t('Overdue')} · ${date}`:item.date===today?t('Today'):date;
  const icon:CardIcon=incoming?'wallet':item.type==='repayment'||item.type==='installment'?'landmark':item.type==='maturity'?'coins':kindIcon(item.record.kind);
  return {label:item.record.name,value:(incoming?'+':'')+kit.money(item.amount,item.record.currency),detail:[when,kind].filter(Boolean).join(' · '),icon,...(overdue?{detailTone:'bad' as const,color:color.bad}:incoming?{tone:'good' as const,color:color.good}:{})};
 });
 const rows:CardRow[]=[];
 for(const group of groups){
  const taken=group.lines.slice(0,Math.min(cardRows-rows.length,group.overdue?cardOverdue:cardRows));
  if(!taken.length)break;
  rows.push(...taken);
 }
 return {list:{title:t('Upcoming payments'),sections:[{rows}],empty:t('Nothing is due soon.')},hidden:items.length-rows.length};
}
/** True when payments are still due from the cash this month. */
const cashDue=(cash:{due?:number})=>cash.due!==undefined&&Math.round(cash.due)>0;
/** The savings goal funded first, in its own currency, and the cash on hand: every cash account as one total, with
 * what is still to pay from it this month, in red when the cash does not cover it. */
function digestPanels(kit:Kit,extras:DigestExtras):CardPanel[]{
 const {t,locale}=kit,{goal,cash}=extras.plan??{},panels:CardPanel[]=[];
 if(goal){
  const share=goal.saved/goal.target;
  panels.push({title:goal.name,icon:'shield',value:kit.money(goal.saved,goal.currency),detail:t('of {amount}',{amount:kit.money(goal.target,goal.currency)}),share,note:t('{percent} funded',{percent:formatPercent(Math.min(1,share)*100,locale,0)}),noteTone:'good'});
 }
 if(cash){
  const money=(value:number)=>kit.money(value,extras.currency??'USD');
  panels.push({title:t('Total cash'),icon:'wallet',value:(cash.balance<0?'−':'')+money(Math.abs(cash.balance)),...(cashDue(cash)?{note:t('{amount} still due this month',{amount:money(cash.due!)}),...(cash.due!>cash.balance?{noteTone:'bad' as const}:{})}:{})});
 }
 return panels;
}
/** Where money went besides spending, in the order the Sankey lists them, with the label and colour of each. */
const destinations:{key:MoneyDestination;label:string;detail?:string;color:string;icon:CardIcon}[]=[
 {key:'invested',label:'Investments',color:'#3567c9',icon:'trendingUp'},
 {key:'mortgage',label:'Mortgage',detail:'Principal',color:'#9a6a3a',icon:'house'},
 {key:'debt',label:'Debt principal paid',color:'#b4583c',icon:'landmark'},
 {key:'lent',label:'Money lent',color:'#7a62c2',icon:'handCoins'},
];
/** Where this month's money went, as a Sankey: each income source (and what came out of savings when more went out than
 * came in) flowing into each spending category, what was invested, paid off a mortgage or another debt, or lent, and
 * what stayed in the accounts. A category shows last month's amount by the same day beside it. */
function digestFlow(kit:Kit,extras:DigestExtras):CardChart[]{
 const {t,locale}=kit,currency=extras.currency??'USD',money=(value:number)=>kit.money(value,currency);
 const flow=extras.cashflow;
 if(!flow||flow.missing||(!flow.income&&!flow.spending))return [];
 const moved=destinations.map(item=>({...item,amount:Math.max(0,flow.moved?.[item.key]??0)})).filter(item=>Math.round(item.amount)>0);
 const kept=flow.income-flow.spending-moved.reduce((sum,item)=>sum+item.amount,0);
 const base=Math.max(flow.income,flow.income-kept),share=(amount:number)=>formatPercent(amount/base*100,locale,0);
 const before=new Map(flow.previous?.categories.map(category=>[category.key,category.amount]));
 const node=(label:string,amount:number,color:string,icon:CardIcon,detail?:string):FlowNode=>({label,amount,color,icon,value:money(amount),detail:[share(amount),detail].filter(Boolean).join(' · ')});
 const lastMonth=(amount:number|undefined)=>amount?`${t('Last month')}: ${money(amount)}`:undefined;
 const shown=flow.categories.slice(0,flowsShown),rest=flow.categories.slice(flowsShown);
 const restAmount=rest.reduce((sum,category)=>sum+category.amount,0),restBefore=rest.reduce((sum,category)=>sum+(before.get(category.key)??0),0);
 // Each category keeps its own colour from the app and the tail folds into one grey flow; what stayed is green.
 const targets=[
  ...shown.map(category=>node(category.label,category.amount,categoryColor(category.key),kindIcon(category.key),lastMonth(before.get(category.key)))),
  ...(restAmount>0?[node(t('Other'),restAmount,'#9aa38f','ellipsis',lastMonth(restBefore))]:[]),
  ...moved.map(item=>node(t(item.label),item.amount,item.color,item.icon,item.detail&&t(item.detail))),
  ...(Math.round(kept)>0?[node(t('Kept in accounts'),kept,'#4d7c0f','piggyBank')]:[]),
 ];
 // Income by source when it is known and adds up; otherwise one Income source.
 const named=flow.sources?.filter(source=>source.amount>0)??[],known=named.reduce((sum,source)=>sum+source.amount,0);
 const incomes=named.length&&Math.abs(known-flow.income)<1?named.map(source=>({label:source.label,amount:source.amount,value:money(source.amount),color:categoryColor(source.key)})):flow.income>0?[{label:t('Income'),amount:flow.income,value:money(flow.income),color:'#2f7d32'}]:[];
 const sources=[...incomes,...(Math.round(kept)<0?[{label:t('From savings'),amount:-kept,value:money(-kept),color:'#9aa38f'}]:[])];
 // The middle bar is named Income when income is all that flows through it.
 const total=Math.round(kept)<0||!incomes.length?{}:{total:{label:t('Income'),value:money(flow.income)}};
 return targets.length?[{kind:'flow',title:t('Where your money went'),sources,targets,...total}]:[];
}
/** A key only when its value is known, so the card leaves the block out. */
const optional=<K extends string,V>(key:K,value:V|undefined)=>(value===undefined?{}:{[key]:value}) as Partial<Record<K,V>>;
/** The digest as a picture: the greeting and the day in the header with this month's spending against last month and a
 * bar for each day, the month's figures, yesterday's transactions, the budget and what it leaves a day, where the money
 * went as a Sankey, the savings goal and the cash on hand, then the next payments as they were entered. The
 * caption is the greeting, so the chat list shows who it is for. */
export function digestCard(items:DueItem[],language:Language,today:string,extras:DigestExtras={}):{card:ReportCard;caption:string}{
 const kit=messageKit(language),{locale,t}=kit;
 const name=extras.name?.trim(),{title}=greetingOf(kit,name,today),{list,hidden}=digestPayments(kit,items,today);
 const card:ReportCard={
  title,period:formatDate(today,locale),
  ...digestFigures(kit,extras),...optional('activity',digestActivity(kit,extras)),...optional('meter',digestMeter(kit,extras,today)),charts:digestFlow(kit,extras),panels:digestPanels(kit,extras),list,
  // Totals are in the display currency; a payment reads as it was entered.
  footer:[hidden>0?t('{count} more',{count:formatNumber(hidden,locale,0)}):null,t('Totals are in {currency}',{currency:extras.currency??'USD'})].filter(Boolean).join(' · '),
 };
 return {card,caption:`☀️ <b>${name?t('Good morning, {name}',{name:escapeHtml(name)}):t('Good morning')}</b>`};
}
