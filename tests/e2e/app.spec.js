// Copyright (c) 2026 Paul Constantinides. Licensed under the MIT License; see LICENSE.
// The main things you do in app.html, in a real browser. See fixtures.js for
// what stands in for the outside services.
'use strict';

const { test, expect, FILM, SHOW, SHORT_PLOT, FULL_PLOT, addByHand, row } = require('./fixtures');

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
  await expect(page.locator('#dataButton')).toBeHidden();
});

test('the top bar fits a small phone, with no mode name cut off', async ({ app: page }) => {
  for (const width of [320, 360, 375, 390, 402, 440]) {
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
    for (const text of ['Apple', 'Amazon', 'Digital release', '2099', 'Peacock', 'JustWatch']) await expect(where).toContainText(text);
    await expect(where.locator('a')).toHaveAttribute('href', 'https://www.themoviedb.org/movie/42/watch?locale=US');
    await expect(where.locator('a')).toHaveAttribute('title', 'From JustWatch · United States');
    // Three lines, the big services first
    await expect(where.locator('button.service:visible img')).toHaveCount(5);
    await expect(where.locator('button.service').first()).toHaveAccessibleName('Netflix');
    expect(await where.evaluate(el => el.clientHeight)).toBeLessThan(110);
    // A tap names a service, another tap puts the name away
    const pluto = where.getByRole('button', { name: 'Pluto · free with ads' });
    await expect(pluto).toBeHidden();
    await where.getByRole('button', { name: 'Show 3 more' }).click();
    await pluto.click();
    await expect(where.locator('.where-name')).toHaveText('Pluto · free with ads');
    await where.getByRole('button', { name: 'Hulu' }).click();
    await expect(where.locator('.where-name')).toHaveText('Hulu');
    await where.getByRole('button', { name: 'Hulu' }).click();
    await expect(where.locator('.where-name')).toHaveCount(0);
  };
  await check(page.locator('#addChosen .where'));
  await page.locator('#addPlatform').fill('My DVD shelf');
  await page.locator('#addToList').click();

  await row(page, 'titleList', FILM.Title).locator('[data-action="open"]').click();
  await check(page.locator('#titleDetails .where'));
  await expect(page.locator('#titlePlatform')).toHaveValue('My DVD shelf');
  // Its name once, as the heading
  await expect(page.locator('#titleName')).toHaveText(`${FILM.Title} (2001)`);
  await expect(page.locator('#titleDetails')).not.toContainText(FILM.Title);
  // Where to watch, then up to three lines of plot, then the rest to open
  const parts = await page.locator('#titleDetails').evaluate(el => [...el.children].map(child => child.classList[0] || ''));
  expect(parts.slice(-3)).toEqual(['where', 'plot', 'more-details']);
  const plot = page.locator('#titleDetails .plot');
  await plot.evaluate(el => { el.textContent = 'A long plot that goes on. '.repeat(30); });
  const lines = await plot.evaluate(el => el.clientHeight / parseFloat(getComputedStyle(el).lineHeight));
  expect(Math.round(lines)).toBe(3);
  await page.screenshot({ path: test.info().outputPath('where.png') });
  // A long name wraps, clear of the close button
  await page.locator('#titleName').evaluate(el => { el.textContent = 'Dr. Strangelove or: How I Learned to Stop Worrying and Love the Bomb (1964)'; });
  const gap = await page.locator('#titleSheet .sheet-header').evaluate(el => el.querySelector('button').getBoundingClientRect().left - el.querySelector('h2').getBoundingClientRect().right);
  expect(gap).toBeGreaterThan(0);
  await page.screenshot({ path: test.info().outputPath('long.png') });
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
  const netflix = page.locator('#addChosen .service[data-name="Netflix"]');
  await expect(netflix).toBeVisible();
  await expect(netflix.locator('*')).toHaveCount(0);
  await expect(netflix).toHaveText('Netflix');
});

