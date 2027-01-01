// Copyright (c) 2026 Paul Constantinides. Licensed under the MIT License; see LICENSE.
// ============================================================================
// The Data sheet: what your watchlist and your ratings are made of, by genre,
// era, awards, critics' lists, IMDb rating and people (js/app/stats.js). It
// opens on the list you were looking at. Tapping a row shows its titles, and
// tapping one of those opens its own sheet.
// The award and critics' files are fetched the first time it opens.
// ============================================================================

const DataSheet = {
  els: {},
  list: 'watchlist',
  // The row whose titles are showing: 'section:name', or ''
  opened: '',
  // The titles behind each row on the sheet, by the same key
  rowTitles: new Map(),
  // { honors, critics } once fetched; null for one that wouldn't load
  files: null,
  LISTS: {
    watchlist: { test: t => t.want, empty: 'Nothing on your watchlist yet.' },
    rated: { test: t => Title.isSeen(t), empty: 'Nothing rated yet. Rate titles with 👍, 👎 or ❤️ in Watchlist or Review.' }
  },

  init() {
    const ids = ['dataButton', 'dataSheet', 'dataTabs', 'dataBody'];
    ids.forEach(id => { this.els[id] = document.getElementById(id); });
    this.els.dataButton.addEventListener('click', () => this.open());
    this.els.dataTabs.addEventListener('click', event => {
      const tab = event.target.closest('[data-list]');
      if (tab) this.show(tab.dataset.list);
    });
    this.els.dataBody.addEventListener('click', event => {
      const title = event.target.closest('[data-title]');
      const t = title && Library.get(title.dataset.title);
      if (t) return UI.openTitle(t);
      const row = event.target.closest('[data-row]');
      if (row) this.toggle(row.dataset.row);
    });
  },

  open() {
    this.show(Main.mode === 'rated' ? 'rated' : 'watchlist');
    this.els.dataSheet.showModal();
    this.loadFiles();
  },

  // Redrawn after a change to your titles, if it's open
  refresh() {
    if (this.els.dataSheet.open) this.render();
  },

  show(list) {
    this.list = list;
    this.opened = '';
    this.els.dataTabs.querySelectorAll('[data-list]').forEach(tab => {
      tab.setAttribute('aria-selected', String(tab.dataset.list === list));
    });
    this.render();
    this.els.dataBody.scrollTop = 0;
  },

  // Opens a row's titles, or closes them, and closes any other row's. Nothing
  // else on the sheet changes, so nothing else is redrawn
  toggle(key) {
    this.opened = this.opened === key ? '' : key;
    this.els.dataBody.querySelectorAll('[data-row]').forEach(row => {
      const open = row.dataset.row === this.opened;
      if (row.getAttribute('aria-expanded') === String(open)) return;
      row.setAttribute('aria-expanded', String(open));
      if (open) row.insertAdjacentHTML('afterend', this.titlesHTML(this.rowTitles.get(key)));
      else row.nextElementSibling.remove();
    });
  },

  // A file that wouldn't load is asked for again the next time it opens
  async loadFiles() {
    if (this.files && this.files.honors && this.files.critics) return;
    const [honors, critics] = await Promise.all([REVIEW.HONORS_URL, REVIEW.CRITICS_URL]
      .map(url => Catalog.loadListFile(url).catch(() => null)));
    this.files = { honors, critics };
    this.refresh();
  },

  render() {
    const { dataBody } = this.els;
    const { test, empty } = this.LISTS[this.list];
    const titles = Library.all().filter(test);
    const scrolled = dataBody.scrollTop;
    this.rowTitles.clear();
    dataBody.innerHTML = titles.length ? this.bodyHTML(titles) : html`<p class="hint">${empty}</p>`;
    // Bar widths are set here; the page's CSP doesn't allow inline style attributes
    dataBody.querySelectorAll('[data-width]').forEach(bar => { bar.style.width = `${bar.dataset.width}%`; });
    dataBody.scrollTop = scrolled;
  },

  bodyHTML(titles) {
    const stats = Stats.compute(titles);
    const { honors, critics } = this.files || {};
    const awards = honors ? Stats.awards(titles, honors) : null;
    const rated = this.list === 'rated';
    const tiles = [
      [stats.total, stats.total === 1 ? 'title' : 'titles'],
      [stats.films, stats.films === 1 ? 'film' : 'films'],
      [stats.shows, stats.shows === 1 ? 'show' : 'shows'],
      stats.videos > 0 && [stats.videos, stats.videos === 1 ? 'video' : 'videos'],
      rated && [`${Math.round(100 * stats.liked / stats.total)}%`, 'liked'],
      awards && [awards.any, awards.any === 1 ? 'award winner' : 'award winners'],
      stats.imdbAverage && [stats.imdbAverage.toFixed(1), 'IMDb average']
    ].filter(Boolean);
    return html`
      <ul class="data-tiles">${tiles.map(([value, label]) => html`<li><strong>${value}</strong> <span>${label}</span></li>`)}</ul>
      ${rated
        ? html`<p class="hint data-key"><span class="key-item"><span class="data-swatch loved"></span>Loved</span><span class="key-item"><span class="data-swatch liked"></span>Liked</span><span class="key-item"><span class="data-swatch"></span>Not for me</span><span>Counts are liked (with loved) / rated. Tap a row for its titles.</span></p>`
        : html`<p class="hint">Tap a row for its titles.</p>`}
      ${rated && this.section('Rated by year', Stats.byYear(titles), true)}
      ${this.section('Genres', stats.genres)}
      ${this.section('Eras', stats.eras)}
      ${!this.files && html`<p class="hint">Loading awards…</p>`}
      ${this.files && !(honors && critics) && html`<p class="hint">Some award data couldn’t be loaded. Close this and open it again to retry.</p>`}
      ${awards && this.section('Award winners', awards.won)}
      ${awards && this.section('Nominated, didn’t win', awards.nominated)}
      ${critics && this.section('On critics’ lists', Stats.critics(titles, critics))}
      ${this.section('IMDb rating', stats.imdb)}
      ${this.section('Directors', stats.directors)}
      ${this.section('Actors', stats.actors)}`;
  },

  // Bars run to the longest in the section; a critics' list's, to the whole list.
  // split: with each row's loved, liked and not for me written out
  section(heading, rows, split = false) {
    if (!rows.length) return '';
    const most = Math.max(...rows.map(r => r.titles.length));
    return html`
      <section class="data-section">
        <h3>${heading}</h3>
        <ul>${rows.map(r => this.rowHTML(`${heading}:${r.name}`, r, r.of || most, split))}</ul>
      </section>`;
  },

  // In Rated a bar is loved, then liked, then not for me; in Watchlist it's one colour
  rowHTML(key, { name, titles, up, loved, of }, most, split) {
    this.rowTitles.set(key, titles);
    const count = titles.length;
    const open = this.opened === key;
    const width = n => (100 * n / most).toFixed(1);
    const rated = this.list === 'rated';
    const parts = rated ? [['loved', loved], ['liked', up - loved], ['', count - up]] : [['liked', count]];
    const said = [`${count}${of ? ` of ${of}` : ''} ${count === 1 ? 'title' : 'titles'}`, rated && `${up} liked`, rated && loved > 0 && `${loved} of them loved`, split && count > up && `${count - up} not for me`].filter(Boolean).join(', ');
    return html`
      <li>
        <button type="button" class="data-row" data-row="${key}" aria-expanded="${String(open)}" aria-label="${name}: ${said}">
          <span class="data-name">${name}</span>
          <span class="data-bar">
            ${parts.map(([kind, n]) => n > 0 && html`<span class="data-fill ${kind}" data-width="${width(n)}"></span>`)}
          </span>
          <span class="data-count">${rated ? `${up}/${count}` : count}</span>
          ${split && html`<span class="data-split">${[[loved, 'loved'], [up - loved, 'liked'], [count - up, 'not for me']].filter(([n]) => n > 0).map(([n, label]) => `${n} ${label}`).join(' · ')}</span>`}
        </button>
        ${open && this.titlesHTML(titles)}
      </li>`;
  },

  titlesHTML(titles) {
    return html`<ul class="film-list">${ItemManager.sorted(titles, 'title').map(t => this.titleHTML(t))}</ul>`;
  },

  titleHTML(t) {
    const poster = Posters.usable(t.poster);
    return html`
      <li><button type="button" class="film-row" data-title="${t.id}">
        ${poster ? html`<img src="${poster}" alt="" loading="lazy">` : html`<span class="thumb"></span>`}
        <span class="film-text">
          <span class="film-title">${t.title}${t.year && ` (${t.year})`}</span>
          <span class="list-status">${Title.statusLabel(t)}</span>
        </span>
      </button></li>`;
  }
};
