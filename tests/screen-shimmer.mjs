import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// Rule (docs/agents/interface.md, Shimmer follows the screen): a screen's loading shimmer shows the loaded page's blocks
// in the same order and classes, so nothing jumps when records arrive. Change a screen, change its shimmer with it.
const read = path => fs.readFileSync(path, 'utf8');
const skeletons = read('components/presentation-foundation/screen-skeletons.tsx');
const placeholders = read('components/presentation-foundation/loading-placeholder.tsx');
const screen = read('components/workspace/screens/cash-flow-screen.tsx');
const preview = read('components/cashflow-preview.tsx');
const report = read('components/cash-flow-report.tsx');

const body = (source, name) => {
 const start = source.indexOf(`export function ${name}`);
 assert.ok(start >= 0, `${name} is defined`);
 const end = source.indexOf('\nexport ', start + 1);
 return source.slice(start, end < 0 ? undefined : end);
};
const inOrder = (source, marks, what) => {
 const at = marks.map(mark => source.indexOf(mark));
 at.forEach((position, index) => assert.ok(position >= 0, `${what}: ${marks[index]} is drawn`));
 at.forEach((position, index) => index && assert.ok(position > at[index - 1], `${what}: ${marks[index]} comes after ${marks[index - 1]}`));
};

test('Cash flow shimmer draws the Overview blocks in the page order', () => {
 inOrder(screen, ['<CashFlowMonthBar', '<MonthlyReview', '<CashFlowReport', 'below={<CashflowPreview', '<StillToComeSkeleton/>', '<StillToCome '], 'the screen');
 inOrder(body(skeletons, 'CashFlowSkeleton'), ['cashflow-month-bar', 'cashflow-summary', '<CashFlowReportSkeleton'], 'the shimmer');
 assert.match(skeletons, /'\/income-expenses': label => <CashFlowSkeleton label=\{label\} monthBar\/>/, 'the drawer shimmer includes the month bar the screen draws first');
 assert.match(screen, /<CashFlowSkeleton label=\{t\("Loading your workspace…"\)\}\/>/, 'inside the screen the real month bar is already there');
});

test('the report shimmer is the two columns: the bars over Income this month, beside Where the month went over Still to come', () => {
 // Cash flow shows one month; every other period is on Reports (docs/product-map.md), so neither the report nor its
 // shimmer draws a Period switch above the grid.
 const columns = ['cash-flow-report-grid', 'cash-flow-column', 'cash-flow-below', 'cash-flow-column', 'cash-flow-aside'];
 const after = (source, marks, what) => marks.reduce((from, mark) => { const at = source.indexOf(mark, from); assert.ok(at >= 0, `${what}: ${mark} comes next`); return at + mark.length; }, 0);
 const loaded = report.slice(report.indexOf('export function CashFlowReport'));
 after(loaded, columns, 'the report');
 inOrder(loaded, ['{below}', '{aside}', '<TrendPanel', '<WherePanel'], 'the report');
 assert.match(report, /remote\.initialLoading\) return <CashFlowReportSkeleton/);
 after(body(placeholders, 'CashFlowReportSkeleton'), ['cash-flow-report', 'cash-flow-report-grid', 'cash-flow-column', 'cash-flow-trend', 'cash-flow-chart', 'cash-flow-below', '<CashflowPreviewSkeleton', 'cash-flow-column', 'cash-flow-where', 'cash-flow-aside', '<StillToComeSkeleton'], 'the report shimmer');
 assert.doesNotMatch(report, /cash-flow-report-tools/, 'the report has no Period switch');
 assert.doesNotMatch(body(placeholders, 'CashFlowReportSkeleton'), /cash-flow-report-tools/, 'so its shimmer draws none');
});

test('Income this month and Still to come shimmer as their own cards; budget, mortgages and watchlists belong to Spending', () => {
 assert.match(preview, /return <section className="panel cashflow-income-preview">/);
 assert.doesNotMatch(preview, /\{budget\}|\{mortgages\}|\{watchlists\}|\{closing\}/, 'Overview does not repeat the Spending tab, and Still to come sits under Where the month went');
 assert.match(body(placeholders, 'CashflowPreviewSkeleton'), /className="panel cashflow-income-preview"/);
 assert.match(body(placeholders, 'StillToComeSkeleton'), /className="panel cashflow-still-to-come"/);
 for (const name of ['CashflowPreviewSkeleton', 'StillToComeSkeleton']) assert.doesNotMatch(body(placeholders, name), /dashboard-budget|monthly-mortgage-payments|tools-panel/);
 // One column (a narrow page, or the Sankey at full width) keeps the page order: bars, where it went, income, still to come.
 const css = read('app/styles/accounts-cash-flow.css');
 for (const scope of ['.cash-flow-report-grid[data-view=sankey]', '@container content (max-width:900px){.cash-flow-report-grid']) assert.ok(css.includes(scope), scope);
 assert.match(css, /\.cash-flow-report-grid \.cash-flow-where\{order:1\}\.cash-flow-report-grid \.cash-flow-below\{order:2\}\.cash-flow-report-grid \.cash-flow-aside\{order:3\}/);
});

