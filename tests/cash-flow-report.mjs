import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { loadTS } from './helpers/load-ts.mjs';
import { createRenderer, hostModule, language, text } from './helpers/component-tree.mjs';
const { formatMonthYear } = loadTS('lib/format.ts');
const { periodMonths, partialBar, cashFlowReport, sankeyFlows, trendMonths, trendBarsBy, trendTotals, barsSinceFirstRecord, recentWindow, topShares, otherShareKey } = loadTS('lib/cash-flow-report.ts');

const record = (id, name, kind, amount, date, extra = {}) => ({ id, name, kind, currency: 'USD', amount, quantity: 1, cost: 0, rate: 0, date, frequency: 'Once', notes: '', ...extra });

test('report periods cover the calendar month, quarter or year up to the chosen month', () => {
 assert.deepEqual(periodMonths('2026-08', 'month'), ['2026-08']);
 assert.deepEqual(periodMonths('2026-08', 'quarter'), ['2026-07', '2026-08']);
 assert.deepEqual(periodMonths('2026-03', 'quarter'), ['2026-01', '2026-02', '2026-03']);
 assert.deepEqual(periodMonths('2026-03', 'year'), ['2026-01', '2026-02', '2026-03']);
 assert.deepEqual(trendMonths('2026-03', 'month'), ['2025-04', '2025-05', '2025-06', '2025-07', '2025-08', '2025-09', '2025-10', '2025-11', '2025-12', '2026-01', '2026-02', '2026-03']);
});

test('the income and spending chart follows the period: twelve months, four quarters or two years', () => {
 assert.equal(trendMonths('2026-10', 'quarter')[0], '2026-01', 'three whole quarters before the current one');
 assert.equal(trendMonths('2026-10', 'year')[0], '2025-01', 'the whole year before the current one');
 assert.ok(trendMonths('2026-12', 'year').length <= 24, 'inside what the planning read allows');
 assert.equal(trendMonths('2026-10', 'year').at(-1), '2026-10', 'never past the chosen month');
 const series = trendMonths('2026-10', 'quarter').map((month, index) => ({ month, income: 100, expenses: index, missing: 0 }));
 assert.deepEqual(trendBarsBy(series, 'quarter'), [{ period: '2026-Q1', income: 300, expenses: 3, missing: 0 }, { period: '2026-Q2', income: 300, expenses: 12, missing: 0 }, { period: '2026-Q3', income: 300, expenses: 21, missing: 0 }, { period: '2026-Q4', income: 100, expenses: 9, missing: 0 }]);
 assert.deepEqual(trendBarsBy(series, 'year'), [{ period: '2026', income: 1000, expenses: 45, missing: 0 }]);
 assert.equal(trendBarsBy(series, 'month').length, 10);
});