// Titles straight into the page's Library: [{ title, ... }]
const fill = (page, titles) => page.evaluate(list => {
  list.forEach(fields => Library.add(fields));
  UI.render();
}, titles);

test('Data: counts for the list on screen, and a row opens its titles', async ({ app: page }) => {
  await page.locator('#dataButton').click();
  const sheet = page.locator('#dataSheet');
  const body = page.locator('#dataBody');
  await expect(body).toContainText('Nothing on your watchlist yet');
  await sheet.locator('[data-close]').click();

  await fill(page, [
    { title: 'The Godfather', year: 1972, genres: ['Crime', 'Drama'], imdbID: 'tt0068646', imdbRating: 9.2, want: true },
    { title: 'Heat', year: 1995, genres: ['Crime'], imdbID: 'tt0113277', imdbRating: 8.3, want: true },
    { title: 'Loved it', year: 2002, genres: ['Drama'], verdict: 'up', stars: 5, want: false },
    { title: 'Liked it', year: 2003, genres: ['Drama'], verdict: 'up', want: false },
    { title: 'Did not', year: 2004, genres: ['Drama'], verdict: 'down', want: false }
  ]);
  // Adding dates a rating today; these are from two years
  await page.evaluate(() => Library.all().filter(t => t.verdict).forEach(t => {
    t.reviewDate = t.title === 'Liked it' ? '2025-05-01T12:00:00.000Z' : '2026-05-01T12:00:00.000Z';
  }));
  await page.locator('#dataButton').click();
  const item = name => body.locator(`[data-row="${name}"]`);
  await expect(item('Genres:Crime').locator('.data-count')).toHaveText('2');
  await expect(item('Eras:1970s')).toBeVisible();
  await expect(item('Award winners:Best Picture Oscar').locator('.data-count')).toHaveText('1');
  await page.screenshot({ path: test.info().outputPath('data.png') });

  await item('Genres:Crime').click();
  await expect(item('Genres:Crime')).toHaveAttribute('aria-expanded', 'true');
  await expect(item('Genres:Crime')).toBeFocused();
  await body.locator('[data-title]', { hasText: 'Heat' }).click();
  await expect(page.locator('#titleSheet')).toBeVisible();
  await page.locator('#titleSheet [data-close]').click();
  await expect(sheet).toBeVisible();

  await expect(body).not.toContainText('Rated by year');
  await page.locator('#dataTabs [data-list="rated"]').click();
  // Each year's ratings, newest first, and a tap lists them
  await expect(body.locator('[data-row^="Rated by year:"] .data-name')).toHaveText(['2026', '2025']);
  await expect(item('Rated by year:2026')).toContainText('1 loved · 1 not for me');
  await item('Rated by year:2026').click();
  await expect(body.locator('[data-title]')).toHaveCount(2);
  await page.screenshot({ path: test.info().outputPath('years.png') });
  await item('Rated by year:2026').click();
  await expect(item('Genres:Drama').locator('.data-count')).toHaveText('2/3');
  await expect(body).toContainText('67%');
  // Loved, liked and not for me, in that order and each its own colour
  const fills = item('Genres:Drama').locator('.data-fill');
  await expect(fills).toHaveCount(3);
  await expect(fills.nth(0)).toHaveClass(/loved/);
  await expect(fills.nth(1)).toHaveClass(/liked/);
  expect(new Set(await fills.evaluateAll(all => all.map(el => getComputedStyle(el).backgroundColor))).size).toBe(3);
  await expect(item('Eras:2000s')).toHaveAttribute('aria-label', '2000s: 3 titles, 2 liked, 1 of them loved');
  await page.screenshot({ path: test.info().outputPath('rated.png') });
  for (const palette of ['desert', 'metal']) {
    await page.evaluate(p => Palette.apply(p), palette);
    await page.screenshot({ path: test.info().outputPath(`rated-${palette}.png`) });
  }
  await page.evaluate(() => Palette.apply('basic'));
  await sheet.locator('[data-close]').click();

  // From Rated it opens on Rated
  await page.locator('.mode-switch [data-mode="rated"]').click();
  await page.locator('#dataButton').click();
  await expect(page.locator('#dataTabs [data-list="rated"]')).toHaveAttribute('aria-selected', 'true');
});

