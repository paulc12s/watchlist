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
// And the one show
const SHOW = { Response: 'True', imdbID: 'tt0000077', Title: 'Seasonal', Year: '2015–', Type: 'series', Genre: 'Drama', totalSeasons: '3',
  Plot: 'A show with seasons.', imdbRating: '8.1', Poster: 'https://m.media-amazon.com/images/M/seasonal.jpg' };
const SHORT_PLOT = 'A short plot.';
// Every bundled film, so review mode's cards get details that match them
const CATALOG = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'categories.json'), 'utf8')).movies;
const FULL_PLOT = 'The whole plot, which goes on for much longer than the short one does.';

function omdb(url) {
  const q = url.searchParams;
  if (q.get('i') === SHOW.imdbID || /seasonal/i.test(q.get('t') || '')) return SHOW;
  if (/seasonal/i.test(q.get('s') || '')) {
    return { Response: 'True', totalResults: '1', Search: [{ Title: SHOW.Title, Year: SHOW.Year, imdbID: SHOW.imdbID, Type: 'series', Poster: SHOW.Poster }] };
  }
  if (q.get('s')) {
    return /testfilm/i.test(q.get('s'))
      ? { Response: 'True', totalResults: '1', Search: [{ Title: FILM.Title, Year: FILM.Year, imdbID: FILM.imdbID, Type: 'movie', Poster: FILM.Poster }] }
      : { Response: 'False', Error: 'Movie not found!' };
  }
  // The film Settings asks for to check a key works
  if (q.get('i') === 'tt0111161') return { Response: 'True', imdbID: 'tt0111161', Title: 'The Shawshank Redemption', Year: '1994', Type: 'movie' };
  const known = CATALOG[q.get('i')];
  if (known) {
    const [title, year, genres] = known;
    return { Response: 'True', imdbID: q.get('i'), Title: title, Year: String(year), Type: 'movie', Genre: String(genres || '').split('|').join(', '),
      Director: 'A Director', Actors: 'An Actor', Plot: `About ${title}.`, imdbRating: '7.5', Poster: `https://m.media-amazon.com/images/M/${q.get('i')}.jpg` };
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
    // TMDB knows the one film and its trailer
    if (url.hostname === 'api.themoviedb.org' && url.pathname === `/3/find/${FILM.imdbID}`) {
      return route.fulfill({ json: { movie_results: [{ id: 42, title: FILM.Title, release_date: '2001-06-01' }], tv_results: [] } });
    }
    if (url.hostname === 'api.themoviedb.org' && url.pathname === '/3/watch/providers/regions') {
      return route.fulfill({ json: { results: [{ iso_3166_1: 'GB', english_name: 'United Kingdom' }, { iso_3166_1: 'US', english_name: 'United States of America' }] } });
    }
    if (url.hostname === 'api.themoviedb.org' && url.pathname === '/3/movie/42') {
      return route.fulfill({ json: { id: 42, title: FILM.Title,
        videos: { results: [{ site: 'YouTube', type: 'Trailer', official: true, key: 'trailer_042' }] },
        'watch/providers': { results: { US: { link: 'https://www.themoviedb.org/movie/42/watch?locale=US',
          flatrate: ['YouTube TV', 'fuboTV', 'Netflix', 'Hulu', 'Peacock Premium', 'HBO Max'].map((provider_name, at) => ({ provider_name, display_priority: at, logo_path: `/${provider_name.toLowerCase().split(' ')[0]}.jpg` })),
          ads: [{ provider_name: 'Tubi TV', display_priority: 9, logo_path: '/tubi.jpg' }, { provider_name: 'Pluto TV', display_priority: 10, logo_path: '/pluto.jpg' }],
          rent: [{ provider_name: 'Apple TV', display_priority: 2 }, { provider_name: 'Amazon Video', display_priority: 3 }] },
          GB: { flatrate: [{ provider_name: 'BritBox', display_priority: 1 }] } } },
        release_dates: { results: [{ iso_3166_1: 'US', release_dates: [{ type: 4, release_date: '2099-01-14T00:00:00.000Z', note: 'Peacock' }] }] } } });
    }
    // Someone's name finds them, and then what they made
    if (url.hostname === 'api.themoviedb.org' && url.pathname === '/3/search/multi' && /rector/i.test(url.searchParams.get('query'))) {
      return route.fulfill({ json: { results: [{ media_type: 'person', id: 9, name: 'Dee Rector', known_for_department: 'Directing', profile_path: '/dee.jpg',
        known_for: [{ media_type: 'movie', id: 42, title: FILM.Title, release_date: '2001-06-01' }] }] } });
    }
    // TMDB only finds De Niro with the space
    if (url.hostname === 'api.themoviedb.org' && url.pathname === '/3/search/person' && url.searchParams.get('query') === 'de niro') {
      return route.fulfill({ json: { results: [{ id: 380, name: 'Robert De Niro', known_for_department: 'Acting', profile_path: null,
        known_for: [{ media_type: 'movie', id: 949, title: 'Heat', release_date: '1995-12-15' }] }] } });
    }
    if (url.hostname === 'api.themoviedb.org' && url.pathname === '/3/person/9/combined_credits') {
      return route.fulfill({ json: { crew: [{ media_type: 'movie', id: 42, title: FILM.Title, release_date: '2001-06-01', job: 'Director', vote_count: 900, poster_path: '/t.jpg' },
        { media_type: 'movie', id: 43, title: 'Early Work', release_date: '1995-01-01', job: 'Director', vote_count: 10 }], cast: [] } });
    }
    if (url.hostname === 'api.themoviedb.org' && url.pathname === '/3/movie/42/external_ids') return route.fulfill({ json: { imdb_id: FILM.imdbID } });
    // Otherwise empty lists and no matches: enough for a device with a key
    if (url.hostname === 'api.themoviedb.org') return route.fulfill({ json: { results: [], total_pages: 1, movie_results: [], tv_results: [] } });
    if (url.hostname === 'www.wikidata.org' || url.hostname === 'en.wikipedia.org') return route.fulfill({ json: { search: [], query: { search: [] } } });
    if (/^(m\.media-amazon\.com|image\.tmdb\.org|i\.ytimg\.com|upload\.wikimedia\.org)$/.test(url.hostname)) {
      return route.fulfill({ body: PIXEL, contentType: 'image/png' });
    }
    // Where links lead, in their own tabs
    if (url.hostname === 'www.youtube.com' || url.hostname === 'www.google.com') return route.fulfill({ body: '', contentType: 'text/html' });
    return route.abort();
  });
}

