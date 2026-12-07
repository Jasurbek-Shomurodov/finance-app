import { loadOfficialRate } from '@/lib/official-rate';
import { supa } from '@/lib/supabase';

/** What `save_loan_with_account` takes beside the record (migration 177): the rate, record units per account unit (1 in
 * the same currency), the day it is quoted for and both currencies. */
export type LendExchange = { p_rate: number; p_rate_date: string; p_account_currency: string; p_record_currency: string };
type Loan = { id: string; kind?: string; revision?: number | null; currency: string; lent_date?: string | null; opened_on?: string | null; lent_from?: string | null; lent_exchange_rate?: number | null };

/** The day a loan's opening amount moves through its account: a saved record's first tracked balance, which the
 * database moves (migration 177); a new one's start date (lent on, or opened on for a loan or debt). */
async function openingDay(loan: Loan, token: string): Promise<string | null | undefined> {
 if (loan.revision == null) return (loan.kind === 'Money lent' ? loan.lent_date : loan.opened_on) || null;
 const response = await supa(`/rest/v1/investment_history?select=occurred_on&record_id=eq.${loan.id}&balance=not.is.null&order=occurred_on.asc,created_at.asc,id.asc&limit=1`, {}, token);
 if (!response.ok) return undefined;
 const [opening] = await response.json() as { occurred_on: string }[];
 return opening?.occurred_on ?? null;
}

/** Whether a loan that is already linked to its account still waits for this edit. `save_loan_with_account` treats a
 * linked loan as a retry and leaves the record alone (migration 177), which is right only when the save it retries went
 * through: the stored revision has then moved past the one the form was opened with. While the stored revision is still
 * the form's, the edit was never saved, so it goes through `save_finance_record` like any other. Null when the read failed. */
export async function linkedLoanEditPending(loan: Loan, token: string): Promise<boolean | null> {
 if (loan.revision == null) return false;
 const response = await supa(`/rest/v1/finance_records?select=revision&id=eq.${loan.id}`, {}, token);
 if (!response.ok) return null;
 const [stored] = await response.json() as { revision: number | null }[];
 return !!stored && Number(stored.revision) === Number(loan.revision);
}

/** Money lent, a loan or a debt tied to a cash account (`lent_from`): null without one, otherwise the rate its opening
 * amount moves at, or the refusal to send back. The rate is the server's own (or the one a lost response already
 * saved); the form's only has to match it, so a rate that moved since the form loaded is reviewed again, never trusted.
 * `linked` says the loan's opening already moved through an account, so `save_loan_with_account` would skip the record. */
export async function lendExchange(loan: Loan, token: string): Promise<{ fx: LendExchange | null; linked?: boolean } | { error: string; status: number }> {
 if (!loan.lent_from) return { fx: null };
 const [accountResponse, priorResponse, day] = await Promise.all([
  supa(`/rest/v1/finance_records?select=id,kind,currency&id=eq.${loan.lent_from}`, {}, token),
  supa(`/rest/v1/investment_account_links?select=account_id,exchange_rate,rate_date&id=eq.${loan.id}`, {}, token),
  openingDay(loan, token),
 ]);
 if (!accountResponse.ok || !priorResponse.ok || day === undefined) return { error: 'Could not load accounts or exchange history.', status: 503 };
 const [account] = await accountResponse.json() as { id: string; kind: string; currency: string }[];
 if (account?.kind !== 'Cash') return { error: 'Choose one of your cash accounts.', status: 400 };
 if (!day) return { error: 'Check the record fields.', status: 400 };
 const currencies = { p_account_currency: account.currency, p_record_currency: loan.currency };
 const [prior] = await priorResponse.json() as { account_id: string; exchange_rate: number | null; rate_date: string }[];
 const linked = prior ? { linked: true } : {};
 if (account.currency === loan.currency) return { fx: { p_rate: 1, p_rate_date: day, ...currencies }, ...linked };
 let rate: number, rateDate: string;
 if (prior?.account_id === account.id && prior.exchange_rate) { rate = Number(prior.exchange_rate); rateDate = prior.rate_date; }
 else {
  try { const quote = await loadOfficialRate(account.currency, loan.currency, day); rate = quote.rate; rateDate = quote.effective_date; }
  catch { return { error: 'Historical exchange rates are unavailable.', status: 422 }; }
 }
 if (loan.lent_exchange_rate !== rate) return { error: 'The exchange rate changed. Refresh the rate and review the amounts.', status: 409 };
 return { fx: { p_rate: rate, p_rate_date: rateDate, ...currencies }, ...linked };
}
