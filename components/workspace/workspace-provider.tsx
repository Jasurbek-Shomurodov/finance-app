"use client";
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { showError } from '@/lib/feedback';
import { requestJson } from '@/lib/api-client';
import { forgetSharedReads } from '@/hooks/use-owner-resource';
import { demoMarket, type DemoWorkspace } from '@/lib/demo-finance';
import { useWorkspacePreferences } from '@/hooks/use-workspace-preferences';
import { useTransactionTools } from '@/hooks/use-transaction-tools';
import { usePlanning } from '@/hooks/use-planning';
import { onScheduleDays, upcomingPayments } from '@/lib/planning';
import { useLanguage } from '@/components/language-provider';
import { formatMoney } from '@/lib/format';
import { useRemovedCategories } from '@/hooks/use-removed-categories';
import { useCategoryIcons } from '@/hooks/use-category-icons';
import { CategoryHueContext, CategoryIconsContext } from '@/components/category-icons-context';
import { depositMonth, depositToday } from '@/lib/deposit-interest';
import { useEarningSources } from '@/hooks/use-earning-sources';
import { withAssetIncomePlans, legacyEarningSources, sourceSchedule, keepsRecordedPayments } from '@/lib/earning-sources';
import { approximateIncome } from '@/lib/monthly-income-cards';
import { saveTrackingStartRequest } from '@/hooks/use-comparison-profile';
import { marketRates } from '@/lib/market';
import { useClosing } from '@/components/workspace/state/use-closing';
import { usePortfolioSnapshots } from '@/hooks/use-portfolio-snapshots';
import { useMarket } from '@/hooks/use-market';
import { withEarlierAmounts } from '@/lib/schedule-amounts';
import { type Entry, normalizeEntry, kinds, income, expenses, estimatedCashFlow } from '@/lib/finance';
import { storedEntry } from '@/lib/record-table';
import { planPayment, type PaymentRequest } from '@/lib/payment-plan';
import { inAccountOrder } from '@/lib/account-directory';
import { sectionFor } from '@/components/workspace/navigation';
import { businessesIn } from '@/lib/business';
import { orderedGoals as orderById } from '@/lib/goal-order';
import { savedOrder } from '@/lib/workspace-preferences';
import { useTags } from '@/hooks/use-tags';
import { useRecordAttachments } from '@/hooks/use-record-attachments';
import { useHousehold } from '@/hooks/use-household';
import { canEdit } from '@/lib/household';
import { quoteLabel as describeQuote } from '@/lib/quote-label';
import { freshEntry as fresh } from '@/lib/record-save';
import { useAuth } from './state/use-auth';
import { useInviteLink } from './state/use-invite-link';
import { useSessionRouting } from './state/use-session-routing';
import { useAccountSettings } from './state/use-account-settings';
import { usePriceFetch } from './state/use-price-fetch';
import { useRecordActions } from './state/use-record-actions';
import { useArchive, useDeleteSchedule } from './state/use-archive';
import { useDemoBin } from './state/use-demo-bin';
import { useRecordFormTool } from './state/use-record-form-tool';
import { useRecordSave } from './state/use-record-save';
import { useSectionWarmup } from './state/use-section-warmup';
import { useOpenDialogs } from './state/use-open-dialogs';
import { useAddAsset } from './state/use-add-asset';
import { useSampleWorkspace } from './state/use-sample-workspace';
import { useForecastBudget } from './state/use-forecast-budget';
import { useBudget } from '@/hooks/use-budget';
import { quotedRecords, workspaceLoading, workspaceTotals } from '@/lib/workspace-totals';
import { useRecordTable } from './state/use-record-table';
import { recordForms } from './state/record-forms';
import { DisplayCurrencyProvider } from '@/components/display-money';


/** Session, records and actions shared by the drawer, the top bar, the dialogs and every screen. */
/** The monthly estimate is known only when every budget line, planning record and variable income source converts to the display currency: each count of unconvertible ones is zero. */
const estimateConverted = (missingBudget: number, missingPlanning: number, missingSources: number) => missingBudget === 0 && missingPlanning === 0 && missingSources === 0;

