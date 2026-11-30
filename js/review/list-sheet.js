// Copyright (c) 2026 Paul Constantinides. Licensed under the MIT License; see LICENSE.
// ============================================================================
// The whole list (review mode): every title in the current list, in order,
// with how you rated it. A row opens your title's sheet, or deals a title
// you haven't got as the next card. Posters that aren't known yet are looked
// up as rows come on screen, so a long list doesn't spend OMDb's quota on
// rows nobody scrolls to.
// ============================================================================

const ListSheet = {
  els: {},
  observer: null,
  watchSeq: 0,

  init() {
    ['viewList', 'listSheet', 'listTitle', 'listSummary', 'listRows', 'listBody'].forEach(id => { this.els[id] = document.getElementById(id); });
    this.els.viewList.addEventListener('click', () => this.open());
    this.els.listRows.addEventListener('click', event => {
      const row = event.target.closest('[data-list-key]');
      if (row) this.pick(row.dataset.listKey);
    });
  },

  // Redrawn after a rating, if it's open
  refresh() {
    if (this.els.listSheet.open) this.render();
  },

  open() {
    this.els.listTitle.textContent = Catalog.get(Feed.categoryId).name;
    this.render();
    this.els.listSheet.showModal();
    this.els.listBody.scrollTop = 0;
    this.watchRows();
  },

  render() {
    const rows = Catalog.listRows(Feed.categoryId);
    const { total, rated, loved, up, down } = Catalog.listSummary(rows);
    const tally = (count, iconName, label) => count > 0 && html`<span class="list-tally" aria-label="${count} ${label}">${icon(iconName, 'tiny')}${count}</span>`;
    this.els.listSummary.innerHTML = html`<span>${rated} of ${total} rated</span>
      ${tally(loved, 'heart', 'loved')}${tally(up, 'thumb-up', 'liked')}${tally(down, 'thumb-down', 'not for me')}`;
    const scrolled = this.els.listBody.scrollTop;
    if (rows.length) updateRows(this.els.listRows, rows.map(row => ({ key: row.key, html: this.rowHTML(row) })));
    else this.els.listRows.innerHTML = html`<li class="hint">Nothing in this list yet.</li>`;
    this.els.listBody.scrollTop = scrolled;
    if (this.els.listSheet.open) this.watchRows();
  },

  // Your verdict in the words and icons every mode uses; '' for none of those
  LIST_STATUS: { Loved: ['heart', 'loved'], Liked: ['thumb-up', 'up'], 'Not for me': ['thumb-down', 'down'],
    'On your list': ['want', 'want'], 'Not interested': ['pass', 'other'], Skipped: ['skip', 'other'] },

  rowHTML({ key, rank, title, year, entry, poster }) {
    const status = entry ? Title.statusLabel(entry) : '';
    const [iconName, tone] = this.LIST_STATUS[status] || [];
    const picture = Posters.usable(poster, Posters.picture({ imdbID: MovieInfo.imdbID(key) }));
    const stars = entry && entry.stars > 0 && !Title.isLoved(entry) ? `${entry.stars}★` : '';
    return html`
      <li class="list-row-item"><button type="button" class="film-row list-row" data-list-key="${key}" aria-label="${rank}. ${title}: ${status || 'not rated'}">
        <span class="list-rank">${rank}</span>
        ${picture ? html`<img src="${picture}" alt="" loading="lazy">` : html`<span class="thumb"></span>`}
        <span class="film-text">
          <span class="film-title">${title}${year && ` (${year})`}</span>
          <span class="list-status ${tone || 'none'}">${iconName && icon(iconName, 'tiny')}${status || 'Not rated'}${stars && ` · ${stars}`}</span>
        </span>
      </button></li>`;
  },

  // Rows without a poster get theirs as they come on screen
  watchRows() {
    if (this.observer) this.observer.disconnect();
    const seq = this.watchSeq = (this.watchSeq || 0) + 1;
    const waiting = [];
    let running = 0;
    const next = () => {
      while (running < REVIEW.LIST_VIEW_LOOKUPS && waiting.length && seq === this.watchSeq && this.els.listSheet.open) {
        running++;
        this.fillRow(waiting.shift()).finally(() => {
          running--;
          next();
        });
      }
    };
    this.observer = new IntersectionObserver(entries => {
      for (const { isIntersecting, target } of entries) {
        if (!isIntersecting) continue;
        this.observer.unobserve(target);
        waiting.push(target.dataset.listKey);
      }
      next();
    }, { root: this.els.listBody, rootMargin: REVIEW.LIST_VIEW_MARGIN });
    this.els.listRows.querySelectorAll('[data-list-key] > .thumb').forEach(thumb => this.observer.observe(thumb.parentElement));
  },

  // Details for one row, from OMDb or what's kept; Wikipedia or TMDB if OMDb
  // has no poster it can show. Trouble just leaves the row as it is
  async fillRow(key) {
    try {
      const info = await MovieInfo.fetch(key);
      const imdbID = info && info.imdbID;
      if (imdbID && !Posters.usable(info.poster, Posters.picture({ imdbID }))) await Posters.lookup({ imdbID });
    } catch (error) {
      return;
    }
    this.redrawRow(key);
  },

  // A row's poster failed to load: look for another
  posterFailed(key) {
    const imdbID = MovieInfo.imdbID(key);
    if (imdbID) Posters.lookup({ imdbID }).then(url => { if (url) this.redrawRow(key); });
  },

  redrawRow(key) {
    if (!this.els.listSheet.open) return;
    const row = this.els.listRows.querySelector(`[data-list-key="${CSS.escape(key)}"]`);
    if (!row) return;
    const data = Catalog.listRow(key, Catalog.get(Feed.categoryId).keys.indexOf(key));
    // Through updateRows' cache, so the next redraw keeps this row's element
    replaceRow(this.els.listRows, key, row.closest('li'), data ? this.rowHTML(data) : null);
  },

  pick(key) {
    const imdbID = MovieInfo.imdbID(key);
    const entry = imdbID && Library.byImdb(imdbID);
    if (entry) return UI.openTitle(entry);
    this.els.listSheet.close();
    ReviewUI.jumpTo(key);
  }
};
