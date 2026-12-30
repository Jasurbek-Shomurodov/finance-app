"use client";
import { AccountSectionActions, useAccountTools } from '@/components/planning/accounts/account-tools';
import type { ReactNode, Ref } from 'react';
import { AssetCard } from '@/components/presentation-foundation/asset-card';
import { ArrowRightLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { AssetCardsSkeleton } from '@/components/presentation-foundation/screen-skeletons';
import { Count } from '@/components/presentation-foundation/count';
import { RowMenu } from '@/components/presentation-foundation/row-menu';
import { InlineError } from '@/components/presentation-foundation/inline-error';
import { useLanguage } from '@/components/language-provider';
import { holdingAccountLabel, holdingAccountValue, isInstrumentAccount, largestHoldings, type HoldingAccount } from '@/lib/holding-accounts';
import { accountGoal } from '@/lib/account-goal';
import { formatMoney, formatNumber, formatPercent } from '@/lib/format';
import { AccountHoldingList, AccountHoldingsEmpty } from '@/components/asset-account-holdings';
import { value, type Entry } from '@/lib/finance';
import { gainSinceBought } from '@/lib/holding-figures';
import { pnlOf, type InvestmentPnl } from '@/lib/investment-pnl';
import { pnlFact } from '@/components/investment-pnl/pnl-figure';
import { signTone } from '@/components/presentation-foundation/tone';
import { convertAmount, marketEntry, type MarketData, marketRates } from '@/lib/market';

/** An investment account card's foot: its details, Trade for a crypto or stock account, and Add holding. */
/** The card's ⋯: Manage account, kept out of the foot so Trade and Add holding have the room to read in full. */
function AccountCardMenu({account}:{account:HoldingAccount}){
 const {t}=useLanguage();
 const tools=useAccountTools();
 return tools?<RowMenu label={t('Actions for {name}',{name:account.name})} items={[{label:t('Manage account'),onSelect:()=>tools.manageAccount(account)}]}/>:null;
}

function AccountCardActions({account,onAdd}:{account:HoldingAccount;onAdd:(kind:'Cash'|'Stock'|'Crypto',accountId:string)=>void}){
 const {t}=useLanguage();
 const tools=useAccountTools();
 return <>{tools&&!tools.readOnly&&isInstrumentAccount(account)&&<Button variant="outline" onClick={()=>tools.trade(account)}><ArrowRightLeft size={16} aria-hidden="true"/>{t('Trade')}</Button>}<Button variant="outline" onClick={()=>onAdd(account.kind,account.id)}>{t(account.kind==='Cash'?'Add cash balance':'Add holding')}</Button></>;
}

export function AssetAccounts({ref,pnl=null,accounts,records,market,loading,error,onRetry,onAdd,children,accountCount,onEdit,onTrack,demo,currency,portfolioTotal}: {
 /** The section, so the dashboard's allocation list can scroll to it. */ref?:Ref<HTMLElement>;
 /** What each holding earned since tracking began; null while it loads. */pnl?:InvestmentPnl|null;currency:string;portfolioTotal:number;onEdit:(record:Entry)=>void;onTrack:(record:Entry)=>void;demo:boolean;children:ReactNode;accountCount:number;accounts:HoldingAccount[];records:Entry[];market:MarketData|null;loading:boolean;error:string;
 onRetry:()=>void;onAdd:(kind:'Cash'|'Stock'|'Crypto',accountId:string)=>void;
 
}) {
 const {t,locale}=useLanguage();
 // Transfer money, Add account and each account's details live in the screen's account tools.
 const tools=useAccountTools();
 return <section ref={ref} className="asset-account-section">
  <div className="asset-holdings-heading"><h2>{t('Accounts')}<Count value={accounts.length+accountCount} label={t('{count} accounts',{count:formatNumber(accounts.length+accountCount,locale,0)})}/></h2><AccountSectionActions/></div>
  {error ? <InlineError message={t(error)} onRetry={onRetry}/> : loading ? <AssetCardsSkeleton label={t('Loading records…')} holdings/> : !accounts.length&&!accountCount ? <p className="muted">{t('No accounts yet.')}</p> : <div className="asset-card-grid">{children}{accounts.map(account=>{
   const {holdings,total}=holdingAccountValue(account,records,market);
   const converted=total===null?null:convertAmount(total,account.currency,currency,marketRates(market));
   // Each holding in the display currency too; one without a rate reads "—", never its own currency.
   const priced=holdings.map(record=>({original:record,converted:marketEntry(record,currency,market)}));
   const holdingValues=priced.map(({converted})=>converted&&value(converted));
   // The live figure is what the holdings with a purchase cost gained since bought; without one, how many it holds.
   const gain=gainSinceBought(priced), earned=pnlOf(pnl,holdings.map(record=>record.id));
   const count=formatNumber(holdings.length,locale,0);
   const share=converted!==null&&portfolioTotal>0?converted/portfolioTotal*100:null;
   // The card lists the two largest holdings; View all opens the account's holdings, every one.
   const shown=largestHoldings(holdingValues);
   // A tap opens how the account is doing (invested, market value, its chart and holdings); an empty one opens its details.
   return <AssetCard key={account.id} record={account} onOpen={tools?()=>holdings.length?tools.viewHoldings(account):tools.manageAccount(account):undefined} menu={<AccountCardMenu account={account}/>} label={t(holdingAccountLabel(account.kind))} worth={converted===null?'—':formatMoney(converted,currency,locale)}
    fact={earned?pnlFact(earned,currency,locale,t):gain.count?{label:t('Gain/loss'),value:gain.amount===null?'—':formatMoney(gain.amount,currency,locale),tone:gain.amount===null?undefined:signTone(gain.amount)}:{label:t('Share of holdings'),value:share===null?'—':formatPercent(share,locale,1)}} share={share} goal={accountGoal(account,total,{currency,locale,rates:marketRates(market)})}
    note={(converted===null||holdingValues.includes(null))&&<small>{t(total===null?'Exchange rates are missing. The account total is unavailable.':'Exchange rate unavailable.')}</small>}
    detailsLabel={<>{t('Holdings')}{holdings.length>0&&<Count value={holdings.length} label={t('{count} holdings',{count})}/>}</>}
    details={holdings.length?<><AccountHoldingList holdings={shown.map(index=>holdings[index])} worths={shown.map(index=>holdingValues[index]===null?'—':formatMoney(holdingValues[index]!,currency,locale))} onEdit={onEdit} onTrack={onTrack} demo={demo} account={account} onTrade={tools&&!tools.readOnly?tools.trade:undefined}/>{holdings.length>shown.length&&tools&&<Button variant="ghost" className="asset-account-more" onClick={()=>tools.viewHoldings(account)}>{t('View all')}</Button>}</>:<AccountHoldingsEmpty/>}>
    <AccountCardActions account={account} onAdd={onAdd}/>
   </AssetCard>;
  })}</div>}
 </section>;
}
