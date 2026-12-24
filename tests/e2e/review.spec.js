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

test('a note saves without rating; My taste lists the title, and tapping it deals it again', async ({ app: page }) => {
  await openReview(page);
  const title = (await page.locator('#card .title').textContent()).trim();
  await page.keyboard.press('n');
  await expect(page.locator('#noteSheet')).toBeVisible();
  await expect(page.locator('#noteFilm')).toContainText(title);
  await page.locator('#noteText').fill('Heard good things');
  await page.locator('#noteSave').click();
  await expect(page.locator('#noteSheet')).not.toBeVisible();
  await expect(toast(page)).toContainText('Saved. Swipe right or left to rate it.');

  await page.locator('.actions [data-action="up"]').click();
  await expect(page.locator('#card .title')).not.toHaveText(title);
  await page.locator('#tasteButton').click();
  await page.locator('#tasteBody .film-row', { hasText: title }).click();
  await expect(page.locator('#tasteSheet')).not.toBeVisible();
  await expect(page.locator('#card .title')).toHaveText(title);
});

test('choose a list: searching finds a title and deals it next', async ({ app: page }) => {
  await openReview(page);
  await page.locator('#categoryButton').click();
  await page.locator('#titleSearch').fill('Testfilm');
  await expect(page.locator('#categoryList')).toBeHidden();
  await page.locator('#titleSearchResults [data-found]', { hasText: 'Testfilm' }).first().click();
  await expect(page.locator('#categorySheet')).not.toBeVisible();
  await expect(page.locator('#card .title')).toHaveText('Testfilm');
});

test('the whole list: a row deals its title, and a poster that fails is looked up again', async ({ app: page }) => {
  // One poster that won't load
  let failed = 0;
  page.expectFailedLoads = true;
  // Counted from the start: the lookup can go out as soon as the row draws
  const wikiAsked = [];
  page.on('request', request => { if (/wikipedia|wikidata/.test(request.url())) wikiAsked.push(request.url()); });
  await page.route('https://m.media-amazon.com/images/M/tt0110912.jpg', route => { failed++; return route.fulfill({ status: 404, body: '' }); });
  await openReview(page);
  await page.locator('#viewList').click();
  const second = page.locator('#listRows [data-list-key]').nth(1);
  await expect(second).toBeVisible();
  const key = await second.getAttribute('data-list-key');
  // The broken image gives way to a stand-in, and a replacement is looked
  // for (OMDb has only the broken one, so Wikipedia is asked next)
  await expect.poll(() => failed).toBeGreaterThan(0);
  await expect.poll(() => wikiAsked.length).toBeGreaterThan(0);
  await expect(page.locator(`#listRows [data-list-key="tt0110912"] img[src*="tt0110912"]`)).toHaveCount(0);

  await second.click();
  await expect(page.locator('#listSheet')).not.toBeVisible();
  const title = (await page.locator('#card .title').textContent()).trim();
  expect(title.length).toBeGreaterThan(0);
  expect(key).toBe('tt0110912');
});

test('posters that failed while offline come back with the connection', async ({ app: page }) => {
  page.expectFailedLoads = true;
  // The route stays for the whole test: taking it away while posters are being
  // asked for can have a request answered twice, which fails the test
  let offline = true;
  await page.route('https://m.media-amazon.com/**', route => offline ? route.abort('internetdisconnected') : route.fallback());
  await openReview(page);
  await page.locator('#viewList').click();
  const second = page.locator('#listRows [data-list-key]').nth(1);
  await expect(second.locator('span.thumb')).toBeVisible();
  await expect(second.locator('img')).toHaveCount(0);

  offline = false;
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(second.locator('img')).toBeVisible();
  await expect.poll(() => second.locator('img').evaluate(img => img.naturalWidth)).toBeGreaterThan(0);
});
