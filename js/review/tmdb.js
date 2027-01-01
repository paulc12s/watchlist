// Copyright (c) 2026 Paul Constantinides. Licensed under the MIT License; see LICENSE.
// ============================================================================
// TMDB client, for TV, and for titles and posters OMDb is missing
// Browses TV lists and fetches show details from themoviedb.org with the key
// you enter in Settings (kept on this device only). Shows are keyed
// "tv:<TMDB id>" until their details give an IMDb ID, which is what ratings
// are stored under, the same as films and TV added in Watchlist mode.
//
// This product uses the TMDB API but is not endorsed or certified by TMDB.
// ============================================================================

const TV_KEY_PREFIX = 'tv:';

const TMDB = {
  key: '',
  // Where to watch is for this country, as a two-letter code
  region: TMDB_CONFIG.REGION,
  REGION_SHAPE: /^[A-Z]{2}$/,
  TIMEOUT_MS: 10000,
  // Requests made at once for something that takes several
  AT_ONCE: 4,

  hasKey() {
    return Boolean(this.key);
  },

  isShowKey(key) {
    return key.startsWith(TV_KEY_PREFIX);
  },

  // Accepts either kind of TMDB credential: the short v3 API key, or the long
  // v4 read access token (a JWT, starting "eyJ")
  async request(path, params = {}) {
    if (!this.key) throw new Error('Add your TMDB key in Settings to rate TV');
    const url = new URL(TMDB_CONFIG.API_URL + path);
    const bearer = this.key.startsWith('eyJ');
    if (!bearer) url.searchParams.set('api_key', this.key);
    for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value);

    const headers = bearer ? { Authorization: `Bearer ${this.key}` } : {};
    let response, data;
    try {
      await Net.within(this.TIMEOUT_MS, async signal => {
        response = await fetch(url, { signal, headers });
        if (response.ok) data = await response.json();
      });
    } catch (error) {
      throw new Error(error.name === 'AbortError' ? 'TMDB timed out' : 'Could not reach TMDB');
    }
    if (response.status === 401) throw new Error('TMDB didn’t accept the key. Check it in Settings');
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`TMDB error ${response.status}`);
    return data;
  },

  // One list's shows: [{ key, title, year }], in TMDB's order. The first page
  // says how many there are; the rest are fetched together
  async listShows(list) {
    const getPage = page => this.request(list.path, { ...list.params, page });
    const first = await getPage(1);
    const count = Math.min(TMDB_CONFIG.PAGES, (first && first.total_pages) || 1);
    const rest = await Net.pool(Array.from({ length: count - 1 }, (_, at) => at + 2), this.AT_ONCE, getPage);
    return [first, ...rest]
      .flatMap(data => (data && Array.isArray(data.results) ? data.results : []))
      .filter(show => Number.isInteger(show.id) && show.name)
      .map(show => ({ key: TV_KEY_PREFIX + show.id, title: String(show.name).substring(0, 500), year: yearOf(show.first_air_date) }));
  },

  async details(key) {
    const id = key.slice(TV_KEY_PREFIX.length);
    const data = await this.request(`/tv/${encodeURIComponent(id)}`, { append_to_response: 'external_ids,aggregate_credits' });
    return data ? this.parse(data) : { missing: true };
  },

  // The title TMDB has under an IMDb ID, as a search entry; null if none.
  // Opening a sheet asks for this several times over (trailer, where to watch,
  // cast), so an answer is kept for the visit; a failure or a miss isn't
  finds: new Map(),
  find(imdbID) {
    if (!this.finds.has(imdbID)) {
      const forget = () => this.finds.delete(imdbID);
      const found = this.lookUp(imdbID);
      this.finds.set(imdbID, found);
      found.then(entry => { if (!entry) forget(); }, forget);
    }
    return this.finds.get(imdbID);
  },

  async lookUp(imdbID) {
    const data = await this.request(`/find/${encodeURIComponent(imdbID)}`, { external_source: 'imdb_id' });
    const list = media => (data && Array.isArray(data[`${media}_results`]) ? data[`${media}_results`] : []);
    const movie = list('movie')[0], show = list('tv')[0];
    const entry = this.parseEntry(movie || show, movie ? 'movie' : 'tv');
    return entry ? { ...entry, imdbID, poster: entry.poster.replace('/w185/', '/w500/') } : null;
  },

  // A TMDB list entry, kept only if it's a film or show with a name
  parseEntry(item, media) {
    if (!item || !Number.isInteger(item.id) || (media !== 'movie' && media !== 'tv')) return null;
    const title = typeof (item.title || item.name) === 'string' ? (item.title || item.name).slice(0, 300) : '';
    if (!title) return null;
    const date = String(item.release_date || item.first_air_date || '');
    const poster = typeof item.poster_path === 'string' && /^\/[\w.-]+$/.test(item.poster_path)
      ? `https://image.tmdb.org/t/p/w185${item.poster_path}` : '';
    return {
      tmdb: `${media}:${item.id}`, title, year: /^\d{4}/.test(date) ? Number(date.slice(0, 4)) : null,
      type: media === 'tv' ? 'series' : 'movie', poster,
      popularity: typeof item.popularity === 'number' ? item.popularity : 0
    };
  },

  // What a title's sheet asks TMDB for as it opens (its trailer, services and
  // dates, in every country), by IMDb ID, or null if TMDB doesn't have it. One
  // request for all of it, kept for the visit; a failure isn't
  extras: new Map(),
  about(imdbID) {
    return this.keep(this.extras, imdbID, () => this.lookUpAbout(imdbID));
  },

  // An answer kept for the visit in map; a failure is asked again next time
  keep(map, key, ask) {
    if (!map.has(key)) {
      const asked = ask();
      map.set(key, asked);
      asked.catch(() => map.delete(key));
    }
    return map.get(key);
  },

  async lookUpAbout(imdbID) {
    const entry = await this.find(imdbID);
    if (!entry) return null;
    const [media, id] = entry.tmdb.split(':');
    return this.request(`/${media}/${encodeURIComponent(id)}`,
      { append_to_response: media === 'movie' ? 'videos,watch/providers,release_dates' : 'videos,watch/providers' });
  },

  // The YouTube ID of a film or show's trailer, by IMDb ID, or ''
  async trailer(imdbID) {
    const data = await this.about(imdbID);
    return this.parseTrailer(data && data.videos);
  },

  // Trailers only (not teasers or clips), the studio's own before others',
  // otherwise in TMDB's order. Untrusted: the ID has to look like YouTube's
  parseTrailer(data) {
    const trailers = (data && Array.isArray(data.results) ? data.results : [])
      .filter(v => v && v.site === 'YouTube' && v.type === 'Trailer' && typeof v.key === 'string' && /^[\w-]{11}$/.test(v.key));
    const best = trailers.find(v => v.official === true) || trailers[0];
    return best ? best.key : '';
  },

  // The countries TMDB has listings for: [{ code, name }], by name
  async regions() {
    const data = await this.request('/watch/providers/regions');
    return (data && Array.isArray(data.results) ? data.results : [])
      .filter(r => r && this.REGION_SHAPE.test(r.iso_3166_1 || ''))
      .map(r => ({ code: r.iso_3166_1, name: this.regionName(r.iso_3166_1, r.english_name) }))
      .sort((a, b) => a.name.localeCompare(b.name));
  },

  regionName(code, fallback = '') {
    try {
      return new Intl.DisplayNames(undefined, { type: 'region' }).of(code);
    } catch (error) {
      return typeof fallback === 'string' && fallback ? fallback.substring(0, 60) : code;
    }
  },

  // Where a title can be watched in a country, by IMDb ID, or null
  // if TMDB doesn't have it. JustWatch's data, which has to be credited
  async where(imdbID, region = this.region) {
    const data = await this.about(imdbID);
    return data ? this.parseWhere(data, region) : null;
  },

  // One service under the many names TMDB lists it by: sold through another
  // ("AMC+ Amazon Channel"), with ads ("Netflix Standard with Ads"), or by
  // tier ("Paramount Plus Essential"). Returns { key, name, seller, tier }:
  // key is the same for all of them, name is short ("Apple TV Store" is
  // Apple), seller is who else sells it, and tier is set for a dearer one, as
  // a title can be on that alone
  // ("Amzon" is TMDB's own spelling, on a couple)
  CHANNEL: /\s+(ama?zon|apple tv|roku premium) channel$/i,
  SELLERS: { amazon: 'Amazon', amzon: 'Amazon', 'apple tv': 'Apple', 'roku premium': 'Roku' },
  TIERS: [
    [/^(paramount(?: plus|\+)) (?:essential|basic|with showtime)$/i, ''], [/^(paramount(?: plus|\+)) premium$/i, 'Premium'],
    [/^(peacock) premium$/i, ''], [/^(peacock) premium plus$/i, 'Premium Plus']
  ],
  // Words that only pad a name out, at its end: "Pluto TV", "fuboTV", "Disney Plus"
  PADDING: /(?:\s+(?:plus|tv|free|store|movies|video|channel|at home|on demand)|\s*\+|(?<=[a-z]{4})TV)$/i,
  // YouTube TV is a subscription, and nothing to do with what's free on YouTube
  WHOLE_NAMES: /^youtube tv$/i,
  serviceName(listed) {
    const channel = listed.match(this.CHANNEL);
    let name = listed.replace(this.CHANNEL, '').replace(/ (?:(?:standard|free) )?with ads$/i, '').trim() || listed;
    let tier = '';
    for (const [shape, dearer] of this.TIERS) {
      const match = name.match(shape);
      if (match) [name, tier] = [match[1], dearer];
    }
    name = name.replace(/^amazon (?=prime)/i, '').replace(/^the /i, '');
    while (!this.WHOLE_NAMES.test(name) && name.replace(this.PADDING, '').length > 1 && this.PADDING.test(name)) name = name.replace(this.PADDING, '');
    return { key: name.toLowerCase().replace(/\s+/g, ''), name, seller: channel ? this.SELLERS[channel[1].toLowerCase()] : '', tier };
  },

  // Which services come first, by key: the big ones in this order, then the
  // rest in TMDB's, then those only sold through others, and last the
  // bundles of live channels, which carry nearly everything
  MAJOR: ['netflix', 'prime', 'disney', 'hulu', 'hbomax', 'max', 'apple', 'peacock', 'paramount', 'amazon', 'fandango', 'youtube', 'googleplay',
    'tubi', 'pluto', 'roku', 'crunchyroll', 'starz', 'mgm', 'amc', 'showtime', 'abc', 'nbc', 'cbs', 'fox', 'pbs',
    'bbciplayer', 'itvx', 'channel4', 'now', 'sky', 'crave', 'stan', 'binge', 'canal'],
  BUNDLES: ['youtubetv', 'fubo', 'philo', 'sling', 'directv', 'directvstream', 'spectrum'],
  rank(key, resold) {
    const at = this.MAJOR.indexOf(key);
    if (at >= 0) return at;
    return this.MAJOR.length + (this.BUNDLES.includes(key) ? 2 : resold ? 1 : 0);
  },

  // TMDB's providers as services, each once: [{ name, logo, note }]. One you
  // can subscribe to itself drops the others that resell it; one only sold
  // through others says which. cost, on a provider, is 'free' or 'free with
  // ads'; a service that also has the title by subscription doesn't say so
  services(providers) {
    const found = new Map();
    providers
      .filter(p => p && typeof p.provider_name === 'string' && p.provider_name.trim())
      .sort((a, b) => (a.display_priority || 0) - (b.display_priority || 0))
      .forEach(p => {
        const { key, name, seller, tier } = this.serviceName(p.provider_name.trim().substring(0, 60));
        const logo = typeof p.logo_path === 'string' && /^\/[\w.-]+$/.test(p.logo_path) ? TMDB_CONFIG.LOGO_URL + p.logo_path : '';
        if (!found.has(key)) found.set(key, { key, direct: [], resold: [] });
        found.get(key)[seller ? 'resold' : 'direct'].push({ name, logo, seller, tier, cost: p.cost || '' });
      });
    return [...found.values()].map(({ key, direct, resold }) => {
      const ways = direct.length ? direct : resold;
      const how = !direct.length ? `via ${[...new Set(resold.map(r => r.seller))].join(', ')}` : direct.every(d => d.tier) ? direct[0].tier : '';
      const cost = ways.every(w => w.cost) ? (ways.find(w => w.cost === 'free') || ways[0]).cost : '';
      return { rank: this.rank(key, !direct.length), name: ways[0].name, logo: ways[0].logo, note: [how, cost].filter(Boolean).join(', ') };
    }).sort((a, b) => a.rank - b.rank).slice(0, 20).map(({ rank, ...service }) => service);
  },

  // { region, link, offers: [{ kind, services }], coming: [{ label, day, note }] }.
  // today ('2026-12-23', where you are) decides which dates are still to come
  parseWhere(data, region = this.region, today = localDay()) {
    const providers = data['watch/providers'];
    // Left out isn't the same as nowhere to watch it
    if (!providers || typeof providers.results !== 'object' || !providers.results) throw new Error('TMDB sent no listings');
    const here = providers.results[region] || {};
    // Free, with or without ads, is streaming too
    const COSTS = { free: 'free', ads: 'free with ads' };
    const offers = [['stream', ['flatrate', 'free', 'ads']], ['buy', ['rent', 'buy']]].map(([kind, lists]) => ({
      kind, services: this.services(lists.flatMap(list => (Array.isArray(here[list]) ? here[list] : []).map(p => p && { ...p, cost: COSTS[list] })))
    })).filter(offer => offer.services.length);
    const link = typeof here.link === 'string' && here.link.startsWith('https://www.themoviedb.org/') ? here.link : '';
    return { region, link, offers, coming: this.parseComing(data, region, today) };
  },

  // Dates worth knowing: a show's next season or episode, or a film's
  // releases (parseReleases)
  parseComing(data, region, today) {
    const upcoming = value => {
      const day = typeof value === 'string' ? value.slice(0, 10) : '';
      return /^\d{4}-\d{2}-\d{2}$/.test(day) && day >= today ? day : '';
    };
    const next = data.next_episode_to_air;
    if (next && upcoming(next.air_date)) {
      const [season, episode] = [next.season_number, next.episode_number];
      const numbered = Number.isInteger(season) && Number.isInteger(episode);
      const label = numbered && episode === 1 ? `Season ${season} starts` : 'Next episode';
      return [{ label, day: upcoming(next.air_date), note: numbered && episode !== 1 ? `season ${season}, episode ${episode}` : '' }];
    }
    if (upcoming(data.first_air_date)) return [{ label: 'Starts', day: upcoming(data.first_air_date), note: '' }];

    return this.parseReleases(data, region, today);
  },

  // A film's dates in a country, soonest first. In theaters: opening soon, or
  // opened lately (it may have nowhere to stream yet), limited and wide
  // apart. Digital: still to come, and called just that, as it can be to
  // stream or only to rent or buy; TMDB's note names the service if it's
  // known. Dates without a note are often one release entered twice, so only
  // the first of those is kept
  THEATERS_DAYS: 90,
  parseReleases(data, region, today) {
    const LIMITED = 2, WIDE = 3, DIGITAL = 4;
    const since = localDay(new Date(new Date(`${today}T12:00:00`).getTime() - this.THEATERS_DAYS * 24 * 60 * 60 * 1000));
    const countries = data.release_dates && Array.isArray(data.release_dates.results) ? data.release_dates.results : [];
    const here = countries.find(c => c && c.iso_3166_1 === region);
    const releases = (here && Array.isArray(here.release_dates) ? here.release_dates : [])
      .filter(r => r && typeof r.release_date === 'string' && /^\d{4}-\d{2}-\d{2}/.test(r.release_date))
      .map(r => ({ type: r.type, day: r.release_date.slice(0, 10), note: typeof r.note === 'string' ? r.note.trim().substring(0, 60) : '' }))
      .sort((a, b) => a.day.localeCompare(b.day));

    // The next opening of a kind, or else the latest
    const opening = type => {
      const near = releases.filter(r => r.type === type && r.day >= since);
      return near.find(r => r.day >= today) || near[near.length - 1];
    };
    const theaters = [LIMITED, WIDE].map(opening).filter(Boolean).map(r => ({
      label: 'In theaters', day: r.day, note: [r.type === LIMITED && 'Limited', r.note].filter(Boolean).join(' · ')
    }));
    const digital = releases.filter(r => r.type === DIGITAL && r.day >= today)
      .filter((r, at, all) => r.note || all.findIndex(other => !other.note) === at)
      .slice(0, 3).map(r => ({ label: 'Digital release', day: r.day, note: r.note }));
    return [...theaters, ...digital].sort((a, b) => a.day.localeCompare(b.day));
  },

  // ---- People -------------------------------------------------------------------

  // A person in TMDB's search results: { person: TMDB's id, name, job, known:
  // [titles], photo }, or null for anything else, or anyone with nothing to show
  parsePerson(item) {
    if (!item || item.media_type !== 'person' || !Number.isInteger(item.id) || item.adult === true) return null;
    const name = typeof item.name === 'string' ? item.name.trim().slice(0, 100) : '';
    const known = (Array.isArray(item.known_for) ? item.known_for : [])
      .map(work => this.parseEntry(work, work && work.media_type)).filter(Boolean).map(work => work.title);
    if (!name || !known.length) return null;
    return {
      person: item.id, name, known,
      job: { Acting: 'Actor', Directing: 'Director', Writing: 'Writer' }[item.known_for_department] || '',
      photo: typeof item.profile_path === 'string' && /^\/[\w.-]+$/.test(item.profile_path) ? `https://image.tmdb.org/t/p/w185${item.profile_path}` : ''
    };
  },

  // Everything someone directed, created or acted in, as search entries with
  // their role. One request a person, kept for the visit
  works: new Map(),
  worksOf(person) {
    return this.keep(this.works, person, async () => this.parseWorks(await this.request(`/person/${encodeURIComponent(person)}/combined_credits`)));
  },

  // Best known first (the most votes). News, talk and reality shows, and
  // single-episode guest parts, would bury the rest
  NOT_WORKS: [10763, 10764, 10767],
  MAX_WORKS: 60,
  parseWorks(data) {
    const list = part => (data && Array.isArray(data[part]) ? data[part] : []);
    const works = new Map();
    const add = (item, role) => {
      const entry = this.parseEntry(item, item && item.media_type);
      if (!entry || item.adult === true || (Array.isArray(item.genre_ids) && item.genre_ids.some(id => this.NOT_WORKS.includes(id)))) return;
      const votes = Number.isInteger(item.vote_count) ? item.vote_count : 0;
      if (!works.has(entry.tmdb)) works.set(entry.tmdb, { entry, votes, roles: new Set() });
      if (role) works.get(entry.tmdb).roles.add(role);
    };
    for (const item of list('crew')) {
      if (item && (item.job === 'Director' || item.job === 'Creator')) add(item, item.job);
    }
    for (const item of list('cast')) {
      if (item && item.media_type === 'tv' && item.episode_count === 1) continue;
      const character = item && typeof item.character === 'string' ? item.character.trim().slice(0, 100) : '';
      add(item, character && `as ${character}`);
    }
    return [...works.values()].sort((a, b) => b.votes - a.votes).slice(0, this.MAX_WORKS)
      .map(({ entry, roles }) => ({ ...entry, role: [...roles].join(' · ') }));
  },

  // Who's in a film or show, by IMDb ID: [{ name, character }], billing
  // order, or [] if TMDB doesn't have it. Two requests, made on request only
  async cast(imdbID) {
    const entry = await this.find(imdbID);
    if (!entry) return [];
    const show = entry.tmdb.startsWith(TV_KEY_PREFIX);
    const id = entry.tmdb.slice(entry.tmdb.indexOf(':') + 1);
    const data = await this.request(show ? `/tv/${encodeURIComponent(id)}/aggregate_credits` : `/movie/${encodeURIComponent(id)}/credits`);
    return this.parseCast(data);
  },

  // Untrusted like the rest: names and parts as capped strings. A show's
  // credits list each actor's roles across seasons; the first is the part
  parseCast(data, limit = 12) {
    const text = (value, max) => (typeof value === 'string' ? value.trim().substring(0, max) : '');
    const list = data && Array.isArray(data.cast) ? data.cast : [];
    return list.filter(c => c && text(c.name, 100)).slice(0, limit).map(c => {
      const role = Array.isArray(c.roles) && c.roles[0] ? c.roles[0].character : c.character;
      return { name: text(c.name, 100), character: text(role, 100) };
    });
  },

  // Full details for a search entry's key ('movie:603' or 'tv:1396')
  async titleDetails(key) {
    if (key.startsWith(TV_KEY_PREFIX)) {
      const show = await this.details(key);
      return show.missing ? null : show;
    }
    const id = key.slice(key.indexOf(':') + 1);
    const data = await this.request(`/movie/${encodeURIComponent(id)}`, { append_to_response: 'credits,external_ids' });
    return data ? this.parseMovie(data) : null;
  },

  // A film, in the shape of OMDb's details. Untrusted, like parse below
  parseMovie(data) {
    const text = (value, max) => (typeof value === 'string' ? value.substring(0, max) : '');
    const people = list => (Array.isArray(list) ? list : []).filter(Boolean);
    const credits = data.credits || {};
    const imdbID = [data.imdb_id, data.external_ids && data.external_ids.imdb_id].find(id => /^tt\d{7,10}$/.test(id || '')) || '';
    return {
      imdbID,
      tmdbId: Number.isInteger(data.id) ? data.id : null,
      title: text(data.title, 500),
      year: yearOf(data.release_date),
      type: 'movie',
      genres: people(data.genres).map(g => text(g.name, 40)).filter(Boolean),
      director: people(credits.crew).filter(c => c.job === 'Director').map(c => text(c.name, 100)).filter(Boolean).join(', '),
      actors: people(credits.cast).slice(0, 3).map(c => text(c.name, 100)).filter(Boolean).join(', '),
      plot: text(data.overview, 1000),
      runtime: Number.isInteger(data.runtime) && data.runtime > 0 ? `${data.runtime} min` : '',
      imdbRating: null,
      poster: typeof data.poster_path === 'string' && /^\/[\w.-]+$/.test(data.poster_path) ? TMDB_CONFIG.IMAGE_URL + data.poster_path : ''
    };
  },

  // Into the same shape OMDb details take for films (see OMDb.parseDetails)
  parse(data) {
    // TMDB's response is untrusted: strings only, capped
    const text = (value, max) => (typeof value === 'string' ? value.substring(0, max) : '');
    const names = list => (Array.isArray(list) ? list.map(item => item && text(item.name, 100)).filter(Boolean).slice(0, 20) : []);
    const imdbID = data.external_ids && /^tt\d{7,10}$/.test(data.external_ids.imdb_id || '') ? data.external_ids.imdb_id : '';
    const seasons = Number.isInteger(data.number_of_seasons) ? data.number_of_seasons : 0;
    const cast = data.aggregate_credits ? names(data.aggregate_credits.cast).slice(0, 3) : [];
    const poster = typeof data.poster_path === 'string' && /^\/[\w.-]+$/.test(data.poster_path)
      ? TMDB_CONFIG.IMAGE_URL + data.poster_path : '';
    return {
      // Without an IMDb ID a show can't be stored, so it's passed over like a missing film
      ...(imdbID ? {} : { missing: true }),
      imdbID,
      tmdbId: Number.isInteger(data.id) ? data.id : null,
      title: text(data.name, 500),
      year: yearOf(data.first_air_date),
      type: 'series',
      genres: names(data.genres),
      director: names(data.created_by).join(', '),
      actors: cast.join(', '),
      plot: text(data.overview, 1000),
      runtime: seasons ? `${seasons} season${seasons > 1 ? 's' : ''}` : '',
      tmdbRating: typeof data.vote_average === 'number' && data.vote_count >= 20 ? Math.round(data.vote_average * 10) / 10 : null,
      tmdbVotes: Number.isInteger(data.vote_count) ? data.vote_count : 0,
      poster
    };
  }
};

// Today where you are, as '2026-12-23'
function localDay(now = new Date()) {
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()].map(n => String(n).padStart(2, '0')).join('-');
}

function yearOf(date) {
  const year = parseInt(String(date || '').slice(0, 4), 10);
  return Number.isInteger(year) ? year : null;
}
