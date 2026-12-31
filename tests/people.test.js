// Copyright (c) 2026 Paul Constantinides. Licensed under the MIT License; see LICENSE.
// People in the add sheet's search: who TMDB's answer names, and their work
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadReview, film, plain } = require('./helpers');

const work = (id, title, more = {}) => ({ id, media_type: 'movie', title, release_date: '2010-05-01', vote_count: 100, ...more });
const show = (id, name, more = {}) => ({ id, media_type: 'tv', name, first_air_date: '2015-01-01', vote_count: 100, ...more });
const someone = (id, name, more = {}) => ({ id, media_type: 'person', name, known_for_department: 'Directing', known_for: [work(1, 'Known')], ...more });

test('people come with the search already made, only when their name is what was typed', async () => {
  const { TitleSearch, TMDB, Wikipedia } = loadReview();
  TMDB.key = 'k';
  Wikipedia.search = async () => [];
  const asked = [];
  TMDB.request = async path => {
    asked.push(path);
    return { results: [
      someone(1, 'Greta Gerwig', { profile_path: '/g.jpg' }), work(5, 'Gerwig'), someone(2, 'Someone Else'), someone(3, 'Nobody Gerwig', { known_for: [] }),
      someone(4, 'Ann Gerwigson', { profile_path: '//evil.example/x.jpg', known_for_department: 'Sound' }), someone(6, 'Third Gerwig'), { media_type: 'person', id: 'x', name: 'Gerwig' }, null
    ] };
  };
  let people;
  const titles = await TitleSearch.withMore('gerwig', '', [], found => { people = found; });
  assert.deepEqual(plain(titles.map(t => t.title)), ['Gerwig'], 'people never mix with titles');
  assert.deepEqual(plain(people), [
    { person: 1, name: 'Greta Gerwig', known: ['Known'], job: 'Director', photo: 'https://image.tmdb.org/t/p/w185/g.jpg' },
    { person: 4, name: 'Ann Gerwigson', known: ['Known'], job: '', photo: '' }
  ]);
  assert.deepEqual(asked, ['/search/multi'], 'no request of their own');
});

test('someone’s work: directed and acted in once each, best known first, without talk shows and single episodes', () => {
  const { TMDB } = loadReview();
  const works = TMDB.parseWorks({
    crew: [work(1, 'Lady Bird', { job: 'Director', vote_count: 900 }), work(2, 'Produced', { job: 'Producer' }), show(9, 'Made it', { job: 'Creator', vote_count: 50 }), null],
    cast: [work(1, 'Lady Bird', { character: 'A Voice', vote_count: 900 }), work(3, 'Frances Ha', { character: 'Frances', vote_count: 2000 }),
      show(4, 'A talk show', { genre_ids: [10767], vote_count: 9999 }), show(5, 'One night only', { episode_count: 1 }), show(6, 'A series', { episode_count: 8, character: 7, vote_count: 10 }),
      work(7, 'Adult', { adult: true }), { id: 'x' }]
  });
  assert.deepEqual(plain(works.map(w => [w.title, w.type, w.role])),
    [['Frances Ha', 'movie', 'as Frances'], ['Lady Bird', 'movie', 'Director · as A Voice'], ['Made it', 'series', 'Creator'], ['A series', 'series', '']]);
  for (const none of [null, {}, { cast: 'x' }]) assert.deepEqual(plain(TMDB.parseWorks(none)), []);
});

test('someone’s work is one request, kept for the visit, and asked again after a failure; yours are marked', async () => {
  const { TMDB, TitleSearch, Library } = loadReview();
  TMDB.key = 'k';
  let asked = 0;
  TMDB.request = async path => {
    asked++;
    if (asked === 1) throw new Error('offline');
    assert.equal(path, '/person/7/combined_credits');
    return { cast: [work(1, 'Film 1', { release_date: '1991-01-01' }), work(2, 'Film 1', { release_date: '2020-01-01' })] };
  };
  await assert.rejects(TMDB.worksOf(7), /offline/);
  await Promise.all([TMDB.worksOf(7), TMDB.worksOf(7)]);
  const works = await TMDB.worksOf(7);
  assert.equal(asked, 2);
  const { title } = Library.add({ ...film(1), want: true });
  const [mine, remake] = TitleSearch.markOwned(works);
  assert.equal(TitleSearch.owned(mine), title);
  assert.equal(TitleSearch.owned(remake), undefined, 'the same name from another year isn’t yours');
});

