import type { Goal } from './planning';
import { convertAmount } from './market';
export type GoalEvent={id:string;/** When it was saved; orders a day's events (`newestRecordFirst`). */created_at?:string|null;goal_id:string;operation_id:string|null;occurred_on:string;delta:number;balance:number;event_type:string;notes:string;source_name:string|null;/** The account money came from or went to, when it still exists. */source_id?:string|null};
/** Whether a goal takes part in monthly funding: included, active, not completed (unless it refills) and not paused. */
export const inFundingPlan=(goal:Goal,today:string)=>!goal.archived&&!!goal.funding_enabled&&!(goal.funding_mode!=='refill'&&goal.completed_on)&&(!goal.paused_until||goal.paused_until<today);
/** A funded goal's monthly budget in its own currency, never more than a savings goal still needs. A goal with no
 * budget yet asks for nothing: new goals join the plan when created, and one without an amount must not hide the rest. */
export function fundingBudget(goal:Goal){
 const raw=goal.funding_monthly??(goal.kind!=='investment'?goal.monthly_contribution:null)??0;
 return goal.kind==='savings'?Math.min(raw,Math.max(0,goal.target-goal.allocated)):raw;
}
/** The address that opens Plan funding on Goals: the dashboard's unassigned-surplus nudge leads there. */
export const planFundingLink='/goals#plan-funding';
export const planFundingRequested=(hash:string)=>hash==='#plan-funding';
/** What the monthly surplus leaves once every funded goal has its share, or null when there is nothing to plan with:
 * no active goal, a surplus that is unknown, or a funded goal no rate converts. */
export function unassignedSurplus(goals:Goal[],surplus:number|null,currency:string,today:string,rates?:Record<string,number>){
 return goals.some(goal=>!goal.archived)?fundingPlan(goals,surplus,currency,today,rates).remaining:null;
}
export function fundingPlan(goals:Goal[],surplus:number|null,currency:string,today:string,rates?:Record<string,number>){
 const active=goals.filter(goal=>inFundingPlan(goal,today)).sort((a,b)=>(a.funding_priority??100)-(b.funding_priority??100)||a.id.localeCompare(b.id));
 let remaining=surplus===null?null:Math.max(0,surplus),requested=0,unknown=false;
 const rows=active.map(goal=>{
  const budget=fundingBudget(goal);
  const amount=!Number.isFinite(budget)||budget<0||!goal.currency?null:convertAmount(budget,goal.currency,currency,rates);
  if(amount===null){unknown=true;remaining=null;return {goal,requested:null,allocated:null,shortfall:null};}
  requested+=amount;const allocated=remaining===null?null:Math.min(remaining,amount);if(remaining!==null)remaining-=allocated!;
  return {goal,requested:amount,allocated,shortfall:allocated===null?null:amount-allocated};
 });
 return {rows,requested:unknown?null:requested,remaining,shortfall:unknown||surplus===null?null:Math.max(0,requested-Math.max(0,surplus)),complete:!unknown&&surplus!==null};
}
// What the shared plan leaves for this goal: the surplus after every goal funded before it.
// A goal outside the plan comes after all funded goals.
export function fundingRoom(goals:Goal[],selected:Goal,surplus:number|null,currency:string,today:string,rates?:Record<string,number>){
 if(surplus===null)return null;
 const rows=fundingPlan(goals,surplus,currency,today,rates).rows;
 const position=rows.findIndex(row=>row.goal.id===selected.id);
 let room=surplus;
 for(const row of position<0?rows:rows.slice(0,position)){if(row.requested===null)return null;room-=row.requested;}
 return Math.max(0,room);
}
/** A cash goal's balance at the end of each day it moved, from `from` on, oldest first: the saved line of its chart.
 * Activity arrives newest first (as `/api/goal-tools` reads it), so the first event seen on a day holds its closing balance. */
export function goalBalanceHistory(events:readonly GoalEvent[],goalId:string,from:string){
 const days=new Map<string,number>();
 for(const event of events)if(event.goal_id===goalId&&event.occurred_on>=from&&!days.has(event.occurred_on)&&Number.isFinite(Number(event.balance)))days.set(event.occurred_on,Number(event.balance));
 return [...days].map(([date,value])=>({date,value})).sort((a,b)=>a.date.localeCompare(b.date));
}
