// Copyright (c) 2026 Paul Constantinides. Licensed under the MIT License; see LICENSE.
// ============================================================================
// Title: the one record shape the app stores, imports and exports
//
// A title is a film, show, video or anything else you track. Every mode, and
// every file, uses these fields:
//
//   id, title, type ('movie' | 'series' | 'youtube'), year,
//   imdbID, youtubeID, tmdbId, genres[], director, actors, plot, poster,
//   imdbRating (0-10), duration,
//   rated ("PG-13", "TV-MA"), rottenTomatoes (0-100) details
//   priority, tags[], platform                       how you organise it
//   want      on your list to watch
//   verdict   'up' | 'down' (seen, with your thumb), 'skip' (not seen, don't
//             offer again), 'pass' (not seen, and not interested) or '' (not
//             seen). Seen and rated are the same thing
//   stars, review, rewatch                           the rest of your review
//   bySeason  a show's seasons you've picked out, if any: [{ season, want,
//             verdict ('up' | 'down' | ''), stars, date (last changed) }].
//             None is the usual case, and means the show as a whole
//   reviewDate   when the review last changed ('' if unknown, e.g. a title
//                marked watched in an old file: its 👍 counts all the same)
//   updatedDate  when anything last changed ('' if never, e.g. an old file)
//   guessPct  where the recommender ranked it when you first rated it
//
// sanitize() also reads every field name earlier versions used (thumb,
// watched, genre, tag, rating, ratedAt, updatedAt), so every old file and stored
// list still loads.
// ============================================================================

