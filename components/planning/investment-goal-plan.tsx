"use client";
import { useId, useState } from 'react';
import { ErrorPopup } from '@/components/presentation-foundation/error-popup';
import Link from 'next/link';
import { Target } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { FormattedNumberInput } from '@/components/presentation-foundation/formatted-number-input';
import { useLanguage } from '@/components/language-provider';
import { useUnsavedNavigation } from '@/components/discard-changes';
import { usePortfolioHistory } from '@/hooks/use-portfolio-history';
import { formatDate, formatMoney, formatPercent, formatQuantity } from '@/lib/format';
import { InvestmentGoalChart } from './investment-goal-chart';
import { investmentGoalItems, investmentGoalPlan, investmentGoalHistory, investmentGoalTargets, investmentGoalStatus } from '@/lib/investment-goals';
import { holdingAccountValue } from '@/lib/holding-accounts';
import type { MarketData } from '@/lib/market';
import type { Goal, PlanningData } from '@/lib/planning';

/** The accounts the goal's holdings are in, each once with its balance: several coins often share one. */
function AccountBalances({items,data,currency,market}:{items:ReturnType<typeof investmentGoalItems>;data:PlanningData;currency:string;market:MarketData|null}){
 const {t,locale}=useLanguage();
 const accounts=[...new Map(items.flatMap(({progress})=>progress?[[progress.account.id,progress.account] as const]:[])).values()].map(account=>({id:account.id,name:account.name,total:holdingAccountValue({...account,currency},data.records,market).total}));
 if(!accounts.length)return null;
 return <><dl className="investment-goal-accounts">{accounts.map(account=><div key={account.id}><dt>{t('Account balance')} · {account.name}</dt><dd>{account.total===null?'—':formatMoney(account.total,currency,locale)}</dd></div>)}</dl>
  {accounts.some(account=>account.total===null)&&<p className="muted">{t('Account balance is unavailable because an exchange rate is missing.')}</p>}</>;
}

/** The plan's status as a pill: green when the plan gets there, amber when it falls short or its date has passed. */
const statusTone=(status:ReturnType<typeof investmentGoalStatus>)=>status==='Target reached'||status==='On track with this plan'?' goal-status is-on_track':status==='Below target with this plan'||status==='Target date passed'?' goal-status is-at_risk':'';

