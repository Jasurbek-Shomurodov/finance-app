"use client";
import { useEffect, useRef } from 'react';
import { suggestedCashAccount } from '@/lib/form-suggestions';
import { GroupedPicker } from '@/components/presentation-foundation/grouped-picker';
import { useLanguage } from '@/components/language-provider';
import { ExchangeRatePreview } from '@/components/presentation-foundation/exchange-rate-preview';
import { useDatedExchangeRate } from '@/hooks/use-dated-exchange-rate';
import { formatAccountOption, formatMoney } from '@/lib/format';
import { income, shareOf, type Entry } from '@/lib/finance';
import { basisShare } from '@/components/record-dialog/business-basis-field';
import { accountAmount, savedAccountRate } from '@/lib/record-balance';

/** `onSuggest`, for a new transaction: once the accounts have loaded, a blank account starts as the one last used in its
 * currency (or the only one), and the person can change it. */
export function CashAccountField({entry,records,saved,loading,error,busy,problem,onSuggest,onChange}:{/** The record as it is saved, from the dialog. A transaction is not among `records` on most screens (they hold accounts and schedules), and without it an edit would ask for today's version of the day's rate instead of keeping the one it was saved at. */saved?:Entry;/** Why the account stops the save, as an English key: shown under the field. */problem?:string;entry:Entry;records:Entry[];loading:boolean;error:string;busy:boolean;onSuggest?:(id:string)=>void;onChange:(id:string|null)=>void}){
 const {t,locale}=useLanguage();
 const suggestion=onSuggest&&!loading&&!error&&!entry.account_id&&entry.frequency==='Once'?suggestedCashAccount(records,entry.currency,income.includes(entry.kind)?'income':'expense'):null;
 const suggested=useRef(false);
 useEffect(()=>{if(suggestion&&!suggested.current){suggested.current=true;onSuggest?.(suggestion);}},[suggestion,onSuggest]);
 const accounts=records.filter(record=>record.kind==='Cash');
 const account=accounts.find(record=>record.id===entry.account_id);
 const listed=records.find(record=>record.id===entry.id);
 const savedRate=account?savedAccountRate(entry,account,saved)??savedAccountRate(entry,account,listed):null;
 const fx=useDatedExchangeRate(savedRate?undefined:account?.currency,entry.currency,entry.date);
 const cross=!!account&&account.currency!==entry.currency;
 const rate=savedRate??fx.rate;
 // A "Whole business" figure moves the account by the owner's share (migration 174).
 const share=entry.amount_basis==='whole'?basisShare(entry,records,saved??listed):null;
 const moved=share===null?entry.amount:shareOf(entry.amount,share);
 // Accounts grouped as the household's and each business's, searchable, like Income source; saving without one says
 // "Choose a cash account." (cashAccountProblem), so the field needs no browser check of its own.
 const businesses=[...new Set(accounts.map(account=>account.business_id).filter((id):id is string=>!!id))];
 const groupLabel=(group:string)=>group==='household'?t('Household'):records.find(record=>record.id===group)?.name??t('Business');
 return <div className="cash-account-field"><GroupedPicker label={t('Cash account')} placeholder={t('Choose a cash account')} searchLabel={t('Search accounts...')} allLabel={t('All accounts')} emptyText={t('No matching records')}
  groups={['household',...businesses]} groupLabel={groupLabel} value={entry.account_id||''} disabled={busy||loading||!!error||entry.frequency!=='Once'} onChange={id=>onChange(id||null)} error={problem}
  items={accounts.map(account=>({id:account.id,name:`${formatAccountOption(account,locale)} · ${account.currency}`,group:account.business_id??'household'}))}/>
  {!loading&&!error&&!accounts.length&&<p className="muted">{t('Add a cash account to record this transaction.')}</p>}
  {loading&&<p className="muted">{t('Waiting for current cash account balances.')}</p>}
  {error&&<p className="error" role="alert">{t(error)}</p>}
  {entry.frequency!=='Once'&&<p className="muted">{t('Choose a cash account when recording the actual payment.')}</p>}
  <input type="hidden" name="account_exchange_rate" value={cross&&rate?rate:''}/>
  {cross&&<>{!savedRate&&<ExchangeRatePreview fx={fx}/>} {rate&&<p className="muted">{t('Account amount')}: <strong>{formatMoney(accountAmount(moved,rate),account.currency,locale)}</strong></p>}</>}
 </div>;
}
