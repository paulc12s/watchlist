// Copyright (c) 2026 Paul Constantinides. Licensed under the MIT License; see LICENSE.
// ============================================================================
// Choose a list (review mode): the lists by group, with how many are left
// to rate in each, and a search to find one film or show and rate it next.
// ============================================================================

const CategorySheet = {
  els: {},

  init() {
    ['categoryButton', 'categorySheet', 'categoryList'].forEach(id => { this.els[id] = document.getElementById(id); });
    this.els.categoryButton.addEventListener('click', () => this.open());
    this.els.categoryList.addEventListener('click', event => {
      const button = event.target.closest('[data-category]');
      if (!button) return;
      this.els.categorySheet.close();
      ReviewUI.switchCategory(button.dataset.category);
    });
    this.bindTitleSearch();
  },

  open() {
    const groups = [...Catalog.groups()].map(([group, categories]) => html`
      <section class="category-group">
        <h3>${group}</h3>
        ${categories.map(category => {
          const total = category.keys.length;
          // Skipped titles count as still to rate
          const left = Catalog.remaining(category.id);
          const finished = category.loaded && total > 0 && left === 0;
          const note = category.media === 'tv' && !TMDB.hasKey() ? 'Needs a TMDB key (Settings)'
            : finished ? 'All rated' : category.note;
          return html`
            <button type="button" class="category-option ${category.id === Feed.categoryId ? 'current' : ''} ${finished ? 'finished' : ''}" data-category="${category.id}">
              <span class="option-name">${finished && icon('check', 'tiny')}${category.name}</span>
              <span class="option-progress">${category.loaded && !finished ? `${left} to rate` : ''}</span>
              ${note && html`<span class="option-note">${note}</span>`}
            </button>`;
        })}
      </section>`);
    this.els.categoryList.innerHTML = html`${groups}`;
    TitleSearch.loadLists();
    this.clearTitleSearch();
    this.els.categorySheet.showModal();
  },

  // ---- Finding one title (Choose a list → search) ---------------------------
  // Type a title (with a year, or an IMDb link) to rate one film or show
  // straight away. Suggestions (js/review/title-search.js: your titles,
  // recent and well-known ones, typos forgiven) show as you type; OMDb's
  // results follow once you pause. Enter or a tap deals the card next, and
  // the feed carries on from there.

  titleSearch: { searcher: null, rows: [] },

  bindTitleSearch() {
    const input = document.getElementById('titleSearch');
    const list = document.getElementById('titleSearchResults');
    if (!input || !list) return;
    this.titleSearch.searcher = TitleSearch.searcher(({ query, suggestions, results, state }) => {
      this.showTitleResults(query.length > 0);
      // Review rates films and shows; OMDb's other kinds stay out
      const kept = results.filter(r => r.type === 'movie' || r.type === 'series').slice(0, 12);
      if (query) this.renderTitleResults(query, suggestions, kept, state);
    });
    input.addEventListener('input', () => this.titleSearch.searcher.search(input.value));
    input.addEventListener('keydown', event => {
      if (event.key !== 'Enter') return;
      event.preventDefault();
      if (this.titleSearch.rows.length) this.pickTitle(this.titleSearch.rows[0]);
    });
    list.addEventListener('click', event => {
      const row = event.target.closest('[data-found]');
      if (row) this.pickTitle(this.titleSearch.rows[Number(row.dataset.found)]);
    });
  },

  clearTitleSearch() {
    const input = document.getElementById('titleSearch');
    if (!input) return;
    input.value = '';
    this.titleSearch.searcher.cancel();
    this.showTitleResults(false);
  },

  // While searching, the results take the lists' place
  showTitleResults(searching) {
    document.getElementById('titleSearchResults').hidden = !searching;
    this.els.categoryList.hidden = searching;
  },

  // state: 'short' (keep typing), 'searching', 'done', or an error message
  renderTitleResults(query, suggestions, results, state) {
    this.titleSearch.rows = [...suggestions, ...results];
    const status = found => {
      const entry = TitleSearch.owned(found);
      return entry ? Title.statusLabel(entry) || 'In your titles' : '';
    };
    const row = (r, i) => {
      const mark = status(r);
      return html`
        <li><button type="button" class="film-row" data-found="${i}">
          ${r.poster ? html`<img src="${r.poster}" alt="" loading="lazy">` : html`<span class="thumb"></span>`}
          <span class="film-text">
            <span class="film-title">${r.title}${r.year && ` (${r.year})`}</span>
            <span class="film-why">${Title.TYPE_NAMES[r.type] || 'Film'}${mark && ` · ${mark}`}</span>
          </span>
        </button></li>`;
    };
    // With no results from OMDb, the suggestions are the best guess at what you meant
    const didYouMean = state === 'done' && !results.length && suggestions.length;
    const label = text => html`<li class="results-label">${text}</li>`;
    const note = text => html`<li class="hint">${text}</li>`;
    document.getElementById('titleSearchResults').innerHTML = html`
      ${suggestions.length > 0 && label(didYouMean ? 'Did you mean' : 'Suggestions')}
      ${suggestions.map(row)}
      ${results.length > 0 && label('More results')}
      ${results.map((r, i) => row(r, suggestions.length + i))}
      ${state === 'short' ? note('Keep typing to search everything…')
        : state === 'searching' ? note('Searching OMDb…')
          : state === 'done' ? (!suggestions.length && !results.length ? note(`Nothing found for “${query}”. Check the spelling, add the year, or paste an IMDb link.`) : '')
            : note(state)}`;
  },

  // A title you already have opens its sheet, as from +; anything else is
  // dealt as the next card
  async pickTitle(found) {
    if (!found) return;
    const openOwned = t => {
      this.els.categorySheet.close();
      this.clearTitleSearch();
      UI.openTitle(t);
    };
    const have = TitleSearch.owned(found);
    if (have) return openOwned(have);
    let imdbID = found.imdbID;
    if (!imdbID) {
      Toast.show(`Finding ${found.title}…`);
      try {
        imdbID = await TitleSearch.resolve(found);
      } catch (error) {
        return Toast.show(error.message);
      }
      if (!imdbID) return Toast.show(`Couldn’t find ${found.title} on IMDb`);
      if (Library.byImdb(imdbID)) return openOwned(Library.byImdb(imdbID));
    }
    MovieInfo.expected.set(imdbID, found.type === 'series' ? 'series' : 'movie');
    this.els.categorySheet.close();
    this.clearTitleSearch();
    ReviewUI.jumpTo(imdbID);
  }
};
