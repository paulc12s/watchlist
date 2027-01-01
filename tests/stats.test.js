// Copyright (c) 2026 Paul Constantinides. Licensed under the MIT License; see LICENSE.
// What the Data sheet counts. Run with: node --test tests/*.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { load, SHARED, film, plain } = require('./helpers');

const { Stats, Title } = load([...SHARED, 'js/app/stats.js'], 'Stats, Title, Store');
const titles = (...list) => list.map(fields => Title.sanitize(fields));
const counts = rows => plain(rows.map(r => [r.name, r.titles.length, r.up]));

test('genres, eras and IMDb bands count each title, and how many you liked', () => {
  const stats = Stats.compute(titles(
    film(1, { year: 1999, genres: ['Drama', 'Crime'], verdict: 'up', imdbRating: 8 }),
    film(2, { year: 1990, genres: ['Drama', 'Drama'], verdict: 'down', imdbRating: 7.9 }),
    film(3, { year: 2024, genres: ['Comedy'], type: 'series', verdict: 'up', imdbRating: 5 }),
    { title: 'A video', type: 'youtube', want: true }
  ));
  assert.deepEqual([stats.total, stats.films, stats.shows, stats.videos, stats.liked], [4, 2, 1, 1, 2]);
  assert.deepEqual(counts(stats.genres), [['Drama', 2, 1], ['Comedy', 1, 1], ['Crime', 1, 1]]);
  assert.deepEqual(counts(stats.eras), [['2020s', 1, 1], ['1990s', 2, 1]], 'newest first; no year, no era');
  assert.deepEqual(counts(stats.imdb), [['8 and up', 1, 1], ['7 to 7.9', 1, 0], ['Under 6', 1, 1]]);
  assert.equal(stats.imdbAverage.toFixed(2), '6.97', 'only titles with a rating');
  assert.equal(Stats.compute([]).imdbAverage, null);
});

test('loved titles are counted among the liked ones', () => {
  const [drama] = Stats.compute(titles(
    film(1, { genres: ['Drama'], verdict: 'up', stars: 5 }),
    film(2, { genres: ['Drama'], verdict: 'up', stars: 4 }),
    film(3, { genres: ['Drama'], verdict: 'up' }),
    film(4, { genres: ['Drama'], verdict: 'down' })
  )).genres;
  assert.deepEqual([drama.titles.length, drama.up, drama.loved], [4, 3, 1]);
});

test('directors and actors are listed from two titles up, most first', () => {
  const stats = Stats.compute(titles(
    film(1, { director: 'Ann Lee, Bo Kim', actors: 'Cy Fox' }),
    film(2, { director: 'Bo Kim', actors: 'Cy Fox, Di Roe' }),
    film(3, { director: 'Bo Kim, Ann Lee' })
  ));
  assert.deepEqual(counts(stats.directors), [['Bo Kim', 3, 0], ['Ann Lee', 2, 0]]);
  assert.deepEqual(counts(stats.actors), [['Cy Fox', 2, 0]]);
});

test('awards: a win counts once for each body, and a nomination only without a win there', () => {
  const honors = {
    awards: [['Oscars', 'Best Picture'], ['Oscars', 'Best Director'], ['Golden Globes', 'Best Drama']],
    titles: { tt0000001: [[0, 1], [2]], tt0000002: [[], [0]], tt0000003: [[1], [0]] }
  };
  const mine = titles(film(1), film(2), film(3), film(4), { title: 'By hand' });
  const awards = Stats.awards(mine, honors);
  assert.equal(awards.any, 2);
  assert.deepEqual(counts(awards.won), [['Best Picture Oscar', 1, 0], ['Oscars', 2, 0]]);
  assert.deepEqual(counts(awards.nominated), [['Oscars', 1, 0], ['Golden Globes', 1, 0]]);
  assert.deepEqual(plain(Stats.awards(mine, null)), { any: 0, won: [], nominated: [] });
});

test('critics’ lists: how many of each you have, out of the whole list', () => {
  const [list, ...rest] = Stats.critics(titles(film(1), film(2), film(3)), {
    lists: [{ name: 'Top four', keys: ['tt0000001', 'tt0000003', 'tt0000008', 'tt0000009'] }, { name: 'None of yours', keys: ['tt0000009'] }]
  });
  assert.deepEqual([list.name, list.titles.length, list.of, rest.length], ['Top four', 2, 4, 0]);
});

test('ratings by year: newest first, by when they were rated, undated ones last', () => {
  const rows = Stats.byYear(titles(
    film(1, { year: 1972, verdict: 'up', stars: 5, reviewDate: '2026-06-01T12:00:00Z' }),
    film(2, { year: 2026, verdict: 'down', reviewDate: '2025-06-01T12:00:00Z' }),
    film(3, { verdict: 'up' }),
    film(4, { verdict: 'up', reviewDate: '2026-02-01T12:00:00Z' })
  ));
  assert.deepEqual(plain(rows.map(r => [r.name, r.titles.length, r.up, r.loved])), [['2026', 2, 2, 1], ['2025', 1, 0, 0], ['No date', 1, 1, 0]]);
  // The year where you are: local midnight on January 1 is the new year
  const midnight = new Date(2026, 0, 1);
  assert.equal(Stats.byYear(titles(film(5, { verdict: 'up', reviewDate: midnight.toISOString() })))[0].name, '2026');
});
