// Copyright (c) 2026 Paul Constantinides. Licensed under the MIT License; see LICENSE.
// Requests to outside services: time limits, several at once, and the TMDB
// lists that are fetched that way
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { load, SHARED, loadReview, plain } = require('./helpers');

const later = (value, ms) => new Promise(resolve => setTimeout(() => resolve(value), ms));

test('pool: a few at a time, results in order, and nothing more started after a failure', async () => {
  const { Net } = load(SHARED, 'Net, Store');
  let running = 0, most = 0;
  const results = await Net.pool([30, 5, 10, 1, 1], 2, async ms => {
    most = Math.max(most, ++running);
    await later(null, ms);
    running--;
    return ms;
  });
  assert.deepEqual(plain(results), [30, 5, 10, 1, 1]);
  assert.equal(most, 2);
  assert.deepEqual(plain(await Net.pool([], 4, async () => 1)), []);

  const started = [];
  await assert.rejects(Net.pool([1, 2, 3, 4, 5, 6], 2, async n => {
    started.push(n);
    await later(null, 2);
    if (n === 1) throw new Error('bad key');
  }), /bad key/);
  await later(null, 20);
  assert.deepEqual(started, [1, 2]);
});

test('a time limit covers reading the answer, not just waiting for it', async () => {
  const { Net } = load(SHARED, 'Net, Store');
  assert.equal(await Net.within(1000, async () => 'done'), 'done');
  await assert.rejects(Net.within(5, signal => new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason));
  })), { name: 'AbortError' });
});

test('TMDB lists: the first page says how many, and the rest keep their order however they arrive', async () => {
  const { TMDB } = loadReview();
  TMDB.key = 'k';
  const asked = [];
  let total = 9;
  TMDB.request = async (path, { page }) => {
    asked.push(page);
    await later(null, 12 - page * 2);
    return { total_pages: total, results: [{ id: page, name: `Show ${page}`, first_air_date: '2010-01-01' }, { id: 'x', name: 'No' }] };
  };
  const list = { path: '/discover/tv', params: {} };
  assert.deepEqual(plain((await TMDB.listShows(list)).map(s => s.key)), ['tv:1', 'tv:2', 'tv:3', 'tv:4', 'tv:5']);
  assert.equal(asked.length, 5);
  asked.length = 0;
  total = 1;
  assert.equal((await TMDB.listShows(list)).length, 1);
  assert.deepEqual(asked, [1]);
  TMDB.request = async () => null;
  assert.deepEqual(plain(await TMDB.listShows(list)), []);
});

test('recent titles: in the lists’ order whichever page arrives first; a failure keeps what came', async () => {
  const { TMDB, TitleSearch } = loadReview();
  TMDB.key = 'k';
  const wait = { '/movie/popular': 1, '/trending/all/week': 15 };
  const film = (id, title) => ({ id, title, media_type: 'movie', release_date: '2026-01-01' });
  TMDB.request = async (path, { page }) => {
    await later(null, wait[path] || 5);
    if (path === '/tv/on_the_air') throw new Error('offline');
    return { results: path === '/trending/all/week' ? [film(page, `Trending ${page}`)] : path === '/movie/popular' ? [film(1, 'Again'), film(100 + page, `Popular ${page}`)] : [] };
  };
  await TitleSearch.refreshRecent();
  assert.deepEqual(plain(TitleSearch.recent.titles.map(t => t.title)), ['Trending 1', 'Trending 2', 'Trending 3', 'Popular 1', 'Popular 2', 'Popular 3']);
  // Nothing at all arrived: what was kept before stays
  const kept = TitleSearch.recent;
  kept.fetchedDate = 0;
  TMDB.request = async () => { throw new Error('offline'); };
  await TitleSearch.refreshRecent();
  assert.equal(TitleSearch.recent, kept);
});
