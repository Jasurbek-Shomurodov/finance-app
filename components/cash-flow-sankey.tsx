"use client";
import { useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { ResponsiveContainer, Sankey, Tooltip } from 'recharts';
import type { LinkProps } from 'recharts/types/chart/Sankey';
import { useLanguage } from '@/components/language-provider';
import { chartSankey, chartTooltip, sankeyFills, sankeyFlowTone, sankeyNodeRadius } from '@/components/presentation-foundation/chart';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { SankeySkeleton } from '@/components/presentation-foundation/loading-placeholder';
import { OperationDetails, OperationRow, operationTitle } from '@/components/cash-flow-operation';
import { accountOperations, operationFlows, type Operation } from '@/lib/cash-flow-operations';
import { useRouter } from 'next/navigation';
import { balanceFlows, withCashBalances } from '@/lib/cash-flow-balance';
import { goalEventsIn, goalFlows } from '@/lib/cash-flow-goal';
import { scheduleFlows, schedulePayments } from '@/lib/cash-flow-schedule';
import { holdingsFlows } from '@/lib/cash-flow-holdings';
import { setFlows, setTransactions } from '@/lib/cash-flow-set';
import { mainFlows } from '@/lib/cash-flow-main';
import { untracedFlows, untracedTransfers } from '@/lib/cash-flow-untraced';
import { interestFlows, mortgageTransactions, paymentFlows, principalFlows, principalPayments } from '@/lib/cash-flow-principal';
import { drillFlows, drillTransactions, type DrillContext, type DrillTarget } from '@/lib/cash-flow-drill';
import { income, type Entry } from '@/lib/finance';
import { formatDate, formatMoney, formatSignedMoney } from '@/lib/format';
import { newestFirstBy, newestRecordFirst } from '@/lib/record-dates';
import { measureLabel, sankeyLabelMargins, sankeyMinWidth } from '@/lib/sankey-labels';
import { categoryName } from '@/lib/transaction-categories';

type Kind = 'income' | 'total' | 'expense' | 'savings' | 'account' | 'holding' | 'debt' | 'untraced';
type Flows = { nodes: ReadonlyArray<{ name: string; kind: Kind; change?: number; balance?: number }>; links: Array<{ source: number; target: number; value: number }> };
const fills: Record<Kind, string> = sankeyFills;

/** A Cash flow Sankey. With `onOpen`, a node it returns true for is a button (click, Enter or Space) that opens its own
 * Sankey, and a tap on a flow opens the node it leads to (or, from a node that cannot open, the one it comes from). */
export function FlowSankey({ flows, currency, onOpen, canOpen }: { flows: Flows; currency: string; onOpen?: (index: number) => void; canOpen?: (index: number) => boolean }) {
 const { t, locale } = useLanguage();
 // Whole amounts, as the tiles show them: each side gets the room its longest label needs.
 // A cash account says what the period did to it, signed, and what it holds, so the one is not read as the other.
 const label = (name: string, value: number, index: number) => {
  const { change, balance } = flows.nodes[index] ?? {};
  return `${name} · ${change === undefined ? formatMoney(value, currency, locale) : formatSignedMoney(change, currency, locale)}${balance === undefined ? '' : ` · ${t('Balance')} ${formatMoney(balance, currency, locale)}`}`;
 };
 // Each side gets exactly the room its longest label needs; on a narrow screen the chart scrolls rather than squeezing its columns.
 const room = sankeyLabelMargins(flows, label, measureLabel);
 const opens = (index: number) => !!onOpen && (canOpen?.(index) ?? true);
 const flowTarget = (index: number) => { const link = flows.links[index]; return !link ? null : opens(link.target) ? link.target : opens(link.source) ? link.source : null; };
 // The container draws nothing until it has measured its width; until then the chart's place shimmers.
 const [measured, setMeasured] = useState(false);
 const height = Math.max(280, flows.nodes.length * 34);
 const measure = (width: number) => { if (width > 0) setMeasured(true); };
 return <div className="cash-flow-sankey" data-measured={measured || undefined}>{!measured && <SankeySkeleton height={height}/>}<ResponsiveContainer width="100%" minWidth={sankeyMinWidth(flows, room)} height={height} onResize={measure}>
  <Sankey data={{ nodes: [...flows.nodes], links: flows.links }} {...chartSankey} margin={{ top: 8, right: room.right, bottom: 8, left: room.left }} link={({ sourceX, targetX, sourceY, targetY, sourceControlX, targetControlX, linkWidth, index }: LinkProps) => {
   const node = flowTarget(index);
   return <path className="sankey-link" data-tone={sankeyFlowTone(flows.nodes[flows.links[index]?.source]?.kind, flows.nodes[flows.links[index]?.target]?.kind)} d={`M${sourceX},${sourceY} C${sourceControlX},${sourceY} ${targetControlX},${targetY} ${targetX},${targetY}`} strokeWidth={Math.max(1, linkWidth)} onClick={node === null ? undefined : () => onOpen!(node)} data-clickable={node === null ? undefined : true}/>;
  }} node={({ x, y, width, height, index, payload }: { x: number; y: number; width: number; height: number; index: number; payload: { name: string; value: number } }) => {
   const kind = flows.nodes[index]?.kind ?? 'expense', left = !flows.links.some(link => link.target === index);
   const open = opens(index) ? () => onOpen!(index) : undefined;
   return <g className="sankey-node" data-clickable={open ? true : undefined} role={open ? 'button' : undefined} tabIndex={open ? 0 : undefined} aria-label={open ? t('Open {name}', { name: payload.name }) : undefined}
    onClick={open} onKeyDown={open ? event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); open(); } } : undefined}>
    <rect x={x} y={y} width={width} height={Math.max(2, height)} rx={sankeyNodeRadius} fill={fills[kind]}/>
    <text x={left ? x - 8 : x + width + 8} y={y + height / 2} dy="0.35em" textAnchor={left ? 'end' : 'start'} className="sankey-label">{label(payload.name, payload.value, index)}</text>
   </g>;
  }}>
   <Tooltip {...chartTooltip} formatter={value => formatMoney(Number(value), currency, locale)}/>
  </Sankey>
 </ResponsiveContainer></div>;
}

