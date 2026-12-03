import type { Entry } from './finance';
import { isTransactionHistory } from './transaction-history';

/** The longest comment a transaction keeps, as the database allows. */
export const maxNoteLength = 2000;

/** Whether a transaction's comment changes right in its details (`set_transaction_note`, migration 176): any recorded
 * transaction, linked ones too, except a mortgage payment, whose comment lives on the payment and changes in its Edit. */
export const canComment = (record: Pick<Entry, 'kind' | 'frequency' | 'mortgage_payment_id'>) => isTransactionHistory(record) && !record.mortgage_payment_id;

/** The comment as it is saved: without blank space around it. */
export const cleanNote = (text: string) => text.trim();

/** Sets one transaction's comment among the records, and says whether it changed (the sample workspace's copy of
 * `set_transaction_note`). */
export function withNote(records: Entry[], id: string, text: string) {
 const notes = cleanNote(text);
 let changed = 0;
 const next = records.map(record => {
  if (record.id !== id || !canComment(record) || (record.notes ?? '') === notes) return record;
  changed++;
  return { ...record, notes };
 });
 return { changed, records: next };
}
