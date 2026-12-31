"use client";
import { ClosedFold } from '@/components/closing/closed-fold';
import { openOnly } from '@/lib/closed-records';
import { useState } from 'react';
import { Plus } from 'lucide-react';
import { AssetDashboard } from '@/components/asset-dashboard';
import { useLanguage } from '@/components/language-provider';
import { AllocationSkeleton, InvestmentsSkeleton, PayoutsAlertsSkeleton, PerformanceSkeleton } from '@/components/presentation-foundation/screen-skeletons';
import { PageHeader } from '@/components/presentation-foundation/page-header';
import { Segmented } from '@/components/presentation-foundation/segmented';
import { PortfolioAllocationPlan } from '@/components/portfolio-allocation-plan';
import { Button } from '@/components/ui/button';
import { PlanningError, ScreenNotices } from '@/components/workspace/screen-notices';
import { useWorkspace } from '@/components/workspace/workspace-provider';
import { useInvestmentPnl } from '@/hooks/use-investment-pnl';
import { usePropertyTotals } from '@/hooks/use-property-totals';
import { PerformanceView } from '@/components/performance/performance-view';
import { PayoutsAlertsView } from '@/components/performance/payouts-alerts-view';
import { useLocationSearch } from '@/hooks/use-location-search';
import { assetRecordKinds, type Entry } from '@/lib/finance';
import { assetKindOf } from '@/lib/overview';
import { investmentsHint } from '@/lib/shimmer-hints';
import { sharedWorkspace } from '@/lib/household';
import { AccountActivityView, AccountToolsProvider } from '@/components/planning/accounts/account-tools';
import { ActivityTableSkeleton } from '@/components/planning/accounts/account-activity';
import type { TradeSavers } from '@/components/planning/accounts/use-trade';

/** What was closed among the holdings and investment accounts, folded under the cards with the way back. */
function ClosedHoldings() {
 const { planning, reopenRecord, reopenAccount, requestDelete } = useWorkspace();
 const closed = (planning.data.closed ?? []).filter(record => assetRecordKinds.includes(record.kind));
 return <ClosedFold records={closed} accounts={planning.data.closedAccounts} onReopen={reopenRecord} onReopenAccount={reopenAccount} onDelete={requestDelete}/>;
}

/** The accounts' tools (Transfer money, Add account, each account's details, reconcile and adjust balance) and their
 * dialogs, wired to the workspace. */
function useAccountToolsProps(onShowActivity: () => void) {
 const { user, demo, readOnly, refreshRecords, reload, planning, addAccountRecord, editRecord, setTracking, requestDelete, market, preferencesData, currency, saveHoldingAccount, assignHolding, businessList, setAccountBusiness, household, setAccountOwner, setViewing, storedRecord, requestClose, requestCloseAccount, requestDeleteAccount, assetSavers, assetQuote, saveTrade } = useWorkspace();
 return { owner: demo ? null : user, demo, readOnly, onSaved: refreshRecords, revision: reload, data: planning.data, save: planning.save, onAdd: addAccountRecord, onEdit: editRecord, onTrack: demo ? undefined : setTracking, onDelete: requestDelete, market, currencies: preferencesData.currencies, currency, saveAccount: saveHoldingAccount, assignHolding, businesses: businessList, onAccountBusiness: setAccountBusiness, household: household.state, onAccountOwner: setAccountOwner, onView: (record: Entry) => setViewing(storedRecord(record)), onShowActivity, closing: { onClose: requestClose, onCloseAccount: requestCloseAccount, onDeleteAccount: requestDeleteAccount }, trading: tradeSavers(assetSavers, saveTrade, assetQuote) };
}

/** The Trade dialog's savers, read when they are used (a new coin, the trade, a price). */
function tradeSavers(assetSavers: Pick<TradeSavers, 'saveRecord' | 'discardRecord'>, saveTrade: TradeSavers['saveTrade'], quote: TradeSavers['quote']): TradeSavers {
 return { saveRecord: record => assetSavers.saveRecord(record), discardRecord: async record => { await assetSavers.discardRecord?.(record); }, saveTrade: (movement, created) => saveTrade(movement, created), quote: record => quote(record) };
}

/** Target allocation: the mix the holdings aim for, once the planning read has them. */
function TargetAllocation() {
 const { t } = useLanguage();
 const { user, planning, preferencesData, currency, market, workspacePreferences } = useWorkspace();
 if (planning.loading) return <div className="content review-content"><AllocationSkeleton label={t('Loading records…')}/></div>;
 if (planning.error) return <div className="content review-content"><PlanningError/></div>;
 return <div className="content review-content" key={user ?? 'demo'}><PortfolioAllocationPlan currencies={preferencesData.currencies} records={planning.data.records} currency={currency} market={market} preferences={workspacePreferences}/></div>;
}

