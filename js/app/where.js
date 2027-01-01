// Copyright (c) 2026 Paul Constantinides. Licensed under the MIT License; see LICENSE.
// ============================================================================
// Where to watch: what a title is on now, and its release dates, in the add
// sheet and a title's sheet (js/app/sheets.js). The listings are JustWatch's,
// through TMDB, for the country chosen in Settings (TMDB.region); TMDB requires JustWatch to be named
// beside them. Needs a TMDB key, and shows nothing without one.
//
// Three lines at most: to stream (paid or free), to rent or buy, and dates.
// Services are their logos; a tap on one names it.
//
// Looked up once a visit (TMDB.about), and never saved with a title, exported, or written
// to the platform you enter yourself, which stays as you typed it.
// ============================================================================

const WhereToWatch = {
  applies(t) {
    return Boolean(t && t.type !== 'youtube' && /^tt\d{7,10}$/.test(t.imdbID || '') && TMDB.hasKey());
  },

  // Two lines' room is kept while it loads, so what's below moves less
  html(t) {
    if (!this.applies(t)) return '';
    return html`<div class="where" aria-live="polite"><p class="where-none where-loading">Checking where to watch…</p></div>`;
  },

  attach(container, t) {
    const slot = container.querySelector('.where');
    if (!slot) return;
    slot.addEventListener('click', event => {
      const more = event.target.closest('[data-more]');
      if (more) {
        more.parentElement.querySelectorAll('.service[hidden]').forEach(service => { service.hidden = false; });
        more.remove();
        return;
      }
      const service = event.target.closest('button.service');
      if (service) this.toggleName(slot, service);
    });
    // A logo that won't load gives way to the name (errors don't bubble, so this listens on the way down)
    slot.addEventListener('error', event => {
      if (!event.target.matches('.service img')) return;
      const service = event.target.parentElement;
      event.target.remove();
      if (!service.textContent.trim()) service.textContent = service.dataset.name;
    }, true);
    // A sheet redrawn meanwhile has its own slot
    const show = body => { if (slot.isConnected) slot.innerHTML = body; };
    TMDB.where(t.imdbID).then(found => show(this.bodyHTML(found)),
      () => show(html`<p class="where-none">Couldn’t check where to watch</p>`));
  },

  // The name of the service tapped, under its row; one at a time, and a
  // second tap puts it away
  toggleName(slot, service) {
    const open = service.getAttribute('aria-expanded') === 'true';
    slot.querySelectorAll('.where-name').forEach(name => name.remove());
    slot.querySelectorAll('button.service').forEach(other => other.setAttribute('aria-expanded', 'false'));
    if (open) return;
    service.setAttribute('aria-expanded', 'true');
    service.parentElement.insertAdjacentHTML('beforeend', html`<span class="where-name">${service.title}</span>`);
  },

  // '2027-01-14' as a date where you are, not midnight UTC (the day before, in
  // the US). The year only shows when it's far enough off to be in doubt
  YEAR_AFTER_DAYS: 300,
  date(day, now = new Date()) {
    const [year, month, date] = day.split('-').map(Number);
    const when = new Date(year, month - 1, date);
    const far = Math.abs(when - now) > this.YEAR_AFTER_DAYS * 24 * 60 * 60 * 1000;
    return when.toLocaleDateString(undefined, { day: 'numeric', month: 'short', ...(far ? { year: 'numeric' } : {}) });
  },

  KINDS: { stream: 'Stream', buy: 'Rent/buy' },
  // Logos shown before the rest go behind a "+3". Fewer on the last line,
  // which has the credit too
  SHOWN: 5,
  SHOWN_LAST: 3,

  // found: TMDB.where's answer, or null if TMDB doesn't have the title
  bodyHTML(found) {
    if (!found) return html`<p class="where-none">TMDB has no listing for this title</p>`;
    const { offers, coming, region, link } = found;
    const from = `From JustWatch · ${TMDB.regionName(region)}`;
    const credit = link
      ? html`<a class="where-source" href="${link}" target="_blank" rel="noopener noreferrer" title="${from}" aria-label="Watch links. ${from}">JustWatch${icon('link', 'tiny')}</a>`
      : html`<span class="where-source" title="${from}">JustWatch</span>`;
    const dates = this.dates(coming);
    // Two share the line, so they're said shorter
    const said = label => (dates.length > 1 && { 'In theaters': 'Theaters', 'Digital release': 'Digital' }[label]) || label;
    return html`
      ${offers.length > 0 && html`<dl class="where-rows">${offers.map(({ kind, services }, at) => {
        const last = !dates.length && at === offers.length - 1;
        return html`<dt>${this.KINDS[kind]}</dt><dd>${this.servicesHTML(services, last ? this.SHOWN_LAST : this.SHOWN)}${last && credit}</dd>`;
      })}</dl>`}
      ${dates.length > 0 && html`<p class="where-dates"><span>${dates.map(({ label, day, note }, at) => html`${at > 0 && ' · '}${said(label)} <b>${this.date(day)}</b>${note && ` (${note})`}`)}</span>${credit}</p>`}
      ${!offers.length && !dates.length && html`<p class="where-none where-dates"><span>Not listed to stream, rent or buy</span>${credit}</p>`}`;
  },

  // One date of each kind, to fit a line: the next, or a film's opening just gone
  dates(coming, today = localDay()) {
    const labels = [...new Set(coming.map(c => c.label))];
    return labels.map(label => {
      const these = coming.filter(c => c.label === label);
      return these.find(c => c.day >= today) || these[these.length - 1];
    });
  },

  // A logo each, named when tapped. One alone has room for its name. One over
  // the limit is shown rather than hidden behind a button its own size
  servicesHTML(services, shown) {
    const full = ({ name, note }) => [name, note].filter(Boolean).join(' · ');
    const picture = ({ logo }) => logo && html`<img src="${logo}" alt="" width="24" height="24">`;
    if (services.length === 1) return html`<span class="service" data-name="${services[0].name}">${picture(services[0])}${full(services[0])}</span>`;
    const limit = services.length > shown + 1 ? shown : services.length;
    return html`${services.map((service, at) => html`
      <button type="button" class="service" title="${full(service)}" aria-label="${full(service)}" aria-expanded="false" data-name="${service.name}" ${at >= limit ? 'hidden' : ''}>${picture(service) || service.name}</button>`)}
      ${limit < services.length && html`<button type="button" class="where-more" data-more aria-label="Show ${services.length - limit} more">+${services.length - limit}</button>`}`;
  }
};
