export const frequencies = ['Once','Weekly','Fortnightly','Monthly','Yearly','Custom'] as const;
export type Frequency = typeof frequencies[number];
export type Schedule = {date:string;frequency:Frequency;recurrence_days?:number|null;end_date?:string|null};
const dayMs=86400000;
const timestamp=(date:string)=>Date.parse(date+'T00:00:00Z');
function intervalDays(schedule:Schedule):number|null {
 if(schedule.frequency==='Weekly')return 7;
 if(schedule.frequency==='Fortnightly')return 14;
 if(schedule.frequency==='Custom')return Number.isInteger(schedule.recurrence_days)&&schedule.recurrence_days!>=1&&schedule.recurrence_days!<=366?schedule.recurrence_days!:null;
 return null;
}
/** Anchor-based calendar arithmetic: a January 31 plan returns to March 31. */
export function scheduleDates(schedule:Schedule,from:string,through:string):string[] {
 const first=Math.max(timestamp(schedule.date),timestamp(from)),last=Math.min(timestamp(through),schedule.end_date?timestamp(schedule.end_date):Infinity);
 if(!Number.isFinite(first)||!Number.isFinite(last)||first>last)return [];
 if(schedule.frequency==='Once')return timestamp(schedule.date)>=first&&timestamp(schedule.date)<=last?[schedule.date]:[];
 const days=intervalDays(schedule),result:string[]=[];
 if(days){
  const anchor=timestamp(schedule.date),step=days*dayMs;
  for(let date=anchor+Math.max(0,Math.ceil((first-anchor)/step))*step;date<=last;date+=step)result.push(new Date(date).toISOString().slice(0,10));
 }else if(schedule.frequency==='Monthly'||schedule.frequency==='Yearly'){
  const anchorYear=Number(schedule.date.slice(0,4)),anchorMonth=Number(schedule.date.slice(5,7))-1,day=Number(schedule.date.slice(8));
  const step=schedule.frequency==='Yearly'?12:1;
  const begin=new Date(first),end=new Date(last),anchor=anchorYear*12+anchorMonth;
  for(let index=anchor+Math.max(0,Math.floor((begin.getUTCFullYear()*12+begin.getUTCMonth()-anchor)/step))*step;index<=end.getUTCFullYear()*12+end.getUTCMonth();index+=step){
   const year=Math.floor(index/12),month=index%12,date=Date.UTC(year,month,Math.min(day,new Date(Date.UTC(year,month+1,0)).getUTCDate()));
   if(date>=first&&date<=last)result.push(new Date(date).toISOString().slice(0,10));
  }
 }
 return result;
}
export function scheduleDueDate(schedule:Schedule,on:string):string {
 const days=intervalDays(schedule);
 if(days){const steps=Math.max(0,Math.floor((timestamp(on)-timestamp(schedule.date))/(days*dayMs)));return new Date(timestamp(schedule.date)+steps*days*dayMs).toISOString().slice(0,10);}
 const year=Number(on.slice(0,4)),month=schedule.frequency==='Yearly'?Number(schedule.date.slice(5,7)):Number(on.slice(5,7));
 return new Date(Date.UTC(year,month-1,Math.min(Number(schedule.date.slice(8)),new Date(Date.UTC(year,month,0)).getUTCDate()))).toISOString().slice(0,10);
}
export const frequencyLabels:Record<Frequency,string>={Once:'One time',Weekly:'Every week',Fortnightly:'Every two weeks',Monthly:'Every month',Yearly:'Every year',Custom:'Every N days'};

