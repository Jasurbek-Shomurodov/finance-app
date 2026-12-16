import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { byType, createRenderer, hostModule, stubs, text } from './helpers/component-tree.mjs';

// Assets & investments: a tap on the allocation list lands where that kind is (CR 2026-10-23, items 23 and 51).
const scrolled = [];
const r = createRenderer({ attach: element => element.type === 'section' ? { scrollIntoView: () => scrolled.push(element.props.className) } : null });
const ui = stubs();
globalThis.window ??= {};
globalThis.window.matchMedia ??= () => ({ matches: true });
const AssetCard = Object.assign(({ record, fact, detailsLabel, children }) => React.createElement('article', { 'data-id': record.id, detailsLabel }, fact?.value, children), { displayName: 'AssetCard' });
const AllocationDonut = Object.assign(() => null, { displayName: 'AllocationDonut' });
const foundation = Object.fromEntries(['count', 'inline-error', 'loading-placeholder', 'partial-total', 'empty-state', 'animated-money', 'segmented', 'pagination'].map(name => ['@/components/presentation-foundation/' + name, hostModule()]));
const { AssetDashboard } = r.load('components/asset-dashboard.tsx', { ...ui.modules, ...foundation, '@/components/presentation-foundation/asset-card': { AssetCard }, '@/components/charts-lazy': { AllocationDonut }, 'next/link': hostModule(), 'lucide-react': hostModule(), '@/components/ui/dropdown-menu': hostModule() });
const entry = (id, kind, amount, extra = {}) => ({ id, name: id, kind, currency: 'USD', amount, quantity: 1, cost: 0, rate: 0, date: '2026-10-01', frequency: 'Once', notes: '', ...extra });
const market = { rates: {}, fx: null, quotes: {}, errors: {}, stocksConfigured: false };
const broker = { id: 'broker', name: 'Broker', kind: 'Stock', currency: 'USD' };
const records = [entry('Savings', 'Deposit', 1000), entry('AAA', 'Stock', 100, { quantity: 2 }), entry('BBB', 'Stock', 50, { holding_account_id: 'broker' }), entry('Broker cash', 'Cash', 20, { holding_account_id: 'broker' })];
const props = { accounts: [broker], accountsLoading: false, accountsError: '', onRetryAccounts() {}, onAddHolding() {}, records, currency: 'USD', market, worth: { holdings: 0, cash: 0, receivable: 0, totalAssets: 0, totalDebt: 0, netWorth: 0, netLending: 0 }, forecast: {}, forecastReady: true, loading: false, demo: false, onAdd() {}, onEdit() {}, onTrack() {}, onDelete() {}, quoteLabel: () => '' };
const option = kind => r.find(node => node.props?.className === 'allocation-option' && node.props['aria-pressed'] !== undefined && node.children.some(child => typeof child === 'object' && child.children.includes(kind)));

test('the allocation list shows every kind; a kind held only in accounts scrolls to the accounts, a loose one filters the assets below', () => {
 r.mount(React.createElement(AssetDashboard, props));
 assert.deepEqual(r.find(byType(AllocationDonut)).props.slices.map(slice => [slice.kind, slice.amount]), [['Deposit', 1000], ['Stock', 250], ['Cash', 20]], 'the donut and list still split everything held, the account’s holdings included');
 r.fire(option('Deposit'), 'onClick');
 assert.deepEqual(scrolled, ['asset-account-section'], 'a deposit is an account card: no empty "0 of 1 assets" filter');
 assert.equal(r.find(byType('Segmented')).props.value, 'all');
 r.fire(option('Stock'), 'onClick');
 assert.deepEqual(scrolled, ['asset-account-section', 'asset-holdings']);
 assert.equal(r.find(byType('Segmented')).props.value, 'Stock');
 assert.equal(option('Stock').props['aria-pressed'], true);
 // The donut's slice does the same as the row.
 r.fire(r.find(byType(AllocationDonut)), 'onSelect', 'Cash');
 assert.equal(scrolled.at(-1), 'asset-account-section', 'cash held in a brokerage account is on the account card');
});

test('a link that names a kind opens Holdings on it once the records are in: filtered, or at the accounts that hold it', () => {
 scrolled.length = 0;
 r.mount(React.createElement(AssetDashboard, { ...props, loading: true, openKind: 'Stock' }));
 assert.equal(r.find(byType('Segmented')).props.value, 'all', 'nothing is chosen from records still loading');
 r.mount(React.createElement(AssetDashboard, { ...props, openKind: 'Stock' }));
 assert.equal(r.find(byType('Segmented')).props.value, 'Stock');
 assert.equal(scrolled.at(-1), 'asset-holdings');
 // Clearing the filter holds: the same link is not applied a second time.
 r.fire(r.find(byType('Segmented')), 'onChange', 'all');
 assert.equal(r.find(byType('Segmented')).props.value, 'all');
 r.mount(React.createElement(AssetDashboard, { ...props, openKind: 'Cash' }));
 assert.equal(scrolled.at(-1), 'asset-account-section', 'a kind held only in accounts lands on them, never on an empty filter');
});

test('an account card’s Holdings count is the list and total under it, cash rows included', () => {
 r.mount(React.createElement(AssetDashboard, props));
 const card = r.find(node => node.type === 'article' && node.props['data-id'] === 'broker');
 // The count sits beside the Holdings heading over the list (14 December 2026).
 assert.equal(card.props.detailsLabel.props.children[1].props.value, 2, 'the stock and the cash balance held in the account');
});

test('kinds under 2% fold into one Other kinds row once there are three, and open when one of them is chosen', () => {
 const { AssetAllocationList, foldAllocation } = r.load('components/asset-allocation-list.tsx', { ...ui.modules, ...foundation });
 const groups = [['Property', 900], ['Stock', 70], ['Bond', 15], ['Vehicle', 10], ['Valuables', 5]].map(([kind, amount]) => ({ kind, amount }));
 assert.deepEqual(foldAllocation(groups, 1000).folded.map(group => group.kind), ['Bond', 'Vehicle', 'Valuables']);
 assert.deepEqual(foldAllocation(groups.slice(0, 4), 995).folded, [], 'two small kinds stay in the list');
 assert.deepEqual(foldAllocation(groups, 0), { lead: groups, folded: [] });
 const picked = [];
 const mount = (selected, extra = {}) => r.mount(React.createElement(AssetAllocationList, { groups, total: 1000, currency: 'USD', loading: false, selected, onSelect: kind => picked.push(kind), ...extra }));
 mount('all');
 const other = () => r.find(node => node.type === 'details');
 assert.equal(other().props.open, undefined);
 assert.match(text(r.find(node => node.type === 'summary')), /Other kinds/);
 assert.equal(r.all(node => node.props?.className === 'allocation-option').length, 5, 'every kind keeps its own row, inside the fold or out');
 r.find(node => node.props?.className === 'allocation-option' && text(node).includes('Vehicle')).props.onClick();
 assert.deepEqual(picked, ['Vehicle']);
 mount('Vehicle');assert.equal(other().props.open, true);
 mount('all', { loading: true });assert.match(text(r.find(node => node.type === 'summary')), /—/);
 mount('all', { groups: groups.slice(0, 2), total: 0 });assert.equal(r.all(node => node.type === 'details').length, 0);
});
