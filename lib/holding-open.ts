import type { Entry } from './finance';
import { isHolding } from './asset-movements';

/** A stock, coin, metal or equity grant changes only through Buy, Sell or Swap: editing its units or cost by hand would
 * break the trades and the profit and loss built on them (the user's rule, 16 December 2026). So it offers no Edit in an
 * account's lists; cash and other rows still do. */
export const editsInPlace = (record: Pick<Entry, 'kind'>) => !isHolding(record);

/** What a tap on a holding in an investment account opens: a traded holding its Tracker (nothing where there is no
 * Tracker, as in the sample workspace), anything else its Edit form. */
export function holdingOpener<R extends Pick<Entry, 'kind'>>(record: R, actions: { onTrack?: (record: R) => void; onEdit: (record: R) => void }) {
 const open = editsInPlace(record) ? actions.onEdit : actions.onTrack;
 return open && (() => open(record));
}
