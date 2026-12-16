"use client";
import { useId, useState } from 'react';
import { Search, SlidersHorizontal, X } from 'lucide-react';
import { useLanguage } from '@/components/language-provider';
import { Count } from '@/components/presentation-foundation/count';
import { DatePicker } from '@/components/presentation-foundation/date-picker';
import { Field, FieldRow } from '@/components/presentation-foundation/field-row';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { formatDate } from '@/lib/format';
import type { Category } from '@/lib/planning';
import { changeFilterStart, emptyRecordFilters, narrowingFilterCount, type RecordFiltersValue } from '@/lib/record-filters';
export { emptyRecordFilters } from '@/lib/record-filters';
export type { RecordFiltersValue } from '@/lib/record-filters';

type Props = { value: RecordFiltersValue; onChange: (value: RecordFiltersValue) => void; categories: Category[]; kinds: readonly string[] };

/** A list's search, order and filters on one line: Search, Sort by, and Filters, which opens a small panel (the type as
 * chips, the start date from and to, Clear and Done). What narrows the list shows under the line as chips, each with
 * its own ×, so a filter is never hidden while it is in force. Styles: app/styles/review-tools.css. */
export function RecordFilters({ value, onChange, categories, kinds }: Props) {
 const { t, locale } = useLanguage();
 const [open, setOpen] = useState(false), typeLabel = useId();
 const count = narrowingFilterCount(value);
 const types = [...kinds.map(kind => ({ id: kind, name: t(kind) })), ...categories.map(category => ({ id: category.id, name: category.name }))];
 const typeName = types.find(type => type.id === value.category)?.name;
 const applied = [
  typeName && { key: 'category', label: typeName, clear: () => onChange({ ...value, category: 'all' }) },
  value.from && { key: 'from', label: t('From {date}', { date: formatDate(value.from, locale) }), clear: () => onChange({ ...value, from: '' }) },
  value.to && { key: 'to', label: t('To {date}', { date: formatDate(value.to, locale) }), clear: () => onChange({ ...value, to: '' }) },
 ].filter((item): item is { key: string; label: string; clear: () => void } => !!item);
 return <div className="record-filters">
  <div className="record-filter-bar">
   <label className="record-filter-search"><Search size={16} aria-hidden="true"/><span className="sr-only">{t('Search records')}</span><Input type="search" placeholder={t('Search records')} maxLength={200} value={value.query} onChange={event => onChange({ ...value, query: event.target.value })}/></label>
   <NativeSelect className="record-filter-sort" aria-label={t('Sort by')} value={value.order} onChange={event => onChange({ ...value, order: event.target.value as RecordFiltersValue['order'] })}>
    <option value="newest">{t('Newest first')}</option><option value="oldest">{t('Oldest first')}</option><option value="name">{t('Name')}</option>
   </NativeSelect>
   <Popover open={open} onOpenChange={setOpen}>
    <PopoverTrigger asChild><Button type="button" variant="outline" className="filter-toggle" data-active={count > 0 || undefined}><SlidersHorizontal size={16} aria-hidden="true"/>{t('Filters')}{count > 0 && <Count value={count}/>}</Button></PopoverTrigger>
    <PopoverContent align="end" collisionPadding={12} className="record-filter-panel" aria-label={t('Filters')}>
     <div role="group" aria-labelledby={typeLabel} className="record-filter-section">
      <span id={typeLabel} className="field-label">{t('Type')}</span>
      <div className="record-filter-chips">
       {[{ id: 'all', name: t('All') }, ...types].map(type => <button key={type.id} type="button" aria-pressed={value.category === type.id} onClick={() => onChange({ ...value, category: type.id })}>{type.name}</button>)}
      </div>
     </div>
     <div className="record-filter-section">
      <span className="field-label">{t('Start date')}</span>
      <FieldRow>
       <Field label={t('From')}><DatePicker value={value.from} required={false} onChange={from => onChange(changeFilterStart(value, from))}/></Field>
       <Field label={t('To')}><DatePicker value={value.to} required={false} min={value.from || undefined} onChange={to => onChange({ ...value, to })}/></Field>
      </FieldRow>
     </div>
     <footer className="record-filter-actions">
      <Button type="button" variant="ghost" disabled={!count} onClick={() => onChange({ ...emptyRecordFilters, query: value.query, order: value.order })}>{t('Clear filters')}</Button>
      <Button type="button" onClick={() => setOpen(false)}>{t('Done')}</Button>
     </footer>
    </PopoverContent>
   </Popover>
  </div>
  {applied.length > 0 && <ul className="record-filter-applied" aria-label={t('Filters')}>
   {applied.map(item => <li key={item.key}>{item.label}<button type="button" aria-label={t('Remove {name}', { name: item.label })} onClick={item.clear}><X size={14} aria-hidden="true"/></button></li>)}
  </ul>}
 </div>;
}
