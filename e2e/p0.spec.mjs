// P0 cases from .claude/skills/qa/references/cases.md, run in a browser on the fixed fixture (e2e/fixture.mjs).
// Each test names its catalog cases. Expected figures are worked out from the fixture, never read off the screen.
import { test, expect } from './test.mjs';
import { accountBalance, chooseOption, closeDialog, dollars, figureAfter, open, pageText, resetDatabase } from './helpers.mjs';
import { expected, ids, today } from './fixture.mjs';
import { supabaseUrl, testAccount } from './settings.mjs';

test.beforeEach(async () => { await resetDatabase(); });

test.describe('signed out', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test('AUTH-001 AUTH-004 the landing page loads and opens the sample workspace', async ({ page }) => {
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto('/');
    await expect(page.getByRole('link', { name: 'Get started' }).first()).toBeVisible();
    await page.getByRole('button', { name: 'Explore sample workspace' }).first().click();
    await expect(page.getByText('Demo', { exact: true }).first()).toBeVisible();
    await expect(page).toHaveTitle('Dashboard · Hoggish Finance');
    expect(errors).toEqual([]);
  });

  test('AUTH-028 a Google callback without its verifier asks to start again and signs nobody in', async ({ page }) => {
    await page.goto('/auth/callback?code=abc&redirect_to=https://evil.example');
    await expect(page).toHaveURL(/\/sign-in/);
    await expect(page.getByText('Your sign-in attempt expired. Please start again.')).toBeVisible();
  });

  test('sign-in with email and password opens the workspace; the API refuses visitors', async ({ page, request }) => {
    for (const path of ['/api/records', '/api/settings', '/api/deleted-items', '/api/backup']) expect((await request.get(path)).status(), path).toBe(401);
    await page.goto('/sign-in');
    await page.getByLabel('Email address').fill(testAccount.email);
    await page.getByLabel('Password', { exact: true }).fill(testAccount.password);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page.getByRole('heading', { name: /^Welcome( back)?, E2E Tester!$/ })).toBeVisible();
  });

  test('Create account says what is wrong under the field, and the eye shows both passwords', async ({ page }) => {
    await page.goto('/auth/access?mode=signup');
    const password = page.getByLabel('New password'), repeat = page.getByLabel('Confirm password');
    const create = page.getByRole('button', { name: 'Create account', exact: true });
    await page.getByLabel('Email address').fill('new-person@example.test');
    await password.fill('abc');
    await repeat.fill('abc');
    await create.click();
    await expect(page.getByRole('alert').filter({ hasText: 'Use a unique password with at least 8 characters.' })).toBeVisible();
    await expect(password).toBeFocused();
    await password.fill('sample-pass-1');
    await repeat.fill('sample-pass-2');
    await create.click();
    await expect(page.getByRole('alert').filter({ hasText: 'Passwords do not match.' })).toBeVisible();
    await expect(repeat).toBeFocused();
    await expect(create).toBeEnabled();
    await page.getByRole('button', { name: 'Show password' }).click();
    await expect(password).toHaveAttribute('type', 'text');
    await expect(repeat).toHaveAttribute('type', 'text');
    await expect(page).toHaveURL(/mode=signup/);
  });

  test('Forgot password brings the email typed on sign-in, and says what it will do', async ({ page }) => {
    await page.goto('/sign-in');
    await page.getByLabel('Email address').fill('new-person@example.test');
    await page.getByRole('link', { name: 'Forgot password?' }).click();
    await expect(page.getByRole('heading', { name: 'Forgot password' })).toBeVisible();
    await expect(page).toHaveURL(/\/auth\/access\?mode=recover$/);
    await expect(page.getByText('Enter your email and we will send you a link to reset your password.')).toBeVisible();
    await expect(page.getByLabel('Email address')).toHaveValue('new-person@example.test');
    await expect(page.getByRole('button', { name: 'Send reset link', exact: true })).toBeVisible();
  });

  test('An emailed link lands in the sign-in card: a bad link is refused, and no link offers a new one', async ({ page }) => {
    await page.goto(`/auth/confirm?token_hash=${'a'.repeat(40)}&type=recovery`);
    await expect(page.getByRole('heading', { name: 'Account access' })).toBeVisible();
    await page.getByRole('button', { name: 'Verify email link', exact: true }).click();
    await expect(page.getByText('This link is invalid or expired. Request a new email.').first()).toBeVisible();
    await expect(page.getByLabel('New password')).toHaveCount(0);
    await page.goto('/auth/confirm');
    await expect(page.getByText('This link is invalid or expired. Request a new email.')).toBeVisible();
    await page.getByRole('link', { name: 'Forgot password?' }).click();
    await expect(page.getByRole('heading', { name: 'Forgot password' })).toBeVisible();
  });
});