const Title = {
  TYPES: ['movie', 'series', 'youtube'],
  VERDICTS: ['up', 'down', 'skip', 'pass'],
  REVIEW_FIELDS: ['verdict', 'stars', 'review', 'rewatch'],

  newId() {
    if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
    // randomUUID needs a secure context (https or localhost)
    return Date.now() + '-' + Math.random().toString(36).slice(2, 11);
  },

  // Identity for matching copies of the same title across lists and files
  key(t) {
    if (t.imdbID) return `imdb:${t.imdbID}`;
    if (t.youtubeID) return `yt:${t.youtubeID}`;
    return `id:${t.id}`;
  },

  thumb(t) {
    return t && (t.verdict === 'up' || t.verdict === 'down') ? t.verdict : '';
  },

  isSeen(t) {
    return Boolean(this.thumb(t));
  },

  // ---- Seasons ----------------------------------------------------------------
  // Optional, and always part of their show's one record. A season to watch
  // puts the show on the list, and a season's rating gives an unrated show the
  // same one; after that the show's own rating is yours to change.
  MAX_SEASON: 100,

  // The entries that say something, each season once, in order
  cleanSeasons(list, date) {
    const seasons = new Map();
    for (const raw of Array.isArray(list) ? list : []) {
      if (!raw || !Number.isInteger(raw.season) || raw.season < 1 || raw.season > this.MAX_SEASON) continue;
      const stars = Number.isInteger(raw.stars) && raw.stars >= 1 && raw.stars <= 5 ? raw.stars : 0;
      const verdict = this.thumb(raw) || (stars ? this.impliedThumb(stars) : '');
      const want = raw.want === true;
      if (want || verdict) seasons.set(raw.season, { season: raw.season, want, verdict, stars, date: date(raw.date) });
    }
    return [...seasons.values()].sort((a, b) => a.season - b.season);
  },

  // The numbers of the seasons still to watch
  seasonsToWatch(t) {
    return (t.bySeason || []).filter(s => s.want).map(s => s.season);
  },

  // "Season 3", "Seasons 3, 4"
  seasonsLabel(numbers) {
    return `Season${numbers.length === 1 ? '' : 's'} ${numbers.join(', ')}`;
  },

  // bySeason with changes made to one season
  withSeason(bySeason, season, changes) {
    const blank = { season, want: false, verdict: '', stars: 0, date: '' };
    const now = { ...blank, ...bySeason.find(s => s.season === season), ...changes };
    return [...bySeason.filter(s => s.season !== season), now].filter(s => s.want || s.verdict).sort((a, b) => a.season - b.season);
  },

  // The changes that rate seasons of a show: they're watched, so off the list,
  // and the show takes the rating too if it has none
  rateSeasons(t, seasons, { verdict, stars = 0 }) {
    const bySeason = seasons.reduce((list, season) => this.withSeason(list, season, { verdict, stars, want: false }), t.bySeason || []);
    return { bySeason, ...(this.isSeen(t) ? {} : { verdict, stars }) };
  },

  // The names in a director or actors field ("Joel Coen, Ethan Coen")
  names(text) {
    return String(text || '').split(',').map(name => name.trim()).filter(Boolean);
  },

  // Tags and platforms: no leading #, single spaces. Library.labelName then
  // gives each label one spelling on every save
  cleanLabel(value) {
    return String(value || '').trim().replace(/^#+/, '').replace(/\s+/g, ' ').trim();
  },

  // A title's tags from a list or comma-separated text ("art, Family"):
  // cleaned, each once whatever its capitals, so no tag ever holds a comma
  parseTags(value) {
    const seen = new Set();
    const tags = [];
    for (const item of Array.isArray(value) ? value : [value]) {
      if (typeof item !== 'string' && typeof item !== 'number') continue;
      for (const part of String(item).split(',')) {
        const tag = this.cleanLabel(part.substring(0, CONFIG.LIMITS.MAX_TAG_LENGTH));
        const key = tag.toLowerCase();
        if (!tag || seen.has(key)) continue;
        seen.add(key);
        tags.push(tag);
      }
    }
    return tags.slice(0, CONFIG.LIMITS.MAX_TAGS);
  },

  // The labels a title carries for 'tag' or 'platform'
  labelsOf(t, field) {
    if (field === 'tag') return t.tags;
    return t[field] ? [t[field]] : [];
  },

  // How each type shows: its icon in the sprite, and its name
  TYPE_ICONS: { movie: 'film', series: 'tv', youtube: 'play' },
  TYPE_NAMES: { movie: 'Film', series: 'TV', youtube: 'YouTube' },

  // Where a title stands, in the words every mode uses: Loved, Liked, Not
  // for me, Not interested, Skipped, On your list, or '' for none of those
  statusLabel(t) {
    if (this.isLoved(t)) return 'Loved';
    return { up: 'Liked', down: 'Not for me', pass: 'Not interested', skip: 'Skipped' }[t.verdict] || (t.want ? 'On your list' : '');
  },

  // Taking a rating back: stars and the rewatch flag go with the thumb, as
  // either one alone means seen (sanitize would give the thumb back)
  UNRATED: { verdict: '', stars: 0, rewatch: false },

  // ❤️ is shorthand for five stars: seen, and loved
  LOVED_STARS: 5,
  isLoved(t) {
    return Boolean(t) && t.stars === this.LOVED_STARS;
  },

  // The thumb a review implies when none was given: what the stars say
  // (4-5 up, 1-2 down), otherwise a thumbs up
  impliedThumb(stars) {
    return stars >= 1 && stars <= 2 ? 'down' : 'up';
  },

  // Unknown priorities (written by a newer version) are kept in storage but
  // behave as medium on screen
  displayPriority(t) {
    return CONFIG.PRIORITIES.includes(t.priority) ? t.priority : 'medium';
  },

  formatRating(rating) {
    return typeof rating === 'number' ? rating.toFixed(1) : '';
  },

  // How far ahead of this device's clock a date may be (another device's
  // clock, a little fast)
  CLOCK_SLACK_MS: 24 * 60 * 60 * 1000,

  sanitize(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const text = (value, max) => (typeof value === 'string' || typeof value === 'number'
      ? String(value).trim().substring(0, max) : '');
    // Dates are compared as text (merge, sorting), so every one is kept in the
    // same form, UTC as toISOString writes it, whatever form a file used. A
    // date from the future (a wrong clock, or a file made to win every merge)
    // is dropped: an undated copy never wins, it only fills blanks
    const latest = Date.now() + this.CLOCK_SLACK_MS;
    const date = value => {
      if (typeof value !== 'string' || value.length > 40) return '';
      const time = Date.parse(value);
      return isNaN(time) || time > latest ? '' : new Date(time).toISOString();
    };
    const title = text(raw.title, CONFIG.LIMITS.MAX_TITLE_LENGTH);
    if (!title) return null;

    const year = parseInt(raw.year, 10);
    const rating = Number(raw.imdbRating !== undefined ? raw.imdbRating : raw.rating);
    const genres = raw.genres !== undefined ? raw.genres : raw.genre;
    const stars = Number.isInteger(raw.stars) && raw.stars >= 0 && raw.stars <= 5 ? raw.stars : 0;
    const review = text(raw.review, CONFIG.LIMITS.MAX_REVIEW_LENGTH);
    const rewatch = Boolean(raw.rewatch);
    const imdbID = text(raw.imdbID, 20);
    let plot = text(raw.plot, 2000);
    const youtubeID = text(raw.youtubeID, 20);
    // Older versions stored the YouTube URL in plot; the video ID already covers it
    if (youtubeID && plot.includes(youtubeID) && Security.isSafeUrl(plot)) plot = '';

    // The retired watchlist page said "watched" and "thumb"; the ratings page "want" and "verdict"
    const given = raw.verdict !== undefined ? raw.verdict : raw.thumb;
    let verdict = this.VERDICTS.includes(given) ? given : '';
    const legacyWatched = typeof raw.watched === 'boolean' ? raw.watched : null;
    const want = typeof raw.want === 'boolean' ? raw.want : legacyWatched === false;
    // Stars, a rewatch flag, or having watched it mean you've seen it, so it
    // has a thumb. Notes don't: they can be about a title still to watch
    if (!this.thumb({ verdict }) && (stars || rewatch || legacyWatched)) verdict = this.impliedThumb(stars);

    // Off the list means no season is on it either
    const bySeason = raw.type === 'series'
      ? this.cleanSeasons(want ? raw.bySeason : this.offList(raw.bySeason), date) : [];

    return {
      id: text(raw.id, 60) || this.newId(),
      title,
      type: this.TYPES.includes(raw.type) ? raw.type : 'movie',
      year: Number.isInteger(year) && year > 1800 && year < 2200 ? year : null,
      imdbID: /^tt\d{7,10}$/.test(imdbID) ? imdbID : '',
      youtubeID,
      tmdbId: Number.isInteger(raw.tmdbId) && raw.tmdbId > 0 ? raw.tmdbId : null,
      genres: (Array.isArray(genres) ? genres : String(genres || '').split(','))
        .map(g => text(g, 40)).filter(Boolean).slice(0, 10),
      director: text(raw.director, 200),
      actors: text(raw.actors, 300),
      plot,
      poster: Security.isSafeUrl(raw.poster) ? raw.poster.trim() : '',
      imdbRating: rating > 0 && rating <= 10 ? Math.round(rating * 10) / 10 : null,
      rated: text(raw.rated, 20),
      rottenTomatoes: Number.isInteger(raw.rottenTomatoes) && raw.rottenTomatoes >= 0 && raw.rottenTomatoes <= 100 ? raw.rottenTomatoes : null,
      duration: text(raw.duration, 20),
      // Keep priorities this version doesn't know (written by a newer version)
      // so an out-of-date copy of the app can't silently downgrade them
      priority: typeof raw.priority === 'string' && /^[a-z-]{1,20}$/.test(raw.priority) ? raw.priority : '',
      tags: this.parseTags(raw.tags !== undefined ? raw.tags : raw.tag),
      platform: this.cleanLabel(text(raw.platform, CONFIG.LIMITS.MAX_PLATFORM_LENGTH)),
      want,
      verdict,
      stars,
      review,
      rewatch,
      bySeason,
      reviewDate: date(raw.reviewDate) || date(raw.ratedAt),
      updatedDate: date(raw.updatedDate) || date(raw.updatedAt),
      guessPct: typeof raw.guessPct === 'number' && raw.guessPct >= 0 && raw.guessPct <= 1 ? raw.guessPct : null
    };
  },

  offList(bySeason) {
    return Array.isArray(bySeason) ? bySeason.map(s => (s && s.want ? { ...s, want: false } : s)) : [];
  },

  // Whether your review (thumb, stars, notes, rewatch) differs between two
  // versions of a title. Skips and "want to watch" aren't reviews.
  reviewChanged(before, after) {
    return this.thumb(before) !== this.thumb(after) || (before.stars || 0) !== (after.stars || 0) ||
      (before.review || '') !== (after.review || '') || Boolean(before.rewatch) !== Boolean(after.rewatch);
  },

  // A changed copy of t: changes applied, sanitized, and dated. The review
  // date moves only when the review itself changed.
  changed(t, changes, now = new Date().toISOString()) {
    const next = this.sanitize({ ...t, ...changes, id: t.id });
    if (!next) return null;
    next.updatedDate = now;
    const said = s => (s ? [s.want, s.verdict, s.stars].join() : '');
    for (const entry of next.bySeason) {
      if (said(entry) !== said((t.bySeason || []).find(s => s.season === entry.season))) entry.date = now;
    }
    if (this.reviewChanged(t, next)) next.reviewDate = now;
    return next;
  },

  // Field names a raw record supplies, in today's names. Files from older
  // versions lack some fields; those are never taken from them.
  suppliedFields(raw) {
    const renamed = { thumb: 'verdict', watched: 'want', genre: 'genres', tag: 'tags', rating: 'imdbRating', ratedAt: 'reviewDate', updatedAt: 'updatedDate' };
    const fields = new Set(Object.keys(raw).map(name => renamed[name] || name));
    // Old watchlist files said "watched" without a thumb: that implies one
    if (fields.has('want') && 'watched' in raw) fields.add('verdict');
    return fields;
  },

  // Folds an imported copy (incoming, sanitized from raw) into local, the
  // copy already here. Returns the merged record, or null if nothing changed.
  //
  // - Your review (thumb, stars, notes, rewatch) comes from whichever copy was
  //   reviewed more recently; everything else from whichever changed more
  //   recently. A copy with no date (files from before dates were kept) never
  //   wins, whichever side it's on: it only fills in what the other leaves blank.
  // - A file never removes a title, and fields a file doesn't carry are kept.
  // - Merging isn't an edit: the result keeps the newer of the two dates.
  merge(local, incoming, raw) {
    const supplied = this.suppliedFields(raw);
    const result = { ...local };
    const newer = (a, b) => Boolean(a && (!b || a > b));
    const reviewWins = newer(incoming.reviewDate, local.reviewDate);
    const restWins = newer(incoming.updatedDate, local.updatedDate);

    // A skip or pass isn't a review of something seen, so it goes by when the title last changed
    const verdictIsReview = this.isSeen(local) || this.isSeen(incoming);
    for (const field of Object.keys(incoming)) {
      if (['id', 'reviewDate', 'updatedDate', 'bySeason'].includes(field) || !supplied.has(field)) continue;
      const isReview = this.REVIEW_FIELDS.includes(field) && (field !== 'verdict' || verdictIsReview);
      if (isReview ? reviewWins : restWins) {
        // An undated copy here loses, but still fills the winner's blanks
        const undated = isReview ? !local.reviewDate : !local.updatedDate;
        if (!undated || !this.leavesBlank(field, incoming)) result[field] = incoming[field];
      } else if (this.isBlank(field, local) && !this.isBlank(field, incoming)) {
        result[field] = incoming[field];
      }
    }
    // Stars and a rewatch flag kept from an undated copy went with its thumb:
    // they don't carry over to a different one
    if (reviewWins && !local.reviewDate && this.isSeen(local) && result.verdict !== local.verdict) {
      result.stars = incoming.stars;
      result.rewatch = incoming.rewatch;
    }
    // Filling in "want to watch" only applies to titles you haven't seen
    if (!restWins && !local.want && this.isSeen(local)) result.want = false;

    if (supplied.has('bySeason')) result.bySeason = this.mergeSeasons(local, incoming);
    if (!result.want) result.bySeason = this.offList(result.bySeason).filter(s => s.verdict);

    // A review date comes with the review it belongs to, or fills a blank
    if (reviewWins || (incoming.reviewDate && (!local.reviewDate || this.reviewChanged(local, result)))) {
      result.reviewDate = incoming.reviewDate || local.reviewDate;
    }
    result.updatedDate = [local.updatedDate, incoming.updatedDate].sort().pop() || '';

    return JSON.stringify(result) === JSON.stringify(local) ? null : result;
  },

  // Season by season, the one changed more recently. One that only one copy
  // has stays: a file never removes anything
  mergeSeasons(local, incoming) {
    const kept = (mine, theirs) => mine.bySeason.filter(entry => {
      const other = theirs.bySeason.find(s => s.season === entry.season);
      if (!other) return true;
      return mine === local ? entry.date >= other.date : entry.date > other.date;
    });
    return [...kept(local, incoming), ...kept(incoming, local)].sort((a, b) => a.season - b.season);
  },

  // Whether a winning copy says nothing about a field, so an undated copy's
  // value stays. Off the list is an answer, and so is a skip
  leavesBlank(field, t) {
    if (field === 'want') return false;
    if (field === 'verdict') return !t.verdict;
    return this.isBlank(field, t);
  },

  isBlank(field, t) {
    const value = t[field];
    if (field === 'verdict') return !this.isSeen(t);
    if (field === 'priority') return !value;
    if (Array.isArray(value)) return value.length === 0;
    return value === '' || value === null || value === 0 || value === false || value === undefined;
  }
};
