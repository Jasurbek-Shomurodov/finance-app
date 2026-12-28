"use client";
import { useState } from 'react';
import type { Entry } from '@/lib/finance';
import type { PlanningData } from '@/lib/planning';
import { nameFieldValue } from '@/lib/record-names';
import { customCategory } from '@/lib/transaction-categories';

/** What the name field of an income or expense form holds, which is also what Save checks. A saved record (`original`)
 * that opened with its category standing in for a name nobody typed reads as empty and asks for one, whatever category it
 * is moved to. Every other name stays: one typed here, also when it spells the category, one the bill or income it pays
 * gave it, and a schedule's own (`schedule`). */
export function useNameField(editing: Entry | null, original: Entry | undefined, data: Pick<PlanningData, 'records' | 'categories'>, schedule: boolean) {
 const [typedIn, setTypedIn] = useState<string | null>(null);
 const typed = () => setTypedIn(editing?.id ?? null);
 if (!editing) return { value: '', typed };
 const name = editing.name ?? '';
 const paid = editing.occurrence_record_id ? data.records.find(record => record.id === editing.occurrence_record_id)?.name.trim() : undefined;
 const untouched = !!original && !schedule && typedIn !== editing.id && name === original.name && paid !== name.trim();
 return { value: untouched ? nameFieldValue(original, false, customCategory(original, data.categories)) : name, typed };
}
