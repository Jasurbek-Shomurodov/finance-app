"use client";
import { useState } from 'react';
import { Pencil, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { useLanguage } from '@/components/language-provider';
import { showError, showSaved } from '@/lib/feedback';
import { cleanNote, maxNoteLength } from '@/lib/transaction-notes';

/** The class of the comment's editor: Escape there closes the editor, not the details around it. */
export const commentEditorClass = 'transaction-comment-editor';

/** A transaction's comment in its details: its text when it has one. With `onSave` it is written or changed right here:
 * an empty comment offers "Add a comment", a written one a pencil; Save keeps it (⌘/Ctrl+Enter too), Cancel or Escape
 * leaves it as it was. Without `onSave` an empty comment reads "No comment". */
export function TransactionComment({ notes, onSave }: { notes: string; onSave?: (notes: string) => Promise<number> }) {
 const { t } = useLanguage();
 const [saved, setSaved] = useState(notes), [draft, setDraft] = useState<string | null>(null), [busy, setBusy] = useState(false);
 async function save() {
  if (draft === null || !onSave) return;
  const next = cleanNote(draft);
  if (next === saved) { setDraft(null); return; }
  setBusy(true);
  try { await onSave(next); setSaved(next); setDraft(null); showSaved(); }
  catch (reason) { showError((reason as Error).message || 'Could not save changes.'); }
  finally { setBusy(false); }
 }
 if (draft !== null) return <form className={commentEditorClass} onSubmit={event => { event.preventDefault(); void save(); }}>
  <Textarea autoFocus aria-label={t('Comment')} placeholder={t('Add a comment')} value={draft} maxLength={maxNoteLength} rows={3} disabled={busy}
   onChange={event => setDraft(event.target.value)}
   onKeyDown={event => { if (event.key === 'Escape') setDraft(null); else if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) { event.preventDefault(); void save(); } }}/>
  <div><Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => setDraft(null)}>{t('Cancel')}</Button><Button type="submit" size="sm" disabled={busy}>{t('Save')}</Button></div>
 </form>;
 if (!saved) return onSave
  ? <button type="button" className="transaction-comment-add" onClick={() => setDraft('')}><Plus size={15} aria-hidden="true"/>{t('Add a comment')}</button>
  : <span className="text-muted-foreground">{t('No comment')}</span>;
 return <span className="transaction-comment">
  <span className="whitespace-pre-wrap break-words">{saved}</span>
  {onSave && <button type="button" className="transaction-details-link" aria-label={t('Edit comment')} title={t('Edit comment')} onClick={() => setDraft(saved)}><Pencil size={15} aria-hidden="true"/></button>}
 </span>;
}
