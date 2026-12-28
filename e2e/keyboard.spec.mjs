// Keyboard flow (docs/agents/interface.md, Keyboard; lib/keyboard-flow.ts), in a real browser: Enter walks a form's
// fields and saves from the last one, Escape closes the topmost layer and hands the focus back, and an Escape nothing
// took dismisses the alert on screen.
import { test, expect } from './test.mjs';
import { closeDialog, resetDatabase } from './helpers.mjs';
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

// The menu's closing animation outlasts the dialog's opening. It then took focus back, the dialog pulled it in again with
// the field's text selected, and the next key replaced what was typed: 1250 became 250.
test('KEY-007 what is typed as soon as a dialog opens from a menu is kept', async ({ page }) => {
  await page.goto('/transactions');
  for (const item of ['Add expense', 'Add income']) {
    await page.getByRole('button', { name: 'Add transaction' }).click();
    await page.getByRole('menuitem', { name: item }).click();
    const amount = page.getByRole('dialog', { name: item }).getByPlaceholder('0').first();
    await expect(amount).toBeFocused();
    await page.keyboard.type('1234567', { delay: 70 });
    await expect(amount).toHaveValue('1,234,567');
    await closeDialog(page);
  }
});

// The Name field shows a category standing in for a name as empty. It once did so on every keystroke, so the last
// letter of "charity" under Charity emptied the field and the word could not be typed.
test('KEY-006 the Name field keeps a typed word that spells the category, on Add and on Edit', async ({ page }) => {
  await page.goto('/transactions');
  await page.getByRole('button', { name: 'Add transaction' }).click();
  await page.getByRole('menuitem', { name: 'Add expense' }).click();
  let dialog = page.getByRole('dialog', { name: 'Add expense' });
  await dialog.getByRole('button', { name: 'Category' }).click();
  await page.getByRole('button', { name: 'Charity', exact: true }).click();
  let name = dialog.getByLabel('Name', { exact: true });
  await expect(name).toHaveValue('');
  for (const word of ['charity', 'Charity', 'Living expense', 'Charity dinner']) {
    await name.fill('');
    await name.pressSequentially(word);
    await expect(name).toHaveValue(word);
  }
  // Another category chosen afterwards leaves what was typed alone.
  await name.fill('');
  await name.pressSequentially('charity');
  await dialog.getByRole('button', { name: 'Category' }).click();
  await page.getByRole('button', { name: 'Living expense', exact: true }).click();
  await expect(name).toHaveValue('charity');
  await closeDialog(page);

  await page.getByRole('button', { name: 'Add transaction' }).click();
  await page.getByRole('menuitem', { name: 'Add income' }).click();
  dialog = page.getByRole('dialog', { name: 'Add income' });
  name = dialog.getByLabel('Name', { exact: true });
  for (const word of ['Other income', 'Salary', 'salary']) {
    await name.fill('');
    await name.pressSequentially(word);
    await expect(name).toHaveValue(word);
  }
  await closeDialog(page);

  // A saved expense: its name can be retyped as its category, and it is saved as typed.
  await page.getByRole('row', { name: /View details for E2E Lunch/ }).getByText('E2E Lunch', { exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Edit E2E Lunch', exact: true }).click();
  dialog = page.getByRole('dialog');
  name = dialog.getByLabel('Name', { exact: true });
  await expect(name).toHaveValue('E2E Lunch');
  await name.fill('');
  await name.pressSequentially('living expense');
  await expect(name).toHaveValue('living expense');
  await name.fill('');
  await name.pressSequentially('Lunch out');
  await expect(name).toHaveValue('Lunch out');
  await dialog.getByRole('button', { name: /^Save/ }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('row', { name: /View details for Lunch out/ })).toBeVisible();
  // Saved without a name of its own, it opens with the field empty and takes the category's word again.
  await page.getByRole('row', { name: /View details for Lunch out/ }).getByText('Lunch out', { exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Edit Lunch out', exact: true }).click();
  name = page.getByRole('dialog').getByLabel('Name', { exact: true });
  await name.fill('Living expense');
  await page.getByRole('dialog').getByRole('button', { name: /^Save/ }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('row', { name: /View details for Living expense/ }).locator('strong').first().click();
  await page.getByRole('dialog').getByRole('button', { name: /^Edit Living expense/ }).click();
  name = page.getByRole('dialog').getByLabel('Name', { exact: true });
  await expect(name).toHaveValue('');
  // An empty name is not saved: the field turns invalid, takes the focus and says why. Its own word is enough.
  await page.getByRole('dialog').getByRole('button', { name: /^Save/ }).click();
  await expect(name).toHaveAttribute('aria-invalid', 'true');
  await expect(name).toBeFocused();
  await expect(page.getByRole('dialog').getByText('Enter a name.')).toBeVisible();
  await name.pressSequentially('Living expense');
  await expect(name).toHaveValue('Living expense');
  await expect(name).not.toHaveAttribute('aria-invalid', 'true');
});