/** Recent activity: what was booked to the accounts and moved between them, once the planning read has it. */
function AccountsActivity() {
 const { t } = useLanguage();
 const { planning } = useWorkspace();
 return <div className="content review-content">{planning.loading ? <ActivityTableSkeleton label={t('Loading records…')}/> : planning.error ? <PlanningError/> : <AccountActivityView/>}</div>;
}

const holdingsHint = ({ loading, error, data }: { loading: boolean; error: unknown; data: { records: Entry[]; holdingAccounts?: { id: string; kind: string }[] } }) => loading || error ? undefined : investmentsHint(data.records, data.holdingAccounts ?? []);

export function AssetsScreen() {
 const { t } = useLanguage();
 // Five views switched from the top bar: what you hold (the accounts first), what it earned, what it is expected to
 // pay with the price alerts, the target mix with its suggested contributions, and the money moved in the accounts.
 const [view, setView] = useState<'holdings' | 'pnl' | 'payouts' | 'allocation' | 'activity'>('holdings');
 const { user, demo, rows, currency, market, excludedCurrencies, planning, workspacePreferences, worth, forecast, forecastReady, tableLoading, workspaceLoading, startAsset, addAccountRecord, editRecord, setTracking, investIn, requestDelete, quoteLabel, refreshRecords, reload, requestClose, businessList, household } = useWorkspace();
 // Closed holdings leave the cards and wait in the fold under them.
 const open = openOnly(rows);
 const properties = usePropertyTotals({ owner: user, demo, revision: reload, records: rows, sample: planning.data.records, currency, market });
 // Profit & loss reads the Tracker history the Overview charts use (one shared request): the Holdings tab shows each
 // holding's result from it, and the Profit & loss tab breaks it down.
 // The Dashboard's allocation rows link to one kind (`allocationHref`): Holdings opens filtered to it.
 const openKind = assetKindOf(useLocationSearch(), assetRecordKinds);
 // What the in-screen shimmer draws, once the planning read knows the holdings (lib/shimmer-hints.ts).
 const hint = holdingsHint(planning);
 const earned = useInvestmentPnl({ owner: user, demo, revision: reload, records: rows, currency, market });
 const tools = useAccountToolsProps(() => setView('activity'));
 return <AccountToolsProvider {...tools}>
  <div data-page="Assets & investments" className="content assets-content">
   <PageHeader title={t('Investments')} tabs={<Segmented className="page-tabs" as="nav" label={t('Investments')} options={[{ value: 'holdings', label: t('Holdings') }, { value: 'pnl', label: t('Profit & loss') }, { value: 'payouts', label: t('Payouts & alerts') }, { value: 'allocation', label: t('Target allocation') }, { value: 'activity', label: t('Recent activity') }] as const} value={view} onChange={setView}/>}><Button onClick={() => startAsset()}><Plus size={17} aria-hidden="true"/>{t("Add asset")}</Button></PageHeader>
   <ScreenNotices/>
   {view === 'holdings' && (workspaceLoading ? <InvestmentsSkeleton label={t("Loading your workspace…")} hint={hint} menu={sharedWorkspace(household.state) || businessList.length > 0}/> : <><AssetDashboard excludedCurrencies={excludedCurrencies} plannedRecords={planning.data.records} accounts={planning.data.holdingAccounts??[]} accountsLoading={planning.loading} accountsError={planning.error} onRetryAccounts={refreshRecords} onAddHolding={addAccountRecord} records={open} currency={currency} market={market} worth={worth} forecast={forecast} forecastReady={forecastReady} loading={tableLoading} demo={demo} onAdd={() => startAsset()} onEdit={editRecord} onTrack={setTracking} onInvest={investIn} onDelete={requestDelete} onClose={requestClose} quoteLabel={quoteLabel} propertyTotals={properties} pnl={earned.pnl} pnlError={earned.error} onShowPnl={() => setView('pnl')} openKind={openKind}/><ClosedHoldings/></>)}
  </div>
  {view === 'pnl' && <div className="content review-content" key={'pnl:' + (user ?? 'demo')}>{workspaceLoading ? <PerformanceSkeleton label={t('Loading your workspace…')}/> : <PerformanceView history={earned.history} rate={earned.rate} error={earned.error} onRetry={earned.retry} currency={currency} market={market} accounts={planning.data.holdingAccounts ?? []}/>}</div>}
  {view === 'payouts' && <div className="content review-content" key={'payouts:' + (user ?? 'demo')}>{workspaceLoading ? <PayoutsAlertsSkeleton label={t('Loading your workspace…')}/> : <PayoutsAlertsView history={earned.history} error={earned.error} onRetry={earned.retry} currency={currency} market={market} preferences={workspacePreferences} demo={demo}/>}</div>}
  {view === 'allocation' && <TargetAllocation/>}
  {view === 'activity' && <AccountsActivity/>}
 </AccountToolsProvider>;
}
