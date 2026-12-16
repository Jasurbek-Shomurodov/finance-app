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
import { formatMoney, formatNumber, formatPercent } from '@/lib/format';
import { holdingAccountLabel, holdingAccountValue, isInstrumentAccount, type HoldingAccount } from '@/lib/holding-accounts';
import { value, type Entry } from '@/lib/finance';
import { marketEntry } from '@/lib/market';
import { holdingQuantity, isHolding } from '@/lib/asset-movements';
import { corporateKinds } from '@/lib/corporate-events';
import { pnlOf } from '@/lib/investment-pnl';
import { openProps } from '@/lib/row-open';
import { editsInPlace, holdingOpener } from '@/lib/holding-open';
import { useState } from 'react';
import { ErrorPopup } from '@/components/presentation-foundation/error-popup';
import { PerformanceChart, PerformanceTiles } from '@/components/investment-performance';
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
 return <tr {...openProps(onOpen && holdingOpener(record, { onTrack, onEdit: onOpen }), t('Open {name}', { name: record.name }))}>
  <th scope="row"><CategoryIcon kind={record.kind}/><span><strong>{record.name}</strong><small>{unit ? t(record.kind) : t('Available cash')}</small></span></th>
  <td data-label={t('Quantity')}>{unit ? holdingQuantity(t, record, record.quantity, locale) : '—'}</td>
  <td data-label={t('Price per unit')}>{unit ? showQuote(priced.amount, record.currency) : '—'}</td>
  <td data-label={t('Value')}><strong>{show(value(priced), record.currency)}</strong></td>
  <td data-label={t('Weight')}>{share === null ? '—' : formatPercent(share, locale, 1)}</td>
  <td data-label={t('Profit & loss')} className={earned ? signTone(earned.total) : undefined}>{earned && pnlCurrency ? pnlText(earned, pnlCurrency, locale) : '—'}</td>
  <td><AccountMenu name={record.name}>
   {unit && <>{onTrade && isInstrumentAccount(account) && record.kind === account.kind ? <TradeItems account={account} record={record} onTrade={onTrade}/> : <><DropdownMenuItem onSelect={() => onMove({ kind: 'buy', target_id: record.id })}>{t('Buy')}</DropdownMenuItem><DropdownMenuItem onSelect={() => onMove({ kind: 'sell', source_id: record.id })}>{t('Sell / convert')}</DropdownMenuItem></>}{corporateKinds.includes(record.kind) && <DropdownMenuItem onSelect={() => onCorporate(record)}>{t('Investment events')}</DropdownMenuItem>}</>}
   {onTrack && <DropdownMenuItem onSelect={() => onTrack(record)}>{t('Tracker')}</DropdownMenuItem>}
   {editsInPlace(record) && <DropdownMenuItem onSelect={() => onEdit(record)}>{t('Edit')}</DropdownMenuItem>}
   {others.map(other => <DropdownMenuItem key={other.id} onSelect={() => move(other.id)}>{t('Move to {name}', { name: other.name })}</DropdownMenuItem>)}
   <HoldingEndItems record={record} onClose={onClose} onDelete={onDelete}/>
  </AccountMenu><ErrorPopup message={error}/></td>
 </tr>;
}

/** The account's cash and the value of the rest, in the display currency; null where no rate converts them. */
function splitCash(holdings: readonly Entry[], total: number | null, currency: string, convert: (amount: number, from: string) => number | null) {
 let cash: number | null = 0;
 for (const record of holdings.filter(item => !isHolding(item))) { const shown = convert(value(record), record.currency); cash = cash === null || shown === null ? null : cash + shown; }
 const whole = total === null ? null : convert(total, currency);
 return { cash, today: whole === null || cash === null ? null : whole - cash };
}

/** An investment account's figures and chart. They come from its history, in the display currency; before it loads the
 * value is today's. Cash waiting in the account is neither invested nor a gain: it is said under the market value. */
function AccountFigures({ account, holdings, total, actions }: { account: HoldingAccount; holdings: Entry[]; total: number | null; actions: HoldingActions }) {
 const { t, locale } = useLanguage();
 const display = useDisplayMoney();
 const earned = pnlOf(actions.pnl ?? null, holdings.map(record => record.id));
 const performance = actions.performance?.(holdings.filter(isHolding).map(record => record.id));
 const currency = actions.pnlCurrency ?? display.currency ?? account.currency;
 const { cash, today } = splitCash(holdings, total, account.currency, display.convert);
 // Profit & loss adds what sales realized and the income received: shown when it says more than the gain does.
 const more = !!earned && !!performance && Math.abs(earned.total - performance.gain) >= 1;
 return <>
   <StatTiles columns={more ? 4 : 3}>
    <PerformanceTiles value={performance?.value ?? today} invested={performance?.invested ?? null} gain={performance?.gain ?? null} percent={performance?.percent ?? null} currency={currency}>{!!cash && <p>{t('Plus {amount} in cash', { amount: formatMoney(cash, currency, locale) })}</p>}</PerformanceTiles>
    {more && earned && actions.pnlCurrency && <StatTile label={t('Profit & loss')} value={pnlText(earned, actions.pnlCurrency, locale)} tone={signTone(earned.total)} hint={<p>{t('The gain or loss on what you hold, plus what sales realized and the income received, less costs.')}</p>}/>}
   </StatTiles>
   <PerformanceChart performance={performance} currency={currency}/>
 </>;
}

/** An investment account's performance and holdings, opened by tapping its card on Investments: its market value,
 * what was invested and the gain or loss on top, invested against market value over time, then every holding with its
 * units, price, value, weight and profit or loss. */
export function AccountHoldingsDialog({ account, records, actions, onClose }: { account: HoldingAccount; records: Entry[]; actions: HoldingActions; /** Opened from outside (a card's View all): shown open, with no trigger of its own. */ onClose?: () => void }) {
 const { t, locale } = useLanguage();
 const { holdings, total } = holdingAccountValue(account, records, actions.market);
 const count = holdings.filter(isHolding).length;
 const countLabel = t('{count} holdings', { count: formatNumber(count, locale, 0) });
 return <Dialog {...onClose ? { open: true, onOpenChange: (open: boolean) => { if (!open) onClose(); } } : {}}>
  {!onClose && <DialogTrigger asChild><Button variant="outline" className="account-details-trigger">{t('Holdings')}<Count value={count} label={countLabel}/></Button></DialogTrigger>}
  <DialogContent className="account-holdings-dialog" size="xl">
   <div className="account-holdings-head"><CategoryIcon kind={account.kind}/><div><DialogTitle>{account.name}</DialogTitle><DialogDescription>{t(holdingAccountLabel(account.kind))} · {account.currency}</DialogDescription></div></div>
   <AccountFigures account={account} holdings={holdings} total={total} actions={actions}/>
   {total === null && <p role="status" className="muted">{t('Exchange rates are missing. The account total is unavailable.')}</p>}
   <div className="table-scroll"><table className="account-holdings-table">
    <thead><tr><th scope="col">{t('Holding')}</th><th scope="col">{t('Quantity')}</th><th scope="col">{t('Price per unit')}</th><th scope="col">{t('Value')}</th><th scope="col">{t('Weight')}</th><th scope="col">{t('Profit & loss')}</th><th scope="col"><span className="sr-only">{t('Actions')}</span></th></tr></thead>
    <tbody>{holdings.map(record => <HoldingRow key={record.id} account={account} record={record} accountTotal={total} actions={actions}/>)}</tbody>
   </table></div>
  </DialogContent>
 </Dialog>;
}