// iOS scrolls the page to 0 when the clock is tapped, and says nothing else;
// scrollTo stands in for it. The tap itself only happens on a real iPhone
test('from an iPhone home screen, the clock scrolls the list on screen to its top', async ({ app: page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }));
  await page.reload();
  await expect(page.locator('#titleList')).toContainText('Nothing to watch yet');
  await fill(page, Array.from({ length: 60 }, (_, n) => ({ title: `Film ${n}`, genres: [`Genre ${n}`], year: 1900 + n, want: true })));
  const top = selector => page.locator(selector).evaluate(el => el.scrollTop);
  const down = selector => page.locator(selector).evaluate(el => { el.scrollTop = 900; });
  const pageAt = () => page.evaluate(() => [scrollY, document.documentElement.scrollHeight - innerHeight]);
  const clock = () => page.evaluate(() => scrollTo(0, 0));
  await expect.poll(pageAt).toEqual([1, 1]);
  await page.waitForTimeout(400);

  for (let again = 0; again < 2; again++) {
    await down('#titleList');
    await clock();
    await expect.poll(() => top('#titleList')).toBe(0);
    await expect.poll(pageAt).toEqual([1, 1]);
  }

  // A finger that moved the page isn't the clock
  await down('#titleList');
  await page.evaluate(() => { StatusBarTap.fingers = 1; scrollTo(0, 0); });
  await page.waitForTimeout(400);
  expect(await top('#titleList')).toBe(900);
  await page.evaluate(() => { StatusBarTap.fingers = 0; StatusBarTap.settle(); });

  // A sheet's own list, not the one behind it
  await page.locator('#dataButton').click();
  await down('#dataBody');
  expect(await top('#dataBody')).toBeGreaterThan(0);
  await page.waitForTimeout(400);
  await clock();
  await expect.poll(() => top('#dataBody')).toBe(0);
  expect(await top('#titleList')).toBe(900);
});

test('in a browser tab the page itself never scrolls', async ({ app: page }) => {
  expect(await page.evaluate(() => { scrollTo(0, 50); return scrollY; })).toBe(0);
});

async function findShow(page) {
  await page.locator('#addButton').click();
  await page.locator('#addSearch').fill(SHOW.Title);
  await page.locator('#addResults .result', { hasText: SHOW.Title }).first().click();
}

test('seasons are optional: a show adds as a whole, or for the ones picked, and a thumb rates those', async ({ app: page }) => {
  // A film has none
  await chooseTestfilm(page);
  await expect(page.locator('#addSeasons')).toBeHidden();
  await page.locator('#addSheet [data-close]').click();

  await findShow(page);
  const chips = page.locator('#addSeasons [data-season]');
  await expect(chips).toHaveText(['Season 3', 'Season 2', 'Season 1']);
  // OMDb can be behind: one more, picked as it's added
  await page.locator('#addSeasons [data-more-seasons]').click();
  await expect(chips.first()).toHaveText('Season 4');
  await expect(chips.first()).toHaveAttribute('aria-pressed', 'true');
  await page.screenshot({ path: test.info().outputPath('add-seasons.png') });
  await page.locator('#addToList').click();
  const listed = row(page, 'titleList', SHOW.Title);
  await expect(listed.locator('.tag-season')).toHaveText('Season 4');

  await listed.locator('[data-thumb="up"]').click();
  await expect(listed).toHaveCount(0);
  await expect(page.locator('#undoMessage')).toHaveText('Season 4: 👍');
  await page.locator('.mode-switch [data-mode="rated"]').click();
  await expect(row(page, 'ratedList', SHOW.Title)).toContainText('1 season rated');
});

