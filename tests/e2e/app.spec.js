// Copyright (c) 2026 Paul Constantinides. Licensed under the MIT License; see LICENSE.
// The main things you do in app.html, in a real browser. See fixtures.js for
// what stands in for the outside services.
'use strict';

const { test, expect, FILM, SHORT_PLOT, FULL_PLOT, addByHand, row } = require('./fixtures');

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

test('closing a title\'s sheet asks before losing changes, and doesn\'t when there are none', async ({ app: page }) => {
  await addByHand(page, 'Noted');
  const asked = [];
  let answer = false;
  page.on('dialog', dialog => {
    asked.push(dialog.message());
    return answer ? dialog.accept() : dialog.dismiss();
  });
  const sheet = page.locator('#titleSheet');
  const open = () => row(page, 'titleList', 'Noted').locator('.row-main').click();
  await open();
  await page.mouse.click(5, 5);
  await expect(sheet).not.toBeVisible();
  expect(asked).toEqual([]);

  await open();
  await page.locator('#titleNotes').fill('Half a thought');
  await page.mouse.click(5, 5);
  await expect.poll(() => asked.length).toBe(1);
  await page.locator('#titleSheet [data-close]').click();
  await expect.poll(() => asked.length).toBe(2);
  await page.locator('#titleNotes').press('Escape');
  await expect.poll(() => asked.length).toBe(3);
  await expect(sheet).toBeVisible();
  await expect(page.locator('#titleNotes')).toHaveValue('Half a thought');

  // Dragging from the text to outside the sheet isn't a tap on the backdrop
  const box = await page.locator('#titleNotes').boundingBox();
  await page.mouse.move(box.x + 20, box.y + 20);
  await page.mouse.down();
  await page.mouse.move(5, 5);
  await page.mouse.up();
  await expect(sheet).toBeVisible();
  expect(asked.length).toBe(3);

  answer = true;
  await page.locator('#titleSheet [data-close]').click();
  await expect(sheet).not.toBeVisible();
  await open();
  await expect(page.locator('#titleNotes')).toHaveValue('');
  await page.locator('#titleNotes').fill('Kept');
  await page.locator('#titleSave').click();
  await expect(sheet).not.toBeVisible();
  expect(asked.length).toBe(4);
});

test('tapping Loved again in the sheet takes the rating back', async ({ app: page }) => {
  await addByHand(page, 'Not so sure');
  const open = panel => row(page, panel, 'Not so sure').locator('.row-main').click();
  await open('titleList');
  await page.locator('#titleThumbs [data-thumb="love"]').click();
  await page.locator('#titleSave').click();
  await page.locator('.mode-switch [data-mode="rated"]').click();
  await open('ratedList');
  await page.locator('#titleThumbs [data-thumb="love"]').click();
  await page.locator('#titleSave').click();
  await expect(row(page, 'ratedList', 'Not so sure')).toHaveCount(0);
  await page.locator('.mode-switch [data-mode="watchlist"]').click();
  await open('titleList');
  await expect(page.locator('#titleThumbs [aria-checked="true"]')).toHaveCount(0);
  await expect(page.locator('#titleStars .filled')).toHaveCount(0);
});