export const kinds = ['Cash','Stock','Crypto','Precious metals','Equity compensation','Deposit','Treasury bill','Bond','Retirement account','Property','Business','Vehicle','Valuables','Money lent','Mortgage','Loan','Debt','Salary','Rent income','Business income','Other income','Rent expense','Living expense','Charity','Other expense'] as const;
export type Kind = typeof kinds[number];
/** Someone else who owns part of an asset: a name and their share in percent (`lib/co-owners.ts`). */
export type CoOwner = { id: string; name: string; percentage: number };
/** How often money lent is expected back in parts (migration 179). */
export type RepayEvery='day'|'week'|'month';
/** An amount a schedule had before a change: in force in every month before `until` (the first day of a month). */
export type EarlierAmount = { until: string; amount: number; currency: string };
export type DatedAmount = { amount: number; currency: string; earlier_amounts?: readonly EarlierAmount[] | null };
/** A schedule open in a form: the month it was opened from, whose amount the form shows, and the month a new one starts. Never stored. */
export type AmountDraft = { shown_month?: string; amount_from?: string };
/** The schedule as it stood in the month of `day` (YYYY-MM or a date): with that month's amount and currency. The same
 * object when nothing changed since, or when no month is asked for. */
export function scheduleIn<T extends DatedAmount>(schedule: T, day?: string): T {
 const month = day?.slice(0, 7);
 const earlier = month ? schedule.earlier_amounts?.find(item => month < item.until.slice(0, 7)) : undefined;
 return earlier ? { ...schedule, amount: Number(earlier.amount), currency: earlier.currency } : schedule;
}
export type Entry = AmountDraft & {/** What a recurring income or bill was before its amount changed (migration 187, lib/schedule-amounts.ts). */earlier_amounts?:EarlierAmount[]|null;revision?:number;/** When the record was added (set by the database, never by an edit); orders a day's transactions, see `newestRecordFirst`. */created_at?:string|null;/** In a household: the record belongs to everyone (`shared`) or to `member_id`; a shared record's `member_id` is who added it. See `ownerOf`. */shared?:boolean;member_id?:string|null;is_investment?:boolean;source_paused?:boolean;/** An archived schedule left Recurring, budgets and forecasts; its recorded payments stay. */archived?:boolean;/** When it was archived: those months add nothing, and Restore resumes from its month. */archive_pauses?:ArchivePause[]|null;earning_source_id?:string|null;earning_due_on?:string|null;payment_type?:'regular'|'bonus';income_source_id?:string|null;income_due_on?:string|null;/** A later payment adds to the scheduled occurrence of this record on this due date. */occurrence_record_id?:string|null;occurrence_due_on?:string|null;/** Official rates of the transaction's own day, attached by the server (lib/transaction-rates.ts). */day_rates?:Record<string,number>|null;account_exchange_rate?:number|null;account_rate_date?:string|null;account_currency?:string|null;id:string;opened_on?:string|null;/** An account or holding that was closed (migration 168): it keeps its history up to this day and counts nothing from it. See lib/closed-records.ts. */closed_on?:string|null;deposit_compounding?:'monthly'|'daily'|'none';/** A precious metal holding: the metal, the weight unit and the purity it was entered in (migration 116). */metal?:string|null;metal_unit?:string|null;metal_purity?:number|null;movement_id?:string|null;holding_account_id?:string|null;operation_id?:string|null;account_id?:string|null;/** New money lent only, never stored on the record: the cash account it was paid from (migration 121). */lent_from?:string|null;/** With `lent_from` in another currency: the dated rate shown, loan units per account unit (migration 170). */lent_exchange_rate?:number|null;custom_category_id?:string|null;import_key?:string|null;end_date?:string|null;history_event_id?:string|null;mortgage_payment_id?:string|null;/** A transaction only, never stored: the loan, debt, mortgage or money lent it paid or came from, attached by the Transactions read (lib/loan-transactions.ts). */loan_id?:string|null;payment_principal?:number;payment_interest?:number;record_count?:number;name:string;kind:Kind;currency:string;amount:number;quantity:number;cost:number;rate:number;date:string;lent_date?:string;recurrence_days?:number|null;frequency:Frequency;notes:string;business_id?:string|null;/** An expense paid for this Property record (migration 148). */property_id?:string|null;/** Money lent: the borrower group it belongs to (Family, a friend's several loans), which groups loans in Loans & debts (migration 152). */borrower_group?:string|null;/** Money lent repaid in parts on a plan (migration 179): how much is expected each `repay_every`; both set or both empty. */repay_amount?:number|null;repay_every?:RepayEvery|null;/** A cash account's or deposit's goal: the balance it should reach, in its currency (migration 184, lib/account-goal.ts). */goal_amount?:number|null;business_structure?:string|null;business_color?:string|null;business_logo?:string|null;ownership_percentage?:number;/** A valued asset counted in units (migration 166): the unit's name ("sheep"). With it, `quantity` is how many and `amount` the value of one. */unit_label?:string|null;/** The other owners of an asset valued by hand, in the person's order (migration 173); the person's own share stays `ownership_percentage`. */co_owners?:CoOwner[];/** A transaction of a part-owned business (migration 167): whether its amount is the whole business's figure or the owner's own share, and the share the business was owned at when it was linked. */amount_basis?:'whole'|'mine';business_share?:number|null;estimated_monthly_payment?:number;estimated_monthly_income?:number;/** A deposit, bill or bond with a term: its maturity date, from which it earns nothing (set with its estimate, lib/deposit-forecasts.ts). */interest_ends?:string|null};
// PostgreSQL permits a null due date for lending records. Keep the same client
// representation for both paginated records and the planning data feed.
export function normalizeEntry(entry: Omit<Entry, 'date' | 'lent_date'> & {date?:string|null;lent_date?:string|null}): Entry {
 return {...entry,date:entry.date??'',lent_date:entry.lent_date??'',amount:Number(entry.amount),quantity:Number(entry.quantity),cost:Number(entry.cost),rate:Number(entry.rate),ownership_percentage:Number(entry.ownership_percentage??100),estimated_monthly_income:Number(entry.estimated_monthly_income??0),estimated_monthly_payment:Number(entry.estimated_monthly_payment??0),...(entry.repay_amount==null?{}:{repay_amount:Number(entry.repay_amount)}),...(entry.goal_amount==null?{}:{goal_amount:Number(entry.goal_amount)})};
}
/** What is owned, as literal kinds for schemas (`z.enum`); `assets` is the same list for `includes` checks. */
export const assetKinds = ['Cash','Stock','Crypto','Precious metals','Equity compensation','Deposit','Treasury bill','Bond','Retirement account','Property','Business','Vehicle','Valuables','Money lent'] as const satisfies readonly Kind[];
export const assets:readonly string[] = assetKinds;
/** Holdings valued as units × price per unit: shares, coins, metal by weight and vested employer shares. */
export const unitPricedKinds:readonly string[] = ['Stock','Crypto','Precious metals','Equity compensation'];
/** Assets whose value the person updates by hand, with valuations and cash-funded contributions or withdrawals. */
export const valuedKinds:readonly string[] = ['Property','Business','Valuables','Vehicle','Retirement account'];
/** Holdings that earn an annual rate and mature on their date. Treasury bills and bonds accrue without compounding. */
export const interestKinds:readonly string[] = ['Deposit','Treasury bill','Bond'];
export const simpleInterestKinds:readonly string[] = ['Treasury bill','Bond'];
export const interestCompounding = (record:Pick<Entry,'kind'|'deposit_compounding'>) => simpleInterestKinds.includes(record.kind) ? 'none' : record.deposit_compounding;
/** Whether a holding's monthly estimate applies to `month` (YYYY-MM): a matured deposit, bill or bond earns nothing in the months after its maturity. */
export const earnsIn = (entry:Pick<Entry,'interest_ends'>,month?:string) => !month || !entry.interest_ends || month <= entry.interest_ends.slice(0,7);
export const liabilities:readonly string[] = ['Mortgage','Loan','Debt'];
// Navigation groups are separate from accounting classifications.
export const assetRecordKinds:readonly string[] = assets.filter(kind => kind !== 'Money lent');
export const lendingRecordKinds:readonly string[] = ['Money lent', ...liabilities];
export const income:readonly string[] = ['Salary','Rent income','Business income','Other income'];
export const expenses:readonly string[] = ['Rent expense','Living expense','Charity','Other expense'];
/** A percentage of an amount. A full share is the amount itself, untouched by arithmetic. */
export const shareOf=(amount:number,percent:number)=>percent===100?amount:amount*percent/100;
/** What the person owns of a record, in percent: the ownership of an asset valued by hand (a business, a property, a
 * vehicle…), and all of everything else. The one rule totals, history and reports read. */