test('cash flow totals, savings rate and shares by category and merchant, in the display currency', () => {
 const data = { categories: [{ id: 'tips', name: 'Tips', direction: 'income' }, { id: 'pets', name: 'Pets', direction: 'expense' }], activity: [], investmentLinks: [], records: [
  record('a', 'Payroll', 'Salary', 3000, '2026-08-05'), record('b', 'Cafe', 'Other income', 100, '2026-08-07', { custom_category_id: 'tips' }),
  record('c', 'Market', 'Living expense', 600, '2026-08-08'), record('d', 'Market', 'Living expense', 400, '2026-07-08'), record('e', 'Vet', 'Other expense', 12500000, '2026-08-09', { currency: 'UZS', custom_category_id: 'pets' }),
  record('f', 'Later', 'Living expense', 999, '2026-08-30'), record('g', 'Plan', 'Living expense', 50, '2026-08-01', { frequency: 'Monthly' }),
 ] };
 const report = cashFlowReport(data, [], ['2026-07', '2026-08'], 'USD', '2026-08-20', { USD: 1, UZS: 12500 });
 assert.equal(report.income, 3100);assert.equal(report.expenses, 2000);assert.equal(report.savings, 1100);
 assert.ok(Math.abs(report.savingsRate - 1100 / 3100 * 100) < 1e-9);
 assert.deepEqual(report.series, [{ month: '2026-07', income: 0, expenses: 400, missing: 0 }, { month: '2026-08', income: 3100, expenses: 1600, missing: 0 }]);
 assert.deepEqual(report.categories.income.map(item => item.key), ['Salary', 'tips']);
 assert.deepEqual(report.categories.expense.map(item => [item.key, item.amount]), [['pets', 1000], ['Living expense', 1000]].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])));
 assert.deepEqual(report.merchants.expense.map(item => [item.key, item.amount]), [['Market', 1000], ['Vet', 1000]]);
 assert.equal(report.merchants.expense.reduce((sum, item) => sum + item.share, 0), 1);
 assert.equal(cashFlowReport({ ...data, records: [] }, [], ['2026-08'], 'USD', '2026-08-20', {}).savingsRate, null, 'no income, no rate');
 const euro = cashFlowReport({ ...data, records: [record('x', 'X', 'Salary', 5, '2026-08-01', { currency: 'EUR' })] }, [], ['2026-08'], 'USD', '2026-08-20', { USD: 1 });
 assert.equal(euro.income, 0);assert.equal(euro.missing, 1, 'no inferred exchange rate');
});

test('the Sankey flows income sources into one total and out to spending and savings, folding small flows into Other', () => {
 const report = { savings: 300, categories: { income: [{ key: 'Salary', amount: 1000 }], expense: [{ key: 'A', amount: 400 }, { key: 'B', amount: 200 }, { key: 'C', amount: 60 }, { key: 'D', amount: 40 }] } };
 const flows = sankeyFlows(report, key => key, 3);
 assert.deepEqual(flows.nodes.map(node => [node.name, node.kind]), [['Salary', 'income'], ['Income', 'total'], ['A', 'expense'], ['B', 'expense'], ['Other expense', 'expense'], ['Savings', 'savings']]);
 assert.deepEqual(flows.links, [{ source: 0, target: 1, value: 1000 }, { source: 1, target: 2, value: 400 }, { source: 1, target: 3, value: 200 }, { source: 1, target: 4, value: 100 }, { source: 1, target: 5, value: 300 }]);
 assert.ok(!sankeyFlows({ ...report, savings: -50 }, key => key).nodes.some(node => node.kind === 'savings'), 'no savings node when spending exceeds income');
});

test('a breakdown names the largest ten and folds the rest into one Other share, so its rows add up to the total', () => {
 // 2026-10-08: the Spending donut listed ten merchants, UZS 74,347,757 of a UZS 75,347,758 total, and dropped the rest.
 const amounts = [18363290, 18000000, 10800000, 6000000, 6000000, 6000000, 3000000, 2500000, 2361838, 1322629, 600000, 400001];
 const total = amounts.reduce((sum, amount) => sum + amount, 0);
 const items = amounts.map((amount, index) => ({ key: 'm' + index, amount, share: amount / total }));
 const shown = topShares(items);
 assert.equal(shown.length, 11);
 assert.deepEqual(shown.slice(0, 10).map(item => item.key), items.slice(0, 10).map(item => item.key));
 assert.deepEqual([shown[10].key, shown[10].amount, shown[10].share.toFixed(6)], [otherShareKey, 1000001, (1000001 / total).toFixed(6)]);
 assert.equal(shown.reduce((sum, item) => sum + item.amount, 0), total);
 assert.equal(shown.reduce((sum, item) => sum + item.share, 0).toFixed(6), '1.000000');
 assert.deepEqual(topShares(items.slice(0, 10)), items.slice(0, 10), 'ten or fewer need no Other');
 assert.notEqual(otherShareKey, 'other', 'a merchant named "other" stays its own row');
});

