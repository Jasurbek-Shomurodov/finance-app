"use client";
import { Field, FieldRow } from '@/components/presentation-foundation/field-row';
import { FormattedNumberInput } from '@/components/presentation-foundation/formatted-number-input';
import { InstrumentPicker } from '@/components/instrument-picker';
import { useLanguage } from '@/components/language-provider';
import { NativeSelect } from '@/components/ui/native-select';
import { formatAccountOption, formatConvertedQuote, formatMoney, quoteFractionDigits } from '@/lib/format';
import { available, workedOut, type TradeDraft, type TradeFigures, type TradePrices, type TradeSides } from '@/lib/account-trade';
import { holdingQuantity, holdingTicker, isHolding } from '@/lib/asset-movements';
import type { Entry } from '@/lib/finance';
import type { HoldingAccount } from '@/lib/holding-accounts';
import { Button } from '@/components/ui/button';

export type TradeFieldProps = {
 account: HoldingAccount; draft: TradeDraft; sides: TradeSides;
 /** The figures that follow the prices until they are typed. */ figures: TradeFigures;
 /** What can pay in this mode, and where a sale's money can go. */ sources: readonly Entry[]; cash: readonly Entry[];
 /** The account's holdings, listed first in the coin picker. */ held: readonly string[];
 /** What a swap gives, which it cannot also receive. */ excluded: readonly string[];
 /** The investment accounts, to name the account a cash balance sits in. */ accounts: readonly HoldingAccount[];
 /** A coin saved already for a trade that failed after it: it cannot change any more. */ locked: boolean;
 change: (next: Partial<TradeDraft>) => void;
 /** A coin or share was picked: its price is asked for at once. */ pickCoin: (coin: string) => void;
 /** Where the live price stands for what is received, already in words. */ priceNote?: string;
 /** The market's price of one unit on each side, to tell a price typed far from it. */ market: TradePrices;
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

/** What the paying side holds, under its field, with Use all to give every unit of it; gone once all of it is given,
 * where the amount says so itself (and a larger one is cut back with "Only … available", which this would repeat). */
function Available({ record, sent, onUseAll }: { record?: Entry; sent: number; onUseAll: (all: number) => void }) {
 const { t } = useLanguage();
 const amount = useHoldingAmount();
 if (!record || sent >= available(record)) return null;
 return <p className="muted trade-available">{t(isHolding(record) ? 'Available' : 'Balance')}: {amount(record, available(record))}<Button type="button" variant="link" size="sm" onClick={() => onUseAll(available(record))}>{t('Use all')}</Button></p>;
}

/** The price of one unit of a holding, in its currency: "Price of 1 BTC in USD". It shows the currency's minor unit
 * from one up and eight decimals below (52,612.18, 0.99870000), whatever the sum behind it carries. */
function Price({ record, value, onChange }: { record?: Entry; value: number | null; onChange: (price: number) => void }) {
 const { t } = useLanguage();
 const currency = record?.currency ?? '';
 return <Field label={record ? t('Price of 1 {unit} in {currency}', { unit: unitOf(record), currency }) : t('Price per unit')}>
  <FormattedNumberInput value={value ?? 0} displayFractionDigits={quoteFractionDigits(value ?? 0, currency || 'USD')} onValueChange={onChange}/>
 </Field>;
}

/** A price at least twice the market's or under half of it is most likely a total typed as a unit price (1,500 for one
 * USDT), so the market's price shows in red, one short line; it does not stop the trade, which may really have been
 * made at that price. The line sits under the row, never inside it, so the row's controls keep one top. */
function FarPrice({ record, value, market }: { record?: Entry; value: number | null; market?: number | null }) {
 const { t, locale } = useLanguage();
 if (!record || !value || !market || !(value >= market * 2 || value <= market / 2)) return null;
 return <p className="negative trade-price" role="alert">{t('Market price: {price}', { price: formatConvertedQuote(market, record.currency, locale) })}</p>;
}

/** The units given and received, or the money spent: one amount field with its unit in the label. `worked` is the
 * currency of an amount of money the dialog worked out (units × price): it reads like a price, to the currency's minor
 * unit from one up and eight decimals below, while the trade keeps the whole amount. A typed amount shows as typed. */
function Amount({ label, unit, value, limit, worked, onChange }: { label: string; unit: string; value: number; /** The paying side: no more than it holds can be given. */ limit?: Entry; worked?: string; onChange: (value: number) => void }) {
 const { t } = useLanguage();
 const amount = useHoldingAmount();
 return <Field label={`${label} ${unit}`}><FormattedNumberInput value={value} displayFractionDigits={worked ? quoteFractionDigits(value, worked) : undefined} max={limit ? available(limit) : undefined} maxMessage={limit ? t('Only {amount} available', { amount: amount(limit, available(limit)) }) : undefined} onValueChange={onChange}/></Field>;
}

/** A crypto account gives coins, so its empty choice asks for one. */
const coinPlaceholder = (account: HoldingAccount, t: (key: string) => string) => account.kind === 'Crypto' ? t('Select a coin') : undefined;

/** The unit an amount is in: a holding's ticker (SOL), or its name without one; cash by its currency code. */
const unitOf = (record?: Entry) => record ? (isHolding(record) ? holdingTicker(record) ?? record.name : record.currency) : '';

/** Buy: what pays (the account's cash first) and how much; then the coin or share, its price and the units received. */
export function BuyFields({ account, draft, sides, figures, market, sources, held, accounts, locked, change, pickCoin, priceNote }: TradeFieldProps) {
 const { t } = useLanguage();
 const { from, to } = sides;
 const coinLabel = t(account.kind === 'Crypto' ? 'Coin' : 'Stock or ETF (USD-listed)');
 return <>
  <FieldRow><SideSelect label={t('Pay with')} value={draft.from} records={sources} accounts={accounts} disabled={locked} onChange={id => change({ from: id, sent: 0, received: null })}/><Amount label={t('Amount spent')} unit={from?.currency ?? ''} value={draft.sent} limit={from} onChange={sent => change({ sent })}/></FieldRow>
  <Available record={from} sent={draft.sent} onUseAll={sent => change({ sent })}/>
  <FieldRow><Field label={coinLabel} group><InstrumentPicker kind={account.kind === 'Stock' ? 'Stock' : 'Crypto'} label={coinLabel} hideLabel value={draft.coin} firstSymbols={held} disabled={locked} onChange={pickCoin}/></Field><Price record={to} value={figures.toPrice} onChange={toPrice => change({ toPrice, received: null })}/><Amount label={t('Quantity received')} unit={unitOf(to)} value={figures.received} onChange={received => change({ received })}/></FieldRow>
  <FarPrice record={to} value={figures.toPrice} market={market.to}/>
  {priceNote && <p className="muted trade-price" role="status">{priceNote}</p>}
  {from && to && !figures.same && <FieldRow><Amount label={t('Total purchase cost (including fees)')} unit={to.currency} value={draft.cost} onChange={cost => change({ cost })}/></FieldRow>}
 </>;
}

/** Sell: the holding, the units sold and their price; where the money goes and how much arrives. */
export function SellFields({ account, draft, sides, figures, market, sources, cash, accounts, change }: TradeFieldProps) {
 const { t } = useLanguage();
 const { from, to } = sides;
 return <>
  <FieldRow><SideSelect label={t('Sell')} value={draft.from} records={sources} accounts={accounts} placeholder={coinPlaceholder(account, t)} onChange={id => change({ from: id, sent: 0, received: null, value: null, fromPrice: null })}/><Amount label={t('Quantity sold')} unit={unitOf(from)} value={draft.sent} limit={from} onChange={sent => change({ sent, received: null })}/><Price record={from} value={figures.fromPrice} onChange={fromPrice => change({ fromPrice, received: null, value: null })}/></FieldRow>
  <FarPrice record={from} value={figures.fromPrice} market={market.from}/>
  <Available record={from} sent={draft.sent} onUseAll={sent => change({ sent, received: null })}/>
  <FieldRow><SideSelect label={t('Receive into')} value={draft.to} records={cash} accounts={accounts} onChange={id => change({ to: id, received: null })}/><Amount label={t('Net amount received')} unit={to?.currency ?? ''} value={figures.received} worked={workedOut(draft, 'received') ? to?.currency : undefined} onChange={received => change({ received })}/></FieldRow>
  {from && to && !figures.same && <FieldRow><Amount label={t('Net sale proceeds (after fees)')} unit={from.currency} value={figures.value} worked={workedOut(draft, 'value') ? from.currency : undefined} onChange={value => change({ value })}/></FieldRow>}
 </>;
}

/** Swap: the coin given, how many and at what price; the coin received (any coin), at what price and how many. */
export function SwapFields({ draft, sides, figures, market, sources, held, excluded, accounts, locked, change, pickCoin, priceNote }: TradeFieldProps) {
 const { t } = useLanguage();
 const { from, to } = sides;
 return <>
  <FieldRow><SideSelect label={t('Give')} value={draft.from} records={sources} accounts={accounts} placeholder={t('Select a coin')} disabled={locked} onChange={id => change({ from: id, sent: 0, received: null, value: null, fromPrice: null })}/><Amount label={t('Quantity given')} unit={unitOf(from)} value={draft.sent} limit={from} onChange={sent => change({ sent, received: null })}/><Price record={from} value={figures.fromPrice} onChange={fromPrice => change({ fromPrice, received: null })}/></FieldRow>
  <FarPrice record={from} value={figures.fromPrice} market={market.from}/>
  <Available record={from} sent={draft.sent} onUseAll={sent => change({ sent, received: null })}/>
  <FieldRow><Field label={t('Get')} group><InstrumentPicker kind="Crypto" label={t('Get')} hideLabel value={draft.coin} firstSymbols={held} excludedSymbols={[...excluded]} disabled={locked} onChange={pickCoin}/></Field><Price record={to} value={figures.toPrice} onChange={toPrice => change({ toPrice, received: null })}/><Amount label={t('Quantity received')} unit={unitOf(to)} value={figures.received} onChange={received => change({ received })}/></FieldRow>
  <FarPrice record={to} value={figures.toPrice} market={market.to}/>
  {priceNote && <p className="muted trade-price" role="status">{priceNote}</p>}
  {from && to && !figures.same && <FieldRow><Amount label={t('Trade value')} unit={from.currency} value={figures.value} worked={workedOut(draft, 'value') ? from.currency : undefined} onChange={value => change({ value })}/><Amount label={t('Total purchase cost (including fees)')} unit={to.currency} value={draft.cost} onChange={cost => change({ cost })}/></FieldRow>}
 </>;
}