export const ownedPercent=(e:Pick<Entry,'kind'|'ownership_percentage'>)=>valuedKinds.includes(e.kind)?Number(e.ownership_percentage??100):100;
/** The same as a fraction of 1. */
export const ownedShare=(e:Pick<Entry,'kind'|'ownership_percentage'>)=>ownedPercent(e)/100;
/** A valued asset counted in units: 1,300 sheep at a value each. */
export const isCounted=(e:Pick<Entry,'kind'|'unit_label'>)=>valuedKinds.includes(e.kind)&&!!e.unit_label;
/** The whole asset's value, whoever owns it: units × price for holdings and counted assets, otherwise the amount. */
export const fullValue=(e:Pick<Entry,'kind'|'amount'|'quantity'|'unit_label'>)=>unitPricedKinds.includes(e.kind)||isCounted(e)?e.amount*e.quantity:e.amount;
/** What the record is worth to its owner: the whole value at the owned share. */
export const value=(e:Entry)=>shareOf(fullValue(e),ownedPercent(e));
/** The share a transaction's business was owned at when it was linked, in percent; 100 where it names none or none was kept. */
export const businessSharePercent=(e:Pick<Entry,'business_id'|'business_share'>)=>e.business_id&&e.business_share!=null&&Number(e.business_share)>0?Number(e.business_share):100;
/** What an income or expense counts for its owner: a figure entered for the whole business counts at the owner's
 * share; one entered as the owner's own money counts in full. Every sum of transactions reads amounts through this. */
