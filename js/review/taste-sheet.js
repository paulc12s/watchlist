// Copyright (c) 2026 Paul Constantinides. Licensed under the MIT License; see LICENSE.
// ============================================================================
// My taste (review mode): the genres, themes, decades and directors you lean
// toward or away from, how you compare with the crowd, how the
// recommender's guesses have done, and the titles under each verdict.
// compute() is also the taste profile Settings copies for an AI assistant.
// ============================================================================

const TasteSheet = {
  els: {},

  init() {
    ['tasteButton', 'tasteSheet', 'tasteBody'].forEach(id => { this.els[id] = document.getElementById(id); });
    this.els.tasteButton.addEventListener('click', () => this.open());
    this.els.tasteBody.addEventListener('click', event => {
      const tab = event.target.closest('[data-tab]');
      if (tab) this.render(tab.dataset.tab);
      const film = event.target.closest('[data-film]');
      if (film) {
        this.els.tasteSheet.close();
        ReviewUI.jumpTo(film.dataset.film);
      }
    });
  },


  compute() {
    return Taste.compute(Ratings.all(), {
      tagsOf: entry => Catalog.basics(entry.imdbID).tags,
      crowdOf: entry => Catalog.basics(entry.imdbID).likeRate
    });
  },

  // How the recommender's guesses have held up against your verdicts
  guessSection() {
    const record = Guesses.record(Ratings.all());
    if (record.total < REVIEW.MIN_GUESSES) return '';
    const pct = x => `${Math.round(x * 100)}%`;
    const top = Math.round(REC.STRONG_SHARE * 100);
    const detail = group => `Seen ${pct(group.seen)} · liked ${pct(group.liked)} of those seen · not interested ${pct(group.passed)}`;
    return html`
      <section class="lean guesses">
        <h3>How our guesses do</h3>
        <p class="hint">From ${record.total} cards where we made a guess before you swiped.</p>
        <ul>
          <li class="lean-row"><span class="lean-name">Ranked in your top ${top}%</span><span class="lean-count">${record.top.count}</span></li>
          <li class="guess-detail">${detail(record.top)}</li>
          <li class="lean-row"><span class="lean-name">Everything else</span><span class="lean-count">${record.rest.count}</span></li>
          <li class="guess-detail">${detail(record.rest)}</li>
        </ul>
        <p class="hint">Good guesses show up as a higher seen and liked share in the top group.</p>
      </section>`;
  },

  crowdSection(crowd) {
    if (crowd.compared < REVIEW.MIN_PROFILE_FILMS) return '';
    const film = ({ entry, rate }) => html`
      <li class="lean-row">
        <span class="lean-name">${entry.title}${entry.year && ` (${entry.year})`}</span>
        <span class="lean-count">${Math.round(rate * 100)}%</span>
      </li>`;
    return html`
      <section class="lean crowd">
        <h3>You vs. the crowd</h3>
        <p class="hint">You agree with most MovieLens viewers on ${Math.round(100 * crowd.agree / crowd.compared)}% of ${crowd.compared} films. Percentages are the share of viewers who liked each film.</p>
        ${crowd.likedAgainst.length > 0 && html`<p class="lean-label">You liked, most didn’t</p><ul>${crowd.likedAgainst.map(film)}</ul>`}
        ${crowd.dislikedAgainst.length > 0 && html`<p class="lean-label">Most liked, you didn’t</p><ul>${crowd.dislikedAgainst.map(film)}</ul>`}
      </section>`;
  },

  open() {
    this.render('up');
    this.els.tasteSheet.showModal();
  },

  render(tab) {
    const counts = Ratings.counts();
    const taste = this.compute();
    const leaning = (title, rows) => {
      const likes = rows.filter(r => r.lift > 0.04).slice(0, 6);
      const dislikes = rows.filter(r => r.lift < -0.04).slice(-4).reverse();
      if (!likes.length && !dislikes.length) return '';
      const row = r => html`
        <li class="lean-row">
          <span class="lean-name">${r.name}</span>
          <span class="lean-bar"><span class="lean-fill ${r.lift > 0 ? 'pos' : 'neg'}" data-rate="${Math.round(r.rate * 100)}"></span></span>
          <span class="lean-count">${r.up}/${r.up + r.down}</span>
        </li>`;
      return html`
        <section class="lean">
          <h3>${title}</h3>
          ${likes.length > 0 && html`<p class="lean-label">You lean toward</p><ul>${likes.map(row)}</ul>`}
          ${dislikes.length > 0 && html`<p class="lean-label">You lean away from</p><ul>${dislikes.map(row)}</ul>`}
        </section>`;
    };

    const filters = {
      up: e => e.verdict === 'up',
      down: e => e.verdict === 'down',
      want: e => e.want,
      skip: e => e.verdict === 'skip',
      pass: e => e.verdict === 'pass'
    };
    const films = Ratings.all()
      .filter(filters[tab])
      .sort((a, b) => (b.updatedDate || '').localeCompare(a.updatedDate || ''))
      .slice(0, 300);
    const tabs = [['up', 'thumb-up', counts.up, 'Liked'], ['down', 'thumb-down', counts.down, 'Not for me'],
      ['want', 'want', counts.want, 'Want to watch'], ['pass', 'pass', counts.pass, 'Not interested'], ['skip', 'skip', counts.skip, 'Skipped']];

    this.els.tasteBody.innerHTML = html`
      ${taste.judged < 20
        ? html`<p class="hint">Rate at least 20 films with a thumb up or down for the profile to mean much. So far: ${taste.judged}. “Most watched” and “Love it or hate it” are the quickest lists for this.</p>`
        : html`<p class="hint">You like ${Math.round(taste.overall * 100)}% of the ${taste.judged} films you’ve rated. Bars show how often you liked each group; counts are likes out of films rated.</p>`}
      ${leaning('Genres', taste.genres)}
      ${leaning('Themes & style', taste.tags)}
      ${leaning('Decades', taste.decades)}
      ${leaning('Directors', taste.directors)}
      ${this.crowdSection(taste.crowd)}
      ${this.guessSection()}
      <section class="films">
        <div class="segmented" role="tablist">
          ${tabs.map(([id, iconName, count, label]) => html`
            <button type="button" role="tab" data-tab="${id}" aria-selected="${id === tab}" aria-label="${label}">${icon(iconName)}<span>${count}</span></button>`)}
        </div>
        ${films.length
          ? html`<ul class="film-list">${films.map(e => html`
              <li><button type="button" class="film-row" data-film="${e.imdbID}">
                ${e.poster ? html`<img src="${e.poster}" alt="" loading="lazy">` : html`<span class="thumb"></span>`}
                <span class="film-text">
                  <span class="film-title">${e.title}${e.year && ` (${e.year})`}</span>
                  <span class="film-meta">${e.stars > 0 && [...Array(e.stars)].map(() => icon('star', 'tiny filled'))}${e.rewatch && icon('rewatch', 'tiny')}${e.review && icon('note', 'tiny')}</span>
                </span>
              </button></li>`)}</ul>`
          : html`<p class="hint">Nothing here yet.</p>`}
      </section>`;

    // Bar widths are set here; the page's CSP doesn't allow inline style attributes
    this.els.tasteBody.querySelectorAll('.lean-fill').forEach(bar => {
      bar.style.width = `${bar.dataset.rate}%`;
    });
  }
};
