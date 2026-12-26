"use client";
import { useState, type ReactNode } from 'react';
import { Plus } from 'lucide-react';
import { ProgressLine } from '@/components/presentation-foundation/progress-line';
import { CategoryIcon } from '@/components/presentation-foundation/category-icon';
import { Button } from '@/components/ui/button';
import { InlineError } from '@/components/presentation-foundation/inline-error';
import { CashflowPreviewSkeleton } from '@/components/presentation-foundation/loading-placeholder';
import { PanelTitle } from '@/components/presentation-foundation/panel-title';
import { useLanguage } from '@/components/language-provider';
import { formatMoney, formatSignedMoney } from '@/lib/format';
import { useDisplayMoney } from '@/components/display-money';
import { incomeCardTotals, monthlyIncomeCards } from '@/lib/monthly-income-cards';
import { ownAmount, type Entry } from '@/lib/finance';
import type { Category } from '@/lib/planning';
import { categoryName, customCategory } from '@/lib/transaction-categories';
import type { EarningSource } from '@/lib/earning-sources';
import { amountIn, type RateTable } from '@/lib/money';
import { ratesOrPair } from '@/lib/transaction-rates';
import { openProps } from '@/lib/row-open';
import { StickySide } from '@/components/presentation-foundation/sticky-side';

type Card=ReturnType<typeof monthlyIncomeCards>[number];
/** One row of Income this month, as its `onOpen` receives it. */
export type IncomeCardRow=Card;
/** Where a source stands this month: received in full, in part, or still expected. Income that follows no schedule has no status. */
function IncomeStatus({card}:{card:Card}){
 const {t}=useLanguage();
 if(card.excluded)return null;
 if(!card.received)return <span className="status-badge">{t('Expected')}</span>;
 return card.missing||card.amount===null||card.receivedAmount>=card.amount?<span className="status-badge is-paid">{t('Received')}</span>:<span className="status-badge">{t('Partly received')}</span>;
}
/** One source of the month: its estimate and what came in, each in the source's own currency (AGENTS.md, entered or converted). */
function IncomeRow({card,categories,onOpen}:{card:Card;categories:readonly Category[];/** Opens the source, schedule or payment behind the row. */onOpen?:(card:Card)=>void}){
 const {t,locale}=useLanguage();
 const category=categoryName(card.entry,categories,t),name=card.entry.name||category;
 const received=card.entered??{amount:card.receivedAmount,currency:card.entry.currency};
 return <tr {...openProps(onOpen&&(()=>onOpen(card)),t('Open {name}',{name}))}><td><div className="record-name"><CategoryIcon kind={customCategory(card.entry,categories)??card.entry.kind}/><div><strong>{name}</strong><small>{card.excluded?`${t('Not scheduled')} · ${category}`:category}</small></div></div></td>
  <td data-label={t('Status')}><IncomeStatus card={card}/></td>
  <td data-label={t('Expected')}>{card.excluded||card.amount===null?'—':formatMoney(card.amount,card.entry.currency,locale)}</td>
  <td data-label={t('Received')} className={card.received&&!card.missing&&received.amount>0?'positive':undefined}>{card.received&&!card.missing?formatSignedMoney(received.amount,received.currency,locale):'—'}</td>
  <td data-label={t('Progress')}>{!card.excluded&&!card.missing&&card.amount!==null&&<ProgressLine value={card.receivedAmount} target={card.amount} tone="income"/>}</td></tr>;
}

/** Cash flow's overview: the month's income by source beside what is still to come (`closing`). The budget, mortgage
 * payments and watchlists live on the Spending tab alone. `rates` converts a payment no rate converted into the display currency into its card's; without one
 * its amount is missing. */
export function CashflowPreview({entries,categories,sources,month,currency,rates,loading,error,onRetry,onIncome,onOpen,onAddSource,closing}:{entries:Entry[];categories:readonly Category[];sources:EarningSource[];month:string;currency:string;rates?:RateTable|null;loading:boolean;error:string;onRetry:()=>void;onIncome:()=>void;/** A row opens what is behind it. */onOpen?:(card:IncomeCardRow)=>void;/** Opens the income source editor. */onAddSource:()=>void;closing?:ReactNode}){
 const {t,locale}=useLanguage();
 const {convert}=useDisplayMoney();
 // Five sources at first, and every other one that brought money in, so the Received column adds up to the headline;
 // Show more lists the rest (CF-042).
 const [allSources,setAllSources]=useState(false);
 const allCards=monthlyIncomeCards(entries,month,sources,undefined,rates);
 const cards=allSources?allCards:allCards.filter((card,index)=>index<5||card.received);
 // Each card in its source's own currency; the headline adds them in the display currency, what came in at each payment's day's rates.
 const income=incomeCardTotals(allCards,convert,payment=>amountIn({amount:ownAmount(payment),currency:payment.currency},currency,ratesOrPair(payment,rates)));
 if(error)return <InlineError message={t(error)} onRetry={onRetry}/>;
 if(loading)return <CashflowPreviewSkeleton label={t('Loading records…')}/>;
 return <div className="cashflow-preview-grid">
  <section className="panel cashflow-income-preview"><PanelTitle title={<>{t('Income this month')} {allCards.length>0&&<span className="panel-figure">{income.missing?'—':formatMoney(income.received,currency,locale)} / {income.missing?'—':formatMoney(income.estimate,currency,locale)}</span>}</>}><Button variant="link" onClick={onIncome}>{t('View all')}</Button></PanelTitle>
   <div className="table-scroll"><table className="stack-table"><thead><tr><th>{t('Source')}</th><th>{t('Status')}</th><th>{t('Expected')}</th><th>{t('Received')}</th><th>{t('Progress')}</th></tr></thead><tbody>{cards.map(card=><IncomeRow key={card.entry.id} card={card} categories={categories} onOpen={onOpen}/>)}</tbody></table></div>
   {income.missing>0&&<p role="status" className="muted">{t('Exchange rate unavailable.')}</p>}
   {!allSources&&allCards.length>cards.length&&<Button variant="link" onClick={()=>setAllSources(true)}>{t('Show more')}</Button>}
   {!cards.length&&<p className="muted">{t('No income is included for this month. Add a monthly salary or another income source below.')}</p>}
   <footer><Button variant="ghost" onClick={onAddSource}><Plus size={18} aria-hidden="true"/>{t('Add income source')}</Button></footer>
  </section>
  <StickySide className="cashflow-spending-preview">{closing}</StickySide>
 </div>;
}
