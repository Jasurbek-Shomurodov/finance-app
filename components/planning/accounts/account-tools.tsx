"use client";
import { createContext, useContext, useEffect, useState, type ComponentProps, type ReactNode } from 'react';
import { ArrowRightLeft, Plus } from 'lucide-react';
import { PanelTitle } from '@/components/presentation-foundation/panel-title';
import { RowMenu } from '@/components/presentation-foundation/row-menu';
import type { BusinessOption } from '@/components/presentation-foundation/business-filter';
import { useLanguage } from '@/components/language-provider';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { transferRequested } from '@/lib/add-links';
import { lastTransferTarget, movementSources } from '@/lib/asset-movements';
import { unassignedHoldings } from '@/lib/account-directory';
import { accountHasHoldings, accountHoldsMessage } from '@/lib/closed-records';
import { showError } from '@/lib/feedback';
import { workspaceOwners, type HouseholdState } from '@/lib/household';
import type { Entry } from '@/lib/finance';
import type { HoldingAccount } from '@/lib/holding-accounts';
import type { MarketData } from '@/lib/market';
import type { PlanningData } from '@/lib/planning';
import { useInvestmentPnl } from '@/hooks/use-investment-pnl';
import { usePerformanceReader } from '@/hooks/use-holding-performance';
import type { MovementDraft } from '../asset-movement-dialog';
import type { Operation } from '../account-operation';
import { AccountActivity } from './account-activity';
import { BalanceAccountCard, InvestmentAccountCard } from './account-cards';
import { AccountHoldingsDialog } from './account-holdings-dialog';
import { AddAccountDialog, type AccountType } from './add-account-dialog';
import { AccountBusinessesDialog, AccountOperation, AccountOwnersDialog, AssetMovementDialog, CorporateEventDialog, HoldingAccountDialog, StatementReconciliation, TradeDialog } from './accounts-lazy';
import type { TradeSavers, TradeStart } from './use-trade';
import type { TradeMode } from '@/lib/account-trade';
import { HoldingRows, type HoldingActions } from './holding-rows';
import { useAccountStory } from './use-account-story';

/** What the account tools are given: the workspace's records, owner and the actions that change accounts. */
export type AccountToolsProps = {
 owner: string | null; demo: boolean; readOnly?: boolean; onSaved: () => void;
 /** Bumped after every confirmed change, so views that read on their own read again. */
 revision: number;
 data: PlanningData; save: (action: string, data: unknown) => Promise<void>;
 onAdd: (kind: 'Cash' | 'Deposit' | 'Stock' | 'Crypto', accountId?: string) => void;
 onEdit: (record: Entry) => void; onTrack?: (record: Entry) => void; onDelete: (record: Entry) => void;
 market: MarketData | null; currencies: string[]; currency: string;
 saveAccount: (account: HoldingAccount) => Promise<void>;
 assignHolding: (record: Entry, accountId: string | null) => Promise<void>;
 businesses: readonly BusinessOption[];
 onAccountBusiness: (accountId: string, business: string | null) => Promise<number>;
 /** The open household, when it is shared: accounts then get owners. */
 household?: HouseholdState | null;
 onAccountOwner: (accountId: string, owner: string) => Promise<number>;
 /** Opens a transaction's details from the activity. */
 onView?: (record: Entry) => void;
 /** Opens the Activity view, from an account's "View all". */
 onShowActivity: () => void;
 /** Closing a cash account or deposit, and closing or deleting an investment account (migration 168). */
 closing: { onClose: (record: Entry) => void; onCloseAccount: (account: HoldingAccount) => void; onDeleteAccount: (account: HoldingAccount) => void };
 /** Buying, selling and swapping inside an investment account (the Trade dialog). */
 trading: TradeSavers;
 children: ReactNode;
};

type AccountTools = {
 /** Opens Transfer money, from the given account when there is one. */
 transfer: (from?: string) => void;
 /** Opens the choice of account type to add. */
 addAccount: () => void;
 /** Opens a cash account's or deposit's details: its balance over time, activity, reconcile and adjust balance. */
 manage: (record: Entry) => void;
 /** Opens an investment account's details: its value, profit and loss and the Holdings dialog with buy, sell and move. */
 manageAccount: (account: HoldingAccount) => void;
 /** Every holding of an investment account, from its card's View all. */
 viewHoldings: (account: HoldingAccount) => void;
 /** Opens Trade on a crypto or stock account: Buy, Sell or Swap, starting on a holding or a coin when one is given. */
 trade: (account: HoldingAccount, mode?: TradeMode, preset?: { from?: string; coin?: string }) => void;
 editAccount: (account: HoldingAccount) => void;
 closeAccount: (account: HoldingAccount) => void;
 deleteAccount: (account: HoldingAccount) => void;
 /** Assigning accounts to owners and businesses, behind the section's ⋯. */
 menu: ReactNode;
 holdingActions: HoldingActions;
 activity: ReactNode;
 readOnly: boolean;
};

/** Where Trade opened, and opening it: never in a read-only workspace, and never over the account's details or its
 * holdings list, which `clear` closes first. */