export const ownAmount=(e:Pick<Entry,'amount'>&Partial<Pick<Entry,'amount_basis'|'business_id'|'business_share'>>,amount:number=Number(e.amount))=>e.amount_basis==='whole'?shareOf(amount,businessSharePercent(e)):amount;
/** The same amount for the whole business: a figure entered as the owner's share is scaled up by the share it was linked at. */
export const wholeAmount=(e:Pick<Entry,'amount'>&Partial<Pick<Entry,'amount_basis'|'business_id'|'business_share'>>,amount:number=Number(e.amount))=>{const percent=businessSharePercent(e);return e.amount_basis==='whole'||percent===100?amount:amount*100/percent;};
/** The spans a repeating record was archived (migration 115). `to` is null while it is still archived. */
export type ArchivePause = { from: string; to: string | null };
/** Whether a month (YYYY-MM) is archived: from the archive month up to, not including, the restore month.
 * Before migration 115 there are no pauses, and an archived item is out of every month. */
export function archivedIn(item: { archived?: boolean; archive_pauses?: readonly ArchivePause[] | null }, month: string): boolean {
 const pauses = item.archive_pauses;
 if (item.archived && !pauses?.some(pause => pause.to === null)) return true;
 return !!pauses?.some(pause => month >= pause.from.slice(0, 7) && (pause.to === null || month < pause.to.slice(0, 7)));
}
/** What a schedule comes to in `month` (YYYY-MM), or in an average month without one. A monthly schedule whose end
 * date falls in `month` before its payment day pays nothing that month, as Recurring shows it; a yearly one is spread
 * over twelve months. The amount is the month's own (`scheduleIn`), in that month's currency. */
export const monthly=(e:Entry,month?:string)=>{
 if(e.source_paused||(month?archivedIn(e,month):e.archived))return 0;
 if(month&&((e.date&&e.date.slice(0,7)>month)||(e.end_date&&e.end_date.slice(0,7)<month)))return 0;
 const amount=scheduleIn(e,month).amount;
 const last=month&&new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5,7)),0)).toISOString().slice(0,10);
 if(e.frequency==='Yearly')return amount/12;
 if(e.frequency==='Monthly')return month&&last&&e.end_date?.slice(0,7)===month?amount*scheduleDates(e,month+'-01',last).length:amount;
 const days=intervalDays(e);
 return days?amount*(month&&last?scheduleDates(e,month+'-01',last).length:365.25/12/days):0;
};