/** The transactions under a drill-down Sankey (for Savings, all the period's income and spending), each as it was entered; a tap opens its details. */
function DrillTransactions({ target: shown, context, onOpenRecord, onOpenOperation }: { target: DrillTarget; context: DrillContext; onOpenRecord: (record: Entry) => void; onOpenOperation: (row: Operation) => void }) {
 const { t, locale } = useLanguage();
 // An account's balance lists the account's transactions, as the account does; the period's cash flow lists what Savings
 // does; Not traced lists its transfers.
 const target: DrillTarget = shown.side === 'balance' ? { side: 'account', key: shown.key } : shown.side === 'cashflow' ? { side: 'savings' } : shown;
 const name = context.label ?? t;
 // A debt's principal lists the payments that paid it down: mortgage payments and loan repayments.
 const records = target.side === 'principal' ? principalPayments(target.key, context).flatMap(payment => payment.record ? [payment.record] : [])
  // A mortgage payment lists its own transaction, one tap from its details.
  : target.side === 'payment' ? (context.data.records as Entry[]).filter(record => record.id === target.key)
  : target.side === 'interest' ? mortgageTransactions(target.key, context)
  : target.side === 'schedule' ? schedulePayments(target, context)
  : target.side === 'set' ? setTransactions(target, context) : drillTransactions(target, context);
 // An account also lists its transfers, repayments, buys and sales, in date order among its transactions.
 // A holding account lists its holdings' buys, sales and transfers, once each.
 const operations = target.side === 'holdings' ? [...new Map(target.keys.flatMap(key => accountOperations(key, context)).map(row => [row.id, row])).values()].sort(newestRecordFirst)
  : target.side === 'untraced' ? untracedTransfers(target.key, context).map(item => item.operation) : target.side === 'account' ? accountOperations(target.key, context) : target.side === 'principal' ? accountOperations(target.key, context).filter(row => row.kind === 'repayment' && row.target_id === target.key) : [];
 const rows = [...records.map(record => ({ record, operation: null })), ...operations.map(operation => ({ record: null, operation }))].sort(newestFirstBy(row => row.record ?? row.operation!));
 if (!rows.length) return null;
 return <section className="drill-transactions" aria-label={t('Transactions')}>
  <h3>{t('Transactions')}</h3>
  <ul>{rows.map(({ record, operation }) => {
   if (operation) return <OperationRow key={operation.id} row={operation} account={target.side === 'account' || target.side === 'principal' || target.side === 'untraced' ? target.key ?? '' : ''} context={context} onOpen={onOpenOperation}/>;
   if (!record) return null;
   const incoming = income.includes(record.kind), title = record.name.trim() || categoryName(record, context.data.categories ?? [], t);
   return <li key={record.id}><button type="button" onClick={() => onOpenRecord(record)} aria-label={t('View details for {name}', { name: title })}>
    <span><strong>{target.side === 'merchant' ? formatDate(record.date, locale) : title}</strong><small>{target.side === 'account' || target.side === 'savings' ? `${formatDate(record.date, locale)} · ${name(record.custom_category_id ?? record.kind)}` : target.side === 'merchant' ? name(record.custom_category_id ?? record.kind) : formatDate(record.date, locale)}</small></span>
    <span className={incoming ? 'positive' : undefined}>{`${incoming ? '+' : '−'}${formatMoney(Number(record.amount), record.currency, locale)}`}</span>
   </button></li>;
  })}</ul>
 </section>;
}

