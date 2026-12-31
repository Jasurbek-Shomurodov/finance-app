import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { loadTS } from './helpers/load-ts.mjs';
import { byType, createRenderer, hostModule, stubs, translate } from './helpers/component-tree.mjs';
import { fixClock } from './helpers/fixed-clock.mjs';

const view = loadTS('lib/report-view.ts');
const { rankColor } = loadTS('lib/category-colors.ts');
const { workspaceOwners, demoHousehold } = loadTS('lib/household.ts');
// The records are dated in January of "this year", so the file stands on one day: on the real clock they lay in the
// future in the first days of January and six tests failed.
fixClock();
const { depositToday } = loadTS('lib/deposit-interest.ts');
const today = depositToday(), year = today.slice(0, 4);
const day = n => `${year}-01-${String(n).padStart(2, '0')}`;

test('a Reports link picks a tab, businesses and a cash flow view, and ignores what it does not know', () => {
 assert.deepEqual(view.reportLink('?tab=income&business=b1,b2&business=b3&view=pnl'), { tab: 'income', businesses: ['b1', 'b2', 'b3'], view: 'pnl', mode: 'breakdown' });
 assert.deepEqual(view.reportLink('?view=trends'), { mode: 'trends' });
 assert.deepEqual(view.reportLink('?tab=nope&view=pie'), {});
 // Every report is always listed; tax prep without a business invites adding one (docs/product-map.md).
 assert.deepEqual(view.reportTabs, ['cash_flow', 'spending', 'income', 'tax']);
 assert.deepEqual(view.reportLink('?tab=tax'), { tab: 'tax' });
 const lines = [{ id: 'a', direction: 'income' }, { id: 'b', direction: 'expense' }];
 assert.deepEqual(['cash_flow', 'spending', 'income'].map(tab => view.tabLines(tab, lines).map(line => line.id)), [['a', 'b'], ['b'], ['a']]);
});

test('report names translate built-in categories, keep custom names, and call no business the household', () => {
 const names = view.reportNames([{ id: 'c1', name: 'Pottery', direction: 'expense' }], [{ id: 'b1', name: 'Bakery' }], key => 'T:' + key);
 assert.deepEqual([names.category('c1'), names.category('Charity'), names.icon('c1'), names.icon('Charity'), names.group('Bills')], ['Pottery', 'T:Charity', 'Pottery', 'Charity', 'T:Bills']);
 assert.deepEqual([names.business(null), names.business('household'), names.business('b1'), names.business('gone')], ['T:Household', 'T:Household', 'Bakery', 'T:Business']);
 assert.equal(names.businessRecord('b1').name, 'Bakery');
 const t = (message, values) => translate(message, values);
 assert.equal(view.describeDrill({ direction: 'expense', category: 'c1', business: null }, names, t), 'Pottery · T:Household');
 assert.equal(view.describeDrill({ direction: 'income', categories: ['a', 'b'] }, names, t), '2 categories');
 assert.equal(view.describeDrill({ direction: 'income', merchant: 'Etsy' }, names, t), 'Income · Etsy');
 assert.equal(view.describeDrill({}, names, t), '');
 const groupOf = view.groupFinder(new Map([['Charity', 'Giving']]), [{ id: 'side', name: 'Side gig', direction: 'income' }]);
 assert.deepEqual(['Charity', 'Salary', 'side', 'Living expense'].map(groupOf), ['Giving', 'Income', 'Income', 'Everyday spending']);
 assert.deepEqual(workspaceOwners(null, { shared: 'S', unnamed: 'P' }), []);
 assert.deepEqual(workspaceOwners(demoHousehold, { shared: 'S', unnamed: 'P' }).map(owner => owner.name), ['S', 'Alex', 'Sam']);
});

