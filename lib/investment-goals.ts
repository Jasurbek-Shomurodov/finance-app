import type { Goal, InvestmentTarget, PlanningData } from './planning';
import { instrumentFor } from './market';
import { projectGoal } from './goal-projection';
import { wholeUp } from './decimal-amounts';
import { addMonths } from './calendar-days';
import { unitsOn, type UnitMove } from './holding-performance';
import type { Entry } from './finance';
import type { HistoryEvent } from './investment-history';

export function investmentGoalProgress(goal:Goal,data:Pick<PlanningData,'records'|'holdingAccounts'>){
 const account=data.holdingAccounts?.find(item=>item.id===goal.holding_account_id&&item.kind===goal.asset_kind);
 if(goal.kind!=='investment'||!account||!goal.asset_symbol)return null;
 const holdings=data.records.filter(record=>record.holding_account_id===account.id&&record.kind===goal.asset_kind&&instrumentFor(record)?.symbol===goal.asset_symbol);
 const current=holdings.reduce((sum,record)=>sum+Number(record.quantity),0);
 return {account,current,remaining:Math.max(0,Number(goal.target)-current),percent:Math.max(0,Math.min(100,current/Number(goal.target)*100))};
}
export function investmentGoalPlan(goal:Goal,current:number,today:string,monthly:number){
 if(!goal.target_date)return null;
 // Unit accumulation has no assumed price return: price changes do not create coins/shares.
 const projection=projectGoal(current,Number(goal.target),today,goal.target_date,monthly,0);
 if(!projection)return null;
 // Rounded up to eight decimals, ignoring a floating-point tail: 10.3 - 7.3 units over a month is 3, never 3.00000001.
 const required=projection.required===null?null:wholeUp(projection.required*1e8)/1e8;
 return {...projection,required};
}

// Legacy single-instrument goals remain editable until the next save upgrades them.
export function investmentGoalTargets(goal:Goal):InvestmentTarget[]{
 if(goal.kind!=='investment')return [];
 if(goal.investment_targets?.length)return goal.investment_targets;
 return goal.holding_account_id&&goal.asset_kind&&goal.asset_symbol?[{holding_account_id:goal.holding_account_id,asset_kind:goal.asset_kind,asset_symbol:goal.asset_symbol,target:Number(goal.target),monthly_contribution:goal.monthly_contribution??null}]:[];
}
export function investmentGoalItems(goal:Goal,data:Pick<PlanningData,'records'|'holdingAccounts'>){
 return investmentGoalTargets(goal).map(target=>({target,progress:investmentGoalProgress({...goal,...target},data)}));
}
export function investmentGoalCompletion(goal:Goal,data:Pick<PlanningData,'records'|'holdingAccounts'>){
 const items=investmentGoalItems(goal,data);
 // Different units cannot be summed; each target has equal weight, capped at 100%.
 return !items.length||items.some(item=>!item.progress)?null:items.reduce((sum,item)=>sum+item.progress!.percent,0)/items.length;
}

/** Describes the entered plan, not an inferred history of purchases. */
export function investmentGoalStatus(target:number,current:number|null,plan:ReturnType<typeof investmentGoalPlan>){
 if(current===null)return 'Progress unavailable';
 if(current>=target)return 'Target reached';
 if(plan?.overdue)return 'Target date passed';
 if(!plan)return 'Set a target date';
 const tolerance=Number.EPSILON*Math.max(1,target,plan.projected)*8;
 return plan.projected+tolerance>=target?'On track with this plan':'Below target with this plan';
}

/** A split or a security transfer changes units without a trade; `record_corporate_event` opens its history note so. */
const unitChange=/^(Stock split|Security transfer)\. /;
/** What the target's account held of its coin or share on each day it changed, oldest first, ending today. It starts
 * with the first day the holding is on record, at most a year back as on the goal's Overview: a goal keeps no creation
 * date. A holding sold or closed since still counts on the days it was held. Units before a split or a security transfer
 * cannot be worked back from trades, so the past starts at the latest one. Empty when nothing was held before today. */
export function investmentGoalHistory(target:Pick<InvestmentTarget,'holding_account_id'|'asset_kind'|'asset_symbol'>,records:readonly Entry[],movements:readonly UnitMove[],events:readonly Pick<HistoryEvent,'record_id'|'occurred_on'|'notes'>[],today:string):{date:string;held:number}[]{
 const holdings=records.filter(record=>record.holding_account_id===target.holding_account_id&&record.kind===target.asset_kind&&instrumentFor(record)?.symbol===target.asset_symbol).map(record=>{
  const moved=movements.filter(move=>move.source_id===record.id||move.target_id===record.id).map(move=>move.occurred_on);
  const from=[record.opened_on||record.date,...moved].filter(Boolean).sort()[0]??today;
  const known=events.filter(event=>event.record_id===record.id&&unitChange.test(event.notes??'')).map(event=>event.occurred_on).sort().at(-1)??'';
  return {from,moved,known,units:unitsOn(record,movements)};
 });
 const first=holdings.map(holding=>holding.from).sort()[0];
 if(!first||first>=today)return [];
 const start=[first,addMonths(today,-12),...holdings.map(holding=>holding.known)].sort().at(-1)!;
 if(start>=today)return [];
 const days=[...new Set([start,...holdings.flatMap(holding=>[holding.from,...holding.moved]),today])].filter(day=>day>=start&&day<=today).sort();
 return days.map(date=>({date,held:Math.round(holdings.reduce((sum,holding)=>date<holding.from?sum:sum+holding.units(date),0)*1e8)/1e8}));
}
