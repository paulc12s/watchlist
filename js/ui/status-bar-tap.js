// Copyright (c) 2026 Paul Constantinides. Licensed under the MIT License; see LICENSE.
// ============================================================================
// Tapping the clock on an iPhone scrolls back to the top, as in other apps.
//
// iOS does this by scrolling the page itself, and only if the page isn't at
// its top already; it tells the page nothing. Here the page never scrolls, the
// lists inside it do. So opened from the home screen, the page is made a pixel taller
// than the screen (app.css, .status-bar-tap) and rests one pixel down. When iOS
// takes it to 0 with no finger on the page, that was the clock: the list or
// sheet on screen scrolls to its top, and the page goes back to its pixel.
// ============================================================================

const StatusBarTap = {
  REST: 1,
  // A finger lifted, or the screen turned or came back, this recently: it
  // moved the page, not the clock
  QUIET_MS: 300,
  SCROLLERS: '.title-list, .sheet-body, .sheet-search .film-list',
  on: false,
  fingers: 0,
  quietUntil: 0,

  init() {
    // From the home screen only. In a Safari tab the toolbar comes and goes, so
    // the page would scroll by more than the pixel
    if (navigator.standalone !== true) return;
    this.on = true;
    document.documentElement.classList.add('status-bar-tap');
    const quiet = () => { this.quietUntil = Date.now() + this.QUIET_MS; };
    for (const type of ['touchstart', 'touchend', 'touchcancel']) {
      document.addEventListener(type, event => {
        this.fingers = event.touches.length;
        quiet();
        // The page can follow a finger by its one pixel; put it back after
        if (!this.fingers) this.settle();
      }, { passive: true, capture: true });
    }
    window.addEventListener('resize', () => { quiet(); this.settle(); });
    window.addEventListener('pageshow', () => { quiet(); this.settle(); });
    document.addEventListener('visibilitychange', () => { quiet(); this.settle(); });
    window.addEventListener('scroll', () => this.scrolled(), { passive: true });
    this.settle();
  },

  // Where the page belongs: also undoes any shift iOS made for the keyboard
  settle() {
    window.scrollTo(0, this.on ? this.REST : 0);
  },

  scrolled() {
    if (window.scrollY > 0 || this.fingers) return;
    const tapped = Date.now() > this.quietUntil;
    this.settle();
    if (tapped) this.toTop();
  },

  // The open sheet's list, or else the current mode's
  toTop() {
    const sheets = document.querySelectorAll('dialog[open]');
    const root = [...sheets].find(sheet => sheet.contains(document.activeElement)) || sheets[sheets.length - 1] ||
      document.querySelector('.mode-panel:not([hidden])');
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    root.querySelectorAll(this.SCROLLERS).forEach(list => {
      if (list.scrollTop > 0) list.scrollTo({ top: 0, behavior: still ? 'auto' : 'smooth' });
    });
  }
};
