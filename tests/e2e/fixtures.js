// Copyright (c) 2026 Paul Constantinides. Licensed under the MIT License; see LICENSE.
// The app as a browser sees it, with nothing real outside it: pages and data
// come from this folder under a made-up https address (so the page's CSP
// treats them as its own), and OMDb, TMDB, Wikidata, Wikipedia and the poster
// hosts get canned answers. Each test starts with an empty database.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const base = require('@playwright/test');

const ROOT = path.join(__dirname, '..', '..');
const ORIGIN = 'https://watchlist.test';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml' };
// A 1x1 PNG, for every poster
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');

// The one film OMDb knows, short and full
const FILM = {
  Response: 'True', imdbID: 'tt0000042', Title: 'Testfilm', Year: '2001', Type: 'movie', Rated: 'PG-13',
  Released: '01 Jun 2001', Runtime: '101 min', Genre: 'Drama, Mystery', Director: 'Dee Rector',
  Writer: 'Rita Writer', Actors: 'Ann Actor, Ben Actor, Cat Actor', Language: 'English', Country: 'United Kingdom',
  Awards: 'Won 2 Oscars. 10 wins & 20 nominations total', Metascore: '81', imdbRating: '7.9', imdbVotes: '123,456',
  BoxOffice: '$1,000,000', Poster: 'https://m.media-amazon.com/images/M/testfilm.jpg',
  Ratings: [{ Source: 'Rotten Tomatoes', Value: '91%' }]
};
const SHORT_PLOT = 'A short plot.';
const FULL_PLOT = 'The whole plot, which goes on for much longer than the short one does.';

function omdb(url) {
  const q = url.searchParams;
  if (q.get('s')) {
    return /testfilm/i.test(q.get('s'))
      ? { Response: 'True', totalResults: '1', Search: [{ Title: FILM.Title, Year: FILM.Year, imdbID: FILM.imdbID, Type: 'movie', Poster: FILM.Poster }] }
      : { Response: 'False', Error: 'Movie not found!' };
  }
  const wanted = q.get('i') === FILM.imdbID || /testfilm/i.test(q.get('t') || '');
  if (!wanted) return { Response: 'False', Error: 'Incorrect IMDb ID.' };
  return { ...FILM, Plot: q.get('plot') === 'full' ? FULL_PLOT : SHORT_PLOT };
}

async function serve(context) {
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin === ORIGIN) {
      const file = path.join(ROOT, decodeURIComponent(url.pathname));
      if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return route.fulfill({ status: 404, body: '' });
      return route.fulfill({ body: fs.readFileSync(file), contentType: TYPES[path.extname(file)] || 'application/octet-stream' });
    }
    if (url.hostname === 'www.omdbapi.com') return route.fulfill({ json: omdb(url) });
    if (url.hostname === 'api.themoviedb.org') return route.fulfill({ status: 404, json: {} });
    if (url.hostname === 'www.wikidata.org' || url.hostname === 'en.wikipedia.org') return route.fulfill({ json: { search: [], query: { search: [] } } });
    if (/^(m\.media-amazon\.com|image\.tmdb\.org|i\.ytimg\.com|upload\.wikimedia\.org)$/.test(url.hostname)) {
      return route.fulfill({ body: PIXEL, contentType: 'image/png' });
    }
    return route.abort();
  });
}

const test = base.test.extend({
  // Page errors and console errors fail the test that caused them
  errors: async ({}, use) => { await use([]); },
  app: async ({ context, page, errors }, use) => {
    await serve(context);
    page.on('pageerror', error => errors.push(`pageerror: ${error.message}`));
    page.on('console', message => { if (message.type() === 'error') errors.push(`console: ${message.text()}`); });
    await page.goto(`${ORIGIN}/app.html`);
    await base.expect(page.locator('#watchlistPanel')).toBeVisible();
    await use(page);
    base.expect(errors, 'no errors in the page').toEqual([]);
  }
});

module.exports = { test, expect: base.expect, FILM, SHORT_PLOT, FULL_PLOT };
