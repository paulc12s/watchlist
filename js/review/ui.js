// Copyright (c) 2026 Paul Constantinides. Licensed under the MIT License; see LICENSE.
// ============================================================================
// Ratings UI
// The card, its gestures and buttons, the header and switching lists. Review's
// sheets are their own modules: the whole list (list-sheet.js), choosing a
// list (category-sheet.js), notes (note-sheet.js) and My taste
// (taste-sheet.js). Settings is js/app/settings-ui.js; the toast js/ui/toast.js. Everything rendered goes through html`` so film data from OMDb or
// an imported file can't inject markup.
// ============================================================================

// The icon beside each verdict on the card (the words are Title.statusLabel's)
const VERDICT_ICONS = { up: 'thumb-up', down: 'thumb-down', skip: 'skip', pass: 'pass' };


const ReviewUI = {
  els: {},
  // The combined page pauses the feed's keyboard shortcuts outside review mode
  paused: false,
  renderSeq: 0,
  busy: false,

  init() {
    const ids = ['card', 'stage', 'categoryName', 'categoryProgress', 'forYouButton', 'forYouSheet', 'forYouBody'];
    ids.forEach(id => { this.els[id] = document.getElementById(id); });

    document.querySelectorAll('.actions [data-action]').forEach(button => {
      button.addEventListener('click', () => this.act(button.dataset.action));
    });
    this.els.card.addEventListener('click', event => {
      const target = event.target.closest('[data-action]');
      if (target) this.act(target.dataset.action, Number(target.dataset.value) || 0);
    });

    this.els.forYouButton.addEventListener('click', () => ForYou.open());
    ForYou.bind();
    // Review's sheets
    ListSheet.init();
    CategorySheet.init();
    NoteSheet.init();
    TasteSheet.init();
    this.bindGestures();
    this.bindKeys();
  },

  // ---- Lists ----------------------------------------------------------------

  async switchCategory(id, { announce = true } = {}) {
    if (!id) {
      Toast.show('Every list is rated');
      return;
    }
    const category = Catalog.get(id);
    if (category.media === 'tv') {
      if (!TMDB.hasKey()) {
        Feed.start(id);
        ReviewApp.savePrefs();
        return this.renderMessage('Add a TMDB key to rate TV',
          'TV lists come from TMDB, which needs a free key. Get one at themoviedb.org, then add it in Settings.', true);
      }
      const seq = ++this.renderSeq;
      this.renderMessage(category.name, 'Loading shows…');
      try {
        await Catalog.prepare(id);
      } catch (error) {
        Feed.start(id);
        return this.renderMessage('Couldn’t load this list', error.message, /key/i.test(error.message));
      }
      if (seq !== this.renderSeq) return; // Another list was chosen meanwhile
    } else if (category.listFile && !category.loaded) {
      const seq = ++this.renderSeq;
      this.renderMessage(category.name, 'Loading the list…');
      try {
        await Catalog.prepare(id);
      } catch (error) {
        return this.renderMessage('Couldn’t load this list', error.message);
      }
      if (seq !== this.renderSeq) return;
    }
    Feed.start(id);
    ReviewApp.savePrefs();
    // A list you pick yourself and have rated all of says so, rather than
    // quietly moving on to another list
    if (announce && Catalog.remaining(id) === 0) return this.renderFinished(category);
    if (announce) Toast.show(category.name);
    this.advance();
  },

  renderFinished(category) {
    const nextId = Catalog.nextId(category.id);
    this.updateHeader();
    this.els.card.className = 'card empty';
    this.els.card.innerHTML = html`
      <div class="info">
        <h1 class="title">You’ve finished “${category.name}”</h1>
        <p class="meta">Every title in it is rated, passed on or on your list to watch.</p>
        <button type="button" class="button" data-action="view-list">See how you rated them</button>
        ${nextId && html`<button type="button" class="button primary" data-action="next-list">Next list: ${Catalog.get(nextId).name}</button>`}
      </div>`;
  },

  // This pass is through, but titles you skipped are still to rate
  renderSkippedLeft(category, count) {
    const nextId = Catalog.nextId(category.id);
    this.updateHeader();
    this.els.card.className = 'card empty';
    this.els.card.innerHTML = html`
      <div class="info">
        <h1 class="title">Only skipped titles left</h1>
        <p class="meta">${count} title${count === 1 ? '' : 's'} in “${category.name}” ${count === 1 ? 'is' : 'are'} still to rate: ones you skipped.</p>
        <button type="button" class="button" data-action="go-again">Go through ${count === 1 ? 'it' : 'them'} again</button>
        ${nextId && nextId !== category.id && html`<button type="button" class="button primary" data-action="next-list">Next list: ${Catalog.get(nextId).name}</button>`}
      </div>`;
  },

  // On the combined page the feed starts the first time you open review mode
  feedStarted() {
    return Boolean(Feed.categoryId && Catalog.get(Feed.categoryId));
  },

  updateHeader() {
    if (!this.feedStarted()) return;
    const category = Catalog.get(Feed.categoryId);
    const total = category.keys.length;
    this.els.categoryName.textContent = category.name;
    const left = Catalog.remaining(category.id);
    this.els.categoryProgress.textContent = left ? `${left} of ${total} to rate` : `All ${total} rated`;
    ListSheet.refresh();
  },



  // ---- Cards ----------------------------------------------------------------

  // Deal the next film, moving to the next list when this one runs out
  advance() {
    const key = Feed.next();
    if (!key) {
      // Through this pass, with skipped titles still to rate: offer them again
      const left = Catalog.remaining(Feed.categoryId);
      if (left > 0) return this.renderSkippedLeft(Catalog.get(Feed.categoryId), left);
      const finished = Catalog.get(Feed.categoryId).name;
      const nextId = Catalog.nextId(Feed.categoryId);
      if (!nextId) {
        this.renderEmpty();
        return;
      }
      Toast.show(`Finished “${finished}”. Now: ${Catalog.get(nextId).name}`);
      return this.switchCategory(nextId, { announce: false });
    }
    this.show(key);
  },

  async show(key) {
    const seq = ++this.renderSeq;
    this.updateHeader();
    if (!key) {
      this.renderEmpty();
      return;
    }

    const cached = MovieInfo.get(key);
    this.renderCard(key, MovieInfo.isUsable(cached, key) ? cached : null);
    this.prefetch();
    if (cached) {
      if (!MovieInfo.isUsable(cached, key)) this.passOver(key);
      return;
    }

    try {
      const info = await MovieInfo.fetch(key);
      if (seq !== this.renderSeq) return;
      if (!MovieInfo.isUsable(info, key)) {
        this.passOver(key);
        return;
      }
      this.renderCard(key, info);
    } catch (error) {
      if (seq !== this.renderSeq) return;
      this.renderError(key, error.message);
    }
  },

  // Series and films OMDb doesn't know quietly drop out
  passOver(key) {
    Feed.drop(key);
    this.advance();
  },

  prefetch() {
    for (const key of Feed.upcoming(REVIEW.PREFETCH)) {
      MovieInfo.fetch(key)
        .then(info => { if (info.poster) new Image().src = info.poster; })
        .catch(() => {});
    }
  },

  // info is null while OMDb details are loading
  renderCard(key, info) {
    const basics = Catalog.basics(key);
    const film = info || basics;
    const entry = info ? Ratings.get(info.imdbID) : null;
    const stars = entry ? entry.stars : 0;
    // Yours first: it may have replaced one that's gone (js/posters.js)
    const poster = info ? Posters.usable(entry && entry.poster, info.poster) : '';
    const meta = [film.year, info && info.runtime, film.genres.slice(0, 3).join(', ')].filter(Boolean).join(' · ');
    const credit = info && info.type === 'series' ? 'Created by' : 'Dir.';
    const people = info ? [info.director && `${credit} ${info.director}`, info.actors].filter(Boolean).join(' · ') : '';
    const judged = entry && (entry.verdict === 'up' || entry.verdict === 'down');
    // The crowd's view stays hidden until you've given yours
    const crowd = !judged ? ''
      : basics.likeRate !== null ? `${Math.round(basics.likeRate * 100)}% of viewers liked it`
        : info && info.tmdbRating ? `TMDB ${info.tmdbRating}/10` : '';
    const statusText = entry ? Title.statusLabel(entry) : '';
    const statusIcon = entry && (Title.isLoved(entry) ? 'heart' : VERDICT_ICONS[entry.verdict] || 'want');

    this.els.card.className = `card${info ? '' : ' loading'}`;
    this.els.card.innerHTML = html`
      ${poster
        ? html`<img class="poster" src="${poster}" alt="" draggable="false" data-card="${film.title}">`
        : html`<div class="poster placeholder"><span>${film.title}</span></div>`}
      <div class="stamp stamp-up">${icon('thumb-up')}<span>Like</span></div>
      <div class="stamp stamp-down">${icon('thumb-down')}<span>Nope</span></div>
      <div class="stamp stamp-skip">${icon('skip')}<span>Skip</span></div>
      ${info && html`
        <div class="rail">
          <button type="button" class="rail-button ${entry && entry.want ? 'on' : ''}" data-action="want" aria-pressed="${Boolean(entry && entry.want)}" title="Want to watch (W)">
            ${icon('want')}<span class="rail-label">Want</span>
          </button>
          <button type="button" class="rail-button ${entry && entry.verdict === 'pass' ? 'on' : ''}" data-action="pass" aria-pressed="${Boolean(entry && entry.verdict === 'pass')}" title="Not interested (X)">
            ${icon('pass')}<span class="rail-label">Pass</span>
          </button>
          <button type="button" class="rail-button ${entry && entry.rewatch ? 'on' : ''}" data-action="rewatch" aria-pressed="${Boolean(entry && entry.rewatch)}" title="Would rewatch (R)">
            ${icon('rewatch')}<span class="rail-label">Rewatch</span>
          </button>
          <button type="button" class="rail-button ${entry && entry.review ? 'on' : ''}" data-action="note" title="Notes (N)">
            ${icon('note')}<span class="rail-label">Notes</span>
          </button>
        </div>`}
      <div class="info">
        ${statusText && html`
          <p class="status status-${entry.verdict || 'want'}">
            ${icon(statusIcon)}<span>${statusText}</span>${crowd && html`<span class="status-crowd">${crowd}</span>`}
          </p>`}
        <h1 class="title">${film.title}</h1>
        ${meta && html`<p class="meta">${meta}</p>`}
        ${basics.tags.length > 0 && html`<ul class="tags">${basics.tags.slice(0, 4).map(tag => html`<li>${tag}</li>`)}</ul>`}
        ${people && html`<p class="people">${people}</p>`}
        ${info && info.plot && html`<p class="plot">${info.plot}</p>`}
        ${entry && entry.review && html`<p class="review">“${entry.review}”</p>`}
        ${info && html`
          <div class="stars" role="group" aria-label="Stars">
            ${[1, 2, 3, 4, 5].map(n => html`
              <button type="button" class="star ${n <= stars ? 'on' : ''}" data-action="stars" data-value="${n}" aria-label="${n} star${n > 1 ? 's' : ''}">${icon('star')}</button>`)}
          </div>`}
      </div>`;
    this.els.card.style.transform = '';
  },

  renderError(key, message) {
    const { title } = Catalog.basics(key);
    this.els.card.className = 'card error';
    this.els.card.innerHTML = html`
      <div class="poster placeholder"><span>${title}</span></div>
      <div class="info">
        <h1 class="title">${title}</h1>
        <p class="meta">${message}</p>
        <button type="button" class="button primary" data-action="retry">Try again</button>
      </div>`;
  },

  // A card with a message instead of a film; optionally a button to Settings
  renderMessage(title, text, withSettings = false) {
    this.updateHeader();
    this.els.card.className = 'card empty';
    this.els.card.innerHTML = html`
      <div class="info">
        <h1 class="title">${title}</h1>
        <p class="meta">${text}</p>
        ${withSettings && html`<button type="button" class="button primary" data-action="settings">Open settings</button>`}
      </div>`;
  },

  renderEmpty() {
    this.updateHeader();
    this.els.card.className = 'card empty';
    this.els.card.innerHTML = html`
      <div class="info">
        <h1 class="title">That’s everything</h1>
        <p class="meta">Every title in every list is rated, passed on or on your list to watch.</p>
      </div>`;
  },

  // A title opened from the taste sheet, For you or the search goes next in the trail
  // You picked it, often after seeing it was a pick, so its guess isn't kept
  // (only titles the lists deal score the recommender honestly)
  chosen: new Set(),

  jumpTo(imdbID) {
    this.chosen.add(imdbID);
    Feed.trail.splice(Feed.index + 1, 0, imdbID);
    Feed.index++;
    this.show(imdbID);
  },

  // ---- Actions --------------------------------------------------------------

  currentInfo() {
    const key = Feed.current();
    const info = key && MovieInfo.get(key);
    return MovieInfo.isUsable(info, key) ? info : null;
  },

  async act(action, value) {
    if (this.busy) return;
    const key = Feed.current();
    if (action === 'settings') return SettingsUI.open();
    if (action === 'retry') return this.show(key);
    if (action === 'next-list') return this.switchCategory(Catalog.nextId(Feed.categoryId));
    if (action === 'view-list') return ListSheet.open();
    if (action === 'go-again') {
      Feed.start(Feed.categoryId);
      return this.advance();
    }
    // A message card (finished list, missing key) has no title to rate: the
    // film behind it is the last one shown, which back returns to
    if (this.els.card.classList.contains('empty')) {
      if (action === 'back' && key) this.show(key);
      return;
    }
    if (action === 'back') {
      if (!Feed.back()) return Toast.show('This is the first one');
      await this.fly('back');
      return this.show(Feed.current());
    }

    const info = this.currentInfo();
    if (!info) return; // Still loading

    const entry = Ratings.get(info.imdbID);
    switch (action) {
      case 'up':
      case 'down':
      case 'love': {
        const verdict = action === 'down' ? 'down' : 'up';
        const guess = this.judge(key, info, action === 'love' ? { verdict, stars: Title.LOVED_STARS } : { verdict });
        this.reveal(key, verdict, guess);
        await this.fly(verdict);
        return this.advance();
      }
      case 'skip':
        if (Ratings.hasOpinion(info.imdbID) && !(entry && Title.isSeen(entry))) return this.refuseSeen();
        // Moving past a film already dealt with leaves its rating alone
        if (!Ratings.isDone(info.imdbID)) this.judge(key, info, { verdict: 'skip' });
        await this.fly('skip');
        return this.advance();
      case 'pass': {
        // Not interested: you haven't seen it and don't want to
        if (Ratings.hasOpinion(info.imdbID) || Title.isSeen(entry)) return this.refuseSeen();
        const guess = this.judge(key, info, { verdict: 'pass', want: false });
        Toast.show(guess ? `Not interested. We guessed ${Guesses.label(guess)}` : 'Not interested', 'pass');
        await this.fly('skip');
        return this.advance();
      }
      case 'want': {
        const want = !(entry && entry.want);
        // Wanting a film you skipped or passed on earlier takes that back
        const unseenVerdict = entry && (entry.verdict === 'skip' || entry.verdict === 'pass');
        Ratings.update(info, want && unseenVerdict ? { want, verdict: '' } : { want });
        if (!want) return this.renderCard(key, info);
        Toast.show('Added to want to watch', 'want');
        await this.fly('skip');
        return this.advance();
      }
      case 'rewatch':
        Ratings.update(info, { rewatch: !(entry && entry.rewatch) });
        return this.renderCard(key, info);
      case 'stars':
        Ratings.setStars(info, value);
        return this.renderCard(key, info);
      case 'note':
        return NoteSheet.open(info);
    }
  },

  // Saves a verdict from the card; a title's first verdict keeps the guess
  // made before it, to score the recommender honestly. Returns the guess.
  judge(key, info, changes) {
    const guess = this.firstVerdict(info) ? Guesses.forCard(key, info) : null;
    const scored = !this.chosen.has(key) && !this.chosen.has(info.imdbID);
    Ratings.update(info, { ...changes, ...(scored ? Guesses.saved(guess) : {}) });
    return guess;
  },

  // Not interested means unseen, so a title you've rated (or given stars or
  // rewatch, which mean seen) can't take it
  refuseSeen() {
    this.nudge();
    Toast.show('You’ve rated this one. Swipe right or left to save it.');
  },

  // Only a title's first verdict is scored against the guess
  firstVerdict(info) {
    const entry = Ratings.get(info.imdbID);
    return !(entry && entry.verdict);
  },

  // After a thumb, reveal the recommender's guess and how the crowd saw it
  // (MovieLens viewers for films, TMDB's for TV)
  reveal(key, verdict, guess) {
    const { likeRate } = Catalog.basics(key);
    const info = MovieInfo.get(key);
    const parts = [];
    if (guess !== null) parts.push(`We guessed ${Guesses.label(guess)}`);
    if (likeRate !== null) {
      const minority = verdict === 'up' ? likeRate < 0.4 : likeRate > 0.6;
      parts.push(`${Math.round(likeRate * 100)}% of MovieLens viewers liked it${minority ? ', so you’re in the minority' : ''}`);
    } else if (info && info.tmdbRating) {
      parts.push(`TMDB viewers rate it ${info.tmdbRating}/10`);
    }
    if (parts.length) Toast.show(parts.join('. '), verdict === 'up' ? 'thumb-up' : 'thumb-down');
  },

  // Animate the card off screen in the direction of the action
  fly(direction) {
    const card = this.els.card;
    this.busy = true;
    card.classList.remove('dragging');
    card.style.transform = '';
    card.classList.add(`fly-${direction}`);
    return new Promise(resolve => setTimeout(() => {
      card.classList.remove(`fly-${direction}`);
      card.classList.add('enter');
      requestAnimationFrame(() => requestAnimationFrame(() => card.classList.remove('enter')));
      this.busy = false;
      resolve();
    }, 220));
  },

  nudge() {
    const card = this.els.card;
    card.classList.remove('nudge');
    void card.offsetWidth; // Restart the animation
    card.classList.add('nudge');
  },

  // ---- Gestures -------------------------------------------------------------

  bindGestures() {
    const card = this.els.card;
    let drag = null;

    card.addEventListener('pointerdown', event => {
      if (this.busy || event.button > 0 || event.target.closest('button, a, textarea')) return;
      drag = { x: event.clientX, y: event.clientY, t: performance.now(), axis: null, id: event.pointerId };
    });

    card.addEventListener('pointermove', event => {
      if (!drag || event.pointerId !== drag.id) return;
      const dx = event.clientX - drag.x;
      const dy = event.clientY - drag.y;
      if (!drag.axis) {
        if (Math.hypot(dx, dy) < 8) return;
        drag.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
        card.setPointerCapture(event.pointerId);
        card.classList.add('dragging');
      }
      const amount = drag.axis === 'x' ? dx : dy;
      const strength = Math.min(1, Math.abs(amount) / REVIEW.SWIPE_DISTANCE);
      card.style.transform = drag.axis === 'x'
        ? `translateX(${dx}px) rotate(${dx / 25}deg)`
        : `translateY(${dy}px)`;
      card.dataset.hint = drag.axis === 'x' ? (dx > 0 ? 'up' : 'down') : (dy < 0 ? 'skip' : 'back');
      card.style.setProperty('--hint', strength.toFixed(2));
    });

    const end = event => {
      if (!drag || event.pointerId !== drag.id) return;
      const { axis } = drag;
      const dx = event.clientX - drag.x;
      const dy = event.clientY - drag.y;
      const elapsed = Math.max(1, performance.now() - drag.t);
      drag = null;
      card.classList.remove('dragging');
      delete card.dataset.hint;
      card.style.removeProperty('--hint');
      if (!axis || event.type === 'pointercancel') {
        card.style.transform = '';
        return;
      }
      const amount = axis === 'x' ? dx : dy;
      const swiped = Math.abs(amount) > REVIEW.SWIPE_DISTANCE || Math.abs(amount) / elapsed > REVIEW.SWIPE_VELOCITY;
      if (!swiped) {
        card.style.transform = '';
        return;
      }
      if (axis === 'x') this.act(dx > 0 ? 'up' : 'down');
      else this.act(dy < 0 ? 'skip' : 'back');
      // Snap back if the action didn't go ahead (still loading, or refused)
      if (!this.busy) card.style.transform = '';
    };
    card.addEventListener('pointerup', end);
    card.addEventListener('pointercancel', end);
  },

  bindKeys() {
    document.addEventListener('keydown', event => {
      if (this.paused || document.querySelector('dialog[open]') || event.metaKey || event.ctrlKey || event.altKey) return;
      const keys = {
        ArrowRight: 'up', ArrowLeft: 'down', ArrowUp: 'skip', ArrowDown: 'back',
        w: 'want', r: 'rewatch', n: 'note', l: 'love', x: 'pass'
      };
      if (keys[event.key]) {
        event.preventDefault();
        this.act(keys[event.key]);
      } else if (/^[1-5]$/.test(event.key)) {
        this.act('stars', Number(event.key));
      }
    });
  },


};
