"use client";
import { CategoryIcon } from '@/components/presentation-foundation/category-icon';
import { Count } from '@/components/presentation-foundation/count';
import { StatTile, StatTiles } from '@/components/presentation-foundation/stat-tile';
import { signTone } from '@/components/presentation-foundation/tone';
import { pnlText } from '@/components/investment-pnl/pnl-figure';
import { useDisplayMoney } from '@/components/display-money';
import { useLanguage } from '@/components/language-provider';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { formatNumber, formatPercent } from '@/lib/format';
import { holdingAccountLabel, holdingAccountValue, isInstrumentAccount, type HoldingAccount } from '@/lib/holding-accounts';
import { value, type Entry } from '@/lib/finance';
import { marketEntry } from '@/lib/market';
import { holdingQuantity, isHolding } from '@/lib/asset-movements';
import { corporateKinds } from '@/lib/corporate-events';
import { pnlOf } from '@/lib/investment-pnl';
import { openProps } from '@/lib/row-open';
import { useState } from 'react';
import { ErrorPopup } from '@/components/presentation-foundation/error-popup';
import { AccountMenu } from './account-menu';
import { HoldingEndItems, type HoldingActions } from './holding-rows';

/** A holding's trades inside its own account: buy more of it, sell it, and (a coin) swap it for another. */
export function TradeItems({ account, record, onTrade }: { account: HoldingAccount; record: Entry; onTrade: NonNullable<HoldingActions['onTrade']> }) {
 const { t } = useLanguage();
 return <><DropdownMenuItem onSelect={() => onTrade(account, 'buy', { coin: record.name })}>{t('Buy more')}</DropdownMenuItem><DropdownMenuItem onSelect={() => onTrade(account, 'sell', { from: record.id })}>{t('Sell')}</DropdownMenuItem>{account.kind === 'Crypto' && <DropdownMenuItem onSelect={() => onTrade(account, 'swap', { from: record.id })}>{t('Swap')}</DropdownMenuItem>}</>;
}

/** One holding as a table row: its units, price, value, weight in the account and result, with its actions behind ⋯
 * (moving it to another investment account, closing or deleting it are among them, so the row stays readable). */
function HoldingRow({ account, record, accountTotal, actions }: { account: HoldingAccount; record: Entry; accountTotal: number | null; actions: HoldingActions }) {
 const { t, locale } = useLanguage();
 const { show, showQuote } = useDisplayMoney();
 const { accounts, market, pnl = null, pnlCurrency, onEdit, onTrack, assignHolding, onMove, onCorporate, onOpen, onClose, onDelete, onTrade } = actions;
 const [error, setError] = useState('');
 const priced = marketEntry(record, record.currency, market) ?? record;
 const inAccount = marketEntry(record, account.currency, market);
 const share = accountTotal && inAccount ? value(inAccount) / accountTotal * 100 : null;
 const earned = pnlOf(pnl, [record.id]);
 const unit = isHolding(record);
 const others = accounts.filter(other => other.id !== account.id && (record.kind === 'Cash' || other.kind === record.kind));
 const move = (accountId: string) => { setError(''); assignHolding(record, accountId).catch(reason => setError((reason as Error).message)); };
 return <tr {...openProps(onOpen && (() => onOpen(record)), t('Open {name}', { name: record.name }))}>
  <th scope="row"><CategoryIcon kind={record.kind}/><span><strong>{record.name}</strong><small>{unit ? t(record.kind) : t('Available cash')}</small></span></th>
  <td data-label={t('Quantity')}>{unit ? holdingQuantity(t, record, record.quantity, locale) : '—'}</td>
  <td data-label={t('Price per unit')}>{unit ? showQuote(priced.amount, record.currency) : '—'}</td>
  <td data-label={t('Value')}><strong>{show(value(priced), record.currency)}</strong></td>
  <td data-label={t('Weight')}>{share === null ? '—' : formatPercent(share, locale, 1)}</td>
  <td data-label={t('Profit & loss')} className={earned ? signTone(earned.total) : undefined}>{earned && pnlCurrency ? pnlText(earned, pnlCurrency, locale) : '—'}</td>
  <td><AccountMenu name={record.name}>
   {unit && <>{onTrade && isInstrumentAccount(account) && record.kind === account.kind ? <TradeItems account={account} record={record} onTrade={onTrade}/> : <><DropdownMenuItem onSelect={() => onMove({ kind: 'buy', target_id: record.id })}>{t('Buy')}</DropdownMenuItem><DropdownMenuItem onSelect={() => onMove({ kind: 'sell', source_id: record.id })}>{t('Sell / convert')}</DropdownMenuItem></>}{corporateKinds.includes(record.kind) && <DropdownMenuItem onSelect={() => onCorporate(record)}>{t('Investment events')}</DropdownMenuItem>}</>}
   {onTrack && <DropdownMenuItem onSelect={() => onTrack(record)}>{t('Tracker')}</DropdownMenuItem>}
   <DropdownMenuItem onSelect={() => onEdit(record)}>{t('Edit')}</DropdownMenuItem>
   {others.map(other => <DropdownMenuItem key={other.id} onSelect={() => move(other.id)}>{t('Move to {name}', { name: other.name })}</DropdownMenuItem>)}
   <HoldingEndItems record={record} onClose={onClose} onDelete={onDelete}/>
  </AccountMenu><ErrorPopup message={error}/></td>
 </tr>;
}