// The screen with its tabs, against stand-ins for the workspace, the charts and the data reads.
const r = createRenderer();
const ui = stubs();
const sankeys = [], requests = [];
const workspace = { user: { id: 'me' }, demo: true, reload() {}, currency: 'USD', market: null, transactionTools: { data: { splits: [] }, retry() {} }, businessList: [], workspacePreferences: { data: { preferences: [] }, save: async preference => saved.push(preference) }, setViewing: record => viewed.push(record.id), setSankey: request => { sankeys.push(request.title); requests.push(request); }, storedRecord: record => record, household: { state: null }, planning: { data: null, loading: false, error: '' }, budget: { state: { categories: [] } }, readOnly: false, setSettingUpBusinesses: () => setups.push(true) };
const setups = [];
const saved = [], viewed = [];
let search = '', range = { data: null, loading: false, error: '', retry() { range.retried = true; } };
const charts = hostModule({ attributeColor: (attribute, key) => attribute + ':' + key });
const modules = {
 ...ui.modules,
 'lucide-react': hostModule(), '@/components/business-reports': charts, '@/components/cash-flow-report': hostModule(), '@/components/tax-prep-sheet': hostModule(), './business-sankey': hostModule(), './profit-loss-table': hostModule(), '@/components/cash-flow/flow-bars': hostModule(),
 ...Object.fromEntries(['page-header', 'segmented', 'panel-title', 'stat-tile', 'business-filter', 'owner-filter', 'inline-error', 'loading-placeholder', 'screen-skeletons', 'today-button', 'empty-state'].map(name => ['@/components/presentation-foundation/' + name, hostModule()])),
 '@/components/presentation-foundation/chart': hostModule({ intervalLabel: interval => key => `${interval}:${key}` }),
 '@/components/presentation-foundation/tone': { signTone: value => value > 0 ? 'positive' : value < 0 ? 'negative' : undefined },
 '@/components/workspace/workspace-provider': { useWorkspace: () => workspace },
 '@/hooks/use-location-search': { useLocationSearch: () => search },
 '@/hooks/use-report-data': { useRangeData: () => range },
};
const { ReportsScreen } = r.load('components/workspace/screens/reports-screen.tsx', modules);
const salary = { id: 's', name: 'Payroll', kind: 'Salary', currency: 'USD', amount: 3000, date: day(5), frequency: 'Once', shared: true };
const food = { id: 'f', name: 'Market', kind: 'Living expense', currency: 'USD', amount: 400, date: day(6), frequency: 'Once', shared: true };
const sale = { id: 'b', name: 'Bread stall', kind: 'Business income', currency: 'USD', amount: 900, date: day(7), frequency: 'Once', business_id: 'b1', shared: false, member_id: demoHousehold.people[1].id };
const data = (records = [salary, food, sale]) => ({ records, categories: [], goals: [], occurrences: [], activity: [] });
// The fixtures fall in January, so most tests look at the whole year.
function open({ records, businesses = [{ id: 'b1', name: 'Bakery' }], link = '', household = null, interval = 'year' } = {}) {
 search = link;range = { ...range, data: data(records), loading: false, error: '' };
 workspace.businessList = businesses;workspace.household = { state: household };
 r.mount(React.createElement(ReportsScreen));
 search = '';
 if (interval && r.all(node => node.type === 'Segmented' && node.props.label === 'Interval').length) r.fire(r.find(node => node.type === 'Segmented' && node.props.label === 'Interval'), 'onChange', interval);
}
const header = () => r.find(byType('PageHeader'));
const switchTab = tab => r.fire(header().props.tabs, 'onChange', tab);
const segmented = label => r.find(node => node.type === 'Segmented' && node.props.label === label);
const pick = (label, value) => r.fire(segmented(label), 'onChange', value);
const tile = label => r.find(node => node.type === 'StatTile' && node.props.label === label).props;

test('Cash flow totals the period and switches between flow, profit and loss and trends', () => {
 open({ interval: null });
 const thisMonth = today.slice(5, 7) === '01';
 assert.equal(tile('Income').value, thisMonth ? '$3,900' : '$0', 'the page opens on this month');
 pick('Interval', 'year');
 assert.deepEqual(header().props.tabs.props.options.map(option => option.value), ['cash_flow', 'spending', 'income', 'tax']);
 assert.deepEqual([tile('Income').value, tile('Expenses').value, tile('Net income').value, tile('Net income').tone], ['$3,900', '$400', '$3,500', 'positive']);
 assert.ok(r.find(byType('BusinessSankeyChart')).props.data.links.length > 0);
 pick('Report view', 'pnl');
 assert.equal(r.find(byType('ProfitLossTable')).props.breakdown, 'category');
 assert.deepEqual(r.find(byType('ProfitLossTable')).props.columns.map(column => column.key), ['period', 'previous'], 'a year compares with the year before; its year to date is the year itself');
 pick('Rows', 'group');
 assert.equal(r.find(byType('ProfitLossTable')).props.breakdown, 'group');
 pick('Report view', 'trends');
 assert.equal(r.find(byType('TrendChart')).key, 'totals');
 pick('Chart type', 'stacked');pick('Interval', 'quarter');
 const stacked = r.find(byType('TrendChart')).props;
 assert.equal(stacked.stacked, true);assert.equal(stacked.interval, 'quarter');
 assert.ok(stacked.rows.every(row => row.expenses <= 0), 'stacked expenses draw below the line');
 pick('Series', 'business');
 assert.deepEqual(r.find(byType('TrendChart')).props.series.map(series => series.label), ['Household', 'Bakery']);
 assert.equal(r.all(byType('ReportSummary'))[0].props.mixed, true);
});

