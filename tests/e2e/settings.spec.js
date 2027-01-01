// Copyright (c) 2026 Paul Constantinides. Licensed under the MIT License; see LICENSE.
// Settings in a real browser: backups (export, import, undoing an import),
// keys, cleanup and the look of the app
'use strict';

const fs = require('node:fs');
const { test, expect, addByHand, row, toast } = require('./fixtures');

async function openSettings(page) {
  await page.locator('#settingsButton').click();
  await expect(page.locator('#settingsSheet')).toBeVisible();
}

test('export, then import into an empty browser, then undo the import', async ({ app: page, browser }, testInfo) => {
  await addByHand(page, 'Exported film');
  await openSettings(page);
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#exportBackup').click()]);
  expect(download.suggestedFilename()).toMatch(/^watchlist-.*\.json$/);
  const file = testInfo.outputPath('export.json');
  await download.saveAs(file);
  const exported = JSON.parse(fs.readFileSync(file, 'utf8'));
  expect(exported.titles.map(t => t.title)).toContain('Exported film');
  await expect(page.locator('#backupStatus')).not.toBeEmpty();

  // A second, empty browser: deleting the title here and importing brings it back
  await page.locator('#settingsSheet [data-close]').click();
  await row(page, 'titleList', 'Exported film').locator('[data-action="open"]').click();
  await page.locator('#titleDelete').click();
  await expect(row(page, 'titleList', 'Exported film')).toHaveCount(0);

  await openSettings(page);
  await page.locator('#importFile').setInputFiles(file);
  await expect(page.locator('#settingsSheet')).not.toBeVisible();
  await expect(toast(page)).toContainText('Imported: 1 new');
  await expect(row(page, 'titleList', 'Exported film')).toBeVisible();

  // The import can be undone from Settings
  await openSettings(page);
  await expect(page.locator('#restoreSnapshot')).toBeVisible();
  await expect(page.locator('#restoreSnapshot')).toContainText('Undo the last import');
  await page.locator('#restoreSnapshot').click();
  await expect(toast(page)).toContainText('Put back as before');
  await page.locator('#settingsSheet [data-close]').click();
  await expect(row(page, 'titleList', 'Exported film')).toHaveCount(0);
});

test('a file that is not a backup is refused in the sheet', async ({ app: page }, testInfo) => {
  const file = testInfo.outputPath('not-a-backup.json');
  fs.writeFileSync(file, '{"hello": 1}');
  await openSettings(page);
  await page.locator('#importFile').setInputFiles(file);
  await expect(page.locator('#importError')).toBeVisible();
  await expect(page.locator('#importError')).toContainText('Import failed');
  await expect(page.locator('#settingsSheet')).toBeVisible();
});

test('OMDb and TMDB keys: a bad OMDb key is refused, good ones are saved and kept', async ({ app: page }) => {
  await openSettings(page);
  await page.locator('#omdbKey').fill('nope');
  await page.locator('#omdbSave').click();
  await expect(page.locator('#omdbError')).toContainText('8 characters');

  await page.locator('#omdbKey').fill('1a2b3c4d');
  await page.locator('#omdbSave').click();
  await expect(page.locator('#settingsSheet')).not.toBeVisible();
  await expect(toast(page)).toContainText('OMDb key saved');

  await openSettings(page);
  await page.locator('#tmdbKey').fill('abc123');
  await page.locator('#tmdbSave').click();
  await expect(toast(page)).toContainText('TMDB key saved');

  await page.waitForTimeout(1000);
  await page.reload();
  await openSettings(page);
  await expect(page.locator('#omdbKey')).toHaveValue('1a2b3c4d');
  await expect(page.locator('#tmdbKey')).toHaveValue('abc123');
});

test('theme, appearance and cleanup', async ({ app: page }) => {
  await addByHand(page, 'Tidy me');
  await openSettings(page);
  await page.locator('#paletteChoice [data-palette="desert"]').click();
  await expect(page.locator('html')).toHaveAttribute('data-palette', 'desert');
  await expect(page.locator('#paletteChoice [data-palette="desert"]')).toHaveAttribute('aria-checked', 'true');
  await page.locator('#schemeChoice [data-scheme="dark"]').click();
  await expect(page.locator('html')).toHaveAttribute('data-scheme', 'dark');

  await page.locator('#runCleanup').click();
  await expect(page.locator('#cleanupReport')).toContainText('Checked 1 title');
  await expect(page.locator('#cleanupReport')).toContainText('matching what you see');
  await expect(toast(page)).toHaveClass(/show/);
});

test('export leaves API keys out unless asked, and asks afresh each time', async ({ app: page }, testInfo) => {
  await openSettings(page);
  await page.locator('#omdbKey').fill('1a2b3c4d');
  await page.locator('#omdbSave').click();
  await expect(toast(page)).toContainText('OMDb key saved');

  const exported = async name => {
    const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#exportBackup').click()]);
    const file = testInfo.outputPath(name);
    await download.saveAs(file);
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  };
  await openSettings(page);
  await expect(page.locator('#includeKeys')).not.toBeChecked();
  const plain = await exported('plain.json');
  expect(plain.settings.theme).toBeTruthy();
  expect(JSON.stringify(plain)).not.toContain('1a2b3c4d');

  await page.locator('#includeKeys').check();
  expect((await exported('keys.json')).settings.omdbKey).toBe('1a2b3c4d');

  await page.locator('#settingsSheet [data-close]').click();
  await openSettings(page);
  await expect(page.locator('#includeKeys')).not.toBeChecked();

  // No settings, no keys
  await page.locator('#includeKeys').check();
  await page.locator('#includeSettings').uncheck();
  await expect(page.locator('#includeKeys')).toBeDisabled();
  expect((await exported('titles.json')).settings).toBeUndefined();
});

test('the region for where to watch: the US until changed, kept, and used', async ({ app: page }) => {
  await openSettings(page);
  const region = page.locator('#region');
  await expect(region).toHaveValue('US');
  await expect(region).toBeDisabled();
  await page.locator('#tmdbKey').fill('abc123');
  await page.locator('#tmdbSave').click();
  await openSettings(page);
  await expect(region).toBeEnabled();
  await region.selectOption('GB');

  // Kept after a reload, once the save (held back SAVE_DELAY_MS) is done
  await page.waitForTimeout(1000);
  await page.reload();
  await openSettings(page);
  await expect(region.locator('option')).toHaveCount(2);
  await expect(region).toHaveValue('GB');
  await page.locator('#settingsSheet [data-close]').click();

  await page.locator('#addButton').click();
  await page.locator('#addSearch').fill('Testfilm');
  await page.locator('#addResults .result', { hasText: 'Testfilm' }).first().click();
  const where = page.locator('#addChosen .where');
  await expect(where).toContainText('BritBox');
  await expect(where.locator('.where-source')).toHaveAttribute('title', 'From JustWatch · United Kingdom');
  await expect(where).not.toContainText('Netflix');
});