test('SHELL-001 every drawer link opens its page with its title', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /^Welcome( back)?, E2E Tester!$/ })).toBeVisible();
  for (const label of ['Transactions', 'Cash flow', 'Reports', 'Budget', 'Recurring', 'Investments', 'Loans & debts', 'Goals', 'Recently deleted', 'Dashboard']) await open(page, label);
});

test('XAPP-001 DASH-013 spending is one figure on the Dashboard, Cash flow, Transactions and Budget', async ({ page }) => {
  const spending = dollars(expected.spendingThisMonth);
  await page.goto('/');
  // The Dashboard's one spending figure is Spent this month in its month graph; the Spending pace card draws it over the month.
  await expect(page.locator('.month-compare-row[data-side=spent]').filter({ visible: true }).locator('strong .sr-only')).toHaveText(spending);
  await open(page, 'Cash flow');
  await expect.poll(() => figureAfter(page, 'Actual spending')).toBe(spending);
  await expect.poll(() => figureAfter(page, 'Income received')).toBe(dollars(expected.incomeThisMonth));
  await open(page, 'Transactions');
  await page.getByRole('button', { name: /^Period: / }).click();
  await page.getByRole('dialog', { name: 'Period' }).getByRole('button', { name: 'This month', exact: true }).click();
  await expect.poll(() => figureAfter(page, 'Spending')).toBe(spending);
  await open(page, 'Budget');
  // Total expenses reads Planned, Actual, Remaining.
  await expect.poll(async () => (await pageText(page)).match(/Total expenses\n[^\n]+\n([^\n]+)\n/)?.[1] ?? null).toBe(spending);
});

test('XAPP-003 DASH-001 net worth is the same on the Dashboard and Investments', async ({ page }) => {
  await page.goto('/');
  // The Dashboard leads with net worth in its Net worth over time card.
  await expect.poll(() => figureAfter(page, 'Net worth over time')).toMatch(/^\$[\d,]+$/);
  const dashboard = await figureAfter(page, 'Net worth over time');
  await open(page, 'Investments');
  await expect.poll(() => figureAfter(page, 'Net worth')).toBe(dashboard);
});

