// Copyright (c) 2026 Paul Constantinides. Licensed under the MIT License; see LICENSE.
// ============================================================================
// The toast: a short message at the bottom of the page, for every mode and
// sheet. A new one replaces the one showing.
// ============================================================================

const Toast = {
  timer: null,
  SHOW_MS: 2600,

  show(message, iconName = '') {
    const el = document.getElementById('toast');
    clearTimeout(this.timer);
    el.innerHTML = html`${iconName && icon(iconName)}<span>${message}</span>`;
    el.classList.add('show');
    this.timer = setTimeout(() => el.classList.remove('show'), this.SHOW_MS);
  }
};
