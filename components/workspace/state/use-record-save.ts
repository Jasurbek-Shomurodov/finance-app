"use client";
import type { Dispatch, SetStateAction } from 'react';
import { requestJson } from '@/lib/api-client';
import { withAssetIncomePlans, resolveEarningSource, type EarningSource } from '@/lib/earning-sources';
import { showDeleted, showSaved } from '@/lib/feedback';
import { liabilities, type Entry } from '@/lib/finance';
import { resolveIncomeSource } from '@/lib/income-sources';
import type { Category, Occurrence } from '@/lib/planning';
import { applyRecordChange, lendFromAccount, withSavedRecord } from '@/lib/record-balance';
import { anotherEntry, businessMoveFrom, cashAccountProblem, debtDatesProblem, demoBusinessShare, demoScheduleLink, expenseName, recordSaveProblem } from '@/lib/record-save';
import { scheduleToSave } from '@/lib/schedule-amounts';
import { depositToday } from '@/lib/deposit-interest';
import { savedRecord } from '@/lib/record-table';
import { isLinkedTransaction } from '@/lib/linked-transactions';
import { loanAccountKinds } from '@/lib/loan-account';

const today = depositToday;

export type RecordSaveInput = {
    demo: boolean; rows: Entry[]; setRows: Dispatch<SetStateAction<Entry[]>>;
    editing: Entry | null; setEditing: Dispatch<SetStateAction<Entry | null>>;
    deleting: Entry | null; setDeleting: Dispatch<SetStateAction<Entry | null>>;
    setBusy: Dispatch<SetStateAction<boolean>>; setError: Dispatch<SetStateAction<string>>;
    /** Shows why a change was refused. */
    fail: (message: string) => void;
    planning: { loading: boolean; error: string; data: { records: Entry[]; categories: Category[]; /** Settled and skipped due dates: the sample workspace picks a payment's due date from them. */occurrences?: Occurrence[] }; updateRecords?: (change: (records: Entry[]) => Entry[]) => void };
    sources: EarningSource[];
    refreshRecords: () => void;
    setAccountBusiness: (accountId: string, business: string | null) => Promise<number>;
    /** Keeps a deleted sample record in Recently deleted. */
    binRecord: (record: Entry) => void;
};

/** Saving the record form and deleting a record. Both name the rule that refuses a change, as the server would. */
export function useRecordSave(input: RecordSaveInput) {
    const { demo, rows, setRows, editing, setEditing, deleting, setDeleting, setBusy, setError, fail, planning } = input;
    /** The record as it is sent: a blank expense named, its exchange rate and income source filled in, a new debt dated. */
    function recordToSave(draft: Entry, rate: number, converted: boolean, lentRate: number) {
        // A saved record carries its revision, also one opened from a screen with its own read (Transactions).
        const stored=savedRecord(draft.id,rows,planning.data.records,draft);
        // A schedule's new amount counts from its month; one the form only showed changes nothing.
        const editing=scheduleToSave(draft,stored);
        const earningPatch=editing.earning_source_id?resolveEarningSource(editing,input.sources,stored):{};
        const incomeSourcePatch=editing.income_source_id?resolveIncomeSource(editing,planning.data.records):{};
        const name=expenseName(editing,planning.data.categories.find(category=>category.id===editing.custom_category_id)?.name,editing.kind);
        const opened=liabilities.includes(editing.kind)&&!stored?{opened_on:editing.opened_on??today()}:{};
        // Money lent leaves a cash account, a loan or debt lands in one: chosen when it is added, or on Edit for one saved without.
        const lentFrom=loanAccountKinds.includes(editing.kind)?editing.lent_from??null:null;
        // Signed in, the database names the schedule a source receipt or a salary pays; the sample workspace does it here.
        const link=demo?demoScheduleLink(editing,{...incomeSourcePatch,...earningPatch},input.sources,{records:planning.data.records,occurrences:planning.data.occurrences??[]}):{};
        return {...editing,name,lent_from:lentFrom||undefined,lent_exchange_rate:lentFrom&&lentRate>0?lentRate:undefined,account_exchange_rate:converted?rate:undefined,...opened,...incomeSourcePatch,...earningPatch,...link,...(demo?demoBusinessShare(editing,rows,stored):{})};
    }
    async function save(e: React.FormEvent) {
        e.preventDefault(); if (!editing) return;
        const another = ((e.nativeEvent as SubmitEvent | undefined)?.submitter as HTMLButtonElement | null | undefined)?.name === 'another';
        const problem = recordSaveProblem(editing);
        if (problem) { fail(problem); return; }
        setBusy(true); setError('');
        try {
            const rate=Number(new FormData(e.currentTarget as HTMLFormElement).get('account_exchange_rate'));
            const accountProblem=cashAccountProblem(editing,planning.data.records,!planning.loading&&!planning.error,rate);
            if(accountProblem)throw Error(accountProblem);
            const converted=!!editing.account_id&&planning.data.records.find(record=>record.id===editing.account_id)?.currency!==editing.currency;
            const record=recordToSave(editing,rate,converted,Number(new FormData(e.currentTarget as HTMLFormElement).get('lent_exchange_rate')));
            // An account that changes business takes its transactions along, so the business moves through set_account_business after the save.
            const move=businessMoveFrom(editing,planning.data.records.find(record=>record.id===editing.id)??rows.find(record=>record.id===editing.id));
            if(move)record.business_id=move.from;
            const datesProblem=debtDatesProblem(record);
            if(datesProblem)throw Error(datesProblem);
            if (demo) { const lent=lendFromAccount(rows,record); setRows(withAssetIncomePlans(applyRecordChange(lent.rows,lent.rows.find(row=>row.id===record.id),{...lent.loan,amount_from:undefined}),input.sources)); }
            else {
                await requestJson('/api/records', { body: record });
                // The lists show the change now; the reload that follows takes a few seconds.
                // The account a loan was linked to is not part of the record: kept on the shown copy, the next edit would ask to link it again.
                const shown = { ...record, amount_from: undefined, lent_from: undefined, lent_exchange_rate: undefined };
                planning.updateRecords?.(records => withSavedRecord(records, shown));
                setRows(previous => previous.some(row => row.id === shown.id) ? withSavedRecord(previous, shown) : previous);
                input.refreshRecords();
            }
            if(move)await input.setAccountBusiness(editing.id,editing.business_id??null);
            // Save and add another keeps the form open on a blank record of the same kind, date and account.
            setEditing(another ? anotherEntry(record) : null);
            showSaved();
        }
        catch (e) { fail((e as Error).message); }
        finally { setBusy(false); }
    }
    async function remove() {
        if (!deleting) return;
        if (demo && deleting.kind === 'Business' && rows.some(r => r.business_id === deleting.id)) { setError('This business has linked records. Unlink them before deleting or changing its category.'); return; }
        setBusy(true); setError('');
        try {
            if (demo) {
                const original=rows.find(row=>row.id===deleting.id)||deleting;
                input.binRecord(original);
                setRows(applyRecordChange(rows,original));
            }
            else { await requestJson('/api/records', { method: 'DELETE', body: isLinkedTransaction(deleting) ? { id: deleting.id, linked: true } : { id: deleting.id } }); input.refreshRecords(); }
            setDeleting(null);
            showDeleted();
        }
        catch (e) { fail((e as Error).message); }
        finally { setBusy(false); }
    }
    return { save, remove };
}