/** An investment account's holdings, opened from its card on Accounts: the account's value, result and count on top,
 * then every holding with its units, price, value, weight and profit or loss. */
export function AccountHoldingsDialog({ account, records, actions, onClose }: { account: HoldingAccount; records: Entry[]; actions: HoldingActions; /** Opened from outside (a card's View all): shown open, with no trigger of its own. */ onClose?: () => void }) {
 const { t, locale } = useLanguage();
 const display = useDisplayMoney();
 const { holdings, total } = holdingAccountValue(account, records, actions.market);
 const shown = total === null ? '—' : display.show(total, account.currency);
 const earned = pnlOf(actions.pnl ?? null, holdings.map(record => record.id));
 const count = holdings.filter(isHolding).length;
 const countLabel = t('{count} holdings', { count: formatNumber(count, locale, 0) });
 return <Dialog {...onClose ? { open: true, onOpenChange: (open: boolean) => { if (!open) onClose(); } } : {}}>
  {!onClose && <DialogTrigger asChild><Button variant="outline" className="account-details-trigger">{t('Holdings')}<Count value={count} label={countLabel}/></Button></DialogTrigger>}
  <DialogContent className="account-holdings-dialog" size="xl">
   <div className="account-holdings-head"><CategoryIcon kind={account.kind}/><div><DialogTitle>{account.name}</DialogTitle><DialogDescription>{t(holdingAccountLabel(account.kind))} · {account.currency}</DialogDescription></div></div>
   <StatTiles columns={3}>
    <StatTile label={t('Value')} value={shown}/>
    <StatTile label={t('Profit & loss')} value={earned && actions.pnlCurrency ? pnlText(earned, actions.pnlCurrency, locale) : '—'} tone={earned ? signTone(earned.total) : undefined}/>
    <StatTile label={t('Holdings')} value={formatNumber(count, locale, 0)}/>
   </StatTiles>
   {total === null && <p role="status" className="muted">{t('Exchange rates are missing. The account total is unavailable.')}</p>}
   <div className="table-scroll"><table className="account-holdings-table">
    <thead><tr><th scope="col">{t('Holding')}</th><th scope="col">{t('Quantity')}</th><th scope="col">{t('Price per unit')}</th><th scope="col">{t('Value')}</th><th scope="col">{t('Weight')}</th><th scope="col">{t('Profit & loss')}</th><th scope="col"><span className="sr-only">{t('Actions')}</span></th></tr></thead>
    <tbody>{holdings.map(record => <HoldingRow key={record.id} account={account} record={record} accountTotal={total} actions={actions}/>)}</tbody>
   </table></div>
  </DialogContent>
 </Dialog>;
}
