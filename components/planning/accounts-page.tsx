"use client";
import { ErrorPopup } from '@/components/presentation-foundation/error-popup';
import { PageHeader } from '@/components/presentation-foundation/page-header';
import { Segmented } from '@/components/presentation-foundation/segmented';
import { RowMenu } from '@/components/presentation-foundation/row-menu';
import { useEffect, useState } from 'react';
import { transferRequested } from '@/lib/add-links';
import { ArrowRightLeft, Plus } from 'lucide-react';
import { useLanguage } from '@/components/language-provider';
import { Button } from '@/components/ui/button';
import type { HoldingAccount } from '@/lib/holding-accounts';
import type { Entry } from '@/lib/finance';
import type { BusinessOption } from '@/components/presentation-foundation/business-filter';
import type { HouseholdState } from '@/lib/household';
import type { MarketData } from '@/lib/market';
import type { MovementDraft } from './asset-movement-dialog';
import type { Operation } from './account-operation';
import type { PlanningData } from '@/lib/planning';
import { useDisplayOrder } from '@/hooks/use-display-order';
import type { PreferenceResource } from '@/hooks/use-workspace-preferences';
import { accountHasHoldings, accountHoldsMessage, closesWithTransfer } from '@/lib/closed-records';
import { showError } from '@/lib/feedback';
import { ClosedFold } from '@/components/closing/closed-fold';
import { directoryItems } from '@/lib/account-directory';
import { useAccountFilters } from './accounts/use-account-filters';
import type { HoldingActions } from './accounts/holding-rows';
import { AccountActivity } from './accounts/account-activity';
import { useAccountStory } from './accounts/use-account-story';
import { AddAccountDialog, type AccountType } from './accounts/add-account-dialog';
import { AccountBusinessesDialog, AccountOperation, AccountOwnersDialog, AssetMovementDialog, CorporateEventDialog, HoldingAccountDialog, StatementReconciliation } from './accounts/accounts-lazy';
import { AccountsOverview, selectedItem } from './accounts/accounts-overview';
import { lastTransferTarget, movementSources } from '@/lib/asset-movements';
import { useInvestmentPnl } from '@/hooks/use-investment-pnl';

type Props = {
 owner:string|null; onSaved:()=>void;
 /** The planning read failed: the page has no accounts to speak of, and the notice above it says why. */
 loadFailed?:boolean;
 /** Bumped after every confirmed change, so views that read on their own read again. */
 revision?:number;
 data: PlanningData; save: (action: string, data: unknown) => Promise<void>;
 onAdd: (kind: 'Cash'|'Deposit'|'Stock'|'Crypto', accountId?: string) => void;
 onEdit: (record: Entry) => void; onTrack?: (record: Entry) => void; onDelete: (record: Entry) => void;
 demo: boolean; preferences: PreferenceResource;
 market: MarketData|null; currencies: string[]; currency: string;
 saveAccount: (account: HoldingAccount) => Promise<void>;
 assignHolding: (record: Entry, accountId: string|null) => Promise<void>;
 businesses: readonly BusinessOption[];
 onAccountBusiness: (accountId: string, business: string|null) => Promise<number>;
 /** The open household, when it is shared: accounts then show and filter by their owner. */
 household?: HouseholdState|null; readOnly?: boolean;
 onAccountOwner: (accountId: string, owner: string) => Promise<number>;
 /** Opens a transaction's details from Recent activity. */
 onView?: (record: Entry) => void;
 /** Closing and reopening accounts, and deleting an empty investment account (migration 168). */
 closing: { onClose: (record: Entry) => void; onReopen: (record: Entry) => void; onCloseAccount: (account: HoldingAccount) => void; onReopenAccount: (account: HoldingAccount) => void; onDeleteAccount: (account: HoldingAccount) => void };
};

