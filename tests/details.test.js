// Copyright (c) 2026 Paul Constantinides. Licensed under the MIT License; see LICENSE.
// More details on a title's sheet: what OMDb and TMDB give for it, checked
// like the rest of their answers, and what the sheet makes of it
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { load, SHARED, plain } = require('./helpers');

function loadDetails() {
  return load([...SHARED, 'js/dom.js', 'js/movie-api.js', 'js/review/config.js', 'js/review/tmdb.js', 'js/app/more-details.js', 'js/app/trailers.js', 'js/app/where.js'],
    'Store, OMDb, TMDB, MovieAPI, MoreDetails, Trailers, WhereToWatch, html');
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

const providers = (...names) => names.map((provider_name, at) => ({ provider_name, provider_id: at, display_priority: at }));

test('where to watch: the US services by kind, in order, junk dropped', () => {
  const { TMDB } = loadDetails();
  const link = 'https://www.themoviedb.org/movie/42/watch?locale=US';
  const where = TMDB.parseWhere({ 'watch/providers': { results: {
    GB: { flatrate: providers('Sky') },
    US: { link, flatrate: [{ provider_name: 'Hulu', display_priority: 9, logo_path: '//evil.example/x.png' }, null, { provider_name: 5 }, { provider_name: 'Netflix', display_priority: 1, logo_path: '/n.jpg' }],
      ads: providers('Tubi TV'), rent: providers('Apple TV', 'Amazon Video'), buy: providers('Apple TV') }
  } } });
  const names = found => found.offers.map(({ kind, services }) => [kind, ...services.map(s => s.name)]);
  assert.deepEqual(plain([where.region, where.link, where.coming]), ['US', link, []]);
  assert.deepEqual(plain(names(where)), [['stream', 'Netflix', 'Hulu'], ['ads', 'Tubi TV'], ['buy', 'Apple TV', 'Amazon Video']]);
  assert.deepEqual(plain(where.offers[0].services.map(s => s.logo)), ['https://image.tmdb.org/t/p/w92/n.jpg', '']);
  assert.deepEqual(plain(TMDB.parseWhere({ 'watch/providers': { results: { US: { link: 'javascript:alert(1)' } } } })), { region: 'US', link: '', offers: [], coming: [] });
  assert.throws(() => TMDB.parseWhere({ id: 42 }), /no listings/, 'no answer is not the same as nowhere');
});

test('where to watch: dates still to come, for a film\'s digital release and a show\'s next episode', () => {
  const { TMDB } = loadDetails();
  const coming = data => plain(TMDB.parseWhere({ 'watch/providers': { results: {} }, ...data }, 'US', '2026-12-23').coming);
  const on = (day, type, note = '') => ({ release_date: `${day}T00:00:00.000Z`, type, note });
  assert.deepEqual(coming({ release_dates: { results: [
    { iso_3166_1: 'FR', release_dates: [on('2027-01-01', 4)] },
    { iso_3166_1: 'US', release_dates: [on('2027-03-05', 4, 'Netflix'), on('2026-12-22', 4), on('2026-12-23', 4), on('x', 4), null] }
  ] } }), [{ label: 'Digital release', day: '2026-12-23', note: '' }, { label: 'Digital release', day: '2027-03-05', note: 'Netflix' }]);
  const episode = (season_number, episode_number, air_date = '2027-01-14') => ({ next_episode_to_air: { season_number, episode_number, air_date } });
  assert.deepEqual(coming(episode(3, 1)), [{ label: 'Season 3 starts', day: '2027-01-14', note: '' }]);
  assert.deepEqual(coming(episode(3, 4)), [{ label: 'Next episode', day: '2027-01-14', note: 'season 3, episode 4' }]);
  assert.deepEqual(coming(episode(3, 4, '2026-12-01')), []);
  assert.deepEqual(coming({ next_episode_to_air: null, first_air_date: '2027-02-01' }), [{ label: 'Starts', day: '2027-02-01', note: '' }]);
});

test('where to watch: needs a key; one lookup of the title shared with the trailer; a failure is asked again', async () => {
  const { TMDB, Trailers, WhereToWatch, setFetch } = loadDetails();
  const t = { title: 'Testfilm', type: 'movie', imdbID: 'tt0000042' };
  assert.equal(String(WhereToWatch.html(t)), '');
  TMDB.key = 'k';
  assert.match(String(WhereToWatch.html(t)), /class="where"/);
  assert.equal(String(WhereToWatch.html({ ...t, type: 'youtube' })), '');
  let down = true;
  const asked = [];
  setFetch(async url => {
    asked.push(new URL(url).pathname);
    if (down) throw new Error('offline');
    const json = /\/find\//.test(url) ? { movie_results: [{ id: 42, title: 'Testfilm' }] } : { results: [], 'watch/providers': { results: {} } };
    return { ok: true, status: 200, json: async () => json };
  });
  await assert.rejects(WhereToWatch.lookup(t.imdbID));
  down = false;
  asked.length = 0;
  await Promise.all([Trailers.lookup(t.imdbID), WhereToWatch.lookup(t.imdbID), WhereToWatch.lookup(t.imdbID)]);
  assert.deepEqual(asked.sort(), ['/3/find/tt0000042', '/3/movie/42', '/3/movie/42/videos']);
  assert.match(String(WhereToWatch.bodyHTML({ region: 'US', link: '', offers: [], coming: [] })), /Not listed/);
  assert.match(String(WhereToWatch.bodyHTML({ region: 'US', link: '', offers: [], coming: [{ label: 'Digital release', day: '2027-01-14', note: '<b>' }] })), /14.*2027.*&lt;b&gt;|2027.*&lt;b&gt;/);
});

test('where to watch: another region has its own services, dates and lookup', async () => {
  const { TMDB, WhereToWatch, setFetch } = loadDetails();
  TMDB.key = 'k';
  let asked = 0;
  const digital = (day, note) => [{ type: 4, release_date: `${day}T00:00:00.000Z`, note }];
  setFetch(async url => {
    asked++;
    const json = /\/regions/.test(url) ? { results: [{ iso_3166_1: 'US', english_name: 'United States of America' }, { iso_3166_1: '<b>' }, null, { iso_3166_1: 'GB', english_name: 'United Kingdom' }] }
      : /\/find\//.test(url) ? { movie_results: [{ id: 42, title: 'Testfilm' }] }
        : { 'watch/providers': { results: { US: { flatrate: providers('Hulu') }, GB: { flatrate: providers('BritBox') } } },
          release_dates: { results: [{ iso_3166_1: 'US', release_dates: digital('2099-01-01', 'Max') }, { iso_3166_1: 'GB', release_dates: digital('2099-02-02', 'Sky') }] } };
    return { ok: true, status: 200, json: async () => json };
  });
  const seen = async () => { const w = await WhereToWatch.lookup('tt0000042'); return [w.region, w.offers[0].services[0].name, w.coming[0].note]; };
  assert.deepEqual(plain(await seen()), ['US', 'Hulu', 'Max']);
  TMDB.region = 'GB';
  assert.deepEqual(plain(await seen()), ['GB', 'BritBox', 'Sky']);
  asked = 0;
  TMDB.region = 'US';
  assert.deepEqual(plain(await seen()), ['US', 'Hulu', 'Max']);
  assert.equal(asked, 0, 'kept for each region');
  assert.deepEqual(plain((await TMDB.regions()).map(r => r.code)), ['GB', 'US']);
});

test('where to watch: a long list of services keeps the rest behind a button', () => {
  const { WhereToWatch } = loadDetails();
  const list = n => String(WhereToWatch.servicesHTML(Array.from({ length: n }, (_, i) => ({ name: `S${i}`, logo: '' }))));
  const hidden = markup => (markup.match(/class="service" hidden/g) || []).length;
  assert.deepEqual([hidden(list(5)), hidden(list(7))], [0, 3]);
  assert.match(list(7), /data-more[^>]*>\+3</);
  assert.doesNotMatch(list(5), /data-more/);
});

test('where to watch: a service listed several ways is shown once', () => {
  const { TMDB } = loadDetails();
  const shown = (...names) => plain(TMDB.services(providers(...names))).map(s => [s.name, s.note].filter(Boolean).join(' | '));
  assert.deepEqual(shown('Netflix', 'AMC Plus Apple TV channel', 'AMC+ Amazon Channel', 'Netflix Standard with Ads', 'AMC+ Roku Premium Channel', 'AMC+', 'The Roku Channel'),
    ['Netflix', 'AMC+', 'The Roku Channel']);
  assert.deepEqual(shown('Paramount Plus Premium', 'Paramount Plus Essential', 'Paramount+ Amazon Channel', 'Peacock Premium', 'Peacock Premium Plus', 'Amazon Prime Video', 'Amazon Prime Video with Ads'),
    ['Paramount+', 'Peacock', 'Amazon Prime Video']);
  assert.deepEqual(shown('Britbox Apple TV channel', 'BritBox', 'AcornTV Amazon Channel', 'Acorn TV', 'Apple TV Amazon Channel', 'Apple TV'), ['BritBox', 'Acorn TV', 'Apple TV']);
  // Only on the dearer tier, whatever a reseller has
  assert.deepEqual(shown('Paramount Plus Premium', 'Paramount+ Amazon Channel'), ['Paramount+ | Premium']);
  // Only through others: said, and after the ones you can subscribe to
  assert.deepEqual(shown('PBS Masterpiece Amazon Channel', 'Shudder Apple TV channel', 'Shudder Amazon Channel', 'PBS'),
    ['PBS', 'PBS Masterpiece | via Amazon', 'Shudder | via Apple TV, Amazon']);
  assert.deepEqual(shown('Outside TV Features Amzon Channel'), ['Outside TV Features | via Amazon']);
  // Alike, but not the same
  const apart = ['YouTube', 'YouTube TV', 'YouTube Premium', 'ITVX', 'ITVX Premium', 'PBS', 'PBS Kids', 'Channel 4', 'Channel 4 Plus', 'Night Flight Plus', 'Criterion Channel'];
  assert.deepEqual(shown(...apart), apart);
});

test('where to watch: a film\'s opening in theaters, coming or recent, and unnamed digital dates once', () => {
  const { TMDB } = loadDetails();
  const on = (day, type, note = '') => ({ release_date: `${day}T00:00:00.000Z`, type, note });
  const dates = (...release_dates) => plain(TMDB.parseReleases({ release_dates: { results: [{ iso_3166_1: 'US', release_dates }] } }, 'US', '2026-12-23'))
    .map(d => [d.label, d.day, d.note]);
  assert.deepEqual(dates(on('2027-02-20', 4), on('2027-01-15', 3), on('2027-01-01', 1), on('2026-12-25', 2), on('2027-02-19', 4), on('2027-04-01', 4, 'Hulu'), on('2027-05-01', 5)), [
    ['In theaters', '2026-12-25', 'Limited'], ['In theaters', '2027-01-15', ''],
    ['Digital release', '2027-02-19', ''], ['Digital release', '2027-04-01', 'Hulu']]);
  assert.deepEqual(dates(on('2026-12-18', 3)), [['In theaters', '2026-12-18', '']], 'just opened');
  assert.deepEqual(dates(on('2010-07-16', 3), on('2026-09-01', 3)), [], 'long past');
  assert.deepEqual(dates(on('2026-12-01', 3), on('2027-03-01', 3, 'Rerelease')), [['In theaters', '2027-03-01', 'Rerelease']], 'the next one first');
});
