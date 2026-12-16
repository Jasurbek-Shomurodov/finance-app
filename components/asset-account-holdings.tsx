"use client";
import type { CSSProperties } from 'react';
import { Ellipsis, Plus } from 'lucide-react';
import { AssetIcon } from '@/components/presentation-foundation/asset-icon';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { useLanguage } from '@/components/language-provider';
import { categoryColor } from '@/lib/category-colors';
import { holdingQuantity, isHolding } from '@/lib/asset-movements';
import { openProps } from '@/lib/row-open';
import { editsInPlace, holdingOpener } from '@/lib/holding-open';
import type { Entry } from '@/lib/finance';
import { isInstrumentAccount, type HoldingAccount } from '@/lib/holding-accounts';
import { TradeItems } from '@/components/planning/accounts/account-holdings-dialog';
import type { HoldingActions } from '@/components/planning/accounts/holding-rows';

type Props = {
 holdings: Entry[];
 /** Each holding's value, already written in the display currency ("—" without a rate). */ worths: string[];
 onEdit: (record: Entry) => void; onTrack: (record: Entry) => void; demo: boolean;
 /** The account they sit in, and its Trade: a holding's ⋯ then offers Buy more, Sell and (a coin) Swap. */
 account?: HoldingAccount; onTrade?: HoldingActions['onTrade'];
};

/** An investment account's holdings, one line each: its symbol, name over the quantity held, its value and a ⋯ menu.
 * A tap on a stock, coin or metal opens its Tracker (nothing in the sample workspace, which has no Tracker) and it has
 * no Edit: it changes only through Buy, Sell or Swap (lib/holding-open.ts). Cash opens its Edit form. */
export function AccountHoldingList({ holdings, worths, onEdit, onTrack, demo, account, onTrade }: Props) {
 const { t, locale } = useLanguage();
 return <ul className="asset-account-holdings">{holdings.map((record, index) => {
  const tracks = !editsInPlace(record), trades = !!(account && onTrade && isInstrumentAccount(account) && record.kind === account.kind);
  return <li key={record.id} style={{ '--asset-color': categoryColor(record.kind) } as CSSProperties} {...openProps(holdingOpener(record, { onTrack: demo ? undefined : onTrack, onEdit }), t(tracks ? 'Open Tracker for {name}' : 'Edit {name}', { name: record.name }))}>
   <span className="asset-account-holding-icon"><AssetIcon record={record}/></span>
   <span className="asset-account-holding-name"><strong>{record.name}</strong>{isHolding(record) && <small>{holdingQuantity(t, record, record.quantity, locale)}</small>}</span>
   <strong className="asset-account-holding-value">{worths[index]}</strong>
   {trades || !demo || !tracks ? <DropdownMenu><DropdownMenuTrigger asChild><Button size="icon" variant="ghost" aria-label={t('Actions for {name}', { name: record.name })}><Ellipsis size={18} aria-hidden="true"/></Button></DropdownMenuTrigger>
    <DropdownMenuContent align="end">{trades && <TradeItems account={account!} record={record} onTrade={onTrade!}/>}{!demo && <DropdownMenuItem onSelect={() => onTrack(record)}>{t('Open Tracker for {name}', { name: record.name })}</DropdownMenuItem>}{!tracks && <DropdownMenuItem onSelect={() => onEdit(record)}>{t('Edit {name}', { name: record.name })}</DropdownMenuItem>}</DropdownMenuContent></DropdownMenu> : <span aria-hidden="true"/>}
  </li>;
 })}</ul>;
}

/** An account with no holdings yet: a quiet panel that fills the card's details row, so the card beside it keeps its
 * height without a blank gap. */
export function AccountHoldingsEmpty() {
 const { t } = useLanguage();
 return <div className="asset-account-empty"><span aria-hidden="true"><Plus size={18}/></span><p>{t('Add a holding to start tracking this account.')}</p></div>;
}