test('a database that won’t open: the page says so, and every mode still works', async ({ app: page, errors }) => {
  await page.addInitScript(() => {
    IDBFactory.prototype.open = () => { throw new Error('no database'); };
  });
  await page.reload();
  await expect(page.locator('.save-banner')).toContainText('couldn’t be loaded');
  await expect(page.locator('#titleList')).toContainText('Nothing to watch yet');
  await page.locator('.mode-switch [data-mode="review"]').click();
  await expect(page.locator('#card .title')).toBeVisible();
  await expect(page.locator('#categoryName')).not.toHaveText('Loading…');
  // The failure to load is logged, and nothing else goes wrong
  expect(errors.filter(error => !/Load error/.test(error))).toEqual([]);
  errors.length = 0;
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

async function chooseTestfilm(page) {
  await page.locator('#addButton').click();
  await page.locator('#addSearch').fill('Testfilm');
  await page.locator('#addResults .result', { hasText: FILM.Title }).first().click();
  await expect(page.locator('#addChosen .trailer-link')).toBeVisible();
}

// Taps a link and returns where its new tab went
async function follow(page, link) {
  const [tab] = await Promise.all([page.waitForEvent('popup'), link.click()]);
  await tab.waitForLoadState();
  const url = new URL(tab.url());
  await tab.close();
  return url;
}

test('add sheet: the poster opens a web search and Trailer a YouTube one, leaving the sheet as it was', async ({ app: page }) => {
  await chooseTestfilm(page);
  const web = await follow(page, page.locator('#addChosen .chosen-poster'));
  expect(web.hostname).toBe('www.google.com');
  expect(web.searchParams.get('q')).toBe('Testfilm 2001 movie');
  const trailer = await follow(page, page.locator('#addChosen .trailer-link'));
  expect(trailer.pathname).toBe('/results');
  expect(trailer.searchParams.get('search_query')).toBe('Testfilm 2001 official trailer');
  await expect(page.locator('#addToList')).toBeVisible();
});

test('with a TMDB key, Trailer opens the trailer itself, in the add sheet and the title\'s', async ({ app: page }) => {
  await page.locator('#settingsButton').click();
  await page.locator('#tmdbKey').fill('abc123');
  await page.locator('#tmdbSave').click();
  await chooseTestfilm(page);
  const direct = 'https://www.youtube.com/watch?v=trailer_042';
  await expect(page.locator('#addChosen .trailer-link')).toHaveAttribute('href', direct);
  expect((await follow(page, page.locator('#addChosen .trailer-link'))).href).toBe(direct);

  await page.locator('#addToList').click();
  await row(page, 'titleList', FILM.Title).locator('[data-action="open"]').click();
  await expect(page.locator('#titleDetails .trailer-link')).toHaveAttribute('href', direct);
});

test('search narrows titles and chips, and the × clears it', async ({ app: page }) => {
  await addByHand(page, 'Alpha');
  await addByHand(page, 'Beta');
  const search = page.locator('#listSearch');
  const clear = page.locator('#listSearchClear');
  const chips = page.locator('#filterChips .chip');
  const all = await chips.count();
  await expect(search).toBeHidden();
  await page.locator('#searchToggle').click();
  await expect(search).toBeFocused();
  await expect(clear).toBeHidden();
  const height = async () => (await page.locator('#filterChips').boundingBox()).height;
  const before = await height();

  await search.fill('film');
  await expect(chips).toHaveCount(1);
  await expect(chips).toContainText('Films');

  await search.fill('alph');
  await expect(row(page, 'titleList', 'Alpha')).toBeVisible();
  await expect(row(page, 'titleList', 'Beta')).toHaveCount(0);
  await expect(chips).toHaveCount(0);
  await expect(page.locator('#filterChips')).toHaveText('No matching tags');
  expect(Math.abs(await height() - before)).toBeLessThan(2);

  await page.screenshot({ path: test.info().outputPath('search.png') });
  await clear.click();
  await expect(search).toHaveValue('');
  await expect(search).toBeFocused();
  await expect(clear).toBeHidden();
  await expect(chips).toHaveCount(all);
  await expect(row(page, 'titleList', 'Beta')).toBeVisible();
});

test('the magnifier shows and hides each list’s search, clearing it', async ({ app: page }) => {
  await addByHand(page, 'Alpha');
  await addByHand(page, 'Beta');
  const toggle = page.locator('#searchToggle');
  const search = page.locator('#listSearch');
  await expect(search).toBeHidden();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');

  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await search.fill('alph');
  await expect(row(page, 'titleList', 'Beta')).toHaveCount(0);

  await toggle.click();
  await expect(search).toBeHidden();
  await expect(row(page, 'titleList', 'Beta')).toBeVisible();
  await toggle.click();
  await expect(search).toHaveValue('');

  // Rated has its own, opened and closed by the same button
  const rated = page.locator('#ratedSearch');
  const mode = name => page.locator(`.mode-switch [data-mode="${name}"]`).click();
  await mode('rated');
  await expect(rated).toBeHidden();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await toggle.click();
  await expect(rated).toBeFocused();
  await rated.fill('zzz');
  await expect(page.locator('#ratedList')).toContainText('zzz');
  await page.locator('#ratedSearchClear').click();
  await expect(rated).toHaveValue('');
  await rated.fill('zzz');
  await toggle.click();
  await expect(rated).toBeHidden();
  await expect(rated).toHaveValue('');
  await expect(page.locator('#ratedList')).not.toContainText('zzz');

  // Each as it was left
  await mode('watchlist');
  await expect(search).toBeVisible();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await mode('review');
  await expect(toggle).toBeHidden();
});

test('the top bar fits a small phone, with no mode name cut off', async ({ app: page }) => {
  for (const width of [320, 375]) {
    await page.setViewportSize({ width, height: 700 });
    await page.screenshot({ path: test.info().outputPath(`bar-${width}.png`) });
    const spill = await page.evaluate(() => ({
      page: document.documentElement.scrollWidth - innerWidth,
      bar: document.querySelector('.modebar').scrollWidth - document.querySelector('.modebar').clientWidth,
      tabs: Math.max(...[...document.querySelectorAll('.mode-switch button')].map(tab => tab.scrollWidth - tab.clientWidth))
    }));
    expect(spill, `at ${width}px`).toEqual({ page: 0, bar: 0, tabs: 0 });
  }
});

test('with a TMDB key, both sheets say where to watch, and the platform you entered stays yours', async ({ app: page }) => {
  // Without a key there's nothing to show
  await chooseTestfilm(page);
  await expect(page.locator('#addChosen .where')).toHaveCount(0);
  await page.locator('#addSheet [data-close]').click();

  await page.locator('#settingsButton').click();
  await page.locator('#tmdbKey').fill('abc123');
  await page.locator('#tmdbSave').click();
  await chooseTestfilm(page);
  const check = async where => {
    for (const text of ['Netflix', 'Apple TV', 'Amazon Video', 'Digital release', '2099', 'Peacock', 'JustWatch · United States']) await expect(where).toContainText(text);
    await expect(where.locator('a')).toHaveAttribute('href', 'https://www.themoviedb.org/movie/42/watch?locale=US');
  };
  await check(page.locator('#addChosen .where'));
  await page.locator('#addPlatform').fill('My DVD shelf');
  await page.locator('#addToList').click();

  await row(page, 'titleList', FILM.Title).locator('[data-action="open"]').click();
  await check(page.locator('#titleDetails .where'));
  await expect(page.locator('#titlePlatform')).toHaveValue('My DVD shelf');
  await page.screenshot({ path: test.info().outputPath('where.png') });
  // Looking changed nothing: the sheet closes without asking to save
  await page.locator('#titleSheet [data-close]').click();
  await expect(page.locator('#titleSheet')).not.toBeVisible();
});

test('a streaming service whose logo won’t load is just its name', async ({ app: page }) => {
  page.expectFailedLoads = true;
  await page.route('https://image.tmdb.org/t/p/w92/**', route => route.abort());
  await page.locator('#settingsButton').click();
  await page.locator('#tmdbKey').fill('abc123');
  await page.locator('#tmdbSave').click();
  await chooseTestfilm(page);
  const netflix = page.locator('#addChosen .service', { hasText: 'Netflix' });
  await expect(netflix).toBeVisible();
  await expect(netflix.locator('*')).toHaveCount(0);
  await expect(netflix).toHaveText('Netflix');
});
