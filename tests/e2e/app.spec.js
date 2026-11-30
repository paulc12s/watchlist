// Copyright (c) 2026 Paul Constantinides. Licensed under the MIT License; see LICENSE.
// The main things you do in app.html, in a real browser. See fixtures.js for
// what stands in for the outside services.
'use strict';

const { test, expect, FILM, SHORT_PLOT, FULL_PLOT } = require('./fixtures');

const row = (page, panel, title) => page.locator(`#${panel} .title-row`, { hasText: title });

async function addByHand(page, title) {
  await page.locator('#addButton').click();
  await page.locator('#addModes [data-add-mode="manual"]').click();
  await page.locator('#manualTitle').fill(title);
  await page.locator('#addToList').click();
  await expect(page.locator('#addSheet')).not.toBeVisible();
}

test('switches between the three modes', async ({ app: page }) => {
  for (const [mode, panel] of [['rated', '#ratedPanel'], ['review', '#reviewPanel'], ['watchlist', '#watchlistPanel']]) {
    await page.locator(`.mode-switch [data-mode="${mode}"]`).click();
    await expect(page.locator(panel)).toBeVisible();
    await expect(page.locator(`.mode-switch [data-mode="${mode}"]`)).toHaveAttribute('aria-selected', 'true');
  }
});

test('review mode loads a list to rate', async ({ app: page }) => {
  await page.locator('.mode-switch [data-mode="review"]').click();
  await expect(page.locator('#categoryName')).not.toHaveText('Loading…', { timeout: 10000 });
});

test('adds a title by hand, deletes it, and undo brings it back', async ({ app: page }) => {
  await addByHand(page, 'My home movie');
  await expect(row(page, 'titleList', 'My home movie')).toBeVisible();

  await row(page, 'titleList', 'My home movie').locator('[data-action="open"]').click();
  await expect(page.locator('#titleSheet')).toBeVisible();
  await page.locator('#titleDelete').click();
  await expect(row(page, 'titleList', 'My home movie')).toHaveCount(0);

  await page.locator('#undoButton').click();
  await expect(row(page, 'titleList', 'My home movie')).toBeVisible();
});

test('rating a title in its sheet moves it to Rated', async ({ app: page }) => {
  await addByHand(page, 'Seen it');
  await row(page, 'titleList', 'Seen it').locator('[data-action="open"]').click();
  await page.locator('#titleThumbs [data-thumb="love"]').click();
  await page.locator('#titleWant').click();
  await page.locator('#titleSave').click();
  await page.locator('.mode-switch [data-mode="rated"]').click();
  await expect(row(page, 'ratedList', 'Seen it')).toBeVisible();
});

test('search finds a film; more details open on request and saving still works', async ({ app: page }) => {
  await page.locator('#addButton').click();
  await page.locator('#addSearch').fill('Testfilm');
  await page.locator('#addResults .result', { hasText: FILM.Title }).first().click();

  const chosen = page.locator('#addChosen');
  await expect(chosen.locator('.plot')).toHaveText(SHORT_PLOT);
  // Closed at first: nothing beyond the summary
  await expect(chosen.locator('.more-details')).not.toHaveAttribute('open', '');
  await expect(page.locator('#addToList')).toBeVisible();

  await chosen.locator('.more-details summary').click();
  await expect(chosen.locator('.more-plot')).toHaveText(FULL_PLOT);
  await expect(chosen.locator('.plot')).toBeHidden();
  const body = chosen.locator('.more-body');
  for (const text of ['123K votes', '91%', 'Metacritic', 'Won 2 Oscars', 'Dee Rector', 'Rita Writer', 'Ann Actor', '101 min', '$1,000,000']) {
    await expect(body).toContainText(text);
  }
  await expect(body.locator('a[href="https://www.imdb.com/title/tt0000042/"]')).toBeVisible();

  await page.locator('#addToList').click();
  await expect(row(page, 'titleList', FILM.Title)).toBeVisible();
});

test('changing the review order in settings keeps the sheet open and a typed key', async ({ app: page }) => {
  await page.locator('#settingsButton').click();
  const sheet = page.locator('#settingsSheet');
  await expect(sheet).toBeVisible();
  await page.locator('#omdbKey').fill('1a2b3c4d');
  await sheet.locator('[data-order="shuffled"]').click();
  await expect(sheet.locator('[data-order="shuffled"]')).toHaveAttribute('aria-checked', 'true');
  await expect(sheet.locator('[data-order="ranked"]')).toHaveAttribute('aria-checked', 'false');
  await expect(page.locator('#omdbKey')).toHaveValue('1a2b3c4d');
  await expect(sheet).toBeVisible();

  // Remembered after a reload, once the save (held back SAVE_DELAY_MS) is done
  await page.waitForTimeout(1000);
  await page.reload();
  await page.locator('#settingsButton').click();
  await expect(page.locator('#settingsSheet [data-order="shuffled"]')).toHaveAttribute('aria-checked', 'true');
});