test('a bar or month with an amount that could not be converted is missing, never too low', () => {
 // /cr 2026-10-09 MONEY-008: one EUR income with no EUR rate made the Cash flow tiles and bars silently too low.
 const series = [{ month: '2026-07', income: 100, expenses: 10, missing: 0 }, { month: '2026-08', income: 0, expenses: 5, missing: 1 }, { month: '2026-09', income: 50, expenses: 1, missing: 0 }];
 assert.deepEqual(trendBarsBy(series, 'month').map(bar => [bar.period, bar.income, bar.expenses]), [['2026-07', 100, 10], ['2026-08', null, null], ['2026-09', 50, 1]]);
 assert.deepEqual(trendBarsBy(series, 'quarter'), [{ period: '2026-Q3', income: null, expenses: null, missing: 1 }], 'the whole quarter is unknown');
 const data = { categories: [], activity: [], investmentLinks: [], records: [record('u', 'Pay', 'Salary', 100, '2026-07-02'), record('x', 'Bonus', 'Salary', 5, '2026-08-01', { currency: 'EUR' })] };
 const report = cashFlowReport(data, [], ['2026-07', '2026-08'], 'USD', '2026-08-20', { USD: 1 });
 assert.deepEqual(report.series.map(item => item.missing), [0, 1]);
 assert.deepEqual(trendBarsBy(report.series, 'month').map(bar => bar.income), [100, null]);
});

test('the totals under the chart add the bars on screen, and are unknown while a bar is missing an amount', () => {
 const bars = [{ period: '2026-08', income: 1000, expenses: 400, missing: 0 }, { period: '2026-09', income: 500, expenses: 800, missing: 0 }];
 assert.deepEqual(trendTotals(bars, 2), { income: 1500, expenses: 1200, average: 150 });
 assert.equal(trendTotals([...bars, { period: '2026-10', income: null, expenses: null, missing: 1 }], 3), null, 'never a total that is too low');
 assert.equal(trendTotals([], 0), null);
});

test('the average surplus counts the months since the first record, not the empty months before it', () => {
 // 30 December 2026: records began in September, yet July and August (nothing recorded) were averaged in as months of
 // no surplus, so four months' $39,500 read as +$6,583 a month instead of +$9,875.
 const bar = (period, income, expenses) => ({ period, income, expenses, missing: 0 });
 const bars = [bar('2026-07', 0, 0), bar('2026-08', 0, 0), bar('2026-09', 15500, 2900), bar('2026-10', 13400, 5300), bar('2026-11', 13800, 4600), bar('2026-12', 15600, 6000)];
 const counted = barsSinceFirstRecord(bars);
 assert.deepEqual(counted.map(item => item.period), ['2026-09', '2026-10', '2026-11', '2026-12']);
 assert.equal(trendTotals(counted, counted.length).average, 9875);
 // An empty month after the first record is a real month of nothing, and stays in the average.
 assert.equal(barsSinceFirstRecord([bar('a', 0, 0), bar('b', 100, 0), bar('c', 0, 0)]).length, 2);
 assert.equal(barsSinceFirstRecord([bar('a', 0, 40), bar('b', 0, 0)]).length, 2, 'spending alone is a record');
 // A bar missing an amount is recorded, so the average stays unknown rather than leaving it out.
 const missing = barsSinceFirstRecord([bar('a', 0, 0), { period: 'b', income: null, expenses: null, missing: 1 }, bar('c', 100, 0)]);
 assert.equal(missing.length, 2);assert.equal(trendTotals(missing, missing.length), null);
 const none = barsSinceFirstRecord([bar('a', 0, 0)]);
 assert.deepEqual(none, []);assert.equal(trendTotals(none, none.length), null, 'nothing recorded: no average');
});

