// Keyboard flow (docs/agents/interface.md, Keyboard; lib/keyboard-flow.ts), in a real browser: Enter walks a form's
// fields and saves from the last one, Escape closes the topmost layer and hands the focus back, and an Escape nothing
// took dismisses the alert on screen.
import { test, expect } from './test.mjs';
import { resetDatabase } from './helpers.mjs';
import { testAccount } from './settings.mjs';

test.beforeEach(async () => { await resetDatabase(); });

test.describe('signed out', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test('KEY-001 sign-in: Enter in the email goes to the password, Enter in the password signs in', async ({ page }) => {
    await page.goto('/sign-in');
    const email = page.getByLabel('Email address'), password = page.getByLabel('Password', { exact: true });
    await email.fill(testAccount.email);
    await expect(email).toHaveAttribute('enterkeyhint', 'next');
    await email.press('Enter');
    await expect(password).toBeFocused();
    await expect(page).toHaveURL(/\/sign-in/);
    await expect(password).toHaveAttribute('enterkeyhint', 'done');
    await password.pressSequentially(testAccount.password);
    await password.press('Enter');
    await expect(page.getByRole('heading', { name: /^Welcome( back)?, E2E Tester!$/ })).toBeVisible();
  });
});

test('KEY-002 KEY-003 Add expense: Enter moves on without saving, Escape closes a picker and then the dialog, focus returns', async ({ page }) => {
  await page.goto('/transactions');
  const saves = [];
  page.on('request', request => { if (request.method() === 'POST' && request.url().includes('/api/records')) saves.push(request.url()); });
  const add = page.getByRole('button', { name: 'Add transaction' });
  await add.click();
  await page.getByRole('menuitem', { name: 'Add expense' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add expense' });
  const amount = dialog.getByPlaceholder('0').first();
  await expect(amount).toBeFocused();
  await expect(amount).toHaveAttribute('enterkeyhint', 'next');
  await page.keyboard.press('Enter');
  // An empty amount is not a reason to stay: Enter goes on, and nothing is saved or flagged.
  await expect(amount).not.toBeFocused();
  expect(await page.evaluate(() => document.activeElement?.closest('[role=dialog]')?.querySelector('form') !== null)).toBe(true);
  await expect(dialog).toBeVisible();
  expect(saves).toEqual([]);
  // A picker's popover is the topmost layer: Escape closes it alone, and the focus is back on its button.
  const account = dialog.getByRole('button', { name: 'Cash account' });
  await account.focus();
  await page.keyboard.press('Enter');
  const search = page.getByLabel('Search accounts...');
  await expect(search).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(search).toBeHidden();
  await expect(dialog).toBeVisible();
  await expect(account).toBeFocused();
  // Nothing was typed, so the next Escape closes the dialog without asking, and the focus goes back to what opened it.
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(add).toBeFocused();
  expect(saves).toEqual([]);
});

test('KEY-004 KEY-005 ⌘/Ctrl+Enter saves from a note, and Escape dismisses the Saved alert', async ({ page }) => {
  await page.goto('/transactions');
  await page.getByRole('row', { name: /^View details for E2E Coffee/ }).getByText('E2E Coffee', { exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: /^Edit/ }).first().click();
  const dialog = page.getByRole('dialog').filter({ has: page.locator('form.expense-form') });
  const notes = dialog.getByLabel('Notes (optional)');
  if (!await notes.isVisible()) await dialog.getByText('Optional details', { exact: true }).click();
  await notes.fill('Line one');
  await notes.press('Enter');
  await notes.pressSequentially('Line two');
  await expect(notes).toHaveValue('Line one\nLine two');
  await expect(dialog).toBeVisible();
  await notes.press('ControlOrMeta+Enter');
  await expect(dialog).toBeHidden();
  const saved = page.locator('[data-sonner-toast]').filter({ hasText: 'Saved' });
  await expect(saved).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(saved).toBeHidden({ timeout: 1500 });
});
