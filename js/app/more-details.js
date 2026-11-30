// Copyright (c) 2026 Paul Constantinides. Licensed under the MIT License; see LICENSE.
// ============================================================================
// More details: the part of a title's details you open on request, under the
// summary in the add sheet and a title's sheet (js/app/sheets.js). It shows
// the whole plot, every score with its vote count, awards in full, director,
// writers and cast (with their parts, from TMDB when the device has a key),
// and the facts: runtime, release, language, country, box office.
//
// Closed by default, so the summary and the buttons to add or rate stay where
// they are. Nothing is fetched until it's opened: the whole plot is one more
// OMDb request, the cast two TMDB ones, each made once a visit.
// Nothing here is saved with a title or exported.
// ============================================================================

const MoreDetails = {
  // TMDB casts already looked up this visit, by IMDb ID
  casts: new Map(),

  // Whether a title has anything more to show: films and shows, not videos
  applies(t) {
    return Boolean(t && t.type !== 'youtube' && /^tt\d{7,10}$/.test(t.imdbID || ''));
  },

  // What to show, from the title, OMDb's full record (null if it has none, or
  // it's another film's), TMDB's cast and the recognition groups
  // (Catalog.recognition). Pure, so it can be tested without a page
  sections({ t, full, cast = [], groups = [] }) {
    const d = full || {};
    const pick = (...values) => values.find(value => value) || '';
    const series = t.type === 'series';
    const names = list => String(list || '').split(',').map(n => n.trim()).filter(Boolean);

    // 0% is a score
    const tomatoes = [d.rottenTomatoes, t.rottenTomatoes].find(Number.isInteger);
    const scores = [
      (d.imdbRating || t.imdbRating) && { name: 'IMDb', value: `${Title.formatRating(d.imdbRating || t.imdbRating)}/10`,
        note: d.imdbVotes ? `${this.compact(d.imdbVotes)} votes` : '' },
      Number.isInteger(tomatoes) && { name: 'Rotten Tomatoes', value: `${tomatoes}%`, note: 'critics' },
      Number.isInteger(d.metascore) && { name: 'Metacritic', value: String(d.metascore), note: 'out of 100' }
    ].filter(Boolean);

    const people = [
      [series ? 'Created by' : 'Director', series ? pick(d.writer, t.director) : pick(d.director, t.director)],
      [series ? '' : 'Writers', series ? '' : d.writer]
    ].filter(([label, value]) => label && value).map(([label, value]) => ({ label, names: names(value) }));

    // TMDB's cast, with parts; otherwise the few names OMDb has
    const actors = cast.length ? cast : names(pick(d.actors, t.actors)).map(name => ({ name, character: '' }));

    const facts = [
      ['Runtime', series ? (d.seasons ? `${d.seasons} season${d.seasons > 1 ? 's' : ''}` : '') : pick(d.runtime, t.runtime)],
      [series ? 'First aired' : 'Released', d.released],
      ['Rated', pick(d.rated, t.rated)],
      ['Genre', (d.genres && d.genres.length ? d.genres : t.genres || []).join(', ')],
      ['Language', d.language],
      ['Country', d.country],
      ['Box office', series ? '' : d.boxOffice]
    ].filter(([, value]) => value).map(([label, value]) => ({ label, value }));

    return {
      plot: pick(d.plot, t.plot),
      scores,
      awards: { summary: d.awards || '', groups },
      people,
      cast: actors,
      facts,
      imdbUrl: this.applies(t) ? `https://www.imdb.com/title/${t.imdbID}/` : ''
    };
  },

  // 1234567 -> "1.2M", 45210 -> "45K"
  compact(number) {
    if (number >= 1e6) return `${(number / 1e6).toFixed(number >= 1e7 ? 0 : 1).replace(/\.0$/, '')}M`;
    if (number >= 1e3) return `${Math.round(number / 1e3)}K`;
    return String(number);
  },

  // The closed disclosure, for chosenHTML; empty for a title with nothing more
  html(t) {
    if (!this.applies(t)) return '';
    return html`<details class="more-details">
      <summary>${icon('chevron', 'tiny')}<span>Full plot, cast &amp; awards</span></summary>
      <div class="more-body"><p class="hint">Loading…</p></div>
    </details>`;
  },

  // Loads and shows the rest the first time the disclosure inside container
  // is opened. The summary's short plot gives way to the whole one
  attach(container, t) {
    const panel = container.querySelector('.more-details');
    if (!panel) return;
    let loaded = false;
    panel.addEventListener('toggle', () => {
      container.classList.toggle('more-open', panel.open);
      if (!panel.open || loaded) return;
      loaded = true;
      this.load(t).then(found => {
        if (panel.isConnected) panel.querySelector('.more-body').innerHTML = this.bodyHTML(this.sections({ t, ...found }));
      });
    });
  },

  // Whatever can be had; a source that fails (offline, out of quota, no key)
  // just leaves its part out
  async load(t) {
    const [full, cast, groups] = await Promise.all([
      MovieAPI.getFullDetails(t.imdbID).then(d => (d && MovieAPI.sameTitle(d, t) ? d : null)).catch(() => null),
      this.cast(t.imdbID),
      typeof Catalog === 'undefined' ? [] : Catalog.recognition(t.imdbID).catch(() => [])
    ]);
    return { full, cast, groups };
  },

  cast(imdbID) {
    if (typeof TMDB === 'undefined' || !TMDB.hasKey()) return Promise.resolve([]);
    if (!this.casts.has(imdbID)) {
      this.casts.set(imdbID, TMDB.cast(imdbID).catch(() => {
        this.casts.delete(imdbID);
        return [];
      }));
    }
    return this.casts.get(imdbID);
  },

  bodyHTML(s) {
    const section = (title, body) => body && html`<section><h4>${title}</h4>${body}</section>`;
    const awards = s.awards.summary || s.awards.groups.length ? html`
      ${s.awards.summary && html`<p>${s.awards.summary}</p>`}
      ${s.awards.groups.map(group => html`<p class="more-award${group.won ? ' won' : ''}">${icon(group.id, 'tiny')}<span><strong>${group.name}</strong>${group.lines.map(line => html`<br>${line}`)}</span></p>`)}` : '';
    const scores = s.scores.length > 0 && html`<ul class="more-scores">${s.scores.map(score => html`
      <li><strong>${score.value}</strong><span>${score.name}${score.note && html`<br>${score.note}`}</span></li>`)}</ul>`;
    const people = s.people.length > 0 && html`<dl class="more-facts">${s.people.map(p => html`<dt>${p.label}</dt><dd>${p.names.join(', ')}</dd>`)}</dl>`;
    const cast = s.cast.length > 0 && html`<ul class="more-cast">${s.cast.map(c => html`<li>${c.name}${c.character && html`<span> as ${c.character}</span>`}</li>`)}</ul>`;
    const facts = s.facts.length > 0 && html`<dl class="more-facts">${s.facts.map(f => html`<dt>${f.label}</dt><dd>${f.value}</dd>`)}</dl>`;
    return html`
      ${s.plot && html`<p class="more-plot">${s.plot}</p>`}
      ${section('Ratings', scores)}
      ${section('Awards', awards)}
      ${section('Made by', people)}
      ${section('Cast', cast)}
      ${section('Details', facts)}
      ${s.imdbUrl && html`<a class="link-button" href="${s.imdbUrl}" target="_blank" rel="noopener noreferrer">${icon('link', 'tiny')}IMDb page</a>`}`;
  }
};
