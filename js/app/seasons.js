// Copyright (c) 2026 Paul Constantinides. Licensed under the MIT License; see LICENSE.
// ============================================================================
// Seasons of a show, on the two sheets, for when you want them; leave them
// alone and it's the whole show, as ever.
//   Add sheet      a row of season chips. Whichever button adds the show then
//                  means those seasons: to watch, or already seen and rated
//   Title's sheet  closed until opened: a row for each season, to put it on
//                  the list or rate it. Saved with the rest of the sheet
// Newest first, as a new season is the usual reason to look. How many there
// are comes from OMDb, which can be behind, so there's always one more to add.
// What seasons mean to a title is in js/title.js.
// ============================================================================

const Seasons = {
  // How many to offer: as many as are known of, and at least one
  count(known, bySeason = []) {
    return Math.min(Title.MAX_SEASON, Math.max(1, Number.isInteger(known) ? known : 0, ...bySeason.map(s => s.season)));
  },

  newestFirst(count) {
    return Array.from({ length: count }, (_, n) => count - n);
  },

  moreHTML(count) {
    return count < Title.MAX_SEASON && html`<button type="button" class="chip" data-more-seasons>${icon('plus', 'tiny')}Season ${count + 1}</button>`;
  },

  // ---- Add sheet: chips ----------------------------------------------------------

  chipsHTML(count, picked) {
    return html`
      <h3>Seasons <span class="optional">optional: none is the whole show</span></h3>
      <div class="chips" role="group" aria-label="Seasons">
        ${this.moreHTML(count)}
        ${this.newestFirst(count).map(n => html`<button type="button" class="chip" data-season="${n}" aria-pressed="${String(picked.has(n))}">Season ${n}</button>`)}
      </div>`;
  },

  // The fields that add the picked seasons, to watch or with a rating
  fields(picked, { verdict = '', stars = 0 } = {}) {
    return { bySeason: [...picked].map(season => ({ season, want: !verdict, verdict, stars, date: new Date().toISOString() })) };
  },

  // ---- Title's sheet: rows -------------------------------------------------------

  // What's been picked out, for the closed panel: "Season 3 to watch · 2 rated"
  summary(bySeason) {
    const waiting = bySeason.filter(s => s.want).map(s => s.season);
    const rated = bySeason.filter(s => s.verdict).length;
    return [waiting.length && `${Title.seasonsLabel(waiting)} to watch`, rated && `${rated} rated`].filter(Boolean).join(' · ');
  },

  rowsHTML(count, bySeason) {
    const button = (season, act, name, on, label) => html`
      <button type="button" class="thumb ${act}" data-season="${season}" data-act="${act}" aria-pressed="${String(on)}"
        aria-label="Season ${season}: ${label}" title="${label}">${icon(name)}</button>`;
    return html`
      ${this.moreHTML(count)}
      <ul>${this.newestFirst(count).map(n => {
        const s = bySeason.find(entry => entry.season === n) || { want: false, verdict: '', stars: 0 };
        const loved = Title.isLoved(s);
        return html`<li class="season-row">
          <span>Season ${n}</span>
          ${button(n, 'want', 'want', s.want, 'On my watchlist')}
          ${button(n, 'love', 'heart', loved, 'Loved it')}
          ${button(n, 'up', 'thumb-up', s.verdict === 'up' && !loved, 'Liked it')}
          ${button(n, 'down', 'thumb-down', s.verdict === 'down', 'Not for me')}
        </li>`;
      })}</ul>`;
  },

  // A button pressed on a season's row: changes the sheet's draft to match
  press(draft, season, act) {
    const waited = Title.seasonsToWatch(draft).length > 0;
    const now = draft.bySeason.find(s => s.season === season) || { want: false, verdict: '', stars: 0 };
    if (act === 'want') {
      draft.bySeason = Title.withSeason(draft.bySeason, season, { want: !now.want });
    } else {
      const current = Title.isLoved(now) ? 'love' : now.verdict;
      if (current === act) draft.bySeason = Title.withSeason(draft.bySeason, season, { verdict: '', stars: 0 });
      else Object.assign(draft, Title.rateSeasons(draft, [season], act === 'love' ? { verdict: 'up', stars: Title.LOVED_STARS } : { verdict: act }));
    }
    // A season to watch puts the show on the list. The last one leaving takes
    // a show you've rated off it; one there as a whole stays
    if (Title.seasonsToWatch(draft).length) draft.want = true;
    else if (waited && Title.isSeen(draft)) draft.want = false;
  }
};
