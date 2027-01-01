// Copyright (c) 2026 Paul Constantinides. Licensed under the MIT License; see LICENSE.
// ============================================================================
// The combined page's shared UI (app.html): the two list views (Watchlist
// and Rated, js/app/list-view.js), the add sheet and the title sheet.
// What you do here goes through ItemManager (adds, edits, thumbs, deletes,
// undo, which titles each list shows) and from there the shared Library.
// Named UI because ItemManager and UndoManager report to UI.
// Everything rendered goes through html`` so titles can't inject markup.
// ============================================================================

const UI = {
  elements: {},
  views: {},
  add: { mode: 'search', type: '', chosen: null, seasons: { count: 1, picked: new Set() }, results: [], suggestions: [], state: '', searcher: null,
    // people found with the name typed; person is the one opened: { name, works (null while they load), error }
    people: [], person: null },
  editing: null,
  // How far down the search rows go looking for pictures
  PICTURE_ROWS: 8,

  init() {
    const ids = ['addButton', 'undoBar', 'undoMessage', 'undoButton',
      'platformOptions', 'addSheet', 'addModes', 'addSearch', 'addSearchClear', 'addType', 'addResults', 'manualTitle',
      'manualType', 'manualGenre', 'youtubeUrl', 'youtubeTitle', 'addOptions', 'addChosen', 'addPriority', 'addTags',
      'addPlatform', 'addSeasons', 'addSeenLove', 'addSeenUp', 'addSeenDown', 'addToList', 'titleSheet', 'titleName', 'titleDetails', 'titleThumbs',
      'titleWant', 'titleRewatch', 'titleStars', 'titleNotes', 'titlePriority', 'titleTags', 'titlePlatform',
      'titleSeasons', 'titleSeasonsNote', 'titleSeasonRows', 'titleDelete', 'titleWeb', 'titleSave'];
    ids.forEach(id => { this.elements[id] = document.getElementById(id); });
    const els = this.elements;
    this.add.searcher = TitleSearch.searcher(found => this.showFound(found));
    this.tagFields = { add: TagInput.create(els.addTags), title: TagInput.create(els.titleTags) };

    this.views = {
      watchlist: ListView.create({
        name: 'watchlist', state, tabs: [['queue', 'To watch']], sortKey: 'list_sort',
        ids: { search: 'listSearch', clear: 'listSearchClear', tabs: 'listTabs', options: 'listOptions', chips: 'filterChips', list: 'titleList',
          toggle: 'searchToggle', field: 'listSearchField' }
      }),
      rated: ListView.create({
        name: 'rated', state: state.rated, tabs: [['rated', 'Rated']], verdicts: true, compact: true,
        sortKey: 'rated_sort',
        ids: { search: 'ratedSearch', clear: 'ratedSearchClear', tabs: 'ratedTabs', options: 'ratedOptions', chips: 'ratedChips', list: 'ratedList',
          toggle: 'searchToggle', field: 'ratedSearchField' }
      })
    };
    els.undoButton.addEventListener('click', () => UndoManager.undo());
    els.addButton.addEventListener('click', () => this.openAdd());
    this.bindAdd();
    this.bindTitleSheet();
  },

  // ---- What ItemManager and UndoManager call -----------------------------------

  // Every view, after any change; hidden ones catch up when shown
  render() {
    // Library.onChange's redraw (js/app/main.js) skips a change already shown
    this.renderedRevision = Library.revision;
    Object.values(this.views).forEach(view => view.render());
  },

  // Which list view is on screen (null: neither, e.g. review mode)
  showView(name) {
    for (const [key, view] of Object.entries(this.views)) view.show(key === name);
  },

  // What ItemManager reports, as a toast
  setStatus(text) {
    const friendly = { 'duplicate item': 'Already in your titles', 'save failed': 'Could not save. Export a backup to be safe.' };
    Toast.show(friendly[text] || text);
  },

  // A video opens on YouTube; anything else, a web search for the title
  openWeb(t) {
    window.open(this.webUrl(t), '_blank', 'noopener');
  },

  webUrl(t) {
    if (t.youtubeID) return `https://www.youtube.com/watch?v=${encodeURIComponent(t.youtubeID)}`;
    const kind = { movie: 'movie', series: 'tv show', youtube: 'youtube video' }[t.type];
    const query = [t.title, t.year, kind, t.platform && t.platform !== 'YouTube' ? t.platform : ''].filter(Boolean).join(' ');
    return `https://www.google.com/search?q=${encodeURIComponent(query)}`;
  },

  // Suggestions for the platform field, read when a sheet opens, as the tag fields' are
  renderOptions() {
    // One suggestion per label, in its usual spelling, so entries match
    const names = [...Library.labels('platform').values()].map(({ label }) => label);
    const used = new Set(names.map(p => p.toLowerCase()));
    const platforms = [...names, ...CONFIG.PLATFORMS.filter(p => !used.has(p.toLowerCase()))];
    this.elements.platformOptions.innerHTML = html`${platforms.map(p => html`<option value="${p}">`)}`;
  },

  // ---- Adding ---------------------------------------------------------------------

  bindAdd() {
    const els = this.elements;
    els.addModes.addEventListener('click', event => {
      const tab = event.target.closest('[data-add-mode]');
      if (tab) this.setAddMode(tab.dataset.addMode);
    });
    els.addSearch.addEventListener('input', () => this.searchSoon());
    // The × in the search (shown by CSS while there's text): ready to type again
    els.addSearchClear.addEventListener('click', () => {
      els.addSearch.value = '';
      this.searchSoon(0);
      els.addSearch.focus();
    });
    els.addSearch.addEventListener('keydown', event => {
      if (event.key !== 'Enter') return;
      event.preventDefault();
      if (this.add.chosen) return;
      const [first] = this.shownResults();
      if (first) this.chooseFound(first);
      else if (this.add.type === 'person' && !this.add.person && this.add.people.length) this.openPerson(this.add.people[0]);
    });
    els.addType.addEventListener('click', event => {
      const button = event.target.closest('[data-type]');
      if (!button) return;
      this.setAddType(button.dataset.type);
      this.searchSoon(0);
    });
    els.manualType.addEventListener('click', event => {
      const button = event.target.closest('[data-type]');
      if (button) setChecked(els.manualType, 'type', button.dataset.type);
    });
    els.addResults.addEventListener('click', event => {
      const result = event.target.closest('[data-result]');
      if (result) return this.chooseFound(this.shownResults()[Number(result.dataset.result)]);
      const person = event.target.closest('[data-person]');
      if (person) return this.openPerson(this.add.people[Number(person.dataset.person)]);
      if (event.target.closest('[data-people-back]')) {
        this.add.person = null;
        this.renderResults();
      }
    });
    els.addPriority.addEventListener('click', event => {
      const button = event.target.closest('[data-priority]');
      if (button) setChecked(els.addPriority, 'priority', button.dataset.priority);
    });
    els.addSeasons.addEventListener('click', event => {
      const { seasons } = this.add;
      const chip = event.target.closest('[data-season]');
      const n = chip ? Number(chip.dataset.season) : seasons.count + 1;
      if (!chip && !event.target.closest('[data-more-seasons]')) return;
      // One added by hand is one you want
      if (!chip) seasons.count = n;
      if (seasons.picked.has(n)) seasons.picked.delete(n);
      else seasons.picked.add(n);
      this.renderAddSeasons();
      els.addSeasons.querySelector(`[data-season="${n}"]`).focus({ preventScroll: true });
    });
    els.addToList.addEventListener('click', () => this.addChosen({}));
    els.addSeenLove.addEventListener('click', () => this.addChosen({ verdict: 'up', stars: Title.LOVED_STARS, want: false }));
    els.addSeenUp.addEventListener('click', () => this.addChosen({ verdict: 'up', want: false }));
    els.addSeenDown.addEventListener('click', () => this.addChosen({ verdict: 'down', want: false }));
  },

  openAdd(query = '') {
    const els = this.elements;
    this.add.chosen = null;
    this.add.suggestions = [];
    this.add.results = [];
    this.add.people = [];
    this.add.person = null;
    this.add.state = '';
    els.addSearch.value = query;
    // Films or TV stays chosen from last time; People doesn't, as + is mostly for titles
    this.setAddType(this.add.type === 'person' ? '' : this.add.type);
    [els.manualTitle, els.manualGenre, els.youtubeUrl, els.youtubeTitle, els.addPlatform].forEach(input => { input.value = ''; });
    this.tagFields.add.set([]);
    setChecked(els.addPriority, 'priority', 'medium');
    setChecked(els.manualType, 'type', 'movie');
    this.setAddMode('search');
    this.renderOptions();
    els.addSheet.showModal();
    els.addSearch.focus();
    // The bundled films load the first time they could be suggested
    const lists = TitleSearch.loadLists();
    if (query) lists.then(() => { if (els.addSheet.open) this.searchSoon(0); });
  },

  // All (''), 'movie', 'series' or 'person'
  setAddType(type) {
    const els = this.elements;
    this.add.type = type;
    setChecked(els.addType, 'type', type);
    // Finding people takes TMDB
    els.addSearch.placeholder = type === 'person' ? 'Actor or director'
      : TMDB.hasKey() ? 'Title, person, year or IMDb link' : 'Film or show, a year, or an IMDb link';
  },

  // Shows found by searching; one added by hand has them on its own sheet
  renderAddSeasons() {
    const { mode, chosen, seasons } = this.add;
    const { addSeasons } = this.elements;
    addSeasons.hidden = !(mode === 'search' && chosen && chosen.type === 'series');
    if (addSeasons.hidden) return;
    const row = addSeasons.querySelector('.chips');
    const scrolled = row ? row.scrollLeft : 0;
    addSeasons.innerHTML = Seasons.chipsHTML(seasons.count, seasons.picked);
    addSeasons.querySelector('.chips').scrollLeft = scrolled;
  },

  setAddMode(mode) {
    const els = this.elements;
    this.add.mode = mode;
    els.addModes.querySelectorAll('[data-add-mode]').forEach(tab => tab.setAttribute('aria-selected', String(tab.dataset.addMode === mode)));
    els.addSheet.querySelectorAll('.add-pane').forEach(pane => { pane.hidden = pane.dataset.pane !== mode; });
    // Search shows the options once you've picked a result; the others need them at once
    els.addOptions.hidden = mode === 'search' && !this.add.chosen;
    els.addChosen.hidden = mode !== 'search';
    this.renderAddSeasons();
    if (mode === 'search') this.renderResults();
  },

  // Search as you type (TitleSearch.searcher): suggestions at once, typos
  // forgiven, then OMDb's results when typing pauses
  searchSoon(delay = CONFIG.SEARCH.DELAY_MS) {
    this.add.chosen = null;
    this.add.person = null;
    this.elements.addOptions.hidden = true;
    this.add.searcher.search(this.elements.addSearch.value, { type: this.add.type, delay });
  },

  // What the searcher found so far
  showFound({ suggestions, results, people = [], state, tooMany }) {
    this.add.suggestions = suggestions;
    this.add.results = results;
    this.add.people = people;
    this.add.state = state;
    const message = state !== 'done' && state !== 'searching' && state !== 'short' ? state
      : this.add.type === 'person' ? 'No one found. Check the spelling.'
        : tooMany ? 'Too many matches. Keep typing, or add a year (e.g. "dune 1984").'
          : 'No matches. Check the spelling, add the year, or add it by hand.';
    this.renderResults(message);
    if (state !== 'done') return;
    // Director and cast for the top results, to tell same-named titles apart;
    // and posters for suggestions, which the bundled film lists don't have
    const current = () => this.add.results === results && !this.add.chosen;
    const unpictured = suggestions.filter(s => !s.poster).slice(0, CONFIG.SEARCH.DETAIL_PREFETCH);
    const looks = [...unpictured, ...results.slice(0, CONFIG.SEARCH.DETAIL_PREFETCH)].filter(result => result.imdbID).map(result =>
      MovieAPI.getDetails(result.imdbID).then(() => { if (current()) this.renderResults(); }).catch(() => {}));
    // Those usually bring the posters, so other sources are only asked after
    Promise.all(looks).then(() => { if (current() && this.elements.addSheet.open) this.fillPictures(); });
  },

  // Rows with no picture to show look for one, and show it when it's found
  fillPictures() {
    const { suggestions, results } = this.add;
    const rows = [...suggestions, ...results].slice(0, this.PICTURE_ROWS);
    for (const row of rows) {
      const looked = MovieAPI.detailsCache.get(row.imdbID);
      const known = looked && MovieAPI.sameTitle(looked, row) ? looked.poster : '';
      if (Posters.usable(row.poster, known, Posters.picture(row))) continue;
      Posters.lookup(row).then(url => {
        if (url && this.add.results === results && !this.add.chosen) this.renderResults();
      });
    }
  },

  // A suggestion may need its IMDb ID looked up before its details load
  async chooseFound(found) {
    if (!found) return;
    const have = TitleSearch.owned(found);
    if (have) return this.openOwned(have);
    if (found.imdbID) return this.choose(found);
    try {
      const imdbID = await TitleSearch.resolve(found);
      if (!imdbID) return Toast.show(`Couldn’t find ${found.title} on IMDb`);
      this.choose({ ...found, imdbID });
    } catch (error) {
      Toast.show(error.message);
    }
  },

  // The titles on show, in the order their rows are numbered
  shownResults() {
    const { person, suggestions, results } = this.add;
    return person ? person.works || [] : [...suggestions, ...results];
  },

  // Someone's films and shows, in the results' place
  async openPerson(found) {
    const els = this.elements;
    const person = { name: found.name, works: null, error: '' };
    this.add.person = person;
    this.renderResults();
    els.addResults.querySelector('[data-people-back]').focus({ preventScroll: true });
    els.addSheet.querySelector('.sheet-body').scrollTop = 0;
    try {
      person.works = TitleSearch.markOwned(await TMDB.worksOf(found.person));
    } catch (error) {
      person.error = error.message;
    }
    if (this.add.person === person && !this.add.chosen) this.renderResults();
  },

  renderResults(emptyMessage = '') {
    const { results, suggestions, people, person, chosen, state, type } = this.add;
    const els = this.elements;
    if (chosen) {
      els.addResults.innerHTML = '';
      return;
    }
    const any = suggestions.length + results.length + people.length > 0;
    const label = text => ({ key: `label:${text}`, html: html`<p class="results-label">${text}</p>` });
    const hint = text => ({ key: `hint:${text}`, html: html`<p class="hint">${text}</p>` });
    const row = (result, at) => ({ key: result.imdbID || result.tmdb || result.listKey || result.id, html: this.resultHTML(result, at) });
    if (person) {
      const { name, works, error } = person;
      updateRows(els.addResults, [
        { key: 'back', html: html`<button type="button" class="link-button" data-people-back>${icon('back', 'tiny')}Search results</button>` },
        label(`With or by ${name}`),
        ...(works || []).map(row),
        error ? hint(error) : !works ? hint('Loading…') : !works.length && hint('TMDB lists no films or shows for them.')
      ].filter(Boolean));
      return;
    }
    // With nothing from OMDb, the suggestions are the best guess at what you meant
    const didYouMean = state === 'done' && !results.length && suggestions.length;
    const footer = state === 'short' ? (type === 'person' ? 'Keep typing…' : 'Keep typing to search everything…')
      : state === 'searching' ? 'Searching…'
        : (state === 'done' ? !any : state) && emptyMessage;
    const missing = state === 'done' && !any && !TMDB.hasKey() && 'Still not here? A free TMDB key in Settings searches more titles, or add it by hand.';
    // Drawn several times a search, as details and pictures arrive: only the
    // rows they change are replaced
    updateRows(els.addResults, [
      suggestions.length > 0 && label(didYouMean ? 'Did you mean' : 'Suggestions'),
      ...suggestions.map(row),
      results.length > 0 && suggestions.length > 0 && label('More results'),
      ...results.map((result, at) => row(result, suggestions.length + at)),
      people.length > 0 && type !== 'person' && label('People'),
      ...people.map((found, at) => ({ key: `person:${found.person}`, html: this.personHTML(found, at) })),
      footer && hint(footer),
      missing && hint(missing)
    ].filter(Boolean));
  },

  personHTML({ name, job, known, photo }, index) {
    return html`<button type="button" class="result result-person" data-person="${index}" aria-label="${name}: see their films and shows">
      ${posterHTML({ title: name, poster: photo })}
      <span class="result-text">
        <span class="row-title">${name}</span>
        <span class="row-meta">${[job, known.join(', ')].filter(Boolean).join(' · ')}</span>
      </span>
    </button>`;
  },

  resultHTML(result, index) {
    // OMDb's details only if they're this film: its record for an ID can be another's
    const looked = MovieAPI.detailsCache.get(result.imdbID);
    const details = looked && MovieAPI.sameTitle(looked, result) ? looked : result;
    const have = TitleSearch.owned(result);
    return html`<button type="button" class="result" data-result="${index}">
      ${posterHTML({ ...result, poster: Posters.usable(result.poster, details.poster, Posters.picture(result)) })}
      <span class="result-text">
        <span class="row-title">${result.title}</span>
        <span class="row-meta">${[result.year, Title.TYPE_NAMES[result.type] || 'Film', details.imdbRating && `★ ${Title.formatRating(details.imdbRating)}`].filter(Boolean).join(' · ')}</span>
        ${this.credits(details) && html`<span class="row-meta">${this.credits(details)}</span>`}
        ${result.role && html`<span class="row-meta">${result.role}</span>`}
        ${have && html`<span class="tag">${Title.statusLabel(have) || 'In your titles'}</span>`}
      </span>
    </button>`;
  },

  // "Dir. Denis Villeneuve · Ryan Gosling, Harrison Ford"
  credits(details) {
    const names = (list, count) => String(list || '').split(',').map(n => n.replace(/\(.*?\)/g, '').trim()).filter(Boolean).slice(0, count).join(', ');
    const lead = details.type === 'series' ? names(details.writer, 1) : names(details.director, 1);
    return [lead && `${details.type === 'series' ? 'By' : 'Dir.'} ${lead}`, names(details.actors, 2)].filter(Boolean).join(' · ');
  },

  // A title you already have opens its own sheet, with your rating and
  // everything you can do with it, rather than offering to add it again
  async choose(result) {
    const els = this.elements;
    const have = Library.byImdb(result.imdbID);
    if (have) return this.openOwned(have);
    try {
      const found = (await TitleSearch.details(result)) || result;
      const details = { ...found, poster: Posters.usable(found.poster, result.poster, Posters.picture(result)) };
      this.add.chosen = details;
      this.add.seasons = { count: Seasons.count(details.seasons), picked: new Set() };
      this.renderAddSeasons();
      // Each choice starts with its extra details closed
      els.addChosen.dataset.shown = '';
      this.showChosen(els.addChosen, details);
      els.addResults.innerHTML = html`<button type="button" class="link-button" data-back>${icon('back', 'tiny')}Other results</button>`;
      els.addResults.querySelector('[data-back]').addEventListener('click', () => {
        this.add.chosen = null;
        els.addOptions.hidden = true;
        this.renderResults();
      });
      els.addOptions.hidden = false;
      // The keyboard goes, and the details and options show from the top
      if (document.activeElement === els.addSearch) els.addSearch.blur();
      els.addSheet.querySelector('.sheet-body').scrollTop = 0;
    } catch (error) {
      Toast.show(error.message);
    }
  },

  openOwned(t) {
    this.elements.addSheet.close();
    this.openTitle(t);
    // Looking up a show you've rated is most likely about a new season
    if (t.type === 'series' && Title.isSeen(t)) this.elements.titleSeasons.open = true;
  },

  nameAndYear(t) {
    return `${t.title}${t.year ? ` (${t.year})` : ''}`;
  },

  // named: with the title, for a sheet whose heading isn't it
  chosenHTML(t, named) {
    const genres = Array.isArray(t.genres) ? t.genres.join(', ') : '';
    return html`
      <a class="chosen-poster" href="${this.webUrl(t)}" target="_blank" rel="noopener noreferrer"
        aria-label="${t.type === 'youtube' ? 'Watch' : 'Search the web for'} ${t.title}">${posterHTML(t)}</a>
      <div>
        ${named && html`<p class="row-title">${this.nameAndYear(t)}</p>`}
        <p class="row-meta">
          ${t.rated && html`<span class="certificate" title="${t.type === 'series' ? 'TV rating' : 'Rated'}">${t.rated}</span>`}
          ${[Title.TYPE_NAMES[t.type], genres, t.imdbRating && `★ ${Title.formatRating(t.imdbRating)}`,
            Number.isInteger(t.rottenTomatoes) && `🍅\u00a0${t.rottenTomatoes}%`].filter(Boolean).join(' · ')}
        </p>
        ${this.credits(t) && html`<p class="row-meta">${this.credits(t)}</p>`}
        <div class="chosen-links">${Trailers.html(t)}<div class="honors"></div></div>
      </div>
      ${WhereToWatch.html(t)}
      ${t.plot && html`<p class="plot">${t.plot}</p>`}
      ${MoreDetails.html(t)}`;
  },

  // The details, then an icon for each kind of recognition once its files are
  // here (they're fetched once). A sheet redrawn by then keeps its own icons
  showChosen(container, t) {
    // Redrawn with more of the same title's details open, they stay open
    const panel = container.querySelector('.more-details');
    const keepOpen = Boolean(panel && panel.open && container.dataset.shown === t.imdbID);
    container.classList.remove('more-open');
    container.dataset.shown = t.imdbID || '';
    // A title's own sheet has its name as the heading
    const own = container === this.elements.titleDetails;
    if (own) this.elements.titleName.textContent = this.nameAndYear(t);
    container.innerHTML = this.chosenHTML(t, !own);
    MoreDetails.attach(container, t);
    Trailers.attach(container, t);
    WhereToWatch.attach(container, t);
    if (keepOpen) container.querySelector('.more-details').open = true;
    const slot = container.querySelector('.honors');
    Catalog.recognition(t.imdbID).then(groups => this.showHonors(slot, groups));
  },

  // An icon says it was recognised; what for shows on a tap, or while a mouse
  // is over it. Gold means it won
  showHonors(slot, groups) {
    // A sheet redrawn while the files loaded has its own slot by now
    if (!groups.length || !slot.isConnected) return;
    slot.innerHTML = html`
      ${groups.map((group, index) => html`
        <button type="button" class="honor${group.won ? ' won' : ''}" data-honor="${index}" aria-expanded="false" aria-label="${group.name}: ${group.lines.join('. ')}">${icon(group.id)}</button>`)}
      <div class="honor-note" hidden></div>`;
    const note = slot.querySelector('.honor-note');
    let pinned = null;
    const show = button => {
      const group = button && groups[Number(button.dataset.honor)];
      note.hidden = !group;
      note.innerHTML = group ? html`<strong>${group.name}</strong>${group.lines.map(line => html`<p>${line}</p>`)}` : '';
      slot.querySelectorAll('.honor').forEach(other => other.setAttribute('aria-expanded', String(other === button)));
    };
    slot.addEventListener('click', event => {
      const button = event.target.closest('.honor');
      if (!button) return;
      pinned = pinned === button ? null : button;
      show(pinned);
    });
    slot.addEventListener('pointerover', event => {
      const button = event.target.closest('.honor');
      if (button && event.pointerType === 'mouse') show(button);
    });
    slot.addEventListener('pointerleave', event => {
      if (event.pointerType === 'mouse') show(pinned);
    });
    // A tap anywhere else closes it. A property, not a listener: the sheet
    // outlives this slot, so each title's handler replaces the one before
    slot.closest('dialog').onclick = event => {
      if (slot.contains(event.target) || !pinned) return;
      pinned = null;
      show(null);
    };
  },

  // The fields to add from whichever pane is open, or null if something's missing
  addFields() {
    const els = this.elements;
    if (this.add.mode === 'search') {
      const d = this.add.chosen;
      if (!d) return null;
      return { title: d.title, year: d.year, type: d.type, genres: d.genres, director: d.director, actors: d.actors,
        imdbRating: d.imdbRating, rated: d.rated, rottenTomatoes: d.rottenTomatoes, plot: d.plot, poster: d.poster, imdbID: d.imdbID };
    }
    if (this.add.mode === 'manual') {
      const title = els.manualTitle.value.trim();
      if (!title) return els.manualTitle.focus(), null;
      return { title, type: checked(els.manualType, 'type'), genres: els.manualGenre.value.trim() };
    }
    const url = els.youtubeUrl.value.trim();
    const videoID = YouTubeAPI.extractVideoID(url);
    const title = els.youtubeTitle.value.trim() || (videoID ? `YouTube video (${videoID})` : '');
    if (!url || !title) return els.youtubeUrl.focus(), null;
    return {
      title, type: 'youtube', platform: 'YouTube', youtubeID: videoID || '',
      poster: videoID ? `https://i.ytimg.com/vi/${videoID}/hqdefault.jpg` : '',
      // Without an ID the link is the only way back to the video, so keep it visible
      plot: videoID ? '' : url
    };
  },

  addChosen(verdict) {
    const els = this.elements;
    const fields = this.addFields();
    if (!fields) return;
    const picked = !els.addSeasons.hidden && this.add.seasons.picked.size > 0;
    const added = ItemManager.add({
      ...fields,
      ...(picked ? Seasons.fields(this.add.seasons.picked, verdict) : {}),
      priority: checked(els.addPriority, 'priority'),
      tags: this.tagFields.add.values(),
      platform: els.addPlatform.value.trim() || fields.platform || '',
      ...verdict
    });
    if (!added) return;
    if (!fields.poster) Posters.repair(Library.byImdb(fields.imdbID));
    els.addSheet.close();
    // A title to watch shows in Watchlist whatever chip was on; seen ones go
    // to Rated. + works from every mode, so the toast says where it went
    if (!verdict.verdict) state.filter = 'all';
    this.render();
    const iconName = !verdict.verdict ? 'want' : verdict.stars === Title.LOVED_STARS ? 'heart' : `thumb-${verdict.verdict}`;
    Toast.show(verdict.verdict ? `Added ${fields.title} to Rated` : `Added ${fields.title} to your watchlist`, iconName);
  },

  // ---- A title's sheet: review and edit in one place -------------------------------

  bindTitleSheet() {
    const els = this.elements;
    Dialogs.guard(els.titleSheet, () => this.editing.opened !== this.sheetState());
    els.titleThumbs.addEventListener('click', event => {
      const button = event.target.closest('[data-thumb]');
      if (!button) return;
      const draft = this.editing.draft;
      const choice = button.dataset.thumb;
      const loved = draft.verdict === 'up' && draft.stars === Title.LOVED_STARS;
      const current = loved ? 'love' : draft.verdict;
      // Loved is 👍 with five stars; leaving it drops the five stars
      if (loved && choice !== 'love') draft.stars = 0;
      if (choice === current) {
        Object.assign(draft, Title.UNRATED);
      } else {
        draft.verdict = choice === 'love' ? 'up' : choice;
        if (choice === 'love') draft.stars = Title.LOVED_STARS;
      }
      // A thumb means you've seen it; clearing it puts it back on the list
      // (seasons still to watch keep it there)
      draft.want = !draft.verdict || Title.seasonsToWatch(draft).length > 0;
      this.renderDraft();
    });
    els.titleWant.addEventListener('click', () => {
      const { draft } = this.editing;
      draft.want = !draft.want;
      // Off the list, none of its seasons is on it either
      if (!draft.want) draft.bySeason = Title.offList(draft.bySeason).filter(s => s.verdict);
      this.renderDraft();
    });
    els.titleRewatch.addEventListener('click', () => {
      this.editing.draft.rewatch = !this.editing.draft.rewatch;
      this.renderDraft();
    });
    els.titleStars.addEventListener('click', event => {
      const button = event.target.closest('[data-stars]');
      if (!button) return;
      const stars = Number(button.dataset.stars);
      this.editing.draft.stars = this.editing.draft.stars === stars ? 0 : stars;
      this.renderDraft();
    });
    els.titlePriority.addEventListener('click', event => {
      const button = event.target.closest('[data-priority]');
      if (!button) return;
      this.editing.draft.priority = button.dataset.priority;
      this.renderDraft();
    });
    // How many seasons there are is only looked up once they're opened
    els.titleSeasons.addEventListener('toggle', () => { if (els.titleSeasons.open) this.countSeasons(); });
    els.titleSeasonRows.addEventListener('click', event => {
      const { editing } = this;
      const button = event.target.closest('[data-act]');
      if (button) {
        const { season, act } = button.dataset;
        Seasons.press(editing.draft, Number(season), act);
        this.renderDraft();
        els.titleSeasonRows.querySelector(`[data-season="${season}"][data-act="${act}"]`).focus({ preventScroll: true });
      } else if (event.target.closest('[data-more-seasons]')) {
        editing.seasons++;
        this.renderSeasons();
      }
    });
    els.titleSave.addEventListener('click', () => this.saveTitle());
    els.titleDelete.addEventListener('click', () => {
      const { id } = this.editing;
      els.titleSheet.close();
      ItemManager.delete(id);
    });
    els.titleWeb.addEventListener('click', () => this.openWeb(Library.get(this.editing.id)));
  },

  openTitle(t) {
    const els = this.elements;
    this.editing = {
      id: t.id,
      draft: { verdict: Title.thumb(t), want: t.want, rewatch: t.rewatch, stars: t.stars, priority: Title.displayPriority(t), bySeason: t.bySeason },
      seasons: Seasons.count(null, t.bySeason)
    };
    els.titleSeasons.hidden = t.type !== 'series';
    els.titleSeasons.open = false;
    els.titleDetails.dataset.id = t.id;
    els.titleDetails.dataset.shown = '';
    this.showChosen(els.titleDetails, t);
    this.fillDetails(t);
    els.titleNotes.value = t.review;
    // In their usual spelling, so saving tidies an odd one
    this.tagFields.title.set(t.tags);
    els.titlePlatform.value = Library.labelName('platform', t.platform);
    this.renderOptions();
    this.renderDraft();
    this.editing.opened = this.sheetState();
    els.titleSheet.showModal();
  },

  // Everything Save would keep, as text, to tell whether any of it has changed
  sheetState() {
    const els = this.elements;
    return JSON.stringify([this.editing.draft, els.titleNotes.value.trim(), this.tagFields.title.pending(), els.titlePlatform.value.trim()]);
  },

  // A title saved before certificates and Rotten Tomatoes scores were kept
  // gets them from OMDb (once a visit) and shows them if its sheet is still open.
  // OMDb's record for an ID can describe another film, so the title must agree
  fillDetails(t) {
    if (!t.imdbID || t.type === 'youtube' || (t.rated && (t.rottenTomatoes !== null || t.type === 'series'))) return;
    MovieAPI.getDetails(t.imdbID).then(details => {
      if (!details || !MovieAPI.sameTitle(details, t) || !Library.fillDetails(t, details)) return;
      const els = this.elements;
      if (els.titleSheet.open && els.titleDetails.dataset.id === t.id) this.showChosen(els.titleDetails, t);
    }).catch(() => {
      // Offline or out of quota: tried again next visit
    });
  },

  renderDraft() {
    const els = this.elements;
    const draft = this.editing.draft;
    setChecked(els.titleThumbs, 'thumb',
      draft.verdict === 'up' && draft.stars === Title.LOVED_STARS ? 'love' : draft.verdict);
    els.titleWant.setAttribute('aria-pressed', String(draft.want));
    els.titleWant.dataset.on = String(draft.want);
    els.titleRewatch.setAttribute('aria-pressed', String(draft.rewatch));
    els.titleStars.querySelectorAll('[data-stars]').forEach(button => {
      const value = Number(button.dataset.stars);
      button.classList.toggle('filled', value <= draft.stars);
      button.setAttribute('aria-checked', String(value === draft.stars));
    });
    setChecked(els.titlePriority, 'priority', draft.priority);
    this.renderSeasons();
  },

  renderSeasons() {
    const els = this.elements;
    const { draft, seasons } = this.editing;
    els.titleSeasonsNote.textContent = Seasons.summary(draft.bySeason);
    els.titleSeasonRows.innerHTML = Seasons.rowsHTML(seasons, draft.bySeason);
  },

  countSeasons() {
    const { editing } = this;
    const t = Library.get(editing.id);
    if (!t || !t.imdbID) return;
    MovieAPI.getDetails(t.imdbID).then(details => {
      if (this.editing !== editing || !details || !MovieAPI.sameTitle(details, t)) return;
      editing.seasons = Math.max(editing.seasons, Seasons.count(details.seasons));
      this.renderSeasons();
    }).catch(() => {
      // Offline or out of quota: seasons can still be added one at a time
    });
  },

  saveTitle() {
    const els = this.elements;
    const { id, draft } = this.editing;
    // The bookmark as shown: off takes a title off the watchlist, keeping
    // everything else about it. One that's neither on the list nor rated
    // stays in your titles (search finds it) and review can deal it again
    const want = draft.want;
    const current = Library.get(id);
    const message = current && current.want && !want ? 'Removed from your watchlist'
      : current && !current.want && want ? 'Added to your watchlist' : 'Item updated';
    ItemManager.update(id, {
      // Keep a skip or not-interested from review mode unless a thumb replaces it
      verdict: draft.verdict || (current && !Title.isSeen(current) ? current.verdict : ''),
      want,
      rewatch: draft.rewatch,
      stars: draft.stars,
      bySeason: draft.bySeason,
      review: els.titleNotes.value.trim(),
      priority: draft.priority,
      tags: this.tagFields.title.values(),
      platform: els.titlePlatform.value
    }, message);
    els.titleSheet.close();
    this.render();
  }
};
