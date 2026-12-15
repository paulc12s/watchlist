// Copyright (c) 2026 Paul Constantinides. Licensed under the MIT License; see LICENSE.
// More details on a title's sheet: what OMDb and TMDB give for it, checked
// like the rest of their answers, and what the sheet makes of it
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { load, SHARED, plain } = require('./helpers');

function loadDetails() {
  return load([...SHARED, 'js/dom.js', 'js/movie-api.js', 'js/review/config.js', 'js/review/tmdb.js', 'js/app/more-details.js', 'js/app/trailers.js'],
    'Store, OMDb, TMDB, MovieAPI, MoreDetails, Trailers, html');
}

const inception = {
  Response: 'True', imdbID: 'tt1375666', Title: 'Inception', Year: '2010', Type: 'movie', Rated: 'PG-13',
  Released: '16 Jul 2010', Runtime: '148 min', Genre: 'Action, Adventure, Sci-Fi', Director: 'Christopher Nolan',
  Writer: 'Christopher Nolan', Actors: 'Leonardo DiCaprio, Joseph Gordon-Levitt, Elliot Page',
  Plot: 'A thief who steals corporate secrets...', Language: 'English, Japanese, French', Country: 'United States, United Kingdom',
  Awards: 'Won 4 Oscars. 159 wins & 220 nominations total', Metascore: '74', imdbRating: '8.8', imdbVotes: '2,612,345',
  totalSeasons: 'N/A', BoxOffice: '$292,587,330', Ratings: [{ Source: 'Rotten Tomatoes', Value: '87%' }]
};

test('OMDb details: votes, Metascore, awards and the facts, checked like the rest', () => {
  const { OMDb } = loadDetails();
  const d = OMDb.parseDetails(inception);
  assert.deepEqual(plain([d.imdbVotes, d.metascore, d.awards, d.boxOffice, d.released, d.language, d.seasons]),
    [2612345, 74, 'Won 4 Oscars. 159 wins & 220 nominations total', '$292,587,330', '16 Jul 2010', 'English, Japanese, French', null]);
  const odd = OMDb.parseDetails({ ...inception, imdbVotes: '1e9', Metascore: '740', BoxOffice: '<b>$1</b>', Awards: 42, totalSeasons: '5' });
  assert.deepEqual(plain([odd.imdbVotes, odd.metascore, odd.boxOffice, odd.awards, odd.seasons]), [null, null, '', '', 5]);
});

test('OMDb full details: the whole plot, asked for separately and only once', async () => {
  const { OMDb, MovieAPI, setFetch } = loadDetails();
  const asked = [];
  setFetch(async url => {
    asked.push(new URL(url).searchParams.get('plot'));
    return { status: 200, json: async () => ({ ...inception, Plot: 'y'.repeat(5000) }) };
  });
  const d = await MovieAPI.getFullDetails('tt1375666');
  await MovieAPI.getFullDetails('tt1375666');
  assert.equal(d.plot.length, 3000);
  assert.deepEqual(asked, ['full']);
});

test('TMDB cast: names with their parts, a show\'s from its first role, junk dropped', () => {
  const { TMDB } = loadDetails();
  assert.deepEqual(plain(TMDB.parseCast({ cast: [{ name: 'Leonardo DiCaprio', character: 'Cobb' }, { name: 42 }, null, { name: 'Elliot Page' }] })),
    [{ name: 'Leonardo DiCaprio', character: 'Cobb' }, { name: 'Elliot Page', character: '' }]);
  assert.deepEqual(plain(TMDB.parseCast({ cast: [{ name: 'Bryan Cranston', roles: [{ character: 'Walter White' }] }] })),
    [{ name: 'Bryan Cranston', character: 'Walter White' }]);
  assert.deepEqual(plain(TMDB.parseCast(null)), []);
  assert.equal(TMDB.parseCast({ cast: Array.from({ length: 40 }, (_, i) => ({ name: `A${i}` })) }).length, 12);
});

