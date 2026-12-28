// Alignment check of every screen, each of its tabs, each Settings section and every dialog, at desktop, tablet and
// phone width: controls that share a row share one top and one height, and a table's header starts where its column
// does (docs/agents/interface.md, Alignment). The measuring is e2e/alignment-audit.mjs; a failure names the row and
// the control that is off, in pixels.
import { expect, test } from './test.mjs';
import { alignmentProblems } from './alignment-audit.mjs';
import { resetDatabase } from './helpers.mjs';
import { dialogs, workspace } from './screen-list.mjs';

const loading = '[class*="skeleton"], [data-slot="skeleton"], [aria-busy="true"]';
const widths = { desktop: { width: 1280, height: 900 }, tablet: { width: 820, height: 1180 }, phone: { width: 390, height: 844 } };
const sections = ['telegram', 'apps', 'security', 'household', 'categories', 'tags', 'rules', 'businesses', 'benchmarks', 'data-tools'];

async function settled(page) {
  await expect(page.locator(loading)).toHaveCount(0);
  await page.waitForLoadState('networkidle');
  await page.waitForFunction(() => document.getAnimations().every(animation => animation.playState !== 'running'));
}

async function open(page, screen) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize(widths.desktop);
  await page.goto(screen.path);
  if (screen.ready) await expect(screen.ready(page)).toBeVisible();
  await settled(page);
}

/** The problems on the page as it stands, at every width, each line saying where it was found. */
async function problemsAtEveryWidth(page, where, root) {
  const found = [];
  for (const [size, viewport] of Object.entries(widths)) {
    await page.setViewportSize(viewport);
    await settled(page);
    for (const problem of await page.evaluate(alignmentProblems, root)) found.push(`${where} at ${size} width: ${problem}`);
  }
  await page.setViewportSize(widths.desktop);
  return found;
}

test.beforeEach(async () => { await resetDatabase(); });

for (const screen of workspace) test(`ALIGN ${screen.name}`, async ({ page }) => {
  test.setTimeout(180_000);
  await open(page, screen);
  // Every view of the screen: its tabs sit in the top bar at desktop width.
  const tabs = page.locator('.segmented.page-tabs > button');
  const views = await tabs.count();
  const found = [];
  for (let view = 0; view < Math.max(views, 1); view++) {
    let where = screen.name;
    if (views) { await tabs.nth(view).click(); await settled(page); where += ' › ' + (await tabs.nth(view).innerText()).trim(); }
    found.push(...await problemsAtEveryWidth(page, where));
  }
  expect(found).toEqual([]);
});

for (const section of sections) test(`ALIGN settings ${section}`, async ({ page }) => {
  await open(page, { path: '/settings#' + section });
  expect(await problemsAtEveryWidth(page, 'settings › ' + section)).toEqual([]);
});

for (const dialog of dialogs) test(`ALIGN dialog ${dialog.name}`, async ({ page }) => {
  await open(page, workspace.find(screen => screen.name === dialog.screen));
  await dialog.open(page, (key, params = {}) => Object.entries(params).reduce((text, [name, value]) => text.replaceAll(`{${name}}`, value), key));
  const role = dialog.role ?? 'dialog';
  await expect(page.getByRole(role).last()).toBeVisible();
  await expect(page.getByRole('menu')).toHaveCount(0);
  expect(await problemsAtEveryWidth(page, 'dialog ' + dialog.name, `[role=${role}]`)).toEqual([]);
});
