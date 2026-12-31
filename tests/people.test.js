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
