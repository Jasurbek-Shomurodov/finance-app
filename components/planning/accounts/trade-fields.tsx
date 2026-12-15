"use client";
import { Field, FieldRow } from '@/components/presentation-foundation/field-row';
import { FormattedNumberInput } from '@/components/presentation-foundation/formatted-number-input';
import { InstrumentPicker } from '@/components/instrument-picker';
import { useLanguage } from '@/components/language-provider';
import { NativeSelect } from '@/components/ui/native-select';
import { formatAccountOption, formatConvertedQuote, formatMoney, formatSignedMoney } from '@/lib/format';
import { available, type TradeDraft, type TradePrice, type TradeSides } from '@/lib/account-trade';
import { holdingQuantity, holdingTicker, isHolding } from '@/lib/asset-movements';
import type { Entry } from '@/lib/finance';
import type { HoldingAccount } from '@/lib/holding-accounts';
import { signTone } from '@/components/presentation-foundation/tone';

export type TradeFieldProps = {
 account: HoldingAccount; draft: TradeDraft; sides: TradeSides;
 /** The figures that follow the price until they are typed. */ figures: { same: boolean; value: number; received: number };
 /** What can pay in this mode, and where a sale's money can go. */ sources: readonly Entry[]; cash: readonly Entry[];
 /** The account's holdings, listed first in the coin picker. */ held: readonly string[];
 /** What a swap gives, which it cannot also receive. */ excluded: readonly string[];
 /** The investment accounts, to name the account a cash balance sits in. */ accounts: readonly HoldingAccount[];
 /** A coin saved already for a trade that failed after it: it cannot change any more. */ locked: boolean;
 change: (next: Partial<TradeDraft>) => void;
 /** A coin or share was picked: its price is asked for at once. */ pickCoin: (coin: string) => void;
 /** Where the live price stands for what is received, already in words. */ priceNote?: string;
};

/** The amount a side holds, in its own units: "150 SOL", "USD 2,500". */
export function useHoldingAmount() {
 const { t, locale } = useLanguage();
 return (record: Entry, amount: number) => isHolding(record) ? holdingQuantity(t, record, amount, locale) : formatMoney(amount, record.currency, locale);
}

/** One choice in a list of what pays or receives: a cash balance with its account, a holding by its name alone (what
 * it holds is the Available line under the field, so a long name is not cut off in the closed select). */
function SideOptions({ records, accounts }: { records: readonly Entry[]; accounts: readonly HoldingAccount[] }) {
 const { locale } = useLanguage();
 return <>{records.map(record => {
  const parent = accounts.find(item => item.id === record.holding_account_id);
  const label = isHolding(record) ? record.name : formatAccountOption(record, locale);
  return <option key={record.id} value={record.id}>{parent && !isHolding(record) ? `${parent.name} · ${label}` : label}</option>;
 })}</>;
}

function SideSelect({ label, value, records, accounts, onChange, disabled, placeholder }: { label: string; value: string; records: readonly Entry[]; accounts: readonly HoldingAccount[]; onChange: (id: string) => void; disabled?: boolean; /** The empty choice's words: a coin for a crypto account's holdings. */ placeholder?: string }) {
 const { t } = useLanguage();
 return <Field label={label}><NativeSelect required value={value} disabled={disabled} onChange={event => onChange(event.target.value)}><option value="">{placeholder ?? t('Select account')}</option><SideOptions records={records} accounts={accounts}/></NativeSelect></Field>;
}

/** What the paying side holds, under its field; gone once all of it is given, where the amount says so itself (and a
 * larger one is cut back with "Only … available" under it, which this line would only repeat). */
function Available({ record, sent }: { record?: Entry; sent: number }) {
 const { t } = useLanguage();
 const amount = useHoldingAmount();
 return record && sent < available(record) ? <p className="muted trade-available">{t(isHolding(record) ? 'Available' : 'Balance')}: {amount(record, available(record))}</p> : null;
}

/** The units given and received, or the money spent: one amount field with its unit in the label. */
function Amount({ label, unit, value, limit, onChange }: { label: string; unit: string; value: number; /** The paying side: no more than it holds can be given. */ limit?: Entry; onChange: (value: number) => void }) {
 const { t } = useLanguage();
 const amount = useHoldingAmount();
 return <Field label={`${label} ${unit}`}><FormattedNumberInput value={value} max={limit ? available(limit) : undefined} maxMessage={limit ? t('Only {amount} available', { amount: amount(limit, available(limit)) }) : undefined} onValueChange={onChange}/></Field>;
}

/** A crypto account gives coins, so its empty choice asks for one. */
const coinPlaceholder = (account: HoldingAccount, t: (key: string) => string) => account.kind === 'Crypto' ? t('Select a coin') : undefined;

/** The unit an amount is in: a holding's ticker (SOL), or its name without one; cash by its currency code. */
const unitOf = (record?: Entry) => record ? (isHolding(record) ? holdingTicker(record) ?? record.name : record.currency) : '';