// Salary is pay for work, even when its employer is a business the user owns.
// Only linked business distributions replace the business income estimate.
const duplicatesBusinessEstimate = (entry: Entry, businessIds: Set<string>) => ['Other income','Business income'].includes(entry.kind) && !!entry.business_id && businessIds.has(entry.business_id);
export const duplicatesAssetEstimate = (entry:Entry,businessIds:Set<string>,propertyIds:Set<string>) => duplicatesBusinessEstimate(entry,businessIds)||(entry.kind==='Rent income'&&!!entry.income_source_id&&propertyIds.has(entry.income_source_id));

/** The repeating income plans linked to an asset that are in force in `month`: not paused, archived, ended before it or
 * starting after it. `duplicatesAssetEstimate` leaves them out of the other income, so they are never counted twice. */
export const assetPlans = (entries: readonly Entry[], asset: Entry, month?: string) => {
 const ids = new Set([asset.id]), none = new Set<string>();
 return entries.filter(e => ['Business income', 'Rent income'].includes(e.kind) && e.frequency !== 'Once' && !e.source_paused && !(month ? archivedIn(e, month) : e.archived)
  && !(month && ((e.date && e.date.slice(0, 7) > month) || (e.end_date && e.end_date.slice(0, 7) < month)))
  && duplicatesAssetEstimate(e, asset.kind === 'Business' ? ids : none, asset.kind === 'Property' ? ids : none)).map(e => scheduleIn(e, month));
};
/** What an asset is expected to bring in `month`, in one currency: what its plans in force come to, else the
 * estimate entered on it. The user's two amounts may differ; neither is ever changed to match the other. `convert`
 * brings a plan into the currency asked for; one without a rate leaves the income unknown (null), never the entered one. */
export function assetMonthlyIncome(entries: readonly Entry[], asset: Entry, month?: string, convert: (amount: number, currency: string) => number | null = amount => amount): number | null {
 const plans = assetPlans(entries, asset, month);
 if (!plans.length) return convert(asset.estimated_monthly_income ?? 0, asset.currency);
 return plans.reduce<number | null>((sum, plan) => { const amount = convert(monthly(plan, month), plan.currency); return sum === null || amount === null ? null : sum + amount; }, 0);
}

// Budget lines as the forecasts read them (lib/budget-forecast.ts makes them from a Budget state).
/** A month's spending budget as the forecasts read it: one Budget line, the spending categories it covers and its
 * amount in the display currency. In flex mode the Flexible bucket is one line over every flexible category. */
export type BudgetLine = { key: string; name: string; categoryKeys: string[]; amount: number };
/** The category a transaction or schedule is budgeted under: its own category, else its kind. */
export const budgetKey = (record: { custom_category_id?: string | null; kind: string }) => record.custom_category_id ?? record.kind;

/** What the recurring records `include` picks come to per budget key in `month`: each schedule's `monthly` amount
 * (nothing while it is paused or in an archived month), converted by `convert`, which may answer null for a currency
 * without a rate; a key with one unknown amount is unknown. Budget (`scheduledByCategory`) and the monthly estimate
 * read this one rule. */
export function scheduledByKey<T extends number | null>(entries: readonly Entry[], month: string | undefined, include: (entry: Entry) => boolean, convert: (amount: number, currency: string) => T): Map<string, T> {
 const totals = new Map<string, T>();
 for (const entry of entries) {
  if (entry.frequency === 'Once' || !include(entry)) continue;
  const amount = monthly(entry, month);
  if (!amount) continue;
  const value = convert(amount, scheduleIn(entry, month).currency), before = totals.get(budgetKey(entry)) ?? 0;
  totals.set(budgetKey(entry), (value === null || before === null ? null : before + (value as number)) as T);
 }
 return totals;
}