test('every bar drawn is a month that was read, whatever the day and the month chosen', () => {
 // Review, 31 December 2026: on 1 January 2027 a press on December drew January beside it, a month the read stopped
 // short of, as an empty month. The read now runs to this month whenever the six bars can reach it.
 const { readRange } = loadTS('lib/cash-flow-link.ts');
 const { monthsBetween } = loadTS('lib/budget.ts');
 const shift = (month, by) => { const at = Number(month.slice(0, 4)) * 12 + Number(month.slice(5)) - 1 + by; return `${Math.floor(at / 12)}-${String(at % 12 + 1).padStart(2, '0')}`; };
 for (const today of ['2026-12-31', '2027-01-01', '2027-03-15', '2027-05-31', '2027-06-01', '2028-02-29']) {
  const now = today.slice(0, 7);
  for (let back = 0; back <= 40; back++) {
   const month = shift(now, -back), { first, readTo, throughToday } = readRange(month, today);
   assert.ok(monthsBetween(first, readTo).length <= 24, `${today} ${month}: one read spans two years at most`);
   assert.ok(first <= shift(month, -5) && readTo >= month, `${today} ${month}: the month and the five before it are read`);
   const bars = recentWindow(month, throughToday ? now : month, 6);
   assert.equal(bars.length, 6);assert.ok(bars.includes(month), `${today} ${month}: the month chosen is drawn`);
   assert.ok(bars[0] >= first && bars.at(-1) <= readTo, `${today} ${month}: bars ${bars[0]} to ${bars.at(-1)} lie inside the read ${first} to ${readTo}`);
   if (back <= 18) assert.ok(throughToday && bars.at(-1) === (back < 6 ? now : shift(month, 5)), `${today} ${month}: a recent month keeps its bars in place`);
  }
 }
 assert.deepEqual(readRange('2026-12', '2027-01-01'), { first: '2025-02', readTo: '2027-01', throughToday: true }, 'the read starts a month later rather than stop short of this month');
 assert.deepEqual(readRange('2026-12', '2027-01-01', '2025-01'), { first: '2025-02', readTo: '2027-01', throughToday: true }, 'a linked month that would pass two years is not read');
});

test('the bars stay put while a month among them is picked, and follow an older month', () => {
 const recent = ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12'];
 for (const month of recent) assert.deepEqual(recentWindow(month, '2026-12', 6), recent, month + ' is among the six up to this month');
 assert.deepEqual(recentWindow('2026-06', '2026-12', 6), ['2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11'], 'an older month opens the six it starts');
 assert.deepEqual(recentWindow('2025-11', '2026-12', 6), ['2025-11', '2025-12', '2026-01', '2026-02', '2026-03', '2026-04'], 'across a year end');
 assert.deepEqual(recentWindow('2027-01', '2026-12', 6).at(-1), '2027-01', 'never short of the chosen month');
});

test('the last quarter or year bar is "to date" while it is not over, so it is never read as a whole period', () => {
 assert.equal(partialBar('2026-10', 'quarter', '2026-10-09'), '2026-Q4');
 assert.equal(partialBar('2026-10', 'year', '2026-10-09'), '2026');
 assert.equal(partialBar('2026-08', 'quarter', '2026-10-09'), '2026-Q3', 'September is still to come in the chosen quarter');
 assert.equal(partialBar('2026-09', 'quarter', '2026-10-09'), null, 'a past quarter is whole');
 assert.equal(partialBar('2025-12', 'year', '2026-10-09'), null);
 assert.equal(partialBar('2026-12', 'quarter', '2026-12-31'), '2026-Q4', 'the current month runs until the day is over');
 assert.equal(partialBar('2026-10', 'month', '2026-10-09'), '2026-10');
 assert.equal(partialBar('2026-09', 'month', '2026-10-09'), null);
});

