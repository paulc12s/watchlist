// Copyright (c) 2026 Paul Constantinides. Licensed under the MIT License; see LICENSE.
// ============================================================================
// The combined page (app.html): three modes over one set of titles in this
// page's own database.
//   Watchlist  what to watch and what you've watched (js/app/list-view.js)
//   Review     the swipe feed (js/review/), started the first time you
//              open it so its lists only load when needed
//   Rated      everything you've rated, filtered and sorted (list-view.js)
// All change titles through the shared Library, so each mode sees the
// others' changes at once.
// ============================================================================

const Main = {
  MODE_KEY: 'app_mode',
  MODES: ['watchlist', 'rated', 'review'],
  PANELS: { watchlist: 'watchlistPanel', review: 'reviewPanel', rated: 'ratedPanel' },
  mode: 'watchlist',
  reviewStart: null,

  async init() {
    // Sheets close the same way everywhere (js/ui/dialogs.js). Review's UI
    // binds its card and sheets now; its feed waits for review mode.
    // Settings is its own sheet, for every mode (js/app/settings-ui.js)
    Posters.on = {
      searchRowFailed: () => UI.fillPictures(),
      listRowFailed: key => ListSheet.posterFailed(key),
      picturesChanged: () => UI.render()
    };
    Posters.init();
    Dialogs.init();
    ReviewUI.init();
    UI.init();
    SettingsUI.init();
    DataSheet.init();
    StatusBarTap.init();

    document.querySelectorAll('.mode-switch [data-mode]').forEach(tab => {
      tab.addEventListener('click', () => this.setMode(tab.dataset.mode));
    });

    // A change in either mode (or an import) shows in watchlist mode; it
    // re-renders once per frame however many titles changed, and not at all
    // if whatever made the change has already redrawn
    let pending = false;
    Library.onChange = () => {
      if (pending) return;
      pending = true;
      requestAnimationFrame(() => {
        pending = false;
        if (UI.renderedRevision !== Library.revision) UI.render();
        // Review counts again when it's opened (setMode)
        if (this.mode === 'review') ReviewUI.updateHeader();
        DataSheet.refresh();
        Backup.noteCount(Library.all().length);
        // Titles are back (an import): the notice that they'd gone has done its job
        if (Library.all().length) SaveBanner.release();
      });
    };

    await ItemManager.load(CONFIG.STORAGE.APP);
    this.checkBackup();
    try {
      await ReviewApp.loadPrefs();
    } catch (error) {
      // The lists still work without them; review mode reads them again
      console.error('Could not load the review preferences:', error);
    }
    TitleSearch.init();
    Posters.sweep();
    SettingsUI.offerOldPages();

    let saved = '';
    try {
      saved = localStorage.getItem(this.MODE_KEY) || '';
    } catch (error) {
      // Private browsing: start in watchlist mode
    }
    this.setMode(this.MODES.includes(saved) ? saved : 'watchlist');
    VersionCheck.start();
  },

  // At launch: titles that were here and are gone get a banner that stays
  // until you dismiss it or import some; a
  // backup that's overdue gets a word (js/backup.js). Neither if the titles
  // couldn't be loaded, which has its own banner and says nothing of the kind
  checkBackup() {
    if (Store.blocked) return;
    const count = Library.all().length;
    const lost = Backup.missing(count);
    if (lost) {
      SaveBanner.hold(`The ${lost} title${lost === 1 ? '' : 's'} kept on this device ${lost === 1 ? 'is' : 'are'} gone: the browser may have cleared this site’s storage. Import your latest backup in Settings.`);
      return;
    }
    Backup.noteCount(count);
    const nudge = Backup.nudge(count);
    if (nudge) Toast.show(nudge);
  },

  setMode(mode) {
    this.mode = mode;
    const review = mode === 'review';
    document.querySelectorAll('.mode-switch [data-mode]').forEach(tab => {
      tab.setAttribute('aria-selected', String(tab.dataset.mode === mode));
    });
    for (const [name, id] of Object.entries(this.PANELS)) document.getElementById(id).hidden = name !== mode;
    document.body.dataset.mode = mode;
    ReviewUI.paused = !review;
    // Undo sits where review mode's rating buttons are, so it goes there
    if (review) UI.elements.undoBar.classList.remove('visible');
    UI.showView(review ? null : mode);
    try {
      localStorage.setItem(this.MODE_KEY, mode);
    } catch (error) {
      // Not remembered; harmless
    }

    if (review) {
      if (!this.reviewStart) {
        this.reviewStart = ReviewApp.start().catch(error => {
          console.error('Review mode failed to start:', error);
          Toast.show(`Could not load the lists: ${error.message}`);
          this.reviewStart = null;
        });
      } else {
        // Titles may have changed in the other modes
        ReviewUI.updateHeader();
      }
    }
  }
};

Main.init();