test('a chart click narrows the transactions, and changing a filter shows them all again', () => {
 open();
 r.fire(r.find(byType('BusinessSankeyChart')), 'onDrill', { direction: 'expense', category: 'Living expense' });
 let list = r.find(byType('ReportTransactions')).props;
 assert.equal(list.label, 'Living expense');assert.deepEqual(list.lines.map(line => line.id), ['f']);
 const first = r.find(byType('ReportTransactions')).key;
 r.fire(r.find(byType('BusinessSankeyChart')), 'onDrill', { direction: 'expense', category: 'Living expense' });
 assert.notEqual(r.find(byType('ReportTransactions')).key, first, 'a second press on the same part answers again');
 r.fire(r.find(byType('BusinessSankeyChart')), 'onDrill', { business: 'b1' });
 assert.deepEqual(sankeys, [], 'a chart click only narrows: the list below is its history, no Sankey opens');
 // Net income is the one part with no transactions of its own: it opens where the money went, for the report's period.
 r.fire(r.find(byType('BusinessSankeyChart')), 'onDrill', { savings: 3500 });
 assert.deepEqual(requests.at(-1) && { ...requests.at(-1), months: requests.at(-1).months.length }, { target: { side: 'savings' }, title: 'Net income', month: today.slice(0, 7), months: Number(today.slice(5, 7)), period: requests.at(-1).period, savings: 3500, scope: undefined, ready: requests.at(-1).ready });
 assert.equal(requests.at(-1).ready.throughToday, true, 'the dialog opens from what the report has read, which runs to today');
 assert.ok(requests.at(-1).period, 'a year names its range');
 assert.notEqual(r.find(byType('ReportTransactions')).props.label, 'Net income', 'the list keeps what it showed');
 assert.equal(requests.at(-1).scope, undefined, 'the whole household: every flow counts');
 sankeys.length = 0;
 r.fire(r.find(byType('ReportTransactions')), 'onOpen', list.lines[0]);
 assert.deepEqual(viewed, ['f']);
 r.fire(r.find(byType('BusinessFilter')), 'onChange', ['b1']);
 list = r.find(byType('ReportTransactions')).props;
 assert.equal(list.label, null);assert.deepEqual(list.lines.map(line => line.id), ['b']);
 // One business in view: only its own income and spending count, and the title says whose net income it is.
 r.fire(r.find(byType('BusinessSankeyChart')), 'onDrill', { savings: 900 });
 assert.deepEqual(sankeys, ['Net income · Bakery']);
 const { scope } = requests.at(-1);
 assert.deepEqual([scope.keep(sale, 'b'), scope.keep(salary, 's'), scope.keep(null, 'loose'), scope.whole], [true, false, false, false]);
 // The business's own Net profit node: that business alone, whatever else is in view.
 r.fire(r.find(byType('BusinessFilter')), 'onChange', []);
 r.fire(r.find(byType('BusinessSankeyChart')), 'onDrill', { savings: 900, business: 'b1' });
 assert.equal(sankeys.at(-1), 'Net profit · Bakery');
 assert.deepEqual([requests.at(-1).scope.keep(sale, 'b'), requests.at(-1).scope.keep(salary, 's')], [true, false]);
 r.fire(r.find(byType('BusinessFilter')), 'onChange', ['b1']);
 assert.equal(tile('Income').value, '$900');
 r.fire(r.find(byType('ReportTransactions')), 'onClear');
});

