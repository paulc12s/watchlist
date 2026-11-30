// Copyright (c) 2026 Paul Constantinides. Licensed under the MIT License; see LICENSE.
// Review mode in a real browser: rating cards, and the sheets around them
'use strict';

const { test, expect, row, toast } = require('./fixtures');

async function openReview(page) {
  await page.locator('.mode-switch [data-mode="review"]').click();
  await expect(page.locator('#categoryName')).toHaveText('Most watched', { timeout: 10000 });
  await expect(page.locator('#card .title')).toBeVisible({ timeout: 10000 });
}

test('a thumb up, a thumb down and a heart each rate the card and deal the next', async ({ app: page }) => {
  await openReview(page);
  const titles = [];
  for (const action of ['up', 'down', 'love']) {
    const title = (await page.locator('#card .title').textContent()).trim();
    titles.push(title);
    await page.locator(`.actions [data-action="${action}"]`).click();
    await expect(page.locator('#card .title')).not.toHaveText(title);
  }
  await page.locator('.mode-switch [data-mode="rated"]').click();
  for (const title of titles) await expect(row(page, 'ratedList', title)).toBeVisible();
});

test('keyboard: right arrow likes, down arrow goes back to it', async ({ app: page }) => {
  await openReview(page);
  const first = (await page.locator('#card .title').textContent()).trim();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#card .title')).not.toHaveText(first);
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('#card .title')).toHaveText(first);
});

test('the whole list, For you and My taste open, and a list can be chosen', async ({ app: page }) => {
  await openReview(page);
  await page.locator('#viewList').click();
  await expect(page.locator('#listSheet')).toBeVisible();
  await expect(page.locator('#listRows li').first()).toBeVisible();
  await page.locator('#listSheet [data-close]').click();

  await page.locator('#forYouButton').click();
  await expect(page.locator('#forYouBody')).toContainText(/Give at least|Loading film data/);
  await page.locator('#forYouSheet [data-close]').click();

  await page.locator('#tasteButton').click();
  await expect(page.locator('#tasteSheet')).toBeVisible();
  await page.locator('#tasteSheet [data-close]').click();

  await page.locator('#categoryButton').click();
  await page.locator('#categoryList [data-category]').nth(2).click();
  await expect(page.locator('#categorySheet')).not.toBeVisible();
  await expect(page.locator('#categoryName')).not.toHaveText('Most watched');
  await expect(toast(page)).toHaveClass(/show/);
});