/** A goal's additions and withdrawals under its Sankey, as entered in the goal's currency; a tap opens the goal's history
 * on Goals. */
function GoalEvents({ id, context, onOpen }: { id: string; context: DrillContext; onOpen: (target: DrillTarget, title: string) => void }) {
 const { t, locale } = useLanguage();
 const rows = goalEventsIn(id, context);
 if (!rows.length) return null;
 return <section className="drill-transactions" aria-label={t('Activity')}>
  <h3>{t('Activity')}</h3>
  <ul>{rows.map(({ event, currency, source, open }) => {
   const added = Number(event.delta) >= 0, title = t(event.event_type);
   return <li key={event.id}><button type="button" onClick={() => onOpen(open, source || title)} aria-label={t('View details for {name}', { name: title })}>
    <span><strong>{title}</strong><small>{source ? `${formatDate(event.occurred_on, locale)} · ${added ? '←' : '→'} ${source}` : formatDate(event.occurred_on, locale)}</small></span>
    <span className={added ? 'positive' : undefined}>{`${added ? '+' : '−'}${formatMoney(Math.abs(Number(event.delta)), currency, locale)}`}</span>
   </button></li>;
  })}</ul>
 </section>;
}

/** The flows of whatever a dialog Sankey was opened for. */
function flowsFor(target: DrillTarget, title: string, savings: number, context: DrillContext) {
 if (target.side === 'operation') return operationFlows(target.key, context);
 if (target.side === 'principal') return principalFlows(target.key, context);
 if (target.side === 'payment') return paymentFlows(target.key, context);
 if (target.side === 'interest') return interestFlows(target.key, context);
 if (target.side === 'balance') return balanceFlows(target.key, context);
 if (target.side === 'savings') return withCashBalances(drillFlows(target, title, savings, context), context);
 if (target.side === 'cashflow') return mainFlows(context);
 if (target.side === 'goal') return goalFlows(target.key, context);
 if (target.side === 'schedule') return scheduleFlows(target, context);
 if (target.side === 'holdings') return holdingsFlows(target, title, context);
 if (target.side === 'set') return setFlows(target, title, context);
 if (target.side === 'untraced') return untracedFlows(target.key, savings, context);
 return drillFlows(target, title, savings, context);
}