test('Cash flow shows the month only, with no tiles of its own (a quarter or a year is on Reports), and a dash with the shared note where an amount could not be converted', () => {
 const r = createRenderer();
 const modules = {
  'recharts': hostModule(), '@/components/language-provider': language('en-US'),
  ...Object.fromEntries(['stat-tile', 'segmented', 'panel-title', 'inline-error', 'loading-placeholder', 'category-icon', 'drawer-link'].map(name => ['@/components/presentation-foundation/' + name, hostModule()])),
  '@/hooks/use-owner-resource': { useOwnerResource: () => ({ data: { records: [] } }) },
  '@/lib/sankey-labels': { measureLabel: () => 0, sankeyLabelMargins: () => ({ left: 0, right: 0 }), sankeyMinWidth: () => 0 },
  '@/hooks/use-location-search': { useLocationSearch: () => '' },
 };
 const { CashFlowReport } = r.load('components/cash-flow-report.tsx', modules);
 const { depositToday } = loadTS('lib/deposit-interest.ts');
 const { allPeriodsLink } = loadTS('lib/add-links.ts');
 const month = depositToday().slice(0, 7);
 const views = [];
 const mount = (records, extra = {}) => r.mount(React.createElement(CashFlowReport, { owner: null, demo: true, revision: 0, data: { categories: [], activity: [], investmentLinks: [], records }, splits: [], month, currency: 'USD', market: { rates: { USD: 1 }, quotes: {} }, view: 'bars', onView: view => views.push(view), ...extra }));
 const tiles = () => r.all(node => node.type === 'StatTile');
 const note = () => r.all(node => node.type === 'p' && node.props.className === 'partial-total');
 mount([record('a', 'Pay', 'Salary', 1000, month + '-01'), record('b', 'Shop', 'Living expense', 250, month + '-01')]);
 // A month's income, spending, net and savings rate are the page's headline tiles, so the report adds none (the user's
 // choice, 20 October 2026); a quarter, a year or a business is a report, one link away on Reports.
 assert.equal(tiles().length, 0);
 assert.equal(r.all(node => node.type === 'Segmented' && node.props.label === 'Period').length, 0, 'no period switch: Reports has every period');
 assert.equal(r.find(node => node.type === 'DrawerLink' && text(node) === 'See all periods').props.href, allPeriodsLink);
 assert.equal(allPeriodsLink, '/reports?tab=cash_flow&view=trends');
 const tooltip = r.find(node => node.type === 'Tooltip' && node.props.labelFormatter);
 assert.equal(tooltip.props.labelFormatter(month), formatMonthYear(month, 'en-US') + ' to date', 'the running month is to date');
 assert.equal(tooltip.props.formatter(null, 'income')[0], '—');
 assert.deepEqual(tooltip.props.formatter(1000, 'income'), ['$1,000', 'Income']);
 assert.deepEqual(tooltip.props.formatter(750, 'net'), ['+$750', 'Net'], 'the net line is signed');
 // The 2026 redesign: ranked bars first (income, spending, then what was left over), whole amounts, the Sankey one tap away.
 const rows = () => r.all(node => node.type === 'li' && node.props['data-side']).map(node => [node.props['data-side'], text(node)]);
 // 3 December 2026: where the left over went is listed under it (here nothing was booked to an account).
 assert.deepEqual(rows(), [['income', 'Salary+$1,000'], ['expense', 'Living expense$250'], ['left', 'Left over+$750'], ['part', 'No account+$750']]);
 assert.equal(r.all(node => node.type === 'FlowSankey' || node.type === 'Sankey').length, 0);
 // The screen keeps the chart type, so a link (#flow) can open the diagram.
 r.find(node => node.type === 'Segmented' && node.props.label === 'Chart type').props.onChange('sankey');
 assert.deepEqual(views, ['sankey']);
 mount([record('a', 'Pay', 'Salary', 1000, month + '-01'), record('b', 'Shop', 'Living expense', 250, month + '-01')], { view: 'sankey' });
 assert.equal(rows().length, 0, 'the diagram replaces the bars');
 assert.equal(r.all(node => node.type === 'Sankey').length, 1);
 mount([record('a', 'Pay', 'Salary', 1000, month + '-01'), record('b', 'Shop', 'Living expense', 250, month + '-01')]);
 // Six recent months of bars, each month's net as a line and the average net as a guide, and that average under the chart.
 const chart = () => r.find(node => node.type === 'ComposedChart').props.data;
 assert.equal(chart().length, 6, 'the recent six months');
 assert.deepEqual([chart().at(-1).net, chart().at(-2).net], [750, 0]);
 assert.deepEqual(r.all(node => node.type === 'dd').map(text), ['+$750'], 'the one month with records; the five empty months before it are not averaged in');
 assert.deepEqual(r.all(node => node.type === 'dt').map(text), ['Average monthly surplus']);
 assert.equal(r.find(node => node.type === 'ReferenceLine').props.y, 750);
 // 30 December 2026: a month of the bars is pressed to show it. The month shown stands on a band, the others step back.
 const picked = [];
 mount([record('a', 'Pay', 'Salary', 1000, month + '-01')], { onMonth: value => picked.push(value) });
 const slots = () => r.all(node => node.type === 'ReferenceArea' && node.props.onClick);
 assert.deepEqual(slots().map(slot => [slot.props.x1, slot.props.x2]), chart().map(bar => [bar.period, bar.period]), 'each month\'s whole slot is pressed, so a tap needs no hover first');
 slots()[2].props.onClick();slots().at(-1).props.onClick();
 assert.deepEqual(picked, [chart()[2].period], 'another month of the bars; not the month already shown');
 // 31 December 2026: the month names under the bars are pressed as the bars are (a press on "Jul" only selected its text).
 const tick = () => r.find(node => node.type === 'XAxis').props.tick;
 const MonthTick = tick().type, name = (period, extra = {}) => MonthTick({ ...tick().props, x: 100, y: 200, width: 600, visibleTicksCount: 6, payload: { value: period }, ...extra });
 const other = name(chart()[0].period), current = name(month);
 assert.deepEqual([other.props.role, other.props.tabIndex, other.props['aria-pressed'], other.props['aria-label']], ['button', 0, false, formatMonthYear(chart()[0].period, 'en-US')], 'a button named by its month and year');
 assert.deepEqual([current.props['aria-pressed'], current.props['aria-label']], [true, formatMonthYear(month, 'en-US') + ' to date']);
 const [slot, label] = other.props.children;
 assert.deepEqual([slot.props.x, slot.props.width], [50, 100], 'the whole slot under the plot is pressed, not the three letters');
 assert.equal(label.props.children.length, 3, 'the short month name, from the date formatter');
 other.props.onClick();current.props.onClick();
 let prevented = 0, stopped = 0; const key = value => other.props.onKeyDown({ key: value, preventDefault: () => { prevented++; }, stopPropagation: () => { stopped++; } });
 key('Enter');key(' ');key('a');
 other.props.onFocus({ stopPropagation: () => { stopped++; } });
 assert.equal(stopped, 3, 'its focus and its Enter or Space stay out of the chart\'s keyboard layer, which would open the first month\'s tooltip');
 assert.deepEqual([picked, prevented], [[chart()[2].period, chart()[0].period, chart()[0].period, chart()[0].period], 2], 'a press or Enter or Space on another month; an empty month answers too, the month shown does nothing');
 assert.equal(name(month, { onMonth: undefined }).type, 'text', 'a chart nothing listens to keeps plain labels');
 assert.equal(r.find(node => node.type === 'XAxis').props.interval, 0, 'every month keeps its name');
 const band = r.find(node => node.type === 'ReferenceArea' && !node.props.onClick).props;
 assert.deepEqual([band.x1, band.x2], [month, month]);
 for (const key of ['income', 'expenses']) assert.deepEqual(r.find(node => node.type === 'Bar' && node.props.dataKey === key).props.children.map(cell => cell.props.fillOpacity), [.4, .4, .4, .4, .4, undefined], key + ': only the month shown at full strength');
 // An earlier month among the six keeps the same bars, so the press never moves them.
 const earlier = chart()[2].period, shown = chart().map(bar => bar.period);
 mount([record('a', 'Pay', 'Salary', 1000, month + '-01')], { month: earlier });
 assert.deepEqual(chart().map(bar => bar.period), shown);
 assert.equal(r.find(node => node.type === 'ReferenceArea' && !node.props.onClick).props.x1, earlier);
 assert.equal(slots().length, 0, 'a chart nothing listens to has nothing to press');
 assert.equal(r.find(node => node.type === 'Tooltip' && node.props.labelFormatter).props.labelFormatter(month), formatMonthYear(month, 'en-US') + ' to date', 'the running month is still to date');
 mount([record('a', 'Pay', 'Salary', 1000, month + '-01'), record('b', 'Shop', 'Living expense', 250, month + '-01')]);
 assert.equal(r.find(node => node.type === 'Line').props.dataKey, 'net');
 // Without an outlook the running month has no outline; with one, what is still expected stacks on its bars only.
 assert.equal(r.all(node => node.type === 'Bar').length, 2);
 mount([record('a', 'Pay', 'Salary', 1000, month + '-01')], { expected: { income: 400, spending: 90 } });
 r.update();
 assert.deepEqual(r.all(node => node.type === 'Bar').map(node => [node.props.dataKey, node.props.stackId, node.props.strokeDasharray]), [['income', 'income', undefined], ['expectedIncome', 'income', '4 3'], ['expenses', 'expenses', undefined], ['expectedExpenses', 'expenses', '4 3']]);
 const bars = chart();
 assert.deepEqual([bars.at(-1).expectedIncome, bars.at(-1).expectedExpenses, bars.at(-2).expectedIncome], [400, 90, undefined]);
 const tip = r.find(node => node.type === 'Tooltip' && node.props.labelFormatter).props.formatter;
 assert.deepEqual(tip(400, 'expectedIncome'), ['$400', 'Income still expected']);
 assert.equal(tip(undefined, 'expectedExpenses'), null, 'a month that expects nothing more leaves the line out');
 assert.ok(r.find(node => node.type === 'i' && node.props.className === 'chart-planned-key'), 'the legend names the outline');
 // An amount no rate converts: the bar, its net and the average are missing, never too low, and the note says so.
 const mixed = [record('a', 'Pay', 'Salary', 1000, month + '-01'), record('x', 'Bonus', 'Salary', 5, month + '-01', { currency: 'EUR' })];
 mount(mixed);
 assert.equal(text(note()), 'Some transactions could not be converted. Current or previous month totals are incomplete.');
 assert.deepEqual([chart().at(-1).income, chart().at(-1).net], [null, null], 'the bar is missing, not too low');
 assert.deepEqual(r.all(node => node.type === 'dd').map(text), ['—'], 'never an average as if complete');
 assert.equal(r.all(node => node.type === 'ReferenceLine').length, 0);
 assert.equal(rows().at(-1)[1], 'Left over—');
 // Review S2: Cash flow showed the note twice, in the compact Monthly review and again here; with the review above,
 // the report leaves the note to it.
 mount(mixed, { monthReviewAbove: true });
 assert.equal(note().length, 0, 'the review above already shows it');
});

