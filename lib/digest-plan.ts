// What the morning digest shows of the month ahead: the month's budget against what was spent in its categories, the
// savings goal funded first, and the cash on hand with what is still to pay from it this month. Pure: the same budget
// lines, goal currency, cash total and payments due as the Budget, Goals and Dashboard screens, so the digest never
// disagrees with them.
import {budgetLines,type BudgetSource} from './budget-forecast';
import {monthEnd} from './calendar-days';
import {cashForecast} from './cash-forecast';
import {obligationsDue} from './dashboard-glance';
import type {Entry} from './finance';
import {convertAmount} from './market';
import {goalCurrency} from './goal-projection';
import {upcomingPayments,type DebtPayment,type Goal,type Occurrence} from './planning';
type Rates=Record<string,number>;
/** Spending by category key as lib/period-summary.ts writes it (`k:<kind>` or `c:<id>`), by the key Budget uses. */
const byBudgetKey=(spending:Record<string,number>)=>new Map(Object.entries(spending).map(([key,amount])=>[key.slice(2),amount]));
/** The month's spending budgets and what was spent in their categories so far, in `currency`; none without a budget or
 * when one cannot be converted. */
export function digestBudget(source:BudgetSource,month:string,currency:string,rates:Rates,spending:Record<string,number>){
 const {lines,missing}=budgetLines(source,month,currency,{USD:1,...rates});
 if(missing||!lines.length)return undefined;
 const spent=byBudgetKey(spending);
 return {total:lines.reduce((sum,line)=>sum+line.amount,0),spent:lines.reduce((sum,line)=>sum+line.categoryKeys.reduce((part,key)=>part+(spent.get(key)??0),0),0)};
}
/** The open savings goal to show: the one funded first, else the largest. A net-worth or investment goal tracks
 * something else than money set aside, so it is left out. It reads in its own currency. */
export function digestGoal(goals:readonly Goal[],records:readonly Entry[],fallback:string){
 const open=goals.filter(goal=>!goal.archived&&!goal.completed_on&&(goal.kind??'savings')==='savings'&&Number(goal.target)>0);
 const [goal]=open.sort((a,b)=>(a.funding_priority??Infinity)-(b.funding_priority??Infinity)||Number(b.target)-Number(a.target));
 return goal?{name:goal.name,saved:Number(goal.allocated),target:Number(goal.target),currency:goalCurrency(goal,{records},fallback)}:undefined;
}
/** The cash on hand: every cash account's balance today as one total in `currency`, and what is still to pay from it by
 * the end of the month, overdue payments included (`obligationsDue`, as the Dashboard counts them). None without a
 * cash account or when a balance cannot be converted; `due` is left out when a payment cannot. */
export function digestCash({records,occurrences,debtPayments,today,currency,rates}:{records:Entry[];occurrences:Occurrence[];debtPayments:DebtPayment[];today:string;currency:string;rates:Rates}){
 if(!records.some(record=>record.kind==='Cash'))return undefined;
 const all={USD:1,...rates},month=today.slice(0,7);
 const forecast=cashForecast({records,occurrences,debtPayments,today,days:0,currency,rates:all});
 const [total]=forecast.totals;
 if(forecast.missing||!total)return undefined;
 const due=obligationsDue(upcomingPayments(records,occurrences,today,monthEnd(month),debtPayments),month,new Set(),(amount,from)=>convertAmount(amount,from,currency,all));
 return {balance:total.start,...(due===null?{}:{due})};
}
