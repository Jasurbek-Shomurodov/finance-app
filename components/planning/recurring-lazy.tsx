"use client";
import dynamic from 'next/dynamic';
import { useState } from 'react';
import type { PlanningData } from '@/lib/planning';
import type { RecurringItem } from '@/lib/recurring';

// Recurring's details stay closed until a row opens them, and they draw a chart, so they load then.
const RecurringDetails = dynamic(() => import('@/components/planning/recurring-details').then(module => module.RecurringDetails), { ssr: false });

/** The details dialog the Recurring list opens on a tap: `open` shows an occurrence's schedule, `dialog` renders it. Edit and
 * Record payment stay on the row, and Edit is in its header too; a paid payment opens its transaction (`onOpenPayment`); its × closes it. */
export function useRecurringDetails(data: PlanningData, today: string, { onOpenPayment, onEdit }: { onOpenPayment?: (transaction: { id: string; date: string }) => void; onEdit?: (record: RecurringItem['record'], date?: string) => void } = {}) {
 const [item, setItem] = useState<RecurringItem | null>(null);
 return { open: setItem, dialog: item && <RecurringDetails item={item} data={data} today={today} onClose={() => setItem(null)} onOpenPayment={onOpenPayment} onEdit={onEdit}/> };
}