test('the PDF budget actual follows Budget: a split counts in its own categories, a mortgage payment its interest', () => {
 // /cr 2026-10-09 DRY-001: the PDF counted the whole $100 food record although $40 of it was split to home.
 const { buildFinancialReport } = loadTS('lib/financial-report.ts');
 const { monthActuals } = loadTS('lib/budget.ts');
 const { reportLedger } = loadTS('lib/report-figures.ts');
 const rows = [
  { id: 'r1', name: 'Shop', kind: 'Living expense', currency: 'USD', amount: 100, date: '2026-08-04', frequency: 'Once', custom_category_id: 'food' },
  { id: 'r2', name: 'Lunch', kind: 'Living expense', currency: 'EUR', amount: 10, date: '2026-08-05', frequency: 'Once', custom_category_id: 'food' },
  { id: 'm', name: 'Mortgage', kind: 'Other expense', currency: 'USD', amount: 1000, date: '2026-08-06', frequency: 'Once', mortgage_payment_id: 'a1', payment_interest: 300, payment_principal: 700 },
 ];
 const categories = ['food', 'home', 'travel'].map(id => ({ id, name: id, direction: 'expense' }));
 const tables = { finance_records: rows, savings_goals: [], transaction_categories: categories, user_preferences: [{ currencies: ['USD'] }], transaction_splits: [{ record_id: 'r1', position: 0, category_id: 'food', amount: 60 }, { record_id: 'r1', position: 1, category_id: 'home', amount: 40 }],
  budget_amounts: ['food', 'home', 'travel', 'Other expense'].map(key => ({ category_key: key, month: '2026-08-01', amount: 500, currency: 'USD', applies_forward: false })) };
 const market = { rates: { USD: 1, EUR: 0.5 }, quotes: {} };
 const budget = (backupTables, quotes = market) => new Map(buildFinancialReport({ version: 2, exported_at: '2026-08-20T10:00:00Z', tables: backupTables }, 'en', '', quotes, { currency: 'USD' }).blocks.find(block => block.kind === 'table' && block.headers.includes('Budget plan / category')).rows.map(row => [row[0], row.slice(1)]));
 const ledger = reportLedger(tables), actuals = monthActuals({ records: ledger.records, activity: [], investmentLinks: [] }, ledger.splits, '2026-08', 'USD', '2026-08-20', market.rates);
 const read = budget(tables);
 for (const key of ['food', 'home', 'Other expense']) assert.equal(read.get(key)[2], '$' + (actuals.byCategory.get(key) ?? 0), key + ' matches Budget');
 assert.deepEqual(['food', 'home', 'Other expense', 'travel'].map(key => read.get(key).slice(2)), [['$80', '$420'], ['$40', '$460'], ['$300', '$200'], ['$0', '$500']], '$60 split plus EUR 10 ($20); the mortgage interest; nothing spent is zero');
 assert.deepEqual(budget(tables, { rates: { USD: 1 }, quotes: {} }).get('food').slice(2), ['Not available', 'Not available'], 'an amount with no rate leaves it unknown');
 const unsaved = budget({ ...tables, finance_records: [{ ...rows[0], amount: '' }, ...rows.slice(1)] });
 assert.equal(unsaved.get('home')[2], 'Not available', 'a split record without its amount leaves it unknown');
});