test('Still to come opens Recurring at its real route', () => {
 const routes = read('components/workspace/navigation.ts');
 assert.match(routes, /label: 'Recurring'.*path: '\/upcoming'/);
 assert.match(read('components/cash-flow/still-to-come.tsx'), /<DrawerLink href="\/upcoming">/);
});

test('Cash flow tabs other than Overview shimmer in their own layout, not a generic panel', () => {
 assert.match(screen, /<CashFlowTabSkeleton label=\{t\("Loading your workspace…"\)\} tab=\{tab\}\/>/);
 const tabs = body(skeletons, 'CashFlowTabSkeleton');
 inOrder(tabs, ['cashflow-summary', "tab === 'Spending'", '{summary}', 'monthly-mortgage-payments', 'dashboard-budget', 'tools-panel'], 'the Spending tab, as the screen draws mortgages, budget and watchlists');
 inOrder(screen, ["tab==='Spending'&&mortgages", "tab==='Spending'&&budgetCard", "tab==='Spending'&&watchlists"], 'the Spending tab');
});

test('the drawer shimmer draws the dashboard in the saved card order', async () => {
 const { savedDashboardColumns, defaultDashboardLayout } = await import('../lib/dashboard-layout.ts');
 assert.deepEqual(savedDashboardColumns([]), { left: [...defaultDashboardLayout.columns.left], right: [...defaultDashboardLayout.columns.right] });
 const saved = { columns: { left: [...defaultDashboardLayout.columns.right], right: [...defaultDashboardLayout.columns.left] }, hidden: [defaultDashboardLayout.columns.left[0]] };
 const columns = savedDashboardColumns([{ key: 'other', data: {} }, { key: 'dashboard', data: saved }]);
 assert.deepEqual(columns.left, saved.columns.left);
 assert.deepEqual(columns.right, saved.columns.right.filter(card => !saved.hidden.includes(card)), 'hidden cards are not drawn');
});

test('every drawer destination has its own shimmer, and each in-screen skeleton is the same component', () => {
 const routes = [...read('components/workspace/navigation.ts').matchAll(/path: '([^']+)'/g)].map(match => match[1]);
 for (const route of routes) assert.match(skeletons, new RegExp(`'${route}': \\(?label`), route);
 for (const [file, name] of [['transactions', 'TransactionsSkeleton'], ['reports', 'ReportsSkeleton'], ['budget', 'BudgetSkeleton'], ['upcoming', 'RecurringSkeleton'], ['goals', 'GoalsSkeleton'], ['assets', 'InvestmentsSkeleton'], ['loans-debts', 'LoansSkeleton'], ['cash-flow', 'CashFlowSkeleton']])
  assert.match(read(`components/workspace/screens/${file}-screen.tsx`), new RegExp(`<${name} `), `${file} loads in the drawer's shape`);
});

test('Payouts & alerts shimmers as its own two panels, in the screen and while the view waits for history', () => {
 const view = read('components/performance/payouts-alerts-view.tsx');
 const tabs = read('components/presentation-foundation/tab-skeletons.tsx');
 const assets = read('components/workspace/screens/assets-screen.tsx');
 inOrder(view.slice(view.indexOf('export function PayoutsAlertsView')), ['className="performance"', 'performance-columns', '<PayoutCalendar', '<PriceAlerts'], 'the view');
 inOrder(read('components/performance/payout-calendar.tsx'), ['className="panel"', 'payout-months', 'perf-list'], 'Expected payouts');
 inOrder(read('components/performance/price-alerts.tsx'), ['className="panel"', 'perf-list', 'alert-form'], 'Price alerts');
 inOrder(body(tabs, 'PayoutsAlertsSkeleton'), ['className="performance"', 'performance-columns', 'payout-months', 'perf-list', 'rounded-full', 'alert-form'], 'the shimmer: payouts, then the alerts with their status badge, then the add form');
 assert.match(view, /if \(!history\) return <PayoutsAlertsSkeleton label=\{t\('Loading history…'\)\}\/>/);
 assert.match(assets, /view === 'payouts'[^\n]*workspaceLoading \? <PayoutsAlertsSkeleton /, 'the tab never falls back to a generic panel');
 assert.doesNotMatch(assets, /PanelSkeleton/);
 assert.equal(read('components/presentation-foundation/page-heading-skeleton.tsx').match(/'\/assets': \{ tabs: \[([^\]]*)\]/)[1].split(',').length, 5, 'the heading shimmer reserves all five Investments tabs, Recent activity included');
});
