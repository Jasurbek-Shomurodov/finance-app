import { monthsBetween } from './budget';
import { shiftMonth } from './calendar-days';
import { trendMonths } from './cash-flow-report';
import type { DrillTarget } from './cash-flow-drill-types';
import type { Entry } from './finance';
import type { PlanningData } from './planning';

/** What another page can open in the Cash flow drill-down by link: a goal, an account, a payer or merchant, a transfer
 * or a mortgage payment. */
export type LinkedTarget = Extract<DrillTarget, { side: 'goal' | 'account' | 'merchant' | 'operation' | 'payment' }>;
const linkable = new Set<string>(['goal', 'account', 'merchant', 'operation', 'payment']);

/** The drill-down a Cash flow link asks to open, and the month it is for; null for any other query. */
export function drillLink(search: string): { target: LinkedTarget; month: string } | null {
 const params = new URLSearchParams(search), side = params.get('open') ?? '', key = params.get('key'), month = params.get('month') ?? '';
 if (!linkable.has(side) || !key || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return null;
 const target = (side === 'merchant' ? { side, key, income: params.get('income') === '1' } : { side, key }) as LinkedTarget;
 return { target, month };
}

const operationTitles: Record<string, string> = { transfer: 'Transfer', repayment: 'Repayment', buy: 'Buy holding', sell: 'Sell / convert holding' };
/** The dialog title of a linked drill-down, from the workspace once it is read: the goal's, account's or merchant's name,
 * the payment's, or what the transfer was. */
export function linkedTitle(target: DrillTarget, data: Pick<PlanningData, 'records' | 'goals' | 'activity' | 'movements'>, t: (key: string) => string) {
 const record = (id: string) => (data.records as Entry[]).find(item => item.id === id);
 if (target.side === 'goal') return data.goals.find(goal => goal.id === target.key)?.name ?? t('Goal');
 if (target.side === 'account') return record(target.key)?.name.trim() || t('Account');
 if (target.side === 'merchant') return target.key;
 if (target.side === 'payment') return record(target.key)?.name.trim() || t('Mortgage payment');
 if (target.side === 'operation') return t(operationTitles[data.activity.find(row => row.id === target.key)?.action ?? data.movements?.find(row => row.id === target.key)?.kind ?? 'transfer'] ?? 'Transfer');
 return '';
}

/** The most months one planning read spans. */
const readLimit = 24;
/** The months Cash flow reads: the chosen month's year of bars, through this month when the six bars a month opens
 * (`recentWindow`) reach it inside two years (so a past balance can be worked back from today's, and the bars up to
 * this month are all read), and back to a linked month when it fits too. Reading on to this month starts the read
 * later when the whole would pass two years. */
export function readRange(month: string, today: string, linked?: string | null) {
 const now = today.slice(0, 7), trend = trendMonths(month, 'year')[0];
 const readTo = month < now && monthsBetween(shiftMonth(month, -5), now).length <= readLimit ? now : month;
 const reach = shiftMonth(readTo, 1 - readLimit), start = trend < reach ? reach : trend;
 const first = linked && linked < start && monthsBetween(linked, readTo).length <= readLimit ? linked : start;
 return { first, readTo, throughToday: readTo >= now };
}