test('the merchant grouping counts a Tracker expense on an investment under its holding’s name, so the bars add up alike by category and by merchant (CR 2026-10-23, item 55)', () => {
 const fund = record('fund', 'Index fund', 'Stock', 100, '2026-01-01', { quantity: 10 });
 const links = [{ id: 'fee', account_id: 'fund', account_currency: 'USD', amount: -30, investment_history: { occurred_on: '2026-08-10', record_id: 'fund', event_type: 'expense' } }];
 const data = { categories: [], activity: [], investmentLinks: links, records: [fund, record('c', 'Market', 'Living expense', 600, '2026-08-08')] };
 const report = cashFlowReport(data, [], ['2026-08'], 'USD', '2026-08-20', { USD: 1 });
 assert.equal(report.expenses, 630);
 assert.deepEqual(report.merchants.expense.map(item => [item.key, item.amount]), [['Market', 600], ['Index fund', 30]]);
 assert.equal(report.merchants.expense.reduce((sum, item) => sum + item.amount, 0), report.categories.expense.reduce((sum, item) => sum + item.amount, 0));
 // A split transaction is one merchant line for its whole amount.
 const split = cashFlowReport(data, [{ record_id: 'c', position: 0, category_id: 'Living expense', amount: 400 }, { record_id: 'c', position: 1, category_id: 'Other expense', amount: 200 }], ['2026-08'], 'USD', '2026-08-20', { USD: 1 });
 assert.deepEqual(split.merchants.expense.find(item => item.key === 'Market').amount, 600);
});