test('ACC-001 a new cash account keeps its exact opening balance and adds it to net worth', async ({ page }) => {
  await page.goto('/assets');
  // Net worth also holds the euro account at the day's rate and the debts, so it is checked by how much it grows.
  const total = async () => Number((await figureAfter(page, 'Net worth'))?.replace(/[$,]/g, '') || NaN);
  await expect.poll(async () => Number.isFinite(await total())).toBe(true);
  const before = await total();
  await page.getByRole('button', { name: 'Add account' }).click();
  await page.getByRole('dialog').getByRole('button', { name: /^Cash account/ }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Name').fill('E2E Wallet');
  await dialog.getByRole('textbox', { name: 'Opening balance', exact: true }).fill('1250.50');
  // Its goal is saved with it and read back on the card (migration 184).
  await dialog.getByRole('textbox', { name: /^Goal \(optional\)/ }).fill('2501');
  await dialog.getByRole('button', { name: 'Save record' }).click();
  await expect(dialog).toBeHidden();
  await expect.poll(() => accountBalance(page, 'E2E Wallet')).toBe('$1,251');
  await expect(page.locator('.asset-card', { hasText: 'E2E Wallet' })).toContainText('50% of $2,501');
  // Whole-dollar totals: 1,250.50 more shows as 1,250 or 1,251 more, depending on the cents already there.
  await expect.poll(async () => [1250, 1251].includes(await total() - before)).toBe(true);
});

test('ACC-005 XAPP-010 a transfer with a fee moves the money once and counts only the fee as spending', async ({ page }) => {
  await page.goto('/assets');
  await page.getByRole('button', { name: 'Transfer money' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.locator('select').first()).toBeVisible();
  const [from, to] = await dialog.locator('select').all();
  await chooseOption(from, 'E2E Checking');
  await chooseOption(to, 'E2E Savings');
  // The fee sits with the notes under Optional details.
  await dialog.getByText('Optional details').click();
  const [amount, fee] = await dialog.getByPlaceholder('0').all();
  await amount.fill('20');
  await fee.fill('2');
  await expect(dialog.getByText('Net amount received: $18')).toBeVisible();
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect.poll(() => accountBalance(page, 'E2E Checking')).toBe(dollars(expected.checking - 20));
  await expect.poll(() => accountBalance(page, 'E2E Savings')).toBe(dollars(10000 + 18));
  await open(page, 'Cash flow');
  await expect.poll(() => figureAfter(page, 'Actual spending')).toBe(dollars(expected.spendingThisMonth + 2));
});

test('TX-019 TX-020 an expense needs an amount above zero and cannot be dated in the future', async ({ page }) => {
  await page.goto('/transactions');
  await page.getByRole('button', { name: 'Add transaction' }).click();
  await page.getByRole('menuitem', { name: 'Add expense' }).click();
  const dialog = page.getByRole('dialog');
  // The cash account is a searchable picker; its choices open in a popover beside the dialog.
  await dialog.getByRole('button', { name: 'Cash account' }).click();
  await page.getByRole('button', { name: /E2E Checking/ }).click();
  // Typed, as a person would. Clicking Save leaves the field, which shows a zero as its empty placeholder, so the
  // browser's required-field check refuses it before the app's "greater than zero" rule; either way nothing is saved.
  const amount = dialog.getByPlaceholder('0').first();
  await amount.pressSequentially('0');
  const saves = [];
  page.on('request', request => { if (request.method() === 'POST' && request.url().includes('/api/records')) saves.push(request.url()); });
  await dialog.getByRole('button', { name: 'Save expense' }).click();
  expect(await amount.evaluate(input => input.validity.valid)).toBe(false);
  await expect(dialog).toBeVisible();
  expect(saves).toEqual([]);
  await dialog.getByRole('button', { name: /\d{4}$/ }).first().click();
  const tomorrow = new Date(Date.now() + 86_400_000 + 5 * 3_600_000).toISOString().slice(0, 10);
  const label = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(tomorrow + 'T00:00:00Z'));
  for (const day of await page.getByRole('button', { name: label, exact: true }).all()) await expect(day).toBeDisabled();
});

test('TX-022 editing an expense moves its account once', async ({ page }) => {
  await page.goto('/transactions');
  // A row opens the transaction's details, never a Sankey.
  await page.getByRole('row', { name: /View details for E2E Lunch/ }).getByText('E2E Lunch', { exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Edit E2E Lunch', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByPlaceholder('0').first().fill('30');
  await dialog.getByRole('button', { name: /^Save/ }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await open(page, 'Investments');
  await expect.poll(() => accountBalance(page, 'E2E Checking')).toBe(dollars(expected.checking - (30 - 12.75)));
});

test('TX-061 renaming a transaction paid in another currency keeps its saved rate, also after the day\'s rate changed', async ({ page }) => {
  await page.goto('/transactions');
  await page.getByRole('button', { name: 'Add transaction' }).click();
  await page.getByRole('menuitem', { name: 'Add expense' }).click();
  let dialog = page.getByRole('dialog', { name: 'Add expense' });
  await dialog.getByPlaceholder('0').first().fill('100');
  await dialog.getByLabel('Currency').selectOption('EUR');
  await dialog.getByRole('button', { name: 'Cash account' }).click();
  await page.getByRole('button', { name: /E2E Checking/ }).click();
  await dialog.getByLabel('Name', { exact: true }).fill('E2E Gift');
  // 100 EUR from a dollar account at the day's rate, 0.92 EUR to the dollar.
  await expect(dialog.getByText('Account amount')).toContainText(dollars(100 / 0.92));
  await dialog.getByRole('button', { name: 'Save expense' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  // The day's table arrives or is corrected after the transaction was saved, as the daily job does in production.
  const changed = await fetch(supabaseUrl + '/rest/v1/exchange_rate_days?day=gte.2000-01-01', { method: 'PATCH', headers: { apikey: 'sb_secret_e2e_only', Authorization: 'Bearer sb_secret_e2e_only', 'Content-Type': 'application/json' }, body: JSON.stringify({ rates: { USD: 1, EUR: 0.8, UZS: 12700 } }) });
  expect(changed.ok).toBe(true);
  await page.reload();
  const saves = [];
  page.on('response', response => { if (response.request().method() === 'POST' && response.url().includes('/api/records')) saves.push(response.status()); });
  await page.getByRole('row', { name: /View details for E2E Gift/ }).getByText('E2E Gift', { exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Edit E2E Gift', exact: true }).click();
  dialog = page.getByRole('dialog');
  // The form shows the amount the account really lost, at the saved rate, and asks for no new one.
  await expect(dialog.getByText('Account amount')).toContainText(dollars(100 / 0.92));
  await expect(dialog.getByText(/Exchange rate:/)).toHaveCount(0);
  await dialog.getByLabel('Name', { exact: true }).fill('E2E Present');
  await dialog.getByRole('button', { name: /^Save/ }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByText('The exchange rate changed. Refresh the rate and review the amounts.')).toHaveCount(0);
  await expect(page.getByRole('row', { name: /View details for E2E Present/ })).toBeVisible();
  expect(saves).toEqual([200]);
  await open(page, 'Investments');
  await expect.poll(() => accountBalance(page, 'E2E Checking')).toBe(dollars(expected.checking - 100 / 0.92));
});

test('TX-024 DEL-004 deleting an expense returns its money and restoring takes it again, exactly once', async ({ page }) => {
  // Cash flow no longer lists transactions; an expense is deleted from its details on Transactions.
  await page.goto('/transactions');
  await page.getByRole('row', { name: /View details for E2E Lunch/ }).getByText('E2E Lunch', { exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete E2E Lunch', exact: true }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete record' }).click();
  await open(page, 'Investments');
  await expect.poll(() => accountBalance(page, 'E2E Checking')).toBe(dollars(expected.checking + 12.75));
  await open(page, 'Recently deleted');
  // Restore is one press: the side panel already showed what it changes.
  await page.getByRole('button', { name: 'Restore', exact: true }).first().click();
  await expect(page.locator('main').getByText('E2E Lunch')).toHaveCount(0);
  await open(page, 'Investments');
  await expect.poll(() => accountBalance(page, 'E2E Checking')).toBe(dollars(expected.checking));
});

test('CF-040 the Dashboard\'s Transactions card lists the expense saved last first', async ({ page }) => {
  await page.goto('/');
  const rows = page.locator('.dashboard-transactions li');
  await expect(rows.filter({ hasText: 'E2E Coffee' })).toHaveCount(1);
  // The card mixes income and spending of the day; among them the later expense sits above the earlier one.
  const names = await rows.allTextContents();
  const place = name => names.findIndex(text => text.includes(name));
  expect(place('E2E Lunch')).toBeGreaterThanOrEqual(0);
  expect(place('E2E Lunch')).toBeLessThan(place('E2E Coffee'));
});

test('REC-027 REC-003 a schedule started two years back keeps its unpaid months open, and paying it from an empty account is refused', async ({ page }) => {
  await page.goto('/upcoming');
  await expect(page.getByText('E2E Gym').first()).toBeVisible();
  // Every unpaid past date stays open until it is recorded or skipped (the user, 13 October 2026).
  await expect(page.getByText('Open from earlier months')).toHaveCount(1);
  await expect(page.getByRole('navigation').getByRole('link', { name: /^Recurring\s*\d/ })).toHaveCount(1);
  const row = page.locator('li', { hasText: 'E2E Gym' }).first();
  await row.getByRole('button', { name: 'Record payment' }).click();
  const dialog = page.getByRole('dialog');
  await chooseOption(dialog.getByLabel('Paid from'), 'E2E Empty');
  await dialog.getByRole('button', { name: 'Save payment', exact: true }).click();
  await expect(page.getByText('Insufficient balance or invalid amount.').first()).toBeVisible();
  await closeDialog(page);
  await open(page, 'Investments');
  await expect.poll(() => accountBalance(page, 'E2E Empty')).toBe('$0');
});

test('LOAN-004 LOAN-012 a loan repayment moves loan and cash together, and deleting it puts both back', async ({ page }) => {
  await page.goto('/loans-debts');
  await page.getByRole('button', { name: 'Record payment: E2E Car loan' }).click();
  // The one Record payment dialog; a repayment opened from the loan's row is kept in its Tracker history.
  const payment = page.getByRole('dialog');
  await chooseOption(payment.getByLabel('Paid from'), 'E2E Checking');
  await payment.getByPlaceholder('0').first().fill('50');
  await expect(payment.getByText('Remaining balance: $4,950')).toBeVisible();
  await payment.getByRole('button', { name: 'Save payment' }).click();
  await expect(payment).toBeHidden();
  // A press on the loan's card (Loans & debts opens as cards) opens its details to read: the payment just made on top of its history, Record payment
  // again, and Edit at the foot.
  await page.getByRole('article', { name: 'Open E2E Car loan' }).click();
  const details = page.getByRole('dialog', { name: 'E2E Car loan' });
  const history = details.getByRole('region', { name: 'History: E2E Car loan' });
  await expect(history.getByRole('listitem').first()).toContainText('Repayment made');
  await expect(history.getByRole('listitem').first()).toContainText('$50');
  await expect(details.getByRole('button', { name: 'Record payment: E2E Car loan' })).toBeVisible();
  await expect(details.getByRole('button', { name: 'Edit E2E Car loan' })).toBeVisible();
  await expect(details.getByRole('textbox')).toHaveCount(0);
  await details.getByRole('button', { name: 'Close', exact: true }).first().click();
  await expect(details).toBeHidden();
  await page.getByRole('button', { name: 'Actions for E2E Car loan' }).click();
  await page.getByRole('menuitem', { name: 'Tracker' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'History', exact: true }).click();
  const repayment = dialog.getByRole('listitem').filter({ hasText: 'Repayment made' });
  await expect(repayment).toContainText('from E2E Checking');
  await expect(repayment).toContainText('$50');
  await repayment.getByRole('button', { name: 'Delete update' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete update' }).click();
  await expect(repayment).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Close', exact: true }).first().click();
  await expect(dialog).toBeHidden();
  await expect.poll(async () => (await pageText(page)).includes('$5,000')).toBe(true);
  await open(page, 'Investments');
  await expect.poll(() => accountBalance(page, 'E2E Checking')).toBe(dollars(expected.checking));
});

test('INV-054 a bill linked to a property shows as money invested, and its bin moves it to Recently deleted', async ({ page, baseURL }) => {
  const flat = { id: 'e2e00000-0000-4000-8000-000000000051', name: 'E2E Linked flat', kind: 'Property', currency: 'USD', amount: 60000, quantity: 1, cost: 0, rate: 0, frequency: 'Once', notes: '', date: '2026-01-01' };
  const bill = { id: 'e2e00000-0000-4000-8000-000000000052', name: 'E2E Roof repair', kind: 'Other expense', currency: 'USD', amount: 75, quantity: 1, cost: 0, rate: 0, frequency: 'Once', notes: '', date: today, account_id: ids.checking, property_id: flat.id };
  for (const data of [flat, bill]) expect((await page.request.post('/api/records', { data, headers: { origin: baseURL } })).ok()).toBe(true);
  await page.goto('/assets');
  await page.locator('.asset-card', { hasText: 'E2E Linked flat' }).locator('.asset-card-worth').click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'History', exact: true }).click();
  const row = dialog.getByRole('listitem').filter({ hasText: 'E2E Roof repair' });
  await expect(row).toContainText('Money invested');
  await expect(row).toContainText('$75');
  await row.getByRole('button', { name: 'Delete record' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete record' }).click();
  await expect(row).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Close', exact: true }).first().click();
  await open(page, 'Recently deleted');
  await expect(page.locator('main').getByText('E2E Roof repair').first()).toBeVisible();
  await open(page, 'Investments');
  await expect.poll(() => accountBalance(page, 'E2E Checking')).toBe(dollars(expected.checking));
});

test('INV-003 selling part of a holding adds the proceeds to cash and keeps the rest', async ({ page }) => {
  await page.goto('/assets');
  await page.getByRole('button', { name: 'Account actions: AAPL' }).click();
  await page.getByRole('menuitem', { name: 'Sell / convert' }).click();
  const dialog = page.getByRole('dialog');
  await chooseOption(dialog.locator('select').nth(1), 'E2E Checking');
  const [quantity, proceeds] = await dialog.getByPlaceholder('0').all();
  await quantity.fill('1');
  await proceeds.fill('250');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect.poll(() => accountBalance(page, 'E2E Checking')).toBe(dollars(expected.checking + 250));
  await expect.poll(async () => /AAPL\n\n?1 AAPL/.test(await pageText(page))).toBe(true);
});

test('INV-053 tapping a property card records money invested from cash, and the card\'s own controls stay separate', async ({ page, baseURL }) => {
  const flat = { id: 'e2e00000-0000-4000-8000-000000000050', name: 'E2E Flat', kind: 'Property', currency: 'USD', amount: 60000, quantity: 1, cost: 0, rate: 0, frequency: 'Once', notes: '', estimated_monthly_payment: 0, estimated_monthly_income: 0, ownership_percentage: 100, date: today };
  expect((await page.request.post('/api/records', { data: flat, headers: { origin: baseURL } })).ok()).toBe(true);
  await page.goto('/assets');
  const card = page.locator('.asset-card', { hasText: 'E2E Flat' });
  const dialog = page.getByRole('dialog');
  // Its details always show, with no toggle to hide them.
  await expect(card.locator('.asset-card-details')).toContainText('Asset details');
  await expect(card.locator('details, summary')).toHaveCount(0);
  await expect(card.getByRole('button', { name: 'Add investment' })).toHaveCount(0);
  await card.getByRole('button', { name: 'Actions for E2E Flat' }).click();
  await expect(page.getByRole('menuitem', { name: 'Edit E2E Flat' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await card.locator('.asset-card-worth').click();
  await expect(dialog.getByRole('heading', { name: /E2E Flat/ })).toBeVisible();
  // The card opens the Tracker on its Overview; the form waits on its own tab with Money invested ready.
  await expect(dialog.locator('.stat-tile').first()).toContainText('$60,000');
  await dialog.getByRole('button', { name: 'Add update', exact: true }).click();
  await expect(dialog.locator('select').first()).toHaveValue('contribution');
  await chooseOption(dialog.locator('select').nth(1), 'E2E Checking');
  await dialog.getByLabel(/Cash amount/).fill('1200');
  await dialog.getByRole('button', { name: 'Save update' }).click();
  await dialog.getByRole('button', { name: 'History', exact: true }).click();
  await expect(dialog.locator('.tracker-history')).toContainText('Money invested');
  await expect(dialog.locator('.tracker-history')).toContainText('from E2E Checking');
  await expect(dialog.locator('.tracker-history li').first().locator('.tracker-event-amount strong')).toHaveText('$1,200');
  await closeDialog(page);
  await expect(card.locator('.asset-card-worth')).toContainText('$60,000');
  await open(page, 'Investments');
  await expect.poll(() => accountBalance(page, 'E2E Checking')).toBe(dollars(expected.checking - 1200));
});

test('INV-055 an asset that earns switches its Tracker chart to Profit, where the income runs on an axis of its own', async ({ page, baseURL }) => {
  const flat = { id: 'e2e00000-0000-4000-8000-000000000055', name: 'E2E Rental flat', kind: 'Property', currency: 'USD', amount: 60000, quantity: 1, cost: 0, rate: 0, frequency: 'Once', notes: '', ownership_percentage: 100, date: '2030-01-01' };
  const rent = (id, date) => ({ id, name: 'E2E Rent', kind: 'Rent income', currency: 'USD', amount: 600, quantity: 1, cost: 0, rate: 0, frequency: 'Once', notes: '', date, account_id: ids.checking, income_source_id: flat.id });
  for (const data of [flat, rent('e2e00000-0000-4000-8000-000000000056', '2030-01-15'), rent('e2e00000-0000-4000-8000-000000000057', '2030-02-15'), rent('e2e00000-0000-4000-8000-000000000058', today)]) expect((await page.request.post('/api/records', { data, headers: { origin: baseURL } })).ok()).toBe(true);
  await page.goto('/assets');
  await page.locator('.asset-card', { hasText: 'E2E Rental flat' }).locator('.asset-card-worth').click();
  const chart = page.getByRole('dialog').locator('.tracker-chart');
  const view = chart.getByRole('group', { name: 'Chart view' });
  // Value: the value line on its own scale, the income kept off it.
  await expect(view.getByRole('button', { name: 'Value' })).toHaveAttribute('aria-pressed', 'true');
  await expect(chart.locator('.comparison-legend')).toContainText('Value (your share)');
  await expect(chart.locator('.comparison-legend')).not.toContainText('Income received');
  await expect(chart).toContainText('$60K');
  // Profit: the income alone (no costs, so it is the net), on an axis scaled to it.
  await view.getByRole('button', { name: 'Profit' }).click();
  await expect(chart.locator('.comparison-legend')).toHaveText('Income received');
  await expect(chart).not.toContainText('$60K');
  await expect(chart).toContainText('$2K');
});

test('INV-056 a coin\'s Tracker shows its average buy price and draws its value on the dashboard\'s chart', async ({ page, baseURL }, testInfo) => {
  const coin = { id: 'e2e00000-0000-4000-8000-000000000059', name: 'Bitcoin (BTC)', kind: 'Crypto', currency: 'USD', amount: 64000, quantity: 0.5, cost: 52000, rate: 0, frequency: 'Once', notes: '', ownership_percentage: 100, date: '2030-01-01' };
  expect((await page.request.post('/api/records', { data: coin, headers: { origin: baseURL } })).ok()).toBe(true);
  await page.goto('/assets');
  await page.locator('.asset-card', { hasText: 'Bitcoin (BTC)' }).locator('.asset-card-worth').click();
  const dialog = page.getByRole('dialog');
  const average = dialog.locator('.stat-tile', { hasText: 'Average buy price' });
  await expect(average).toContainText('$52,000');
  await expect(average).toContainText('Price today: $64,000');
  // The Value view is the dashboard's area chart: its shaded lead line and the latest value at the right end.
  const chart = dialog.locator('.tracker-chart');
  await expect(chart.locator('.portfolio-chart')).toBeVisible();
  await expect(chart.locator('.recharts-area')).not.toHaveCount(0);
  await testInfo.attach('coin-tracker', { body: await dialog.screenshot(), contentType: 'image/png' });
});

test('INV-057 a crypto account\'s card opens how it is doing: market value, invested, gain or loss and their chart', async ({ page, baseURL }) => {
  const account = { action: 'save', id: 'e2e00000-0000-4000-8000-000000000060', name: 'E2E Crypto wallet', kind: 'Crypto', currency: 'USD' };
  expect((await page.request.post('/api/holding-accounts', { data: account, headers: { origin: baseURL } })).ok()).toBe(true);
  const coin = { id: 'e2e00000-0000-4000-8000-000000000061', name: 'Ethereum (ETH)', kind: 'Crypto', currency: 'USD', amount: 3000, quantity: 2, cost: 2500, rate: 0, frequency: 'Once', notes: '', ownership_percentage: 100, date: '2030-01-01', holding_account_id: account.id };
  expect((await page.request.post('/api/records', { data: coin, headers: { origin: baseURL } })).ok()).toBe(true);
  await page.goto('/assets');
  // A tap on the card, not on a holding listed on it, opens the account.
  await page.locator('.asset-card', { hasText: 'E2E Crypto wallet' }).locator('.asset-card-worth').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: 'E2E Crypto wallet' })).toBeVisible();
  await expect(dialog.locator('.stat-tile', { hasText: 'Market value' })).toContainText('$6,000');
  await expect(dialog.locator('.stat-tile', { hasText: 'Invested' })).toContainText('$5,000');
  await expect(dialog.locator('.stat-tile', { hasText: 'Gain/loss' })).toContainText('+$1,000');
  await expect(dialog.locator('.stat-tile', { hasText: 'Gain/loss' })).toContainText('+20%');
  await expect(dialog.locator('.tracker-chart .comparison-legend')).toContainText('Market value');
  await expect(dialog.locator('.tracker-chart .comparison-legend')).toContainText('Invested');
  await expect(dialog.locator('.account-holdings-table')).toContainText('Ethereum (ETH)');
  // A coin changes only through Buy, Sell or Swap: its ⋯ has no Edit, and a tap on it opens its Tracker, not Edit record.
  const row = dialog.locator('.account-holdings-table tbody tr', { hasText: 'Ethereum (ETH)' });
  await row.getByRole('button', { name: /Account actions/ }).click();
  await expect(page.getByRole('menuitem', { name: 'Swap' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Edit' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await row.locator('th').click();
  await expect(page.getByRole('heading', { name: 'Edit record' })).toHaveCount(0);
  await expect(page.locator('.stat-tile', { hasText: 'Average buy price' })).toContainText('$2,500');
});

test('SET-011 the financial report downloads as a multi-page PDF built from the owner\'s backup', async ({ page }, testInfo) => {
  await page.goto('/settings#data-tools');
  const button = page.getByRole('button', { name: 'Download financial report (PDF)' });
  const [download] = await Promise.all([page.waitForEvent('download'), button.click()]);
  expect(download.suggestedFilename()).toBe('personal-financial-report.pdf');
  const file = testInfo.outputPath('personal-financial-report.pdf');
  await download.saveAs(file);
  const { PDFDocument } = await import('pdf-lib');
  const pdf = await PDFDocument.load(await (await import('node:fs/promises')).readFile(file));
  expect(pdf.getTitle()).toBe('Personal financial report');
  expect(pdf.getPageCount()).toBeGreaterThan(3);
  await expect(page.getByRole('status').filter({ hasText: 'Your PDF is ready.' })).toBeVisible();
});

test('SHELL-034 a tab left open across an update of the app reloads by itself when its old code is gone', async ({ page }) => {
  await page.goto('/upcoming');
  await expect(page.locator('.recurring-row').first()).toBeVisible();
  await page.waitForLoadState('networkidle');
  // The new deployment no longer serves the files this page was built with; a fresh page asks for files that exist.
  // The route stays on through the reload: taking it off while the page loads can leave a request without an answer.
  let missing = 0, updated = false;
  page.on('request', request => { if (request.isNavigationRequest()) updated = true; });
  await page.route('**/_next/static/chunks/**', route => {
    if (updated) return route.continue();
    missing++;
    return route.fulfill({ status: 404, body: 'Not found' });
  });
  const reloaded = page.waitForEvent('load');
  await page.locator('.recurring-row .recurring-edit').first().click();
  await reloaded;
  expect(missing).toBeGreaterThan(0);
  await expect(page.locator('.recurring-row').first()).toBeVisible();
  await expect(page.getByText('Please try again.')).toHaveCount(0);
  await page.locator('.recurring-row .recurring-edit').first().click();
  await expect(page.getByRole('dialog')).toBeVisible();
});