test('seasons on a title’s sheet: closed until wanted, rated one by one, and a new one goes on the list', async ({ app: page }) => {
  await findShow(page);
  await page.locator('#addSeenUp').click();
  await page.locator('.mode-switch [data-mode="rated"]').click();
  await row(page, 'ratedList', SHOW.Title).locator('.row-main').click();
  const panel = page.locator('#titleSeasons');
  await expect(panel).toBeVisible();
  await expect(panel).not.toHaveAttribute('open', '');
  await page.locator('#titleSheet [data-close]').click();

  // Found again with +, its seasons are open
  await findShow(page);
  await expect(panel).toHaveAttribute('open', '');
  const press = (season, act) => page.locator(`#titleSeasonRows [data-season="${season}"][data-act="${act}"]`).click();
  await expect(page.locator('.season-row')).toHaveCount(3);
  await press(1, 'love');
  await press(2, 'down');
  await press(3, 'want');
  await expect(page.locator('#titleSeasonsNote')).toHaveText('Season 3 to watch · 2 rated');
  await expect(page.locator('#titleWant')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#titleThumbs [data-thumb="up"]')).toHaveAttribute('aria-checked', 'true');
  await panel.scrollIntoViewIfNeeded();
  await page.screenshot({ path: test.info().outputPath('title-seasons.png') });
  await page.locator('#titleSave').click();

  await page.locator('.mode-switch [data-mode="watchlist"]').click();
  await expect(row(page, 'titleList', SHOW.Title).locator('.tag-season')).toHaveText('Season 3');
  // Taking the season off takes the rated show off with it
  await row(page, 'titleList', SHOW.Title).locator('.row-main').click();
  await panel.locator('summary').click();
  await press(3, 'want');
  await expect(page.locator('#titleWant')).toHaveAttribute('aria-pressed', 'false');
  await page.locator('#titleSave').click();
  await expect(row(page, 'titleList', SHOW.Title)).toHaveCount(0);

  // A film's sheet has no seasons
  await chooseTestfilm(page);
  await page.locator('#addToList').click();
  await row(page, 'titleList', FILM.Title).locator('.row-main').click();
  await expect(panel).toBeHidden();
});

test('add search: a poster OMDb has isn’t looked for elsewhere too', async ({ app }) => {
  const elsewhere = [];
  app.on('request', request => {
    if (/haswbstatement/.test(request.url())) elsewhere.push(request.url());
  });
  await app.locator('#addButton').click();
  // The bundled films load as the sheet first opens
  await app.waitForFunction(() => Object.keys(TitleSearch.lists).length > 0);
  await app.locator('#addSearch').fill('stalker');
  // A suggestion from the bundled films, which have no posters of their own
  await expect(app.locator('#addResults .result img').first()).toHaveAttribute('src', /media-amazon/);
  await expect(app.locator('#addResults')).not.toContainText('Searching…');
  await app.waitForTimeout(300);
  expect(elsewhere).toEqual([]);
});

test('people: the add search opens someone’s films, and a list’s search finds titles by director and cast', async ({ app: page }) => {
  await page.locator('#settingsButton').click();
  await page.locator('#tmdbKey').fill('abc123');
  await page.locator('#tmdbSave').click();
  await page.locator('#addButton').click();
  await page.locator('#addSearch').fill('rector');
  const results = page.locator('#addResults');
  const person = results.locator('[data-person]');
  await expect(person).toContainText('Dee Rector');
  await expect(person).toContainText('Director · Testfilm');
  await expect(results).not.toContainText('No matches');
  await page.screenshot({ path: test.info().outputPath('person.png') });

  await person.click();
  await expect(results).toContainText('With or by Dee Rector');
  await expect(results.locator('.result')).toHaveCount(2);
  await page.screenshot({ path: test.info().outputPath('works.png') });
  await results.locator('[data-people-back]').click();
  await expect(person).toBeVisible();

  // Picking one goes on as any result does, and back returns to their films
  await person.click();
  await results.locator('.result', { hasText: FILM.Title }).click();
  await expect(page.locator('#addChosen')).toContainText(FILM.Title);
  await results.locator('[data-back]').click();
  await expect(results.locator('.result')).toHaveCount(2);
  await results.locator('.result', { hasText: FILM.Title }).click();
  await page.locator('#addToList').click();

  await addByHand(page, 'Another');
  await page.locator('#searchToggle').click();
  await page.locator('#listSearch').fill('ben act');
  await expect(row(page, 'titleList', FILM.Title)).toContainText('Ben Actor');
  await expect(page.locator('#titleList .group-label')).toHaveText(['By director or cast']);
  await expect(row(page, 'titleList', 'Another')).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath('list.png') });
  // From another mode, it's found and says where it is
  await page.locator('[data-mode="rated"]').click();
  await page.locator('#searchToggle').click();
  await page.locator('#ratedSearch').fill('rector');
  await expect(row(page, 'ratedList', FILM.Title)).toContainText('On your list');
  // One you have is marked among their films
  await page.locator('#addButton').click();
  await page.locator('#addSearch').fill('rector');
  await person.click();
  await expect(results.locator('.result', { hasText: FILM.Title }).locator('.tag')).toHaveText('On your list');
});