export function AccountsPage({ owner,loadFailed,onSaved,revision=0,data, save, onAdd, onEdit, onTrack, onDelete, demo, preferences, market, currencies, currency, saveAccount, assignHolding, businesses, onAccountBusiness, household, readOnly, onAccountOwner, onView, closing }: Props) {
 const { t } = useLanguage();
 const [statement,setStatement]=useState<Entry|null>(null),[corporate,setCorporate]=useState<Entry|null>(null);
 // The page's two views, switched from the top bar: the accounts themselves and their recent operations.
 const [view,setView]=useState<'accounts'|'activity'>('accounts');
 const [movement,setMovement]=useState<MovementDraft|null>(null);
 const [selected,setSelected]=useState<string|null>(null);
 const [operation, setOperation] = useState<Operation|null>(null), [choosing, setChoosing] = useState(false), [draft, setDraft] = useState<HoldingAccount|null>(null);
 const [editingBusinesses,setEditingBusinesses]=useState(false),[editingOwners,setEditingOwners]=useState(false);
 const investmentAccounts = data.holdingAccounts??[];
 const { history, reading, story } = useAccountStory({ data, owner, demo, revision, currency, market });
 // Accounts keep the order the person drags them into within their group.
 const order=useDisplayOrder('account_order',directoryItems(data,market),preferences,owner,demo);
 const accountItems=order.items;
 // An investment account that still names holdings is closed, not deleted: said at once, without a dialog to refuse it.
 const removeAccount=(account:HoldingAccount)=>{if(accountHasHoldings(account,data))showError(accountHoldsMessage);else closing.onDeleteAccount(account);};
 const filters=useAccountFilters({items:accountItems,records:data.records,businesses,household});
 // Picking an account shows its card beside the directory: balance, details and activity. A holding or another asset
 // opens its details.
 // What each holding earned, from the history the Investments screen reads (one shared request).
 const earned=useInvestmentPnl({owner,demo,revision,records:data.records,currency,market});
 const holdingActions:HoldingActions={accounts:investmentAccounts,market,pnl:earned.pnl,pnlCurrency:currency,onEdit,onTrack,assignHolding,onMove:setMovement,onCorporate:setCorporate,onOpen:onEdit,onClose:closing.onClose,onDelete};
 const choose=(kind:AccountType)=>{if(kind==='Cash'||kind==='Deposit')onAdd(kind);else setDraft({id:crypto.randomUUID(),kind:kind==='CashInvestment'?'Cash':kind,name:'',currency});};
 const owners=filters.owners;
 // Transfer money starts from the account shown beside the directory, when money can leave it, to where it last sent money.
 const shown=selectedItem(filters.visible,selected)?.key;
 const transferFrom=movementSources('transfer',data.records).find(record=>shown===`record:${record.id}`)?.id;
 const startTransfer=()=>setMovement({kind:'transfer',source_id:transferFrom,target_id:lastTransferTarget(data.movements??[],transferFrom,data.records)});
 // The bar's Add arrives as #transfer. The router sets the address after the page first renders, so it is read after
 // every render until it is found; opening clears it, so it opens once.
 useEffect(()=>{const check=()=>{if(readOnly||!transferRequested(window.location.hash))return;window.history.replaceState(null,'',window.location.pathname+window.location.search);startTransfer();};check();window.addEventListener('hashchange',check);return()=>window.removeEventListener('hashchange',check);});
 return <>
  <PageHeader title={t('Accounts')} tabs={<Segmented className="page-tabs" as="nav" label={t('Accounts')} options={[{value:'accounts',label:t('Overview')},{value:'activity',label:t('Recent activity')}]} value={view} onChange={setView}/>}>{/* Rarely used lists sit behind ⋯; moving money and adding an account stay in view. */}<RowMenu label={t('More actions')} items={[owners.length>0&&{label:t('Edit owners'),disabled:readOnly,onSelect:()=>setEditingOwners(true)},businesses.length>0&&{label:t('Edit businesses'),onSelect:()=>setEditingBusinesses(true)}]}/><Button variant="outline" onClick={startTransfer}><ArrowRightLeft size={17} aria-hidden="true"/>{t('Transfer money')}</Button><Button onClick={()=>setChoosing(true)}><Plus size={17} aria-hidden="true" />{t('Add account')}</Button></PageHeader>
  {view==='accounts'&&<AccountsOverview loadFailed={loadFailed} items={accountItems} data={data} filters={filters} order={order} businesses={businesses} holdingActions={holdingActions} onEditAccount={setDraft} onCloseAccount={closing.onCloseAccount} onDeleteAccount={removeAccount} onAdd={onAdd} onAddAccount={()=>setChoosing(true)} selected={selected} onSelect={setSelected}
   story={{context:story,...reading,onViewAll:()=>setView('activity'),onView}}
   cardActions={{onEdit,onTrack,onDelete,onClose:closing.onClose,onMove:setMovement,onOperation:setOperation,onStatement:owner?setStatement:undefined}}/>}
  {/* What was closed waits folded at the foot of the page, with the way back. */}
  {view==='accounts'&&<ClosedFold records={(data.closed??[]).filter(closesWithTransfer)} accounts={data.closedAccounts} onReopen={closing.onReopen} onReopenAccount={closing.onReopenAccount} onDelete={onDelete} onDeleteAccount={removeAccount}/>}
  {/* Account operations are their own view, opened from the top bar. */}
  {view==='activity'&&<AccountActivity data={history} owner={owner} booked={reading} currency={currencies[0]} onOpen={onView}/>}
  <AddAccountDialog open={choosing} onOpenChange={setChoosing} onChoose={choose}/>
  <ErrorPopup message={order.error}/>
  {editingOwners&&household&&<AccountOwnersDialog records={data.records} accounts={investmentAccounts} market={market} household={household} owners={owners} onChange={onAccountOwner} onClose={()=>setEditingOwners(false)}/>}
  {editingBusinesses&&<AccountBusinessesDialog records={data.records} market={market} businesses={businesses} onChange={onAccountBusiness} onClose={()=>setEditingBusinesses(false)}/>}
  {statement&&<StatementReconciliation account={statement} owner={owner} onClose={()=>setStatement(null)} onSaved={onSaved}/>}
  {corporate&&<CorporateEventDialog record={corporate} records={data.records} accounts={investmentAccounts} owner={owner} onClose={()=>setCorporate(null)} onSaved={onSaved}/>}
  {draft&&<HoldingAccountDialog currencies={currencies} account={draft} existing={investmentAccounts.some(account=>account.id===draft.id)} save={saveAccount} onClose={()=>setDraft(null)}/>}
  {movement&&<AssetMovementDialog initial={movement} records={data.records} accounts={investmentAccounts} save={payload=>save('movement',payload)} onClose={()=>setMovement(null)}/>}
  {operation&&<AccountOperation operation={operation} records={data.records} save={save} onClose={()=>setOperation(null)}/>}
 </>;
}
