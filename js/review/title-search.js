// Copyright (c) 2026 Paul Constantinides. Licensed under the MIT License; see LICENSE.
// ============================================================================
// Title search: forgiving, instant suggestions for both searches on the
// combined page (Choose a list in review mode, and the add sheet)
//
// OMDb only matches whole words (and with "*", the start of the last one),
// and neither OMDb nor TMDB forgives a typo. So suggestions come from titles
// the app already knows, matched on this device as you type:
//   - your own titles (first)
//   - TMDB's trending, now playing and popular films and shows, fetched about
//     weekly when this device has a TMDB key, so new releases are in reach
//   - the films bundled for review mode (data/categories.json, and
//     data/similar.json once loaded): about 5,000 well-known films
// A word matches if it's the same, the start of a title word (the word being
// typed), or within a letter or two of one: "bagonia" finds Bugonia.
//
// Suggestions without an IMDb ID (TMDB's, or recent films in the lists) get
// one when picked (resolve), since titles are kept by IMDb ID.
// ============================================================================

const TitleSearch = {
  RECENT_KEY: 'recent_titles_v1',
  RECENT_MAX_AGE_MS: 7 * 24 * 60 * 60 * 1000,
  MORE_RESULTS: 6,
  RECENT_LISTS: [
    ['/trending/all/week', 3], ['/movie/now_playing', 2], ['/movie/popular', 3],
    ['/movie/upcoming', 1], ['/tv/popular', 3], ['/tv/on_the_air', 1]
  ],
  SOURCE_RANK: { yours: 3, recent: 2, lists: 1 },
  // TMDB's recent and popular titles: { fetchedDate, titles: [...] }
  recent: null,
  // The bundled film lists, if review mode hasn't loaded them yet
  lists: {},
  index: null,
  indexVersion: '',

  // Loads the saved recent titles, fetching them again when a week old
  async init() {
    try {
      const saved = await Store.load(this.RECENT_KEY);
      if (saved && Array.isArray(saved.titles)) this.recent = saved;
    } catch (error) {
      // Suggestions work without them
    }
    this.refreshRecent();
  },

  // The bundled film lists, when a search first opens rather than on every
  // launch; the same fetch as Catalog's. Always resolves
  async loadLists() {
    if (Object.keys(this.lists).length) return;
    try {
      this.lists = (await Catalog.loadListFile(REVIEW.CATEGORIES_URL)).movies || {};
      this.index = null;
    } catch (error) {
      // Offline: your titles and recent ones still suggest
    }
  },

  async refreshRecent() {
    if (typeof TMDB === 'undefined' || !TMDB.hasKey()) return;
    if (this.recent && Date.now() - this.recent.fetchedDate < this.RECENT_MAX_AGE_MS) return;
    const pages = this.RECENT_LISTS.flatMap(([path, count]) => Array.from({ length: count }, (_, at) => ({ path, page: at + 1 })));
    try {
      await Net.pool(pages, TMDB.AT_ONCE, async wanted => { wanted.data = await TMDB.request(wanted.path, { page: wanted.page }); });
    } catch (error) {
      // What did arrive will do
      console.warn('Recent titles not refreshed:', error.message);
    }
    // In the lists' order, whichever page came first
    const titles = new Map();
    for (const { path, data } of pages) {
      for (const item of (data && Array.isArray(data.results) ? data.results : [])) {
        const parsed = TMDB.parseEntry(item, path.startsWith('/tv') ? 'tv' : path.startsWith('/movie') ? 'movie' : item.media_type);
        if (parsed && !titles.has(parsed.tmdb)) titles.set(parsed.tmdb, parsed);
      }
    }
    if (!titles.size) return;
    this.recent = { fetchedDate: Date.now(), titles: [...titles.values()].slice(0, 500) };
    this.index = null;
    Store.scheduleSave(this.RECENT_KEY, () => this.recent);
  },

  // ---- Matching ----------------------------------------------------------------

  normalize(text) {
    return MovieAPI.normalizeTitle(String(text || ''));
  },

  // Everything suggestions can come from, rebuilt when a source changes
  entries() {
    const lists = typeof Catalog !== 'undefined' && Object.keys(Catalog.movies).length ? Catalog.movies : this.lists;
    const films = typeof Recommender !== 'undefined' ? Recommender.films : [];
    const recent = this.recent ? this.recent.titles : [];
    const version = [Library.all().length, Object.keys(lists).length, films.length, recent.length, Library.revision || 0].join('/');
    if (this.index && this.indexVersion === version) return this.index;

    const seen = new Set();
    const index = [];
    const add = (entry, source, popularity = 0) => {
      const words = this.normalize(entry.title).split(' ').filter(Boolean);
      // The same title from two sources (yours, and again from TMDB or the
      // lists without an IMDb ID) is one suggestion: the first source's
      const ids = [entry.imdbID, entry.year && `${words.join(' ')}|${entry.year}`].filter(Boolean);
      if (!words.length || ids.some(id => seen.has(id))) return;
      ids.forEach(id => seen.add(id));
      index.push({ ...entry, source, popularity, words });
    };
    // Yours carry their id, so picking one opens it even without an IMDb ID
    for (const t of Library.all()) {
      if (t.type === 'youtube') continue;
      add({ id: t.id, imdbID: t.imdbID || undefined, title: t.title, year: t.year, type: t.type, poster: t.poster }, 'yours', 1e9);
    }
    for (const r of recent) add(r, 'recent', r.popularity);
    for (const f of films) add({ imdbID: f.imdbID, title: f.title, year: f.year, type: 'movie' }, 'lists', f.count || 0);
    for (const [key, [title, year, , , , count]] of Object.entries(lists)) {
      if (key.startsWith('tv:')) continue;
      add(key.startsWith('tt') ? { imdbID: key, title, year, type: 'movie' } : { listKey: key, title, year, type: 'movie' }, 'lists', count || 0);
    }
    this.index = index;
    this.indexVersion = version;
    return index;
  },

  // Optimal string alignment distance (Damerau-Levenshtein with adjacent swaps)
  distance(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    let prev2 = null;
    let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) {
      const row = [i];
      let best = i;
      for (let j = 1; j <= b.length; j++) {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        let value = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + cost);
        if (prev2 && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) value = Math.min(value, prev2[j - 2] + 1);
        row.push(value);
        best = Math.min(best, value);
      }
      if (best > max) return max + 1;
      prev2 = prev;
      prev = row;
    }
    return prev[b.length];
  },

  // How well one typed word matches a title word: 3 exact, 2.5 the start of
  // it (the word being typed), up to 2 for a near miss, 0 for none
  wordScore(typed, word, typing) {
    if (typed === word) return 3;
    if (typing && typed.length >= 2 && word.startsWith(typed)) return 2.5;
    const allowed = typed.length >= 8 ? 2 : typed.length >= 4 ? 1 : 0;
    if (!allowed) return 0;
    let d = this.distance(typed, word, allowed);
    // Still typing: compare with the start of the word too ("bagon" ~ "bugon")
    if (typing && word.length > typed.length) d = Math.min(d, this.distance(typed, word.slice(0, typed.length), allowed));
    return d <= allowed ? 2 - d / (allowed + 1) : 0;
  },

  // Every typed word must match a different title word
  score(typedWords, entry) {
    const used = new Set();
    let total = 0;
    for (let k = 0; k < typedWords.length; k++) {
      const typing = k === typedWords.length - 1;
      let best = 0, bestAt = -1;
      entry.words.forEach((word, at) => {
        if (used.has(at)) return;
        const s = this.wordScore(typedWords[k], word, typing);
        if (s > best) { best = s; bestAt = at; }
      });
      if (!best) return 0;
      used.add(bestAt);
      total += best;
    }
    // Titles that are mostly what you typed beat long ones that merely contain it
    const ignored = entry.words.filter(w => !['the', 'a', 'an', 'of', 'and'].includes(w)).length - used.size;
    return total / typedWords.length - Math.max(0, ignored) * 0.05;
  },

  // Suggestions for what's typed so far: [{ title, year, type, poster,
  // imdbID | tmdb | listKey, source, near }], best first. near: a spelling match
  suggest(query, { limit = 6, type = '' } = {}) {
    const { title, year } = MovieAPI.parseQuery(query);
    const typed = this.normalize(title || '').split(' ').filter(Boolean);
    if (!typed.length || typed.join('').length < 2) return [];
    const wantYear = year ? Number(year) : null;
    return this.entries()
      .filter(entry => !type || entry.type === type)
      .map(entry => ({ entry, score: this.score(typed, entry) }))
      .filter(({ score }) => score > 0)
      .sort((a, b) => b.score - a.score ||
        Number(b.entry.year === wantYear) - Number(a.entry.year === wantYear) ||
        this.SOURCE_RANK[b.entry.source] - this.SOURCE_RANK[a.entry.source] ||
        b.entry.popularity - a.entry.popularity)
      .slice(0, limit)
      .map(({ entry, score }) => {
        const { words, popularity, ...rest } = entry;
        return { ...rest, near: score < 2.4 };
      });
  },

  // ---- Searching as you type -----------------------------------------------------
  // One routine for both searches (review's Choose a list, and the add sheet):
  // suggestions at once, then OMDb's results once typing pauses (from
  // WILDCARD_MIN letters, or an IMDb link), without the ones already
  // suggested. update({ query, suggestions, results, people, state, tooMany }) is
  // called whenever there's more to show; state is '' (nothing typed),
  // 'short' (keep typing), 'searching', 'done', or an error message. A newer
  // search, or cancel(), drops what an older one would have shown. The type
  // 'person' looks for people and nothing else.
  searcher(update) {
    let seq = 0;
    let timer = null;
    return {
      cancel() {
        seq++;
        clearTimeout(timer);
      },
      search: (raw, { type = '', delay = CONFIG.SEARCH.DELAY_MS } = {}) => {
        const query = raw.trim();
        const mine = ++seq;
        clearTimeout(timer);
        const forPeople = type === 'person';
        if (forPeople && !TMDB.hasKey()) return update({ query, suggestions: [], results: [], state: 'Finding people needs a free TMDB key, added in Settings.' });
        if (!query) return update({ query, suggestions: [], results: [], state: '' });
        const suggestions = forPeople ? [] : this.suggest(query, { type });
        const enough = MovieAPI.parseQuery(query).imdbID || query.replace(/\s/g, '').length >= CONFIG.SEARCH.WILDCARD_MIN;
        update({ query, suggestions, results: [], state: enough ? 'searching' : 'short' });
        if (!enough) return;
        timer = setTimeout(async () => {
          try {
            if (forPeople) {
              const people = await this.searchPeople(query);
              if (mine === seq) update({ query, suggestions, results: [], people, state: 'done' });
              return;
            }
            const { results, tooMany } = await MovieAPI.search(query, type);
            if (mine !== seq) return;
            const shown = new Set(suggestions.flatMap(r => [r.imdbID, r.tmdb]).filter(Boolean));
            const fresh = list => list.filter(r => (r.imdbID || r.tmdb) && !shown.has(r.imdbID) && !shown.has(r.tmdb));
            // OMDb's at once; the slower sources add to them
            update({ query, suggestions, results: fresh(results), state: 'searching', tooMany });
            let people = [];
            const all = await this.withMore(query, type, results, found => { people = found; });
            if (mine !== seq) return;
            update({ query, suggestions, results: fresh(all), people, state: 'done', tooMany });
          } catch (error) {
            if (mine === seq) update({ query, suggestions, results: [], state: error.message });
          }
        }, delay);
      }
    };
  },

  // TMDB takes a name's spacing literally: "deniro" finds people called Deniro
  // and not Robert De Niro. So a name typed with other spacing than one in your
  // titles, or in the bundled lists' tags (which name well-known people), is
  // looked up as it's spelled there. '' when there's nothing to correct
  usualSpelling(typed) {
    const joined = typed.replace(/ /g, '');
    if (joined.length < MovieAPI.NAME_MIN) return '';
    const lists = this.lists;
    if (this.tagNames.lists !== lists) {
      const tags = new Set(Object.values(lists).flatMap(film => String(film[3] || '').split('|')));
      this.tagNames = { lists, names: [...tags].map(tag => this.normalize(tag)) };
    }
    const yours = Library.all().flatMap(t => [...Title.names(t.director), ...Title.names(t.actors)]);
    let found = '';
    for (const name of [...yours.map(person => this.normalize(person)), ...this.tagNames.names]) {
      if (!name.replace(/ /g, '').endsWith(joined)) continue;
      // The end of the name that is what was typed, from the start of a word
      const words = name.split(' ');
      const from = words.findIndex((word, at) => words.slice(at).join('') === joined);
      if (from < 0) continue;
      const spelled = words.slice(from).join(' ');
      if (spelled === typed) return '';
      found = found || spelled;
    }
    return found;
  },
  tagNames: { lists: null, names: [] },

  // People and nothing else, by the usual spelling if there's one: one request,
  // in TMDB's order. Unlike those found beside titles, near misses are kept
  PEOPLE_RESULTS: 10,
  async searchPeople(query) {
    const { title } = MovieAPI.parseQuery(query);
    const typed = this.normalize(title || '');
    if (!typed) return [];
    const data = await TMDB.request('/search/person', { query: this.usualSpelling(typed) || title });
    return this.peopleIn(data).map(item => TMDB.parsePerson(item)).filter(Boolean).slice(0, this.PEOPLE_RESULTS);
  },

  // A search for people alone doesn't say that's what they are
  peopleIn(data) {
    return (data && Array.isArray(data.results) ? data.results : []).map(item => ({ ...item, media_type: 'person' }));
  },

  // OMDb's results plus what Wikipedia, and TMDB with a key, add. OMDb is
  // missing many titles, and can hold an out-of-date record for an IMDb ID (a
  // film of another name), so for an IMDb link an answer that disagrees
  // replaces it. A problem with either just leaves what the others found.
  // TMDB's answer has people in it too: any with the name typed go to onPeople,
  // after any found by its usual spelling (one more request, only then)
  MAX_PEOPLE: 2,
  async withMore(query, type, results, onPeople = () => {}) {
    const { imdbID, title, year } = MovieAPI.parseQuery(query);
    const hasTmdb = typeof TMDB !== 'undefined' && TMDB.hasKey();
    const attempt = async ask => {
      try {
        return await ask();
      } catch (error) {
        console.warn('Search source failed:', error.message);
        return null;
      }
    };
    if (imdbID) {
      const found = await attempt(() => Wikipedia.byImdb(imdbID)) || (hasTmdb ? await attempt(() => TMDB.find(imdbID)) : null);
      return found && !(results[0] && MovieAPI.sameTitle(results[0], found)) ? [found] : results;
    }
    const typed = this.normalize(title);
    const spelled = hasTmdb ? this.usualSpelling(typed) : '';
    const [wiki, tmdb, named] = await Promise.all([
      attempt(() => Wikipedia.search(title)),
      hasTmdb ? attempt(() => TMDB.request('/search/multi', { query: title })) : null,
      spelled ? attempt(() => TMDB.request('/search/person', { query: spelled })) : null
    ]);
    const listed = tmdb && Array.isArray(tmdb.results) ? tmdb.results : [];
    const people = new Map();
    for (const found of [...this.peopleIn(named), ...listed].map(item => TMDB.parsePerson(item))) {
      if (found && !people.has(found.person) && MovieAPI.nameMatches(this.normalize(found.name), typed)) people.set(found.person, found);
    }
    onPeople([...people.values()].slice(0, this.MAX_PEOPLE));
    const fromTmdb = listed.map(item => TMDB.parseEntry(item, item && item.media_type)).filter(Boolean);
    const same = r => `${this.normalize(r.title)}|${parseInt(r.year, 10) || ''}`;
    const known = new Map();
    const remember = r => [r.imdbID, same(r)].filter(Boolean).forEach(id => known.set(id, r));
    const all = results.map(r => ({ ...r }));
    all.forEach(remember);
    const words = this.normalize(title).split(' ').filter(Boolean);
    let added = 0;
    for (const r of [...(wiki || []), ...fromTmdb]) {
      if ((type && r.type !== type) || (year && r.year !== Number(year))) continue;
      if (!words.every(word => this.normalize(r.title).split(' ').includes(word))) continue;
      const twin = known.get(r.imdbID) || known.get(same(r));
      if (twin) {
        // The same film from two sources is one row, with the best of each
        if (!twin.poster) twin.poster = r.poster;
        if (r.tmdb && twin.wiki) twin.tmdb = r.tmdb;
      } else if (added < this.MORE_RESULTS) {
        added++;
        const row = { ...r };
        remember(row);
        all.push(row);
      }
    }
    return all;
  },

  // Details for a picked result. One from Wikipedia or TMDB may be a title OMDb
  // has wrong or not at all: OMDb's details are used only if they're that film
  async details(found) {
    if (!found.tmdb && !found.wiki) return MovieAPI.getDetails(found.imdbID);
    let omdb = null;
    try {
      omdb = await MovieAPI.getDetails(found.imdbID);
    } catch (error) {
      // The source's own will do
    }
    // The poster found with the result: OMDb's may be one that's been taken
    // down. TMDB's search gives thumbnails, too small to keep
    if (omdb && MovieAPI.sameTitle(omdb, found)) return { ...omdb, poster: (found.poster || '').replace('/w185/', '/w500/') || omdb.poster };
    const tmdb = found.tmdb ? await TMDB.titleDetails(found.tmdb).catch(() => null) : null;
    if (tmdb) return { ...tmdb, imdbID: tmdb.imdbID || found.imdbID, poster: tmdb.poster || found.poster, plot: tmdb.plot || found.plot || '' };
    return found.wiki ? found : omdb;
  },

  // TMDB's entries have no IMDb ID until one is picked, so yours among them are
  // told by name, year and type, and given your title's id (see owned)
  markOwned(entries) {
    const key = t => `${this.normalize(t.title)}|${t.year}|${t.type}`;
    const yours = new Map(Library.all().map(t => [key(t), t.id]));
    return entries.map(entry => (yours.has(key(entry)) ? { ...entry, id: yours.get(key(entry)) } : entry));
  },

  // Your title a suggestion or search result is, if it's one of yours
  owned(found) {
    if (!found) return undefined;
    return (found.id && Library.get(found.id)) || Library.byImdb(found.imdbID);
  },

  // The IMDb ID for a suggestion, looking it up if the suggestion came
  // without one; null if it can't be found
  async resolve(suggestion) {
    if (suggestion.imdbID) return suggestion.imdbID;
    // TMDB knows its own titles' IMDb IDs; without a key, OMDb by title and year
    if (suggestion.tmdb && TMDB.hasKey()) {
      const [media, id] = suggestion.tmdb.split(':');
      const data = await TMDB.request(`/${media}/${id}/external_ids`);
      const imdbID = data && typeof data.imdb_id === 'string' && /^tt\d{7,10}$/.test(data.imdb_id) ? data.imdb_id : null;
      if (imdbID) suggestion.imdbID = imdbID;
      return imdbID;
    }
    const details = await OMDb.details({ t: suggestion.title, y: suggestion.year || '', type: suggestion.type === 'series' ? 'series' : 'movie' });
    return details ? details.imdbID : null;
  }
};
