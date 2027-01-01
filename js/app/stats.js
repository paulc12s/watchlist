// Copyright (c) 2026 Paul Constantinides. Licensed under the MIT License; see LICENSE.
// ============================================================================
// What your titles add up to: counts by genre, era, award, critics' list,
// IMDb rating and person, for the Data sheet (js/app/data-sheet.js). No page
// needed, so the tests run it as it is.
// Each row is { name, titles, up, loved }: the titles behind the count, how
// many of them you liked, and how many of those you loved.
// ============================================================================

const Stats = {
  // People need this many titles to be listed, and only the first few are
  MIN_PERSON_TITLES: 2,
  MAX_GENRES: 12,
  MAX_PEOPLE: 8,
  AWARD_GROUPS: [['Oscars', 'Oscars'], ['Golden Globes', 'Golden Globes'], ['Emmys', 'Emmys'], ['Festivals', 'Festival prizes']],
  IMDB_BANDS: [['8 and up', 8, 11], ['7 to 7.9', 7, 8], ['6 to 6.9', 6, 7], ['Under 6', 0, 6]],

  row(name, titles) {
    const liked = titles.filter(t => Title.thumb(t) === 'up');
    return { name, titles, up: liked.length, loved: liked.filter(t => Title.isLoved(t)).length };
  },

  // Rows for every name namesOf gives a title, each title once per name
  tally(titles, namesOf) {
    const groups = new Map();
    for (const t of titles) {
      for (const name of new Set(namesOf(t))) {
        if (!groups.has(name)) groups.set(name, []);
        groups.get(name).push(t);
      }
    }
    return [...groups].map(([name, list]) => this.row(name, list));
  },

  mostFirst(rows) {
    return rows.sort((a, b) => b.titles.length - a.titles.length || a.name.localeCompare(b.name));
  },

  compute(titles) {
    const rated = titles.filter(t => t.imdbRating);
    const people = field => this.mostFirst(this.tally(titles, t => Title.names(t[field])))
      .filter(r => r.titles.length >= this.MIN_PERSON_TITLES).slice(0, this.MAX_PEOPLE);
    return {
      total: titles.length,
      films: titles.filter(t => t.type === 'movie').length,
      shows: titles.filter(t => t.type === 'series').length,
      videos: titles.filter(t => t.type === 'youtube').length,
      liked: titles.filter(t => Title.thumb(t) === 'up').length,
      imdbAverage: rated.length ? rated.reduce((sum, t) => sum + t.imdbRating, 0) / rated.length : null,
      genres: this.mostFirst(this.tally(titles, t => t.genres)).slice(0, this.MAX_GENRES),
      // Newest first, with the decades you have nothing from left out
      eras: this.tally(titles, t => (t.year ? [`${Math.floor(t.year / 10) * 10}s`] : []))
        .sort((a, b) => b.name.localeCompare(a.name)),
      imdb: this.IMDB_BANDS.map(([name, from, to]) => this.row(name, rated.filter(t => t.imdbRating >= from && t.imdbRating < to)))
        .filter(r => r.titles.length),
      directors: people('director'),
      actors: people('actors')
    };
  },

  // What you rated each year, newest first, by when you last changed the
  // rating, stars or notes (the one date kept), in this device's time. Those
  // from before dates were kept come last, so the years add up to everything
  UNDATED: 'No date',
  byYear(titles) {
    return this.tally(titles, t => [t.reviewDate ? String(new Date(t.reviewDate).getFullYear()) : this.UNDATED])
      .sort((a, b) => (a.name === this.UNDATED) - (b.name === this.UNDATED) || b.name.localeCompare(a.name));
  },

  // honors is data/honors.json: titles maps an IMDb ID to [won, nominated],
  // each a list of places in awards ([group, category])
  awards(titles, honors) {
    const { awards = [], titles: known = {} } = honors || {};
    const held = (t, at, test) => ((t.imdbID && known[t.imdbID] && known[t.imdbID][at]) || []).some(i => awards[i] && test(awards[i]));
    const won = group => t => held(t, 0, award => award[0] === group);
    const nominated = group => t => held(t, 1, award => award[0] === group);
    const rows = list => list.map(([name, test]) => this.row(name, titles.filter(test))).filter(r => r.titles.length);
    return {
      any: titles.filter(t => held(t, 0, () => true)).length,
      won: rows([
        ['Best Picture Oscar', t => held(t, 0, award => award[0] === 'Oscars' && award[1] === 'Best Picture')],
        ...this.AWARD_GROUPS.map(([group, name]) => [name, won(group)])
      ]),
      // Nominated, and won nothing from the same body
      nominated: rows(this.AWARD_GROUPS.map(([group, name]) => [name, t => nominated(group)(t) && !won(group)(t)]))
    };
  },

  // critics is data/critics.json: how much of each ranking is among the titles
  critics(titles, critics) {
    return ((critics && critics.lists) || []).map(list => {
      const keys = new Set(list.keys);
      return { ...this.row(list.name, titles.filter(t => t.imdbID && keys.has(t.imdbID))), of: keys.size };
    }).filter(r => r.titles.length);
  }
};
