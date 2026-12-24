// Copyright (c) 2026 Paul Constantinides. Licensed under the MIT License; see LICENSE.
// ============================================================================
// Where to watch: what a title is on now, and its release dates, in the add
// sheet and a title's sheet (js/app/sheets.js). The listings are JustWatch's,
// through TMDB, for the country chosen in Settings (TMDB.region); TMDB requires JustWatch to be named
// beside them. Needs a TMDB key, and shows nothing without one.
//
// Looked up once a visit, and never saved with a title, exported, or written
// to the platform you enter yourself, which stays as you typed it.
// ============================================================================

const WhereToWatch = {
  // Lookups made this visit, by country and IMDb ID: promises of TMDB.where's answer
  lookups: new Map(),

  applies(t) {
    return Boolean(t && t.type !== 'youtube' && /^tt\d{7,10}$/.test(t.imdbID || '') && TMDB.hasKey());
  },

  // A line's room is kept while it loads, so what's below moves less
  html(t) {
    if (!this.applies(t)) return '';
    return html`<div class="where" aria-live="polite"><p class="where-none">Checking where to watch…</p></div>`;
  },

  attach(container, t) {
    const slot = container.querySelector('.where');
    if (!slot) return;
    slot.addEventListener('click', event => {
      const more = event.target.closest('[data-more]');
      if (!more) return;
      more.parentElement.querySelectorAll('.service[hidden]').forEach(service => { service.hidden = false; });
      more.remove();
    });
    // A logo that won't load leaves the name (errors don't bubble, so this listens on the way down)
    slot.addEventListener('error', event => {
      if (event.target.matches('.service img')) event.target.remove();
    }, true);
    // A sheet redrawn meanwhile has its own slot
    const show = body => { if (slot.isConnected) slot.innerHTML = body; };
    this.lookup(t.imdbID).then(found => show(this.bodyHTML(found)),
      () => show(html`<p class="where-none">Couldn’t check where to watch</p>`));
  },

  // A failure is asked again next time
  lookup(imdbID) {
    const key = `${TMDB.region}:${imdbID}`;
    if (!this.lookups.has(key)) {
      this.lookups.set(key, TMDB.where(imdbID).catch(error => {
        this.lookups.delete(key);
        throw error;
      }));
    }
    return this.lookups.get(key);
  },

  // '2027-01-14' as a date where you are, not midnight UTC (the day before, in the US)
  date(day) {
    const [year, month, date] = day.split('-').map(Number);
    return new Date(year, month - 1, date).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  },

  KINDS: { stream: ['play', 'Stream'], free: ['tv', 'Free'], ads: ['tv', 'Free with ads'], buy: ['tag', 'Rent or buy'] },
  // Services shown before the rest go behind a "+3"
  SHOWN: 4,

  // found: TMDB.where's answer, or null if TMDB doesn't have the title
  bodyHTML(found) {
    if (!found) return html`<p class="where-none">TMDB has no listing for this title</p>`;
    const row = (iconName, label, value) => html`<dt>${icon(iconName, 'tiny')}${label}</dt><dd>${value}</dd>`;
    return html`
      ${!found.offers.length && html`<p class="where-none">Not listed to stream, rent or buy right now</p>`}
      ${(found.offers.length > 0 || found.coming.length > 0) && html`<dl class="where-rows">
        ${found.offers.map(({ kind, services }) => row(...this.KINDS[kind], this.servicesHTML(services)))}
        ${found.coming.map(({ label, day, note }) => row(label === 'In theaters' ? 'film' : 'calendar', label, html`<span>${this.date(day)}</span>${note && html`<span class="where-note">${note}</span>`}`))}
      </dl>`}
      <p class="where-source">
        <span>From JustWatch · ${TMDB.regionName(found.region)}</span>
        ${found.link && html`<a href="${found.link}" target="_blank" rel="noopener noreferrer">Watch links${icon('link', 'tiny')}</a>`}
      </p>`;
  },

  // Each service's logo and name. One over the limit is shown rather than
  // hidden behind a button its own size
  servicesHTML(services) {
    const limit = services.length > this.SHOWN + 1 ? this.SHOWN : services.length;
    return html`${services.map(({ name, logo, note }, at) => html`
      <span class="service" ${at >= limit ? 'hidden' : ''}>${logo && html`<img src="${logo}" alt="" width="20" height="20">`}${name}${note && html`<small>${note}</small>`}</span>`)}
      ${limit < services.length && html`<button type="button" class="where-more" data-more aria-label="Show ${services.length - limit} more">+${services.length - limit}</button>`}`;
  }
};