test('people: “deniro” finds Robert De Niro, by the spelling in the bundled lists', async ({ app: page }) => {
  await page.locator('#settingsButton').click();
  await page.locator('#tmdbKey').fill('abc123');
  await page.locator('#tmdbSave').click();
  await page.locator('#addButton').click();
  await page.waitForFunction(() => Object.keys(TitleSearch.lists).length > 0);
  await page.locator('#addSearch').fill('deniro');
  const person = page.locator('#addResults [data-person]');
  await expect(person).toContainText('Robert De Niro');

  // The × empties the search, ready to type again
  const clear = page.locator('#addSearchClear');
  await clear.click();
  await expect(page.locator('#addSearch')).toHaveValue('');
  await expect(page.locator('#addSearch')).toBeFocused();
  await expect(page.locator('#addResults')).toBeEmpty();
  await expect(clear).toBeHidden();

  // People alone: no titles, and Enter opens the first
  await page.locator('#addType [data-type="person"]').click();
  await expect(page.locator('#addSearch')).toHaveAttribute('placeholder', 'Actor or director');
  await page.locator('#addSearch').fill('deniro');
  await expect(person).toHaveCount(1);
  await expect(page.locator('#addResults [data-result]')).toHaveCount(0);
  await page.setViewportSize({ width: 320, height: 640 });
  const fits = await page.locator('#addType').evaluate(el => el.getBoundingClientRect().right <= innerWidth && el.scrollWidth <= el.clientWidth + 1);
  expect(fits).toBe(true);
  await page.screenshot({ path: test.info().outputPath('people.png') });
  await page.locator('#addSearch').press('Enter');
  await expect(page.locator('#addResults')).toContainText('With or by Robert De Niro');

  // Opened again, it's back to titles
  await page.locator('#addSheet [data-close]').click();
  await page.locator('#addButton').click();
  await expect(page.locator('#addType [data-type=""]')).toHaveAttribute('aria-checked', 'true');
});

test('people: without a TMDB key, choosing People says one is needed', async ({ app: page }) => {
  await page.locator('#addButton').click();
  await page.locator('#addType [data-type="person"]').click();
  await expect(page.locator('#addResults')).toContainText('needs a free TMDB key');
  await page.locator('#addType [data-type="movie"]').click();
  await expect(page.locator('#addResults')).not.toContainText('needs a free TMDB key');
});