/** The Sankey behind a tapped node, in a dialog over Cash flow: a category by payer or merchant, where the savings went,
 * one account, or one payer, merchant or account; each with its transactions. An account, category or merchant in it opens its own
 * Sankey in the same dialog; Back returns to the one before. A transaction opens its details over it (`onOpenRecord`). */
export function CashFlowDrillDialog({ target, title, period, savings, context, loading = false, onClose, onOpenRecord, onDetails }: { target: DrillTarget; title: string; period: string; savings: number; context: DrillContext;
 /** While the period's records are still being read: the chart and its rows shimmer instead of saying nothing was recorded. */loading?: boolean; onClose: () => void; onOpenRecord?: (record: Entry) => void;
 /** Opens the details of what the dialog was opened for (a schedule's history), over the dialog. */onDetails?: () => void }) {
 const { t } = useLanguage();
 const router = useRouter();
 const [trail, setTrail] = useState([{ target, title }]);
 const current = trail.at(-1)!;
 const flows = flowsFor(current.target, current.title, savings, context);
 // A transaction opens its shared details over the dialog; anything else opens in the dialog, with Back to return.
 const record = (id: string) => (context.data.records as Entry[]).find(item => item.id === id);
 const canOpen = (index: number) => { const open = flows.nodes[index]?.open; return !!open && (open.side !== 'record' || (!!onOpenRecord && !!record(open.key))) && (open.side !== 'details' || !!onDetails); };
 // A page link closes the dialog and opens the page.
 const openNode = (index: number) => {
  const node = flows.nodes[index];
  if (node?.open) go(node.open, node.name);
 };
 function go(open: DrillTarget, name: string) {
  if (open.side === 'link') { onClose(); router.push(open.href); return; }
  if (open.side === 'details') { onDetails?.(); return; }
  if (open.side === 'record') { const found = record(open.key); if (found) onOpenRecord?.(found); return; }
  setTrail([...trail, { target: open, title: name }]);
 }
 return <Dialog open onOpenChange={open => { if (!open) onClose(); }}><DialogContent className="record-dialog cash-flow-drill-dialog" size="xl" aria-describedby={undefined}>
  {trail.length > 1 && <Button type="button" variant="ghost" size="sm" className="cash-flow-drill-back" onClick={() => setTrail(trail.slice(0, -1))}><ArrowLeft aria-hidden="true"/>{t('Back')}</Button>}
  {/* The details of what it was opened for, also when its Sankey has nothing to draw this month. */}
  {onDetails && trail.length === 1 && <Button type="button" variant="outline" size="sm" className="cash-flow-drill-details" onClick={onDetails}>{t('Details')}</Button>}
  <DialogTitle>{current.title} <span className="panel-figure">{period}</span></DialogTitle>
  {loading ? <SankeySkeleton label={t('Loading chart…')} rows={onOpenRecord ? 4 : 0}/> : <>
  {flows.missing > 0 && <p className="partial-total" role="status">{t('Some transactions could not be converted. Current or previous month totals are incomplete.')}</p>}
  {flows.links.length ? <FlowSankey key={trail.length} flows={flows} currency={context.currency} canOpen={canOpen} onOpen={openNode}/> : <p className="budget-left-empty">{t('Nothing recorded in this period.')}</p>}
  {current.target.side === 'operation' && <OperationDetails id={current.target.key} context={context} onOpen={(open, name) => go(open, name)}/>}
  {current.target.side === 'goal' && <GoalEvents id={current.target.key} context={context} onOpen={(open, name) => go(open, name)}/>}
  {onOpenRecord && <DrillTransactions target={current.target} context={context} onOpenRecord={onOpenRecord} onOpenOperation={row => setTrail([...trail, { target: { side: 'operation', key: row.id }, title: operationTitle(row, t) }])}/>}
  </>}
 </DialogContent></Dialog>;
}
