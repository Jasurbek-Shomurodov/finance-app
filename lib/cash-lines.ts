// Where a chart day's cash went: the records that moved the cash accounts, one line each. They are read from the same
// dated changes the accounts' past balances are rebuilt from (lib/cash-ledger.ts), so the lines and the day's Cash figure
// come from one source, and what no record explains is a line of its own (`cashRemainder`).
import { accountChanges, cashOpenings, changesSince, type CashChange, type LedgerInput } from './cash-ledger';
import type { FxPoint } from './benchmark-data';
import { ownAmount, type Entry } from './finance';
import { dayRates, type RateTable } from './history-rates';
import { historyEventLabel } from './investment-history';
import { convertAmount } from './market';
import { moveLink, transactionLink, type MoveLink } from './net-worth-move-links';

/** One record that moved cash. `amount` is signed, in the `currency` it was entered in; `worth` is what it did to cash in
 * the display currency at its own day's rates, null without one. `name` is empty when the record has none and reads as
 * its category; `label` is a locale key, `category` the person's own category in its place. */
export type CashLine = { id: string; date: string; name: string; label: string; category?: string; notes: string; amount: number; currency: string; worth: number | null; link: MoveLink | null; /** The transactions the line stands for: its own, and the fee or interest an operation saved beside it. */transactionIds: string[] };
export type CashLineView = { currency: string; rates: number | RateTable | undefined; fx: readonly FxPoint[]; today: string; categories?: readonly { id: string; name: string }[] };

const movementLabels: Record<string, string> = { buy: 'Buy holding', sell: 'Sell / convert holding', interest: 'Interest received' };
const operationLabels: Record<string, string> = { mortgage: 'Mortgage payment', repayment: 'Repayment', reconcile: 'Balance update' };
type Description = Pick<CashLine, 'amount' | 'currency' | 'name' | 'label' | 'category' | 'notes' | 'link' | 'transactionIds'>;

/** Names a change: a transaction by its own name, category and comment, anything else by the record at its other end. */
function describer(input: LedgerInput, categories: CashLineView['categories'] = []) {
 const byId = new Map(input.records.map(record => [record.id, record]));
 const transactions = new Map<string, Entry>(), payments = new Map<string, Entry>(), beside = new Map<string, string[]>();
 for (const row of input.cashflows ?? []) {
  transactions.set(row.id, row);
  if (row.mortgage_payment_id) payments.set(row.mortgage_payment_id, row);
  const source = row.operation_id ?? row.movement_id;
  if (source) beside.set(source, [...(beside.get(source) ?? []), row.id]);
 }
 const events = new Map(input.events.map(event => [event.id, event]));
 const operations = new Map((input.operations ?? []).map(row => [row.id, row]));
 const movements = new Map((input.movements ?? []).map(row => [row.id, row]));
 const transaction = (row: Entry, label: string = row.kind): Omit<Description, 'amount' | 'currency'> => ({
  name: row.name?.trim() ?? '', label, category: row.custom_category_id ? categories.find(item => item.id === row.custom_category_id)?.name : undefined,
  notes: row.notes?.trim() ?? '', link: transactionLink(row.date, row.name?.trim()), transactionIds: [row.id],
 });
 return (change: CashChange, account: Entry): Description => {
  const { cause } = change, own = transactions.get(cause.id);
  // A transaction reads as it was entered, at the person's own share of a shared business; the rest in the account's currency.
  if (cause.type === 'transaction' && own) return { ...transaction(own), amount: Math.sign(change.amount) * Math.abs(ownAmount(own)), currency: own.currency };
  const moved = { amount: change.amount, currency: account.currency };
  const other = cause.other ? byId.get(cause.other) : undefined;
  const held = (label: string, notes: string | null | undefined): Description => ({ ...moved, name: (other ?? account).name?.trim() ?? '', label, notes: notes?.trim() ?? '', link: moveLink((other ?? account).kind, change.date), transactionIds: beside.get(cause.id) ?? [] });
  // A mortgage payment is one of the person's transactions, whichever row moved the account.
  const payment = payments.get(cause.id) ?? (own?.mortgage_payment_id || operations.get(cause.id)?.action === 'mortgage' ? own : undefined);
  if (payment) return { ...transaction(payment, 'Mortgage payment'), ...moved };
  // Income or an expense recorded on a holding is saved as a transaction under the same id, with its own category.
  if (own) return { ...transaction(own), ...moved };
  if (cause.type === 'event') { const event = events.get(cause.id)!; return held(historyEventLabel(other?.kind ?? '', event.event_type), event.notes); }
  if (cause.type === 'operation') { const row = operations.get(cause.id)!; return held(operationLabels[row.action] ?? 'Transfer', row.notes); }
  const row = movements.get(cause.id)!;
  return held(movementLabels[row.kind] ?? 'Transfer', row.notes);
 };
}