test('Spending and Income break down by category, group, merchant or business, as bars, a donut or trends', () => {
 open();
 switchTab('spending');
 assert.deepEqual([tile('Total spending').value, tile('Transactions').value], ['$400', '1']);
 assert.deepEqual(r.find(byType('BreakdownDonut')).props.items.map(item => item.key), ['Living expense']);
 assert.equal(r.find(byType('BreakdownDonut')).props.label('Living expense'), 'Living expense', 'the donut is the default view');
 r.fire(r.find(byType('BreakdownDonut')), 'onSelect', 'Living expense');
 assert.equal(r.find(byType('ReportTransactions')).props.label, 'Living expense');
 switchTab('income');
 assert.equal(tile('Total income').tone, 'positive');
 assert.equal(r.all(byType('ReportSummary'))[0].props.mixed, false);
 pick('Chart type', 'bars');
 const drills = {};
 for (const attribute of ['group', 'merchant', 'business']) {
  pick('Group by', attribute);
  const bars = r.find(byType('ShareBars'));
  drills[attribute] = bars.props.items.map(item => item.key);
  r.fire(bars, 'onSelect', bars.props.items[0].key);
 }
 assert.deepEqual(drills, { group: ['Income'], merchant: ['Payroll', 'Bread stall'], business: ['household', 'b1'] });
 assert.equal(r.find(byType('ReportTransactions')).props.label, 'Income · Household');
 pick('Group by', 'merchant');
 const colorKey = r.find(byType('ShareBars')).props.colorKey;
 assert.deepEqual(['Payroll', 'Bread stall'].map(colorKey), [rankColor(0), rankColor(1)], 'merchants take colours by their place in the breakdown');
 pick('Group by', 'business');
 pick('Chart type', 'donut');
 assert.equal(r.find(byType('BreakdownDonut')).props.colorOf('other'), 'var(--muted-foreground)');
 r.fire(r.find(byType('BreakdownDonut')), 'onSelect', 'b1');
 assert.equal(r.find(byType('ReportTransactions')).props.label, 'Income · Bakery');
 pick('Report view', 'trends');
 assert.ok(r.find(byType('TrendChart')).props.series.length > 0);
});

test('a link opens a tab, a business and a view; tax prep needs a business', () => {
 open({ link: '?tab=cash_flow&business=b1&view=trends' });
 assert.equal(r.find(byType('BusinessFilter')).props.value[0], 'b1');
 assert.ok(r.find(byType('TrendChart')));
 open({ link: '?tab=tax', businesses: [] });
 assert.equal(header().props.tabs.props.value, 'tax', 'tax prep is always listed');
 assert.deepEqual(header().props.tabs.props.options.map(option => option.value), ['cash_flow', 'spending', 'income', 'tax']);
 assert.equal(r.all(byType('BusinessFilter')).length, 0);
 assert.equal(r.all(byType('TaxPrepSheet')).length, 0, 'no business, no tax sheet');
 const invite = r.find(byType('EmptyState'));
 assert.equal(invite.props.title, 'No businesses yet.');
 r.fire(r.find(node => node.type === ui.Button, [invite]), 'onClick');
 assert.deepEqual(setups, [true], 'the invitation opens business setup');
 workspace.readOnly = true;r.update();
 assert.equal(r.all(node => node.type === ui.Button, [r.find(byType('EmptyState'))]).length, 0, 'a read-only member is not offered setup');
 workspace.readOnly = false;
});

test('the period is a month, quarter or year the arrows move, and loading or failed reads show their state', () => {
 open({ interval: null });
 const label = () => r.find(node => node.type === 'strong' && node.props.className === 'budget-period').props.children;
 const step = name => r.find(node => node.type === ui.Button && node.props['aria-label'] === name);
 assert.equal(label(), `month:${today.slice(0, 7)}`);
 assert.equal(step('Next month').props.disabled, true, 'the future has nothing to show');
 r.fire(step('Previous month'), 'onClick');
 assert.notEqual(label(), `month:${today.slice(0, 7)}`);
 assert.equal(step('Next month').props.disabled, false);
 r.fire(r.find(byType('TodayButton')), 'onClick');
 assert.equal(label(), `month:${today.slice(0, 7)}`);
 pick('Interval', 'quarter');
 assert.match(label(), new RegExp(`^quarter:${year}-Q[1-4]$`));
 r.fire(step('Previous quarter'), 'onClick');
 pick('Interval', 'year');
 assert.equal(step('Previous year').props['aria-label'], 'Previous year');
 pick('Report view', 'trends');
 assert.equal(r.find(byType('TrendChart')).props.interval, 'year', 'trends follow the page interval');
 range = { ...range, loading: true };r.update();
 assert.ok(r.find(byType('ReportsSkeleton')));
 range = { ...range, loading: false, error: 'Could not load records.' };r.update();
 r.fire(r.find(byType('InlineError')), 'onRetry');
 assert.equal(range.retried, true);
});

