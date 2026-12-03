import { addMonths } from './calendar-days';

/** The longest term the loan form works out: 100 years of monthly payments. */
export const maxLoanMonths = 1200;

const monthlyRate = (annualRate: number) => Math.max(0, annualRate) / 1200;
const valid = (...values: number[]) => values.every(value => Number.isFinite(value) && value >= 0);

/** The level monthly payment that repays `principal` in `months` at `annualRate` percent a year, interest charged
 * monthly. Exact, not rounded; null when the inputs cannot make a schedule. */
export function amortizedPayment(principal: number, annualRate: number, months: number): number | null {
 if (!valid(principal, annualRate) || !Number.isInteger(months) || months < 1 || months > maxLoanMonths) return null;
 const rate = monthlyRate(annualRate);
 return rate === 0 ? principal / months : principal * rate / (1 - (1 + rate) ** -months);
}

/** The payment the form fills in by itself: a whole amount, rounded up so the loan is still repaid within the term. */
export function suggestedPayment(principal: number, annualRate: number, months: number): number | null {
 const payment = amortizedPayment(principal, annualRate, months);
 return payment === null ? null : Math.ceil(payment - 1e-9);
}

export type LoanSchedule = { months: number; interest: number; total: number };

/** Repaying `principal` with `payment` each month: how many payments it takes (the last one smaller), the interest
 * charged in all and everything paid. Null when the payment never repays it within `maxLoanMonths`. */
export function loanSchedule(principal: number, annualRate: number, payment: number): LoanSchedule | null {
 if (!valid(principal, annualRate, payment) || principal <= 0 || payment <= 0) return null;
 const rate = monthlyRate(annualRate);
 // A payment that does not cover the first month's interest never brings the balance down.
 if (payment <= principal * rate) return null;
 let balance = principal, interest = 0;
 for (let month = 1; month <= maxLoanMonths; month++) {
  const charge = balance * rate;
  balance += charge; interest += charge;
  balance -= Math.min(payment, balance);
  if (balance < 1e-6) return { months: month, interest, total: principal + interest };
 }
 return null;
}

/** What is still owed after `months` payments of `payment`: the balance a loan whose final day comes before the payments
 * repay it leaves due on that day. 0 once it is repaid; null for inputs that cannot make a schedule. */
export function balanceAfter(principal: number, annualRate: number, payment: number, months: number): number | null {
 if (!valid(principal, annualRate, payment) || !Number.isInteger(months) || months < 0 || months > maxLoanMonths) return null;
 const rate = monthlyRate(annualRate);
 let balance = principal;
 for (let month = 1; month <= months && balance > 1e-6; month++) balance = Math.max(0, balance * (1 + rate) - payment);
 return balance < 1e-6 ? 0 : balance;
}

/** Whole months from `start` to `end`, counting a part month as one; 0 when `end` is not after `start`. */
export function monthsBetweenDays(start: string, end: string): number {
 if (!start || !end || end <= start) return 0;
 const [sy, sm] = start.split('-').map(Number), [ey, em] = end.split('-').map(Number);
 const months = (ey - sy) * 12 + em - sm;
 return addMonths(start, months) >= end ? months : months + 1;
}

/** What the loan form keeps in step: the amount and rate, the start and final payment days, the term in months and
 * the monthly payment. `driver` is whichever of term and payment the person set last; the other one is worked out. */
export type LoanTerms = { amount: number; rate: number; start: string; end: string; months: number | null; payment: number; driver: 'term' | 'payment' };
export type LoanTermsChange =
 | { field: 'amount'; value: number } | { field: 'rate'; value: number } | { field: 'payment'; value: number }
 | { field: 'months'; value: number | null }
 | { field: 'start'; value: string } | { field: 'end'; value: string };

/** The terms of a saved or new loan as the form opens them: the term read from its dates, and a saved payment kept as
 * the figure the person gave. */
export function loanTermsOf(record: { amount: number; rate: number; opened_on?: string | null; date: string; estimated_monthly_payment?: number }, today: string): LoanTerms {
 const start = record.opened_on || today, payment = Number(record.estimated_monthly_payment) || 0;
 const months = monthsBetweenDays(start, record.date);
 return { amount: Number(record.amount) || 0, rate: Number(record.rate) || 0, start, end: record.date, months: months || null, payment, driver: payment > 0 ? 'payment' : 'term' };
}

/** Works the other figures out after one changes. A term, or a final day, sets the end and (when the payment was not
 * typed last) the payment; a typed payment sets the term and the end. Amount, rate and start keep whichever the person
 * set last and work the other out again. A payment too small to repay the loan leaves the term and end as they were. */
export function changeLoanTerms(terms: LoanTerms, change: LoanTermsChange): LoanTerms {
 const next: LoanTerms = { ...terms };
 if (change.field === 'months') { next.months = change.value && change.value > 0 ? Math.min(Math.round(change.value), maxLoanMonths) : null; next.driver = 'term'; }
 else if (change.field === 'end') { next.end = change.value; next.months = monthsBetweenDays(next.start, change.value) || null; next.driver = 'term'; }
 else if (change.field === 'payment') { next.payment = Math.max(0, change.value); next.driver = 'payment'; }
 else if (change.field === 'start') next.start = change.value;
 else if (change.field === 'amount') next.amount = Math.max(0, change.value);
 else next.rate = Math.max(0, change.value);
 if (next.driver === 'payment') {
  const schedule = loanSchedule(next.amount, next.rate, next.payment);
  if (schedule) next.months = schedule.months;
 } else if (next.months) {
  const payment = suggestedPayment(next.amount, next.rate, next.months);
  if (payment !== null && next.amount > 0) next.payment = payment;
 }
 // The final day follows the term, except where the person just picked that day themselves.
 if (change.field !== 'end' && next.months && next.start) next.end = addMonths(next.start, next.months);
 return next;
}

/** Whether a payment is too small ever to repay the loan: it does not cover the interest charged in a month. */
export const paymentTooSmall = (terms: Pick<LoanTerms, 'amount' | 'rate' | 'payment'>) => terms.amount > 0 && terms.payment > 0 && !loanSchedule(terms.amount, terms.rate, terms.payment);