/** Buy: what pays (the account's cash first), how much, the coin or share and the units received. */
export function BuyFields({ account, draft, sides, figures, sources, held, accounts, locked, change, pickCoin, priceNote }: TradeFieldProps) {
 const { t } = useLanguage();
 const { from, to } = sides;
 return <>
  <FieldRow><SideSelect label={t('Pay with')} value={draft.from} records={sources} accounts={accounts} disabled={locked} onChange={id => change({ from: id, sent: 0, received: null })}/><Amount label={t('Amount spent')} unit={from?.currency ?? ''} value={draft.sent} limit={from} onChange={sent => change({ sent })}/></FieldRow>
  <Available record={from} sent={draft.sent}/>
  <FieldRow><Field label={t(account.kind === 'Crypto' ? 'Coin' : 'Stock or ETF (USD-listed)')} group><InstrumentPicker kind={account.kind === 'Stock' ? 'Stock' : 'Crypto'} label={t(account.kind === 'Crypto' ? 'Coin' : 'Stock or ETF (USD-listed)')} hideLabel value={draft.coin} firstSymbols={held} disabled={locked} onChange={pickCoin}/></Field><Amount label={t('Quantity received')} unit={unitOf(to)} value={figures.received} onChange={received => change({ received })}/></FieldRow>
  {priceNote && <p className="muted trade-price" role="status">{priceNote}</p>}
  {from && to && !figures.same && <FieldRow><Amount label={t('Total purchase cost (including fees)')} unit={to.currency} value={draft.cost} onChange={cost => change({ cost })}/></FieldRow>}
 </>;
}

/** Sell: the holding, the units sold, where the money goes and how much arrives. */
export function SellFields({ account, draft, sides, figures, sources, cash, accounts, change }: TradeFieldProps) {
 const { t } = useLanguage();
 const { from, to } = sides;
 return <>
  <FieldRow><SideSelect label={t('Sell')} value={draft.from} records={sources} accounts={accounts} placeholder={coinPlaceholder(account, t)} onChange={id => change({ from: id, sent: 0, received: null, value: null })}/><Amount label={t('Quantity sold')} unit={unitOf(from)} value={draft.sent} limit={from} onChange={sent => change({ sent })}/></FieldRow>
  <Available record={from} sent={draft.sent}/>
  <FieldRow><SideSelect label={t('Receive into')} value={draft.to} records={cash} accounts={accounts} onChange={id => change({ to: id, received: null })}/><Amount label={t('Net amount received')} unit={to?.currency ?? ''} value={figures.received} onChange={received => change({ received })}/></FieldRow>
  {from && to && !figures.same && <FieldRow><Amount label={t('Net sale proceeds (after fees)')} unit={from.currency} value={figures.value} onChange={value => change({ value })}/></FieldRow>}
 </>;
}

/** Swap: the coin given and how much, the coin received (any coin) and how much, and what the trade was worth. */
export function SwapFields({ account, draft, sides, figures, sources, held, excluded, accounts, locked, change, pickCoin, priceNote }: TradeFieldProps) {
 const { t } = useLanguage();
 const { from, to } = sides;
 return <>
  <FieldRow><SideSelect label={t('Give')} value={draft.from} records={sources} accounts={accounts} placeholder={coinPlaceholder(account, t)} disabled={locked} onChange={id => change({ from: id, sent: 0, received: null, value: null })}/><Amount label={t('Quantity given')} unit={unitOf(from)} value={draft.sent} limit={from} onChange={sent => change({ sent })}/></FieldRow>
  <Available record={from} sent={draft.sent}/>
  <FieldRow><Field label={t('Get')} group><InstrumentPicker kind="Crypto" label={t('Get')} hideLabel value={draft.coin} firstSymbols={held} excludedSymbols={[...excluded]} disabled={locked} onChange={pickCoin}/></Field><Amount label={t('Quantity received')} unit={unitOf(to)} value={figures.received} onChange={received => change({ received })}/></FieldRow>
  {priceNote && <p className="muted trade-price" role="status">{priceNote}</p>}
  <FieldRow><Amount label={t('Trade value')} unit={from?.currency ?? account.currency} value={figures.value} onChange={value => change({ value, received: draft.received })}/>{from && to && !figures.same && <Amount label={t('Total purchase cost (including fees)')} unit={to.currency} value={draft.cost} onChange={cost => change({ cost })}/>}</FieldRow>
 </>;
}

/** What giving a holding up gains or loses against its average cost, before it is saved. */
export function GainPreview({ from, gain }: { from?: Entry; gain: number | null }) {
 const { t, locale } = useLanguage();
 if (!from || gain === null) return null;
 return <p className="trade-gain">{t('Gain/loss on {name}', { name: from.name })}: <strong className={signTone(gain)}>{formatSignedMoney(gain, from.currency, locale)}</strong></p>;
}

/** The price each holding in the trade went at, from the amounts entered: "USDT sold at $0.99907", "BTC bought at
 * $44,190.94" (lib/account-trade.ts, tradePrices). */
export function TradePrices({ sold, bought }: { sold?: TradePrice; bought?: TradePrice }) {
 const { t, locale } = useLanguage();
 if (!sold && !bought) return null;
 const line = (key: string, { record, price }: TradePrice) => <p className="muted">{t(key, { unit: holdingTicker(record) ?? record.name, price: formatConvertedQuote(price, record.currency, locale) })}</p>;
 return <div className="trade-prices">{sold && line('{unit} sold at {price}', sold)}{bought && line('{unit} bought at {price}', bought)}</div>;
}