test('an amount no rate converts blanks only the period it falls in, and Trends say they leave it out', () => {
 const lastYear = { ...food, id: 'old', currency: 'XYZ', day_rates: null, date: `${Number(year) - 1}-03-01` };
 open({ records: [salary, food, lastYear] });
 assert.notEqual(tile('Income').value, '—', 'last year is not this period');
 assert.equal(r.all(node => node.type === 'p' && String(node.props.children).includes('left out')).length, 0);
 assert.equal(r.all(node => node.props?.role === 'status').length, 0);
 pick('Report view', 'trends');
 assert.equal(r.all(node => node.props?.role === 'status').length, 1, 'the trend window holds it');
 open({ records: [salary, food, { ...lastYear, date: day(8) }] });
 assert.equal(tile('Income').value, '—');
 assert.equal(tile('Net income').value, '—');
});

test('splits that failed to load stop the report instead of counting split spending whole', () => {
 open();
 workspace.transactionTools = { data: { splits: [] }, loading: false, error: 'Could not load transaction tools.', retry() { workspace.transactionTools.retried = true; } };
 r.update();
 r.fire(r.find(byType('InlineError')), 'onRetry');
 assert.equal(workspace.transactionTools.retried, true);
 workspace.transactionTools = { data: { splits: [] }, loading: true, error: '', retry() {} };
 r.update();
 assert.ok(r.find(byType('ReportsSkeleton')));
 workspace.transactionTools = { data: { splits: [] }, retry() {} };
});

test('in a shared household reports filter by owner', () => {
 open({ household: demoHousehold });
 const owners = r.find(byType('OwnerFilter'));
 assert.deepEqual(owners.props.owners.map(owner => owner.name), ['Shared', 'Alex', 'Sam']);
 r.fire(owners, 'onChange', [demoHousehold.people[1].id]);
 assert.deepEqual(r.find(byType('ReportTransactions')).props.lines.map(line => line.id), ['b']);
});

test('tax prep reads its own year for one business and keeps sample settings in the sample workspace', async () => {
 open();
 switchTab('tax');
 assert.equal(r.all(byType(ui.NativeSelect)).length, 0, 'tax prep has its own period');
 const sheet = () => r.find(byType('TaxPrepSheet')).props;
 assert.equal(sheet().business, 'b1');assert.deepEqual(sheet().lines.map(line => line.id), ['b']);
 assert.equal(sheet().years[0], Number(year));
 assert.ok(sheet().categories.some(category => category.key === 'Living expense') && !sheet().categories.some(category => category.key === 'Salary'));
 await sheet().onSettings({ lines: [] });r.update();
 assert.deepEqual(sheet().settings, { lines: [] });assert.deepEqual(saved, []);
 workspace.demo = false;r.update();
 await sheet().onSettings({ lines: ['x'] });
 assert.deepEqual(saved, [{ key: 'tax_lines', data: { lines: ['x'] } }]);
 workspace.demo = true;r.update();
 r.fire(r.find(byType('TaxPrepSheet')), 'onYear', Number(year) - 1);r.fire(r.find(byType('TaxPrepSheet')), 'onPeriod', 'q1');
 assert.deepEqual(sheet().lines, []);
 range = { ...range, loading: true };r.update();
 assert.ok(r.find(byType('TaxPrepSkeleton')));
 range = { ...range, loading: false, error: 'Could not load records.' };r.update();
 assert.ok(r.find(byType('InlineError')));
 range = { ...range, error: '' };
});

test('report data comes from the sample workspace, or from a read of the range for a signed-in person', () => {
 const reads = [];
 const own = { data: data([food]), initialLoading: true, error: 'remote', retry: () => 'retried' };
 const hooks = createRenderer();
 let current = { ...workspace, demo: true, planning: { data: data([salary]), loading: false, error: '' } };
 const { useRangeData } = hooks.load('hooks/use-report-data.ts', {
  '@/components/workspace/workspace-provider': { useWorkspace: () => current },
  '@/hooks/use-owner-resource': { useOwnerResource: (url, user, live) => { reads.push([url, live]); return own; } },
 });
 let result;
 const Probe = () => { result = useRangeData({ from: '2025-01-01', to: '2026-03-31' }); return null; };
 hooks.mount(React.createElement(Probe));
 assert.deepEqual(result.data.records.map(record => record.id), ['s']);assert.equal(result.loading, false);
 assert.equal(result.retry(), undefined);
 assert.match(reads[0][0], /scope=budget&month=2026-03&from=2025-01/);assert.equal(reads[0][1], false);
 current = { ...current, demo: false };
 hooks.mount(React.createElement(Probe));
 assert.deepEqual([result.data.records[0].id, result.loading, result.error, result.retry()], ['f', true, 'remote', 'retried']);
});