/** Expected spending of each line: its budget, or what is already scheduled in its categories when that is more.
 * A bill inside a budget is part of it, so the two are never added. `scheduled` is per category key. */
export function budgetedSpending(lines: readonly BudgetLine[], scheduled: ReadonlyMap<string, number>) {
 const covered = new Set(lines.flatMap(line => line.categoryKeys));
 const outside = [...scheduled].filter(([key]) => !covered.has(key)).reduce((sum, [, amount]) => sum + amount, 0);
 const inside = lines.reduce((sum, line) => sum + Math.max(line.amount, line.categoryKeys.reduce((total, key) => total + (scheduled.get(key) ?? 0), 0)), 0);
 return outside + inside;
}

/** The interest part of a mortgage's monthly payment: a month's interest on its balance at its annual rate, never more
 * than the payment (`typicalMortgagePayment` splits one payment the same way). */
export const monthlyMortgageInterest = (mortgage: Pick<Entry, 'amount' | 'rate' | 'estimated_monthly_payment'>) => Math.min(mortgage.estimated_monthly_payment ?? 0, mortgage.amount * Math.max(0, Number(mortgage.rate) || 0) / 1200);

/** The month's estimate. With the month's Budget `lines` (in the entries' currency), each budgeted category expects the
 * larger of its budget and its recurring bills; spending outside a budget is its recurring bills alone.
 * `variableIncome` is the variable sources' approximate monthly income (`approximateIncome`), in the same currency. */
export function estimatedCashFlow(entries: Entry[], month?: string, lines?: readonly BudgetLine[], variableIncome = 0) {
 const estimatedAssets = entries.filter(e => ['Business','Property',...interestKinds].includes(e.kind) && (e.estimated_monthly_income ?? 0) > 0 && earnsIn(e, month));
 const businessIds = new Set(estimatedAssets.filter(e => e.kind === 'Business').map(e => e.id));
 const propertyIds = new Set(estimatedAssets.filter(e=>e.kind==='Property').map(e=>e.id));
 const estimatedIncome = estimatedAssets.reduce((sum,e) => sum + (assetMonthlyIncome(entries, e, month) ?? 0), 0);
 const otherIncome = variableIncome + entries.filter(e => income.includes(e.kind) && !duplicatesAssetEstimate(e, businessIds, propertyIds)).reduce((sum,e) => sum + monthly(e, month), 0);
 // Entries are already in one currency, so every bill converts to itself.
 const monthlyExpenses = budgetedSpending(lines ?? [], scheduledByKey(entries, month, e => expenses.includes(e.kind), amount => amount));
 const monthlyPayment = (kinds: string[]) => entries.filter(e => kinds.includes(e.kind) && e.amount > 0).reduce((sum,e) => sum + (e.estimated_monthly_payment ?? 0), 0);
 const mortgagePayments = monthlyPayment(['Mortgage']);
 // Only the interest is spending (lib/spending.ts); the principal, like loan and debt repayments, is a transfer.
 const mortgageInterest = entries.filter(e => e.kind === 'Mortgage' && e.amount > 0).reduce((sum, e) => sum + monthlyMortgageInterest(e), 0);
 // Loans and debts with a monthly payment are due every month too (see hasMonthlyInstallment in planning).
 const loanPayments = monthlyPayment(['Loan','Debt']);
 return { estimatedAssets, otherIncome, plannedIncome: estimatedIncome + otherIncome, monthlyExpenses, mortgagePayments, mortgageInterest, loanPayments, estimatedIncome, forecast: estimatedIncome + otherIncome - monthlyExpenses - mortgagePayments - loanPayments };
}

/** Entries must already be expressed in the same currency. Never round stored totals. */
export function totalValue(entries: readonly Entry[], kinds?: readonly string[]) {
 return entries.reduce((sum, entry) => sum + (!kinds || kinds.includes(entry.kind) ? value(entry) : 0), 0);
}