function useTradeStart(readOnly: boolean, clear: () => void) {
 const [start, setStart] = useState<TradeStart | null>(null);
 const open: AccountTools['trade'] = (account, mode = 'buy', preset = {}) => { if (readOnly) return; clear(); setStart({ account, mode, ...preset }); };
 return [start, open, () => setStart(null)] as const;
}

/** The Trade dialog while one is open, loaded the first time it opens. */
function TradeHost({ start, ...props }: Omit<ComponentProps<typeof TradeDialog>, 'start'> & { start: TradeStart | null }) {
 return start ? <TradeDialog start={start} {...props}/> : null;
}

const AccountToolsContext = createContext<AccountTools | null>(null);

/** The account tools of the nearest provider; null outside one, where cards show no account actions. */
export const useAccountTools = () => useContext(AccountToolsContext);

/** Everything that adds, moves and checks money in an account, for the Investments screen's Accounts: Transfer money
 * (also from the top bar's Add as #transfer), Add account, each cash account's details with Reconcile statement and
 * Adjust balance, investment account edits, and the activity across accounts. The dialogs live here, once. */
export function AccountToolsProvider({ owner, demo, readOnly = false, onSaved, revision, data, save, onAdd, onEdit, onTrack, onDelete, market, currencies, currency, saveAccount, assignHolding, businesses, onAccountBusiness, household, onAccountOwner, onView, onShowActivity, closing, trading, children }: AccountToolsProps) {
 const { t } = useLanguage();
 const [statement, setStatement] = useState<Entry | null>(null), [corporate, setCorporate] = useState<Entry | null>(null);
 const [movement, setMovement] = useState<MovementDraft | null>(null), [operation, setOperation] = useState<Operation | null>(null);
 const [choosing, setChoosing] = useState(false), [draft, setDraft] = useState<HoldingAccount | null>(null);
 const [managing, setManaging] = useState<string | null>(null), [managingAccount, setManagingAccount] = useState<string | null>(null), [listing, setListing] = useState<string | null>(null);
 const [editingBusinesses, setEditingBusinesses] = useState(false), [editingOwners, setEditingOwners] = useState(false);
 const investmentAccounts = data.holdingAccounts ?? [];
 const { history, reading, story } = useAccountStory({ data, owner, demo, revision, currency, market });
 const earned = useInvestmentPnl({ owner, demo, revision, records: data.records, currency, market });
 const performance = usePerformanceReader(earned, { records: data.records, market, currency });
 // Trade opens on an account, never over its details or its holdings list.
 const [tradeStart, trade, endTrade] = useTradeStart(readOnly, () => { setManagingAccount(null); setListing(null); });
 const holdingActions: HoldingActions = { onTrade: trade, accounts: investmentAccounts, market, pnl: earned.pnl, pnlCurrency: currency, performance, onEdit, onTrack, assignHolding, onMove: setMovement, onCorporate: setCorporate, onOpen: onEdit, onClose: closing.onClose, onDelete };
 const owners = workspaceOwners(household, { shared: t('Shared'), unnamed: t('Partner') });
 // Transfer money starts from the account given, when money can leave it, to where it last sent money.
 const transfer = (from?: string) => {
  const source = movementSources('transfer', data.records).find(record => record.id === from)?.id;
  setMovement({ kind: 'transfer', source_id: source, target_id: lastTransferTarget(data.movements ?? [], source, data.records) });
 };
 // The bar's Add arrives as #transfer. The router sets the address after the page first renders, so it is read after
 // every render until it is found; opening clears it, so it opens once.
 useEffect(() => { const check = () => { if (readOnly || !transferRequested(window.location.hash)) return; window.history.replaceState(null, '', window.location.pathname + window.location.search); transfer(); }; check(); window.addEventListener('hashchange', check); return () => window.removeEventListener('hashchange', check); });
 const choose = (kind: AccountType) => { if (kind === 'Cash' || kind === 'Deposit') onAdd(kind); else setDraft({ id: crypto.randomUUID(), kind: kind === 'CashInvestment' ? 'Cash' : kind, name: '', currency }); };
 // An investment account that still names holdings is closed, not deleted: said at once, without a dialog to refuse it.
 const deleteAccount = (account: HoldingAccount) => { if (accountHasHoldings(account, data)) showError(accountHoldsMessage); else closing.onDeleteAccount(account); };
 const managed = data.records.find(record => record.id === managing && !record.closed_on), managedAccount = investmentAccounts.find(account => account.id === managingAccount), listedAccount = investmentAccounts.find(account => account.id === listing);
 // A dialog an investment account's details open closes them first, so the two never stack.
 const fromAccount = <T,>(run: (value: T) => void) => (value: T) => { setManagingAccount(null); run(value); };
 const menu = <RowMenu label={t('More actions')} items={[owners.length > 0 && { label: t('Edit owners'), disabled: readOnly, onSelect: () => setEditingOwners(true) }, businesses.length > 0 && { label: t('Edit businesses'), onSelect: () => setEditingBusinesses(true) }]}/>;
 const activity = <AccountActivity data={history} owner={owner} booked={reading} currency={currencies[0]} onOpen={onView}/>;
 const tools: AccountTools = { transfer, addAccount: () => setChoosing(true), manage: record => setManaging(record.id), manageAccount: account => setManagingAccount(account.id), viewHoldings: account => setListing(account.id), trade, editAccount: setDraft, closeAccount: closing.onCloseAccount, deleteAccount, menu, holdingActions, activity, readOnly };
 return <AccountToolsContext.Provider value={tools}>
  {children}
  <AddAccountDialog open={choosing} onOpenChange={setChoosing} onChoose={choose}/>
  {/* A cash account's or deposit's details: the card the Accounts page showed beside its list. A dialog it opens
      closes this one, so the two never stack. */}
  <Dialog open={!!managed} onOpenChange={open => { if (!open) setManaging(null); }}>
   <DialogContent size="md" className="account-details-dialog">
    <DialogTitle className="sr-only">{managed?.name}</DialogTitle>
    {managed && <BalanceAccountCard account={managed} goals={data.goals} story={{ context: story, ...reading, onViewAll: () => { setManaging(null); onShowActivity(); }, onView }}
     onEdit={record => { setManaging(null); onEdit(record); }} onTrack={onTrack && (record => { setManaging(null); onTrack(record); })} onDelete={record => { setManaging(null); onDelete(record); }}
     onClose={record => { setManaging(null); closing.onClose(record); }} onMove={draft => { setManaging(null); setMovement(draft); }}
     onOperation={next => { setManaging(null); setOperation(next); }} onStatement={owner ? account => { setManaging(null); setStatement(account); } : undefined}/>}
   </DialogContent>
  </Dialog>
  <Dialog open={!!managedAccount} onOpenChange={open => { if (!open) setManagingAccount(null); }}>
   <DialogContent size="md" className="account-details-dialog">
    <DialogTitle className="sr-only">{managedAccount?.name}</DialogTitle>
    {managedAccount && <InvestmentAccountCard account={managedAccount} records={data.records} holdingActions={holdingActions} onEditAccount={fromAccount(setDraft)} onCloseAccount={fromAccount(closing.onCloseAccount)} onDeleteAccount={fromAccount(deleteAccount)} onAdd={(kind, accountId) => { setManagingAccount(null); onAdd(kind, accountId); }}/>}
   </DialogContent>
  </Dialog>
  {listedAccount && <AccountHoldingsDialog account={listedAccount} records={data.records} actions={holdingActions} onClose={() => setListing(null)}/>}
  {editingOwners && household && <AccountOwnersDialog records={data.records} accounts={investmentAccounts} market={market} household={household} owners={owners} onChange={onAccountOwner} onClose={() => setEditingOwners(false)}/>}
  {editingBusinesses && <AccountBusinessesDialog records={data.records} market={market} businesses={businesses} onChange={onAccountBusiness} onClose={() => setEditingBusinesses(false)}/>}
  {statement && <StatementReconciliation account={statement} owner={owner} onClose={() => setStatement(null)} onSaved={onSaved}/>}
  {corporate && <CorporateEventDialog record={corporate} records={data.records} accounts={investmentAccounts} owner={owner} onClose={() => setCorporate(null)} onSaved={onSaved}/>}
  {draft && <HoldingAccountDialog currencies={currencies} account={draft} existing={investmentAccounts.some(account => account.id === draft.id)} save={saveAccount} onClose={() => setDraft(null)}/>}
  {movement && <AssetMovementDialog initial={movement} records={data.records} accounts={investmentAccounts} save={payload => save('movement', payload)} onClose={() => setMovement(null)}/>}
  <TradeHost start={tradeStart} records={data.records} accounts={investmentAccounts} market={market} {...trading} onClose={endTrade}/>
  {operation && <AccountOperation operation={operation} records={data.records} save={save} onClose={() => setOperation(null)}/>}
 </AccountToolsContext.Provider>;
}

/** Transfer money and Add account, with owners and businesses behind ⋯: the Accounts section's heading actions. */
export function AccountSectionActions() {
 const { t } = useLanguage();
 const tools = useAccountTools();
 if (!tools || tools.readOnly) return null;
 return <div className="asset-account-actions">{tools.menu}<Button variant="outline" onClick={() => tools.transfer()}><ArrowRightLeft size={17} aria-hidden="true"/>{t('Transfer money')}</Button><Button variant="outline" onClick={tools.addAccount}><Plus size={17} aria-hidden="true"/>{t('Add account')}</Button></div>;
}

/** Holdings that belong to no investment account yet, each with its account picker. */
export function UnassignedHoldings({ records }: { records: Entry[] }) {
 const { t } = useLanguage();
 const tools = useAccountTools();
 const unassigned = unassignedHoldings(records);
 if (!tools || !unassigned.length) return null;
 return <section className="panel account-unassigned"><PanelTitle title={t('Holdings without an account')} hint={t('Assign existing holdings to an account without changing their value or cash balances.')}/><HoldingRows records={unassigned} {...tools.holdingActions}/></section>;
}

/** The Activity view: every operation across the accounts, newest first. */
export function AccountActivityView() {
 return useAccountTools()?.activity ?? null;
}