const test = base.test.extend({
  // Page errors and console errors fail the test that caused them
  errors: async ({}, use) => { await use([]); },
  app: async ({ context, page, errors }, use) => {
    await serve(context);
    page.on('pageerror', error => errors.push(`pageerror: ${error.message}`));
    page.on('console', message => {
      // A test that makes a resource fail on purpose sets page.expectFailedLoads
      if (message.type() === 'error' && !(page.expectFailedLoads && /Failed to load resource/.test(message.text()))) errors.push(`console: ${message.text()}`);
    });
    await page.goto(`${ORIGIN}/app.html`);
    await base.expect(page.locator('#watchlistPanel')).toBeVisible();
    await use(page);
    base.expect(errors, 'no errors in the page').toEqual([]);
  }
});

// Adds a title through the By hand pane
async function addByHand(page, title) {
  await page.locator('#addButton').click();
  await page.locator('#addModes [data-add-mode="manual"]').click();
  await page.locator('#manualTitle').fill(title);
  await page.locator('#addToList').click();
  await base.expect(page.locator('#addSheet')).not.toBeVisible();
}

const row = (page, panel, title) => page.locator(`#${panel} .title-row`, { hasText: title });

// The toast's text once it shows
const toast = page => page.locator('#toast');

module.exports = { test, expect: base.expect, FILM, SHOW, SHORT_PLOT, FULL_PLOT, ORIGIN, addByHand, row, toast };
