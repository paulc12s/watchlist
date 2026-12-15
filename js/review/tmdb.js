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

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 10000);
    let response;
    try {
      response = await fetch(url, {
        signal: controller.signal,
        headers: bearer ? { Authorization: `Bearer ${this.key}` } : {}
      });
    } catch (error) {
      throw new Error(error.name === 'AbortError' ? 'TMDB timed out' : 'Could not reach TMDB');
    } finally {
      clearTimeout(timeoutId);
    }
    if (response.status === 401) throw new Error('TMDB didn’t accept the key. Check it in Settings');
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`TMDB error ${response.status}`);
    return response.json();
  },

  // One list's shows: [{ key, title, year }], in TMDB's order
  async listShows(list) {
    const shows = [];
    for (let page = 1; page <= TMDB_CONFIG.PAGES; page++) {
      const data = await this.request(list.path, { ...list.params, page });
      const results = (data && Array.isArray(data.results)) ? data.results : [];
      for (const show of results) {
        if (!Number.isInteger(show.id) || !show.name) continue;
        shows.push({ key: TV_KEY_PREFIX + show.id, title: String(show.name).substring(0, 500), year: yearOf(show.first_air_date) });
      }
      if (!data || page >= (data.total_pages || 1)) break;
    }
    return shows;
  },

  async details(key) {
    const id = key.slice(TV_KEY_PREFIX.length);
    const data = await this.request(`/tv/${encodeURIComponent(id)}`, { append_to_response: 'external_ids,aggregate_credits' });
    return data ? this.parse(data) : { missing: true };
  },

  // The title TMDB has under an IMDb ID, as a search entry; null if none
  async find(imdbID) {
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

  // The YouTube ID of a film or show's trailer, by IMDb ID, or ''
  async trailer(imdbID) {
    const entry = await this.find(imdbID);
    if (!entry) return '';
    const [media, id] = entry.tmdb.split(':');
    return this.parseTrailer(await this.request(`/${media}/${encodeURIComponent(id)}/videos`));
  },

  // Trailers only (not teasers or clips), the studio's own before others',
  // otherwise in TMDB's order. Untrusted: the ID has to look like YouTube's
  parseTrailer(data) {
    const trailers = (data && Array.isArray(data.results) ? data.results : [])
      .filter(v => v && v.site === 'YouTube' && v.type === 'Trailer' && typeof v.key === 'string' && /^[\w-]{11}$/.test(v.key));
    const best = trailers.find(v => v.official === true) || trailers[0];
    return best ? best.key : '';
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

function yearOf(date) {
  const year = parseInt(String(date || '').slice(0, 4), 10);
  return Number.isInteger(year) ? year : null;
}
