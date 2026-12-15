// Copyright (c) 2026 Paul Constantinides. Licensed under the MIT License; see LICENSE.
// ============================================================================
// The Trailer link beside a title's summary, in the add sheet and a title's
// sheet (js/app/sheets.js). It works as soon as it's drawn, as a YouTube
// search, and becomes the trailer itself once TMDB has named one (with a key;
// two requests a title, once a visit). A plain link whose address improves,
// not a lookup on the tap: browsers block tabs opened after a wait.
// Nothing here is saved with a title or exported.
// ============================================================================

const Trailers = {
  // Lookups made this visit, by IMDb ID: promises of a video ID, or ''
  lookups: new Map(),

  // Films and shows; a YouTube video is its own link
  applies(t) {
    return Boolean(t && t.title && t.type !== 'youtube');
  },

  searchUrl(t) {
    const query = [t.title, t.year, t.type === 'series' ? 'tv series' : '', 'official trailer'].filter(Boolean).join(' ');
    return `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`;
  },

  html(t) {
    if (!this.applies(t)) return '';
    return html`<a class="pill trailer-link" href="${this.searchUrl(t)}" target="_blank" rel="noopener noreferrer"
      title="Find the trailer on YouTube" aria-label="Find the trailer for ${t.title} on YouTube">${icon('play')}Trailer</a>`;
  },

  // Points the link inside container at the trailer itself, if there is one
  attach(container, t) {
    const link = container.querySelector('.trailer-link');
    if (!link) return;
    this.lookup(t.imdbID).then(videoID => {
      if (!videoID) return;
      link.href = `https://www.youtube.com/watch?v=${videoID}`;
      link.title = 'Watch the trailer on YouTube';
      link.setAttribute('aria-label', `Watch the trailer for ${t.title} on YouTube`);
    });
  },

  // '' without a key, or when TMDB has no trailer or can't be reached
  // (asked again next time)
  lookup(imdbID) {
    if (!imdbID || !TMDB.hasKey()) return Promise.resolve('');
    if (!this.lookups.has(imdbID)) {
      this.lookups.set(imdbID, TMDB.trailer(imdbID).catch(() => {
        this.lookups.delete(imdbID);
        return '';
      }));
    }
    return this.lookups.get(imdbID);
  }
};