export function InvestmentGoalPlan({goal,data,today,owner,demo,revision,currency,market,save,onEdit}:{goal:Goal;owner:string|null;demo:boolean;revision:number;data:PlanningData;today:string;currency:string;market:MarketData|null;save:(action:string,data:unknown)=>Promise<void>;onEdit:()=>void}){
 const {t,locale}=useLanguage(),id=useId();
 const [targets,setTargets]=useState(()=>investmentGoalTargets(goal));
 const [savedTargets,setSavedTargets]=useState(targets);
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 const dirty=JSON.stringify(targets)!==JSON.stringify(savedTargets);
 const updateMonthly=(index:number,monthly:number)=>setTargets(previous=>previous.map((target,i)=>i===index?{...target,monthly_contribution:monthly}:target));
 const confirmation=useUnsavedNavigation(dirty);
 // What was held on past days needs the trades; until they arrive (or if they cannot be read) the chart starts today.
 const {history}=usePortfolioHistory(owner,demo,revision);
 const past=demo?{records:data.records,movements:[],events:[]}:history?{records:history.records,movements:history.movements??[],events:history.events}:null;
 const items=investmentGoalItems({...goal,investment_targets:targets},data);
 const severalAccounts=new Set(items.map(item=>item.progress?.account.id)).size>1;
 return <section className="panel goal-forecast investment-goal-plan" aria-labelledby={id}>
  <header className="goal-planner-header"><div className="goal-planner-heading"><span className="goal-planner-icon"><Target size={22} aria-hidden="true"/></span><div><p className="eyebrow">{t('Accumulation plan')}</p><h2 id={id}>{goal.name}</h2><p className="muted">{goal.target_date?`${t('Target date')}: ${formatDate(goal.target_date,locale)}`:t('Choose a target date to see your plan.')}</p></div></div><Button variant="outline" disabled={busy} onClick={onEdit}>{t('Edit goal')}</Button></header>
  <AccountBalances items={items} data={data} currency={currency} market={market}/>
  <div className="investment-target-plans" data-several={items.length>1||undefined}>{items.map(({target,progress},index)=>{
   const units=(amount:number)=>`${formatQuantity(amount,locale)} ${target.asset_symbol}`;
   const monthly=Number(target.monthly_contribution??0);
   const plan=progress?investmentGoalPlan({...goal,...target},progress.current,today,monthly):null;
   const reached=progress!==null&&progress.current>=target.target;
   const status=investmentGoalStatus(target.target,progress?.current??null,plan);
   return <section className="investment-target-row" key={index} aria-labelledby={`${id}-${index}`}>
    <h3 id={`${id}-${index}`}>{target.asset_symbol}{progress&&severalAccounts?` · ${progress.account.name}`:''}</h3>
    {!progress?<p role="alert" className="error">{t('The selected investment account is unavailable. Edit this goal to choose an account.')}</p>:<>
     <div className="investment-goal-progress"><span>{t('{percent} complete',{percent:formatPercent(progress.percent,locale,1)})}</span><span className={'status-badge'+statusTone(status)}>{t(status)}</span><progress value={progress.percent} max={100} aria-label={t('Goal progress')}/></div>
     <div className="investment-plan-body"><div className="investment-plan-controls"><dl className="goal-card-values"><div><dt>{t('Currently held')}</dt><dd>{units(progress.current)}</dd></div><div><dt>{t('Target quantity')}</dt><dd>{units(target.target)}</dd></div><div><dt>{t('Remaining')}</dt><dd>{units(progress.remaining)}</dd></div></dl>
     <fieldset className="tracker-fields investment-goal-fields" disabled={busy||goal.archived}>
      <label>{t('Units to add each month')} · {target.asset_symbol}<FormattedNumberInput required={false} value={monthly} max={1e12} onValueChange={value=>updateMonthly(index,value)}/></label>
      <div className="entry-actions"><Button type="button" variant="outline" disabled={plan?.required==null||plan.required>1e12} onClick={()=>{if(plan?.required!=null)updateMonthly(index,plan.required);}}>{t('Use required contribution')}</Button></div>
     </fieldset>
     {reached?<p className="positive">{t('You have reached this quantity target.')}</p>:plan?.overdue?<p className="muted">{t('The target date has passed. Edit the goal to set a new date.')}</p>:null}
     {plan&&!plan.overdue&&<div className="ownership-summary"><p>{t('Projected quantity by target date')}: <strong>{units(plan.projected)}</strong></p><p>{t('Required each month')}: <strong>{plan.required===null?'—':units(plan.required)}</strong></p>{!plan.months&&!reached&&<p>{t('The target date is before the next monthly contribution. Add units sooner or choose a later date.')}</p>}</div>}
     </div>{plan&&!plan.overdue&&<section className="goal-chart-section investment-goal-chart" aria-labelledby={`${id}-${index}-chart`}>
      <h4 id={`${id}-${index}-chart`}>{t('Your path to the goal')} · {target.asset_symbol}</h4>
      <div className="goal-projection-chart" role="region" aria-label={`${t('Your path to the goal')} · ${target.asset_symbol}`} tabIndex={0}><InvestmentGoalChart history={past?investmentGoalHistory(target,past.records,past.movements,past.events,today):[]} points={plan.points} target={target.target} symbol={target.asset_symbol} today={today}/></div>
     </section>}</div>
    </>}
   </section>;
  })}</div>

  <div className="entry-actions"><Button disabled={busy||goal.archived||!dirty||items.some(item=>!item.progress)} onClick={async()=>{setBusy(true);setError('');try{await save('goal',{...goal,...targets[0],investment_targets:targets,annual_return:0});setSavedTargets(targets);}catch(reason){setError((reason as Error).message);}finally{setBusy(false);}}}>{t(busy?'Saving…':'Save plan')}</Button></div>
  <details className="investment-plan-method"><summary>{t('How this plan works')}</summary>  <p className="goal-help">{t('Progress follows the coins or shares held in the selected account. Buying increases progress; selling or moving holdings out reduces it. Price changes do not affect this goal.')}</p>
<p className="goal-help">{t('The plan adds units on each monthly anniversary, starting next month. It does not assume an investment return or place trades.')}</p><p className="goal-help">{t('This goal tracks holdings without reserving them or changing your balances. The same holdings may appear in more than one goal.')} <Link href="/assets">{t('Manage holdings')}</Link></p></details>
  <ErrorPopup message={error}/>
 {confirmation}</section>;
}