test('more details: OMDb\'s full record first, the saved title where it has nothing', () => {
  const { OMDb, MoreDetails } = loadDetails();
  const t = { title: 'Inception', year: 2010, type: 'movie', imdbID: 'tt1375666', plot: 'Short.', imdbRating: 8.8, rottenTomatoes: 87, actors: 'A, B', genres: ['Action'] };
  const s = MoreDetails.sections({ t, full: OMDb.parseDetails(inception), groups: [{ id: 'oscars', name: 'Oscars', won: true, lines: ['Won: Best Cinematography'] }] });
  assert.equal(s.plot, inception.Plot);
  assert.deepEqual(plain(s.scores.map(x => [x.name, x.value, x.note])),
    [['IMDb', '8.8/10', '2.6M votes'], ['Rotten Tomatoes', '87%', 'critics'], ['Metacritic', '74', 'out of 100']]);
  assert.deepEqual(plain(s.people), [{ label: 'Director', names: ['Christopher Nolan'] }, { label: 'Writers', names: ['Christopher Nolan'] }]);
  assert.equal(s.cast.length, 3);
  assert.ok(s.facts.some(f => f.label === 'Box office'));
  assert.equal(s.imdbUrl, 'https://www.imdb.com/title/tt1375666/');

  // Offline, or OMDb's record is another film's: what the title has
  const bare = MoreDetails.sections({ t: { ...t, rottenTomatoes: 0 }, full: null, cast: [{ name: 'C', character: 'D' }] });
  assert.equal(bare.plot, 'Short.');
  assert.deepEqual(plain(bare.scores.map(x => x.value)), ['8.8/10', '0%']);
  assert.deepEqual(plain(bare.cast), [{ name: 'C', character: 'D' }]);

  // A show is made by its creators, and runs for seasons
  const show = MoreDetails.sections({ t: { title: 'X', type: 'series', imdbID: 'tt0903747' }, full: { ...OMDb.parseDetails({ ...inception, Type: 'series', Writer: 'Vince Gilligan', totalSeasons: '5' }) } });
  assert.deepEqual(plain(show.people), [{ label: 'Created by', names: ['Vince Gilligan'] }]);
  assert.deepEqual(plain(show.facts[0]), { label: 'Runtime', value: '5 seasons' });
  assert.ok(!show.facts.some(f => f.label === 'Box office'));
});

test('more details: only for films and shows with an IMDb ID, and what they show stays text', () => {
  const { MoreDetails, html } = loadDetails();
  assert.equal(MoreDetails.applies({ type: 'youtube', imdbID: 'tt1375666' }), false);
  assert.equal(MoreDetails.applies({ type: 'movie', imdbID: '' }), false);
  assert.equal(MoreDetails.applies({ type: 'movie', imdbID: 'tt1375666' }), true);
  assert.equal(String(MoreDetails.html({ type: 'movie', imdbID: '' })), '');
  const s = MoreDetails.sections({ t: { type: 'movie', imdbID: 'tt1375666', plot: '<img src=x onerror=alert(1)>' }, cast: [{ name: '<b>', character: '"' }] });
  const out = String(MoreDetails.bodyHTML(s));
  assert.ok(!out.includes('<img src=x') && !out.includes('<b>'), out);
  assert.equal(MoreDetails.compact(999), '999');
  assert.equal(MoreDetails.compact(45210), '45K');
  assert.equal(MoreDetails.compact(12345678), '12M');
});

test('TMDB trailer: the official one first, only real YouTube trailers, else none', () => {
  const { TMDB } = loadDetails();
  const video = (key, more = {}) => ({ site: 'YouTube', type: 'Trailer', official: false, key, ...more });
  assert.equal(TMDB.parseTrailer({ results: [video('aaaaaaaaaaa'), video('bbbbbbbbbb-', { official: true })] }), 'bbbbbbbbbb-');
  assert.equal(TMDB.parseTrailer({ results: [null, video('ccccccccccc', { type: 'Teaser' }), video('ddddddddddd', { site: 'Vimeo' }), video('"><script>x'), video(42), video('aaaaaaaaaaa')] }), 'aaaaaaaaaaa');
  for (const none of [null, {}, { results: 'x' }, { results: [] }]) assert.equal(TMDB.parseTrailer(none), '');
});

test('trailer link: a YouTube search until TMDB names one; looked up once, and again after a failure', async () => {
  const { Trailers, TMDB, setFetch } = loadDetails();
  const t = { title: 'Fast & Furious', year: 2009, type: 'movie', imdbID: 'tt1013752' };
  assert.equal(new URL(Trailers.searchUrl(t)).searchParams.get('search_query'), 'Fast & Furious 2009 official trailer');
  assert.equal(String(Trailers.html({ title: 'A video', type: 'youtube' })), '');

  const asked = [];
  let down = true;
  setFetch(async url => {
    asked.push(new URL(url).pathname);
    if (down) throw new Error('offline');
    const json = /\/find\//.test(url) ? { tv_results: [{ id: 7, name: 'A show' }] } : { results: [{ site: 'YouTube', type: 'Trailer', key: 'aaaaaaaaaaa' }] };
    return { ok: true, status: 200, json: async () => json };
  });
  assert.equal(await Trailers.lookup(t.imdbID), '');
  assert.equal(asked.length, 0, 'no key, no request');
  TMDB.key = 'k';
  assert.equal(await Trailers.lookup(t.imdbID), '');
  down = false;
  asked.length = 0;
  assert.equal(await Trailers.lookup(t.imdbID), 'aaaaaaaaaaa');
  assert.equal(await Trailers.lookup(t.imdbID), 'aaaaaaaaaaa');
  assert.deepEqual(asked, ['/3/find/tt1013752', '/3/tv/7/videos']);
});