test('a name matches however it’s spaced, on whole words', () => {
  const { MovieAPI } = loadReview();
  const matches = (name, typed) => MovieAPI.nameMatches(MovieAPI.normalizeTitle(name), MovieAPI.normalizeTitle(typed));
  for (const [name, typed] of [['Robert De Niro', 'deniro'], ['Robert De Niro', 'robert deniro'], ['Leonardo DiCaprio', 'di caprio'],
    ['Peter O’Toole', 'otoole'], ['Daniel Day-Lewis', 'daylewis'], ['Robert De Niro', 'de nir']]) assert.ok(matches(name, typed), `${typed} is ${name}`);
  for (const [name, typed] of [['Robert Olsen', 'roberto'], ['Robert De Niro', 'tdeniro'], ['Robert De Niro', 'eniro'], ['Al De', 'de']]) assert.ok(!matches(name, typed), `${typed} isn’t ${name}`);
});

test('a name TMDB would take literally is looked up as it’s usually spelled, and only then', async () => {
  const { TitleSearch, TMDB, Wikipedia, Library } = loadReview();
  TMDB.key = 'k';
  Wikipedia.search = async () => [];
  TitleSearch.lists = { tt1: ['Heat', 1995, 'Crime', 'robert de niro|heist', 1, 1], tt2: ['Titanic', 1997, 'Drama', 'leonardo dicaprio', 1, 1] };
  let asked = [];
  TMDB.request = async (path, { query }) => {
    asked.push([path, query]);
    if (path === '/search/multi') return { results: [someone(8, 'Al Deniro'), someone(380, 'Robert De Niro')] };
    const { media_type: left, ...robert } = someone(380, 'Robert De Niro');
    return { results: [robert, someone(9, 'Someone Else')] };
  };
  const search = async query => {
    asked = [];
    let people;
    await TitleSearch.withMore(query, '', [], found => { people = found; });
    return people.map(p => p.name);
  };
  assert.deepEqual(plain(await search('deniro')), ['Robert De Niro', 'Al Deniro'], 'once each, the usual spelling first');
  assert.deepEqual(asked, [['/search/multi', 'deniro'], ['/search/person', 'de niro']]);
  for (const query of ['de niro', 'robert de niro', 'heat', 'gerwig']) {
    await search(query);
    assert.equal(asked.length, 1, `${query}: nothing to correct, no more requests`);
  }
  await search('di caprio');
  assert.deepEqual(asked[1], ['/search/person', 'dicaprio']);
  Library.add({ ...film(5), want: true, director: 'Lars von Trier' });
  await search('vontrier');
  assert.deepEqual(asked[1], ['/search/person', 'von trier'], 'people in your own titles count too');
});

test('a search for people alone: one request, near misses kept, and a key needed', async () => {
  const { TitleSearch, TMDB, MovieAPI } = loadReview();
  MovieAPI.search = () => assert.fail('titles aren’t searched');
  const asked = [];
  TMDB.request = async (path, { query }) => {
    asked.push([path, query]);
    return { results: Array.from({ length: 12 }, (_, i) => ({ ...someone(i + 1, `Greta Gerwig ${i}`), media_type: undefined })) };
  };
  const search = query => new Promise(resolve => {
    TitleSearch.searcher(found => { if (found.state !== 'searching') resolve(found); }).search(query, { type: 'person', delay: 0 });
  });
  TMDB.key = '';
  assert.match((await search('greta gerwik')).state, /TMDB key/);
  assert.equal(asked.length, 0);
  TMDB.key = 'k';
  const found = await search('greta gerwik');
  assert.deepEqual([found.state, found.people.length, found.results.length, found.suggestions.length], ['done', 10, 0, 0]);
  assert.deepEqual(asked, [['/search/person', 'greta gerwik']]);
});
