import type { Dispatch, SetStateAction } from 'react';
import { newEarningSource, selectEarningSource, type EarningSource } from '@/lib/earning-sources';
import { assetRecordKinds, expenses, income, kinds, lendingRecordKinds, type Entry } from '@/lib/finance';
import type { HoldingAccount } from '@/lib/holding-accounts';
import { depositToday } from '@/lib/deposit-interest';
import { freshEntry as fresh } from '@/lib/record-save';
import { offeredChoice } from '@/lib/removed-categories';
import { isRecurringCashFlow, type Category } from '@/lib/planning';
import { scheduleDraft } from '@/lib/schedule-amounts';
import type { AssetStart } from './use-add-asset';

export type RecordFormsInput = {
    /** False, after saying so, where the person may not change the workspace. */
    editable: () => boolean;
    setError: Dispatch<SetStateAction<string>>;
    setRecordKinds: Dispatch<SetStateAction<readonly string[]>>;
    setEditing: Dispatch<SetStateAction<Entry | null>>; setDeleting: Dispatch<SetStateAction<Entry | null>>;
    setEditingIncomeSource: Dispatch<SetStateAction<EarningSource | null>>;
    /** Opens a recorded mortgage payment in its own form. */
    setEditingPayment: Dispatch<SetStateAction<Entry | null>>;
    currency: string; section: string; cashFlowSection: boolean;
    holdingAccounts?: HoldingAccount[]; preferredCurrencies: string[]; sources: EarningSource[];
    /** Opens the Add asset flow, on a kind when one is given. */
    startAsset: (preset?: AssetStart) => void;
    /** The saved record behind a table row, in its own currency. */
    storedRecord: (record: Entry) => Entry;
    /** Added categories and the deleted built-in ones: a new record never starts in a deleted category. */
    categories: readonly Category[]; removedKinds: readonly string[];
};

/** Opening and closing the record form and the delete confirmation. Each form offers only the kinds that fit where it
 * was opened from, and starts in the workspace currency. */
export function recordForms({ editable, setError, setRecordKinds, setEditing, setDeleting, setEditingIncomeSource, setEditingPayment, currency, section, cashFlowSection, holdingAccounts, preferredCurrencies, sources, storedRecord, startAsset, categories, removedKinds }: RecordFormsInput) {
    const start = (kind: Entry['kind']) => offeredChoice(kind, categories, removedKinds);
    /** Opens the income or expense form; Recurring's Add recurring › Bill opens it already repeating, as a schedule.
     * `preset` fills in fields the caller already knows, such as Budget's Make recurring (name, category and amount). */
    const addCashFlow = (kind: Entry['kind'], frequency: Entry['frequency'] = 'Once', preset: Partial<Entry> = {}) => { if (!editable()) return; setError(''); setRecordKinds(income.includes(kind) ? income : expenses); setEditing({ ...fresh(), currency, frequency, ...start(kind), ...preset }); };
    const addRecord = () => {
        if (!editable()) return;
        if (cashFlowSection) { addCashFlow('Other expense'); return; }
        // A new asset is added through the Add asset flow, which asks for its kind first.
        if (section === 'Assets & investments') { startAsset(); return; }
        setError('');
        setRecordKinds(section === 'Loans & debts' ? lendingRecordKinds : kinds);
        // A new loan starts today with no final payment day: its term, or the day itself, sets that (lib/loan-terms.ts).
        setEditing(section === 'Loans & debts' ? { ...fresh(), currency, kind: 'Loan', opened_on: depositToday(), date: '' } : { ...fresh(), currency, kind: 'Cash' });
    };
    const addAccountRecord = (kind: 'Cash'|'Deposit'|'Stock'|'Crypto', holdingAccountId?: string) => {
        if (!editable()) return;
        const account=holdingAccounts?.find(item=>item.id===holdingAccountId);
        // A stock or a coin is an asset: Add holding is the Add asset flow, started on that kind inside the account.
        if (kind==='Stock'||kind==='Crypto') { startAsset({kind,holdingAccountId,currency:account&&preferredCurrencies.includes(account.currency)?account.currency:undefined}); return; }
        setError(''); setRecordKinds(holdingAccountId ? [kind] : ['Cash','Deposit']);
        setEditing({...fresh(),kind,is_investment:kind==='Cash'&&account?.kind==='Cash',currency:account&&preferredCurrencies.includes(account.currency)?account.currency:currency,holding_account_id:holdingAccountId??null});
    };
    /** Opens a record's form; a scheduled income source and a mortgage payment open their own forms instead. A schedule
     * opens as it stood in `month`, the one on screen (this month without one), and a new amount starts there. */
    const editRecord = (record: Entry, month = depositToday().slice(0, 7)) => {
        const source=sources.find(source=>source.schedule_id===record.id);
        if(!editable())return;
        if(source){setEditingIncomeSource({ ...source, shown_month: month });return;}
        setError('');
        if(record.mortgage_payment_id){setEditingPayment(storedRecord(record));return;}
        setRecordKinds(income.includes(record.kind) ? income : expenses.includes(record.kind) ? expenses : assetRecordKinds.includes(record.kind) ? assetRecordKinds : lendingRecordKinds);
        const stored = storedRecord(record);
        setEditing(isRecurringCashFlow(stored) ? scheduleDraft(stored, month) : stored);
    };
    /** Recurring's Add recurring › Income: the income source form, already a fixed schedule. */
    const addRecurringIncome = () => { if (!editable()) return; setError(''); setEditingIncomeSource(newEarningSource(currency, 'fixed', depositToday())); };
    const quickExpense = () => { if (!editable()) return; setError(''); setRecordKinds(expenses); setEditing({ ...fresh(), currency, ...start('Other expense'), frequency: 'Once' }); };
    const recordFromSource = (source: EarningSource, bonus?: boolean) => { setError(''); const entry = { ...fresh(), kind: source.kind, currency: source.currency, frequency: 'Once' as const }; setRecordKinds(income); setEditing({ ...entry, ...selectEarningSource(entry, source, bonus) }); };
    const reviewRecurring = (record: Entry) => { setError(''); setRecordKinds([...income, ...expenses]); setEditing(record); };
    const requestDelete = (record: Entry) => { if (!editable()) return; setError(''); setDeleting(record); };
    const closeEditing = () => { setError(''); setEditing(null); };
    const closeDeleting = () => { setError(''); setDeleting(null); };
    const field = (key: keyof Entry, v: string | number) => setEditing(p => p ? { ...p, [key]: v, ...(key === 'currency' ? {account_id: null} : {}) } : p);
    const newBusiness = (name = ''): Entry => ({ ...fresh(), name, kind: 'Business', currency, amount: 0 });
    return { addCashFlow, addRecurringIncome, addRecord, addAccountRecord, editRecord, quickExpense, recordFromSource, reviewRecurring, requestDelete, closeEditing, closeDeleting, field, newBusiness };
}
