"use client";
import { useState } from 'react';
import { useDiscardChanges } from '@/components/discard-changes';
import { useLanguage } from '@/components/language-provider';
import { DatePicker } from '@/components/presentation-foundation/date-picker';
import { ErrorPopup } from '@/components/presentation-foundation/error-popup';
import { FormFooter } from '@/components/presentation-foundation/form-footer';
import { FormattedNumberInput } from '@/components/presentation-foundation/formatted-number-input';
import { Segmented } from '@/components/presentation-foundation/segmented';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { available, tradeModes, type TradeDraft, type TradeMode } from '@/lib/account-trade';
import { formatMoney, formatSignedMoney } from '@/lib/format';
import { signTone } from '@/components/presentation-foundation/tone';
import type { AssetMovement } from '@/lib/asset-movements';
import type { Entry } from '@/lib/finance';
import type { HoldingAccount } from '@/lib/holding-accounts';
import type { MarketData } from '@/lib/market';
import { BuyFields, SellFields, SwapFields, useHoldingAmount, type TradeFieldProps } from './trade-fields';
import { useTrade, useTradeSubmit, type TradeSavers, type TradeStart } from './use-trade';

export type { TradeSavers, TradeStart } from './use-trade';
type Props = TradeSavers & { start: TradeStart; records: Entry[]; accounts: readonly HoldingAccount[]; market: MarketData | null; onClose: () => void };

/** The trade at a glance before it is saved: what it is worth, what giving a holding up gains or loses against its
 * average cost, and what both sides hold afterwards. */
function TradeSummary({ draft, sides, movement, gain }: { draft: TradeDraft; sides: { from?: Entry; to?: Entry }; movement: AssetMovement; gain: number | null }) {
 const { t, locale } = useLanguage();
 const amount = useHoldingAmount();
 const { from, to } = sides;
 if (!from || !to) return null;
 return <div className="ownership-summary trade-summary">
  {draft.mode !== 'buy' && <p>{t('Trade value')}: <strong>{formatMoney(movement.source_value, from.currency, locale)}</strong></p>}
  {draft.mode !== 'buy' && gain !== null && <p>{t('Gain/loss on {name}', { name: from.name })}: <strong className={signTone(gain)}>{formatSignedMoney(gain, from.currency, locale)}</strong></p>}
  <p>{from.name}: {amount(from, available(from) - movement.sent)}</p><p>{to.name}: {amount(to, available(to) + movement.received)}</p><small>{t('Balances after this transaction')}</small>
 </div>;
}

/** The fee and the note, folded away until there is one. */
function TradeDetails({ draft, currency, change }: { draft: TradeDraft; currency?: string; change: (next: Partial<TradeDraft>) => void }) {
 const { t } = useLanguage();
 return <details className="record-optional-details" open={draft.fee > 0 || !!draft.notes}><summary>{t('Optional details')}</summary><div className="record-optional-fields">
  <label>{t('Fee included in these amounts')} {currency}<FormattedNumberInput value={draft.fee} required={false} onValueChange={fee => change({ fee })}/><small className="muted">{t('This records the fee as an expense without deducting it again.')}</small></label>
  <label>{t('Notes (optional)')}<Textarea rows={2} maxLength={2000} value={draft.notes} onChange={event => change({ notes: event.target.value })}/></label>
 </div></details>;
}

const fieldsOf: Record<TradeMode, (props: TradeFieldProps) => React.ReactNode> = { buy: BuyFields, sell: SellFields, swap: SwapFields };

/** Buying with cash, selling back to it and swapping one coin for another, inside one investment account. A coin the
 * account does not hold yet is saved in it first, empty, and the trade fills it (lib/account-trade.ts). */
export function TradeDialog({ start, records, accounts, market, saveRecord, saveTrade, discardRecord, quote, onClose }: Props) {
 const { t } = useLanguage();
 const { account } = start;
 const trade = useTrade(start, records, market, quote);
 const { draft, sides, movement, blocked } = trade;
 const saving = useTradeSubmit({ saveRecord, saveTrade, discardRecord }, onClose);
 const amount = useHoldingAmount();
 const [initial] = useState(() => JSON.stringify(draft));
 const guard = useDiscardChanges(JSON.stringify(draft) !== initial, saving.cancel, saving.busy);
 const ready = !!movement && (!blocked || saving.sent);
 const props: TradeFieldProps = { account, draft, sides, figures: trade.figures, sources: trade.sources, cash: trade.cash, held: trade.held, excluded: trade.excluded, accounts, locked: saving.recorded, change: trade.change, pickCoin: trade.pickCoin, priceNote: trade.priceNote, market: trade.market };
 const Fields = fieldsOf[draft.mode];
 const modeLabel: Record<TradeMode, string> = { buy: t('Buy'), sell: t('Sell'), swap: t('Swap') };
 const reason = blocked && !saving.sent ? t(blocked, { amount: sides.from ? amount(sides.from, available(sides.from)) : '' }) : undefined;
 return <><Dialog open onOpenChange={open => { if (!open && !saving.busy) guard.close(); }}><DialogContent size="md" className="record-dialog trade-dialog" showCloseButton={!saving.busy}>
  <DialogTitle>{t('Trade in {account}', { account: account.name })}</DialogTitle>
  <DialogDescription className="sr-only">{t('Both sides are saved together. Enter the actual amounts from your transaction.')}</DialogDescription>
  <form className="record-form" onSubmit={event => { event.preventDefault(); if (ready && !saving.busy) void saving.submit(movement!, sides.created); }}>
   <fieldset className="tracker-fields" disabled={saving.busy || saving.sent}>
    <Segmented label={t('Trade')} options={tradeModes(account).map(mode => ({ value: mode, label: modeLabel[mode] }))} value={draft.mode} onChange={trade.setMode}/>
    <Fields {...props}/>
    <label>{t('Date')}<DatePicker value={draft.date} max={trade.today} onChange={date => trade.change({ date })}/></label>
    <TradeDetails draft={draft} currency={draft.mode === 'buy' ? sides.to?.currency : sides.from?.currency} change={trade.change}/>
   </fieldset>
   {movement && !blocked && <TradeSummary draft={draft} sides={sides} movement={movement} gain={trade.gain}/>}
   <ErrorPopup message={saving.error}/>
   <FormFooter busy={saving.busy} blocked={reason} onCancel={guard.close}><Button disabled={saving.busy || !ready}>{t(saving.busy ? 'Saving…' : saving.sent ? 'Retry' : 'Save')}</Button></FormFooter>
  </form>
 </DialogContent></Dialog>{guard.confirmation}</>;
}
