"use client";
import { useEffect, useState } from 'react';
import { InlineError } from '@/components/presentation-foundation/inline-error';
import { ExchangeRatePreview } from '@/components/presentation-foundation/exchange-rate-preview';
import { NativeSelect } from '@/components/ui/native-select';
import { useLanguage } from '@/components/language-provider';
import { useDatedExchangeRate } from '@/hooks/use-dated-exchange-rate';
import { formatAccountOption, formatDate, formatMoney } from '@/lib/format';
import { accountAmount, lendingAccounts } from '@/lib/record-balance';
import { loanOpening, type LoanOpening } from '@/lib/loan-account';
import type { Entry } from '@/lib/finance';
import type { TrackerEvent } from '@/lib/investment-history';

/** A saved loan's opening, read from its tracker history: whether it already moved through an account, and if not, the
 * amount and day that would. Null while it loads; the sample workspace has no history and reads the record itself. */
function useOpening(entry: Entry, existing: boolean, demo: boolean): LoanOpening | null | 'failed' {
 const [opening, setOpening] = useState<LoanOpening | null | 'failed'>(null);
 const live = existing && !demo;
 useEffect(() => {
  if (!live) return;
  const controller = new AbortController();
  fetch('/api/investment-history?record=' + entry.id, { signal: controller.signal })
   .then(async response => { if (!response.ok) throw Error(); return response.json() as Promise<TrackerEvent[]>; })
   .then(events => { if (!controller.signal.aborted) setOpening(loanOpening(entry.id, events)); })
   .catch(() => { if (!controller.signal.aborted) setOpening('failed'); });
  return () => controller.abort();
 }, [live, entry.id]);
 if (!existing) return { amount: entry.amount, day: (entry.kind === 'Money lent' ? entry.lent_date : entry.opened_on) || '', linked: null };
 if (demo) return { amount: entry.amount, day: entry.lent_date || entry.opened_on || '', linked: null };
 return opening;
}

type Props = { entry: Entry; existing: boolean; demo: boolean; records: Entry[]; loading: boolean; error: string; busy: boolean; onChange: (id: string | null) => void;
 /** False where the person already said the money moved through an account (Add loan or debt's last step). */ allowNone?: boolean };

/** The account a saved loan is already linked to, with the amount and day its money moved. */
function LinkedAccount({ label, opening, records, currency }: { label: string; opening: LoanOpening; records: Entry[]; currency: string }) {
 const { t, locale } = useLanguage();
 const link = opening.linked!;
 const linked = records.find(record => record.id === link.account);
 return <div className="cash-account-field"><p className="loan-account-linked"><span>{label}</span><strong>{linked ? formatAccountOption(linked, locale) : t('Closed')}</strong><small>{formatMoney(link.amount, link.currency || linked?.currency || currency, locale)} · {formatDate(opening.day, locale)}</small></p></div>;
}

/** What the chosen account loses (money lent) or gains (a loan or debt taken), on which day, and its balance after. */
function MovePreview({ account, opening, rate, lent }: { account: Entry; opening: LoanOpening; rate: number | null; lent: boolean }) {
 const { t, locale } = useLanguage();
 if (!rate) return null;
 const moved = accountAmount(opening.amount, rate);
 const after = Number(account.amount) + (lent ? -moved : moved);
 return <div className="ownership-summary" aria-live="polite">
  <p>{t(lent ? 'Cash deducted from {account}: {amount}' : 'Cash added to {account}: {amount}', { account: account.name, amount: formatMoney(moved, account.currency, locale) })}{opening.day && <> · {formatDate(opening.day, locale)}</>}</p>
  <p>{t('Cash balance after update')}: {formatMoney(after, account.currency, locale)}</p>
  {after < 0 && <InlineError message={t('Not enough money in the selected cash account.')}/>}
 </div>;
}

type Choose = Omit<Props, 'demo'> & { label: string; opening: LoanOpening };

/** The account picker: a new loan must choose an account or say the money moved through none; a saved one may stay
 * unlinked. The choice and its preview read the opening amount and day. */
function ChooseAccount({ entry, existing, records, loading, error, busy, onChange, label, opening, allowNone = true }: Choose) {
 const { t, locale } = useLanguage();
 const [none, setNone] = useState(false);
 const lent = entry.kind === 'Money lent';
 const accounts = lendingAccounts(records, entry.currency);
 const account = accounts.find(record => record.id === entry.lent_from);
 const cross = !!account && account.currency !== entry.currency;
 const fx = useDatedExchangeRate(cross ? account.currency : undefined, entry.currency, opening.day);
 const rate = cross ? fx.rate : 1;
 const choose = (value: string) => { setNone(value === 'none'); onChange(value && value !== 'none' ? value : null); };
 return <div className="cash-account-field"><label>{label}<NativeSelect required={!existing} disabled={busy || loading || !!error} value={account?.id ?? (none ? 'none' : '')} onChange={event => choose(event.target.value)}>
   {!existing && <option value="" disabled>{t('Choose an account')}</option>}
   {allowNone && <option value={existing ? '' : 'none'}>{t(lent ? 'Not from an account' : 'Not into an account')}</option>}
   {accounts.map(option => <option key={option.id} value={option.id}>{formatAccountOption(option, locale)} · {option.currency}</option>)}
  </NativeSelect></label>
  {error && <p className="error" role="alert">{t(error)}</p>}
  <input type="hidden" name="lent_exchange_rate" value={cross && rate ? rate : ''}/>
  {cross && <ExchangeRatePreview fx={fx}/>}
  {account && <MovePreview account={account} opening={opening} rate={rate} lent={lent}/>}
 </div>;
}

/** Which cash account a loan's money moved through: money lent leaves one, a loan or debt taken lands in one. A new
 * loan must name it, or say it moved through none; a saved one shows the account it is linked to, or offers one: the
 * opening amount then moves on its own day (migration 177). An account in another currency moves at that day's rate,
 * which travels with the form as `lent_exchange_rate` for the server to check. */
export function LoanAccountField(props: Props) {
 const { t } = useLanguage();
 const { entry, existing, demo, records } = props;
 const opening = useOpening(entry, existing, demo);
 const label = t(entry.kind === 'Money lent' ? 'Lent from account' : 'Received into account');
 if (opening === null) return <div className="cash-account-field"><label>{label}<NativeSelect disabled value=""><option value="">{t('Loading history…')}</option></NativeSelect></label></div>;
 // A saved loan that opened at zero, or whose history did not load, has nothing to offer here.
 if (opening === 'failed' || (existing && !opening.linked && !(opening.amount > 0))) return null;
 if (opening.linked) return <LinkedAccount label={label} opening={opening} records={records} currency={entry.currency}/>;
 return <ChooseAccount {...props} label={label} opening={opening}/>;
}