function useWorkspaceState() {
    const pathname = usePathname();
    const router = useRouter();
    const section = sectionFor(pathname);
    const { t, locale, language } = useLanguage();
    const [demo, setDemo] = useState(false), [rows, setRows] = useState<Entry[]>([]), [editing, setEditing] = useState<Entry | null>(null), [deleting, setDeleting] = useState<Entry | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState('');
    const { user, setUser, ready, configured, login } = useAuth({ setError, setBusy });
    const { pendingInvite, dismissInvite } = useInviteLink();
    const preview = useSessionRouting({ ready, user, demo, pathname, router, pendingInvite, startDemo });
    const household = useHousehold(user, demo);
    // A viewer of someone's household reads everything and changes nothing; the database refuses writes either way.
    const readOnly = !canEdit(household.state);
    const settings = useAccountSettings(user, demo);
    const { currency, preferencesData, settingsLoading } = settings;
    const { closeRecordDialogs, ...dialogs } = useOpenDialogs();
    const { stopping, setEditingIncomeSource } = dialogs;
    const sample = useSampleWorkspace({ demo, language, setRows });
    const { demoHoldingAccounts, setDemoHoldingAccounts } = sample;
    const [reload, setReload] = useState(0);
    // A household that is no longer available closed while the first reads were under way: read again from the person's own workspace.
    const workspaceReset = !!household.state?.reset;
    useEffect(() => { if (workspaceReset) queueMicrotask(() => setReload(n => n + 1)); }, [workspaceReset]);
    const [recordKinds, setRecordKinds] = useState<readonly string[]>(kinds);
    const refreshRecords = () => { setError(''); setReload(n => n + 1); };
    const [summary, setSummary] = useState<Entry[]>([]);
    const price = usePriceFetch(editing, setEditing);
    const money = (n: number, c = currency) => formatMoney(n, c, locale);
    const [forecastMonth,setForecastMonth] = useState(() => depositMonth());
    const basePlanning = usePlanning(user, demo, rows, reload, refreshRecords, demoHoldingAccounts, section==='Assets & investments'?'accounts':section==='Income & expenses'?'review':'workspace',section==='Income & expenses'?forecastMonth:undefined,sample.demoPlanning);
    const { market: liveMarket, loading: marketLoading, error: marketError, refresh } = useMarket(quotedRecords(section, summary, basePlanning.data.records), !!user && !demo);
    const market = demo ? demoMarket : liveMarket;
    const quoteLabel = (entry: Entry) => describeQuote(entry, market, currency, t, locale);
    const earningSources=useEarningSources(user,demo,reload,refreshRecords,(source,original)=>{
        if(original&&rows.some(row=>row.earning_source_id===source.id||row.income_source_id===source.schedule_id)&&!keepsRecordedPayments(original,source))throw Error('Keep the type, currency and schedule compatible with recorded payments.');
        const schedule=sourceSchedule(source);
        setRows(previous=>schedule?[...previous.filter(row=>row.id!==schedule.id),withEarlierAmounts(schedule,previous.find(row=>row.id===schedule.id),source.amount_from,depositToday())]:previous.map(row=>row.id===source.schedule_id?{...row,source_paused:true}:row));
    },legacyEarningSources(rows));
    const workspacePreferences=useWorkspacePreferences(user,demo,reload);
    useSectionWarmup(user,demo,section,reload);
    const removedCategories=useRemovedCategories(workspacePreferences,user,demo);
    // Accounts in the person's own order (Accounts page), wherever an account is picked.
    // The planning data every screen reads, built once per change of its parts rather than on every render.
    const removedKey=removedCategories.kinds.join('\u0000'),savedPreferences=workspacePreferences.data.preferences;
    const planningData=useMemo(()=>({...basePlanning.data,removedKinds:removedCategories.kinds,records:inAccountOrder(basePlanning.data.records,savedOrder(savedPreferences,'account_order')),occurrences:demo?onScheduleDays([...basePlanning.data.occurrences,...rows.filter(row=>row.occurrence_record_id&&row.occurrence_due_on&&!basePlanning.data.occurrences.some(item=>item.record_id===row.occurrence_record_id&&item.due_on===row.occurrence_due_on)).map(row=>({id:row.id,record_id:row.occurrence_record_id!,due_on:row.occurrence_due_on!,status:'paid' as const,transaction_id:row.id}))],basePlanning.data.records):basePlanning.data.occurrences}),[basePlanning.data,removedKey,savedPreferences,demo,rows]); // eslint-disable-line react-hooks/exhaustive-deps
    const planning={...basePlanning,data:planningData};
    const transactionTools=useTransactionTools(user,demo,reload,refreshRecords);
    const categoryIcons=useCategoryIcons(workspacePreferences,user,demo,planning.data.categories);
    const tagResource=useTags(user,demo,reload,planning.data.records,sample.demoTags);
    const attachments=useRecordAttachments(user,demo,reload);
    // Tags in the person's own order (Settings), wherever they are listed.
    const orderedTags=useMemo(()=>({...tagResource.data,tags:orderById(tagResource.data.tags,savedOrder(savedPreferences,'tag_order'))}),[tagResource.data,savedPreferences]);
    const tags={...tagResource,data:orderedTags};
    // Businesses in the person's own order (Settings), shared by filters, reports and the dashboard.
    const businessList=useMemo(()=>orderById(businessesIn(planningData.records),savedOrder(savedPreferences,'business_order')),[planningData.records,savedPreferences]);
    const today=depositToday();
    const overdueCount = useMemo(() => upcomingPayments(planningData.records, planningData.occurrences, today, undefined, planningData.debtPayments).filter(item => item.overdue).length, [planningData.records, planningData.occurrences, planningData.debtPayments, today]);
    // The month picker belongs to Cash flow. Every other screen plans for the current month.
    const planningMonth = section === 'Income & expenses' ? forecastMonth : depositMonth();
    const bin = useDemoBin({ rows, setRows });
    const actions = useRecordActions({ demo, rows, setRows, refreshRecords, splits: transactionTools.data.splits, categories: planning.data.categories, household, demoHoldingAccounts, setDemoHoldingAccounts, stopping });
    const archiveSchedule = useArchive({ demo, setRows, refreshRecords });
    const deleteSchedule = useDeleteSchedule({ demo, rows, setRows, occurrences: planning.data.occurrences, bin, refreshRecords });
    useRecordFormTool({ user, demo, openForm: () => { setRecordKinds(kinds); setEditing(fresh()); } });
    // A repeated message leaves the error state unchanged, so show the popup directly as well.
    const fail = (message: string) => { const shown = readOnly ? 'This shared workspace is view-only.' : message; setError(shown); showError(shown); };
    /** Opens a form only where the person may change the workspace. */
    const editable = () => { if (readOnly) showError('This shared workspace is view-only.'); return !readOnly; };
    const closingActions = useClosing({ demo, setRows, refreshRecords, setDemoHoldingAccounts, editable });
    const { save, remove } = useRecordSave({ demo, rows, setRows, editing, setEditing, deleting, setDeleting, setBusy, setError, fail, planning, sources: earningSources.sources, refreshRecords, setAccountBusiness: actions.setAccountBusiness, binRecord: bin.binRecord });
    function clearLocalSession() { forgetSharedReads(); assetFlow.closeAsset(); setEditing(null); setDeleting(null); closeRecordDialogs(); setRecordKinds(kinds); price.resetPrice(); settings.resetSettings(); table.resetTable(); setSummary([]); setUser(null); setDemo(false); sample.clearSample(); bin.emptyBin(); setRows([]); setError(''); }
    async function logout() {
        if (!demo) {
            try { await requestJson('/api/auth', { method: 'DELETE' }); }
            catch { setError('Could not sign out. Please try again.'); showError('Could not sign out. Please try again.'); return; }
        }
        clearLocalSession();
    }
    const totalRecords = demo ? rows : summary;
    const { current, monthlyIncomeEntries, unconvertedPlanning, excludedCurrencies, worth, totalDebt, netWorth } = useMemo(() => workspaceTotals({ records: totalRecords, planningRecords: planningData.records, currency, market }), [totalRecords, planningData.records, currency, market]);
    // Budget amounts count in the monthly estimate and the projected cash; a budget no rate converts leaves the estimate unknown.
    // One Budget for the whole workspace: the Budget screen, Reports, the Overview card and every forecast read this copy.
    const budget = useBudget(user, demo, reload);
    const budgetForecast = useForecastBudget({ budget, data: planning.data, splits: transactionTools.data.splits, currency, market, owner: demo ? null : user, revision: reload, projecting: section === 'Overview' || section === 'Income & expenses' });
    const monthBudget = budgetForecast.linesIn(planningMonth);
    // Variable income sources count their approximate amount, as the Cash flow income cards do (CF-048).
    const variableIncome = approximateIncome(earningSources.sources, currency, marketRates(market));
    // A schedule, budget or income source no rate converts leaves the estimate unknown (—), as on Goals, never counted as zero.
    const forecastReady = !planning.loading && !planning.error && budgetForecast.ready && estimateConverted(monthBudget.missing, unconvertedPlanning, variableIncome.missing);
    // Full planning rows, as on Goals: summary rows leave out loan and debt payments.
    const forecast = estimatedCashFlow(monthlyIncomeEntries, planningMonth, monthBudget.lines, variableIncome.amount);
    const table = useRecordTable({ user, demo, section, locale, currency, market, marketFailed: !!marketError, reload, rows, setRows, setSummary, setError, current, planning });
    const { sectionKey, historyPage, tableLoading, summaryLoaded } = table;
    // Viewing someone's household as a viewer records no daily snapshot; wait to know the role first.
    const snapshots = usePortfolioSnapshots(demo ? null : user, market, summaryLoaded && !marketLoading && (household.state ? !readOnly : !household.loading), reload);
    const loading = workspaceLoading({ demo, settingsLoading, summaryLoaded, tableLoading, marketReady: !!market, marketLoading });

    const cashFlowSection = section === 'Income & expenses';
    const availableBusinesses = demo ? rows.filter(r => r.kind === 'Business') : table.businesses;
    const editingCashFlow = !!editing && [...income, ...expenses].includes(editing.kind);
    // Tables show display-currency copies. Dialogs must work on the saved record, in its own
    // currency. Transaction history returns raw rows, so normalize to the record shape forms expect.
    const storedRecord = (record: Entry) => storedEntry(record, { history: historyPage.data.records, planning: planning.data.records, rows, summary }, demo);
    const navigate = (path: string) => router.push(path);
    /** Opens the one Record payment dialog, from any screen: for a loan, debt or mortgage, a Recurring row, or a due date a link names. False when there is nothing to pay. */
    const openPayment = (request: PaymentRequest) => { const plan = planPayment(request, planningData, today); if (plan) dialogs.setPaying(plan); return !!plan; };
    const assetFlow = useAddAsset({ demo, editable, setRows, planning, refreshRecords });
    const forms = recordForms({ startAsset: assetFlow.startAsset, editable, setError, setRecordKinds, setEditing, setDeleting, setEditingIncomeSource, setEditingPayment: dialogs.setEditingPayment, currency, section, cashFlowSection, holdingAccounts: planning.data.holdingAccounts, preferredCurrencies: preferencesData.currencies, sources: earningSources.sources, storedRecord, categories: planning.data.categories, removedKinds: removedCategories.kinds });

    const seedSample = sample.seedSample;
    async function startDemo() {
        setBusy(true); setError('');
        try {
            // The sample workspace comes from the backend, like a signed-in account's records.
            const sample = seedSample(await requestJson<DemoWorkspace>('/api/demo', { method: 'GET' }));
            setRows(withAssetIncomePlans(sample.records.map(normalizeEntry))); setDemo(true);
        } catch { setError('Connection unavailable. Please try again.'); }
        finally { setBusy(false); }
    }
    return {
        // Session
        ready, user, demo, preview, pathname, section, sectionKey, busy, configured, error, login, logout, startDemo, clearLocalSession,
        // Household sharing
        household, readOnly, pendingInvite, dismissInvite, assignRecordOwner: actions.assignRecordOwner, setAccountOwner: actions.setAccountOwner,
        // Preferences
        currency, setCurrency: settings.setCurrency, preferencesData, applyPreferences: settings.applyPreferences, savePreferences: settings.savePreferences, settingsLoading, settingsError: settings.settingsError, retrySettings: settings.retrySettings, workspacePreferences, onboardingNeeded: settings.onboardingNeeded, restartOnboarding: settings.restartOnboarding, saveTrackingStart: saveTrackingStartRequest,
        // Records and market data
        rows, summary, current, categoryIcons, removedCategories, market, marketError, refresh, quoteLabel, money, planning, earningSources, transactionTools, snapshots,
        reload, refreshRecords, forecast, forecastReady, budget, forecastBudget: budgetForecast.cash, forecastBudgetState: { loading: budgetForecast.loading, error: budgetForecast.error, retry: budgetForecast.retry }, goalBudget: budgetForecast.view, forecastMonth, setForecastMonth, excludedCurrencies, worth, netWorth, totalDebt, monthlyIncomeEntries,
        availableBusinesses, businessList, tags, attachments, overdueCount, workspaceLoading: loading, deletedItems: bin.deletedItems, restoreDemoItem: bin.restoreDemoItem, discardDeletedItem: bin.discardDeletedItem,
        // Record table
        filters: table.filters, setFilters: table.setFilters, filtersActive: table.filtersActive, historyOnly: table.historyOnly, useFilteredRecords: table.useFilteredRecords, remoteHistory: table.remoteHistory, historyPage, visible: table.visible, totalRecords: table.totalRecords, pageCount: table.pageCount, tablePage: table.tablePage, tableLoading,
        recordsLoading: table.recordsLoading, showFirstPage: table.showFirstPage, showPage: table.showPage,
        // Actions
        ...forms, ...assetFlow, storedRecord, navigate, openPayment,
        saveHoldingAccount: actions.saveHoldingAccount, assignHolding: actions.assignHolding, recordMortgagePayment: actions.recordMortgagePayment, recordRepayment: actions.recordRepayment, editMortgagePayment: actions.editMortgagePayment, mortgagePaymentSource: actions.mortgagePaymentSource, save, remove, stopRecord: actions.stopRecord, archiveSchedule, deleteSchedule, categorize: actions.categorize, assignTransactionsBusiness: actions.assignTransactionsBusiness, setTransactionNote: actions.setTransactionNote, renamePerson: actions.renamePerson, setAccountBusiness: actions.setAccountBusiness, saveBusiness: actions.saveBusiness, fetchPrice: price.fetchPrice, fetchingPrice: price.fetchingPrice, priceMessage: price.priceMessage,
        // Open dialogs
        editing, setEditing, editingCashFlow, recordKinds, deleting, setDeleting, ...dialogs,
        // Closing, reopening and deleting accounts
        ...closingActions,
    };
}

export type Workspace = ReturnType<typeof useWorkspaceState>;
const WorkspaceContext = createContext<Workspace | null>(null);

export function WorkspaceProvider({ children }: { children: ReactNode }) {
    const workspace = useWorkspaceState();
    // Every category icon in the workspace shows the icon chosen for it in Settings.
    return <WorkspaceContext.Provider value={workspace}><CategoryIconsContext.Provider value={workspace.categoryIcons.emojiOf}><CategoryHueContext.Provider value={workspace.categoryIcons.hueOf}><DisplayCurrencyProvider currency={workspace.currency} rates={marketRates(workspace.market)}>{children}</DisplayCurrencyProvider></CategoryHueContext.Provider></CategoryIconsContext.Provider></WorkspaceContext.Provider>;
}

export function useWorkspace() {
    const workspace = useContext(WorkspaceContext);
    if (!workspace) throw new Error('useWorkspace must be used within WorkspaceProvider');
    return workspace;
}