/** Money moved between two of the person's own cash accounts changes no total: only what it cost or gained on the way (a
 * fee, an exchange difference) is a line, under both accounts' names. */
function betweenAccounts(out: CashLine, into: CashLine, names: string, currency: string): CashLine[] {
 const worth = out.worth === null || into.worth === null ? null : out.worth + into.worth;
 return worth === null || Math.abs(worth) < .5 ? [] : [{ ...out, name: names, label: 'Transfer', amount: worth, currency, worth }];
}

/** Every record that moved cash, on the day the net worth history shows it. A change already inside an account's first
 * balance is left out, as it moved nothing the chart draws. `rebuilt` are the accounts whose past was rebuilt from these
 * changes: there a change dated ahead shows today, elsewhere its snapshot shows it and no line claims it. */
export function cashLines(input: LedgerInput, view: CashLineView, rebuilt: ReadonlySet<string>): CashLine[] {
 const { currency, rates, fx, today } = view;
 const cash = new Map(input.records.filter(record => record.kind === 'Cash').map(record => [record.id, record]));
 const openings = cashOpenings(input.events, cash, today), ratesOn = dayRates(fx, rates), describe = describer(input, view.categories);
 const sides = new Map<string, { account: Entry; line: CashLine }[]>();
 for (const [id, changes] of accountChanges(input, cash)) {
  const account = cash.get(id)!, opening = openings.get(id);
  if (!opening) continue;
  for (const change of changesSince(opening, changes)) {
   const ahead = change.date > today;
   if (change.date < opening.occurred_on || !Number.isFinite(change.amount) || (ahead && !rebuilt.has(id))) continue;
   const date = ahead ? today : change.date;
   const line: CashLine = { id: change.cause.type + ':' + change.cause.id, date, ...describe(change, account), worth: convertAmount(change.amount, account.currency, currency, ratesOn(date)) };
   const list = sides.get(line.id);
   if (list) list.push({ account, line }); else sides.set(line.id, [{ account, line }]);
  }
 }
 return [...sides.values()].flatMap(list => {
  if (list.length < 2) return [list[0].line];
  const [out, into] = list[0].line.amount < 0 ? list : [list[1], list[0]];
  return betweenAccounts(out.line, into.line, `${out.account.name} → ${into.account.name}`, currency);
 });
}

/** The lines of each drawn day: what happened after the day drawn before it, up to and including it, largest first. */
export function cashLinesByDay(lines: readonly CashLine[], days: readonly string[]): Map<string, CashLine[]> {
 const byDay = new Map<string, CashLine[]>(), sorted = [...lines].sort((a, b) => a.date.localeCompare(b.date));
 let next = 0;
 days.forEach((day, index) => {
  const list: CashLine[] = [];
  while (next < sorted.length && sorted[next].date <= day) list.push(sorted[next++]);
  // The first day drawn has nothing before it to have changed from.
  if (index && list.length) byDay.set(day, list.sort((a, b) => Math.abs(b.worth ?? Infinity) - Math.abs(a.worth ?? Infinity) || a.id.localeCompare(b.id)));
 });
 return byDay;
}

/** What the lines leave unexplained of a day's change in cash: the exchange rate moving a balance kept in another
 * currency, a balance typed over, an account first counted that day. Null when it is less than one, or when a line has
 * no rate, since the rest is then unknown. */
export function cashRemainder(change: number, lines: readonly CashLine[]): number | null {
 let rest = change;
 for (const line of lines) { if (line.worth === null) return null; rest -= line.worth; }
 return Math.abs(rest) >= 1 ? rest : null;
}
