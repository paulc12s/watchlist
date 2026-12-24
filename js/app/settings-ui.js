// Copyright (c) 2026 Paul Constantinides. Licensed under the MIT License; see LICENSE.
// ============================================================================
// The Settings sheet (app.html): every control in it, for all three modes.
//   Backup     export, import, undoing the last import, cleanup or restore
//   Look       theme, appearance, app icon
//   Review     the order cards are dealt in
//   Keys       TMDB and OMDb, kept on this device, and the region for Where to watch
//   Upkeep     cleanup, and titles from the retired pages
// What's saved and how settings travel in a file is js/app/settings.js;
// backups' bookkeeping is js/backup.js.
// ============================================================================

const SettingsUI = {
  els: {},

  init() {
    const ids = ['settingsButton', 'settingsSheet', 'exportBackup', 'importButton', 'importFile', 'importError', 'exportAI',
      'tmdbKey', 'tmdbSave', 'region', 'omdbKey', 'omdbSave', 'omdbError', 'paletteChoice', 'schemeChoice', 'iconChoice',
      'includeSettings', 'includeKeys', 'backupStatus', 'restoreSnapshot', 'runCleanup', 'cleanupReport', 'oldPages', 'bringIn'];
    ids.forEach(id => { this.els[id] = document.getElementById(id); });
    const els = this.els;

    els.settingsButton.addEventListener('click', () => this.open());
    this.bindBackup();
    this.bindLook();
    this.bindReview();
    this.bindKeys();
    els.runCleanup.addEventListener('click', () => this.runCleanup());
    els.bringIn.addEventListener('click', () => this.bringIn());
  },

  open() {
    const els = this.els;
    setChecked(els.settingsSheet, 'order', Feed.order);
    els.tmdbKey.value = TMDB.key;
    this.showRegion();
    els.omdbKey.value = OMDb.personalKey;
    els.omdbError.hidden = true;
    els.importError.hidden = true;
    // Asked for each time, so one export with keys doesn't lead to another
    els.includeKeys.checked = false;
    this.showBackup();
    if (!els.settingsSheet.open) els.settingsSheet.showModal();
  },

  close() {
    this.els.settingsSheet.close();
  },

  // Controls that show a stored choice, after an import changes it
  showSettings() {
    const els = this.els;
    setChecked(els.paletteChoice, 'palette', Palette.get());
    setChecked(els.schemeChoice, 'scheme', Appearance.get());
    setChecked(els.iconChoice, 'icon', IconChoice.get());
    els.tmdbKey.value = TMDB.key;
    this.showRegion();
    els.omdbKey.value = OMDb.personalKey;
  },

  // ---- Backup ---------------------------------------------------------------

  bindBackup() {
    const els = this.els;
    els.includeSettings.checked = AppSettings.included();
    els.includeSettings.addEventListener('change', () => {
      AppSettings.setIncluded(els.includeSettings.checked);
      this.showKeyChoice();
    });
    this.showKeyChoice();

    els.exportBackup.addEventListener('click', () => {
      const extra = AppSettings.included() ? { settings: AppSettings.collect({ keys: els.includeKeys.checked }) } : {};
      this.download(Library.fileName('watchlist'), Library.exportText('app', extra));
      Backup.noteExport();
      this.showBackup();
    });
    els.exportAI.addEventListener('click', async () => {
      const text = Ratings.aiProfile(TasteSheet.compute());
      try {
        await navigator.clipboard.writeText(text);
        Toast.show('Copied. Paste it into Claude.', 'check');
      } catch (error) {
        this.download(Library.fileName('taste-profile', 'md'), text, 'text/markdown');
      }
    });

    els.importButton.addEventListener('click', () => els.importFile.click());
    els.importFile.addEventListener('change', async () => {
      const file = els.importFile.files[0];
      els.importFile.value = '';
      if (!file) return;
      els.importError.hidden = true;
      try {
        const { added, updated, applied } = await AppSettings.importFile(file);
        const titles = added || updated ? `${added} new, ${updated} updated` : 'nothing new';
        Toast.show(`Imported: ${titles}${applied.length ? `; ${applied.length} setting${applied.length === 1 ? '' : 's'} applied` : ''}`);
        this.close();
        ReviewUI.updateHeader();
      } catch (error) {
        // Shown in the sheet: a toast would sit behind the open dialog
        els.importError.textContent = `Import failed: ${error.message}`;
        els.importError.hidden = false;
      }
    });

    els.restoreSnapshot.addEventListener('click', () => this.restoreSnapshot());
  },

  // The keys travel with the settings, so there's no choice to make without them
  showKeyChoice() {
    const { includeSettings, includeKeys } = this.els;
    includeKeys.disabled = !includeSettings.checked;
    if (includeKeys.disabled) includeKeys.checked = false;
  },

  // When you last exported, and the way back from the last import, cleanup
  // or restore, if there is one (Library.restoreSnapshot)
  SNAPSHOT_NAMES: { import: 'import', cleanup: 'cleanup', restore: 'restore' },
  async showBackup() {
    const button = this.els.restoreSnapshot;
    this.els.backupStatus.textContent = Backup.status();
    let snapshot = null;
    try {
      snapshot = Store.blocked ? null : await Library.snapshot();
    } catch (error) {
      console.error('Could not read the snapshot:', error);
    }
    button.hidden = !snapshot;
    if (!snapshot) return;
    const when = new Date(snapshot.date).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
    button.textContent = `Undo the last ${this.SNAPSHOT_NAMES[snapshot.reason] || 'change'} (${when})`;
  },

  async restoreSnapshot() {
    const button = this.els.restoreSnapshot;
    button.disabled = true;
    try {
      const count = await Library.restoreSnapshot();
      await Store.flush();
      Toast.show(`Put back as before: ${count} title${count === 1 ? '' : 's'}`, 'check');
      UI.render();
    } catch (error) {
      Toast.show(`Couldn’t undo it: ${error.message}`);
    } finally {
      button.disabled = false;
      this.showBackup();
    }
  },

  download(filename, text, type = 'application/json') {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  },

  // ---- Look: theme, appearance, app icon (js/palette.js, js/icon-choice.js) ----

  bindLook() {
    const choice = (group, key, get, set) => {
      setChecked(group, key, get());
      group.addEventListener('click', event => {
        const button = event.target.closest(`[data-${key}]`);
        if (!button) return;
        set(button.dataset[key]);
        setChecked(group, key, button.dataset[key]);
      });
    };
    choice(this.els.paletteChoice, 'palette', () => Palette.get(), value => Palette.set(value));
    choice(this.els.schemeChoice, 'scheme', () => Appearance.get(), value => Appearance.set(value));
    choice(this.els.iconChoice, 'icon', () => IconChoice.get(), value => IconChoice.set(value));
  },

  // ---- Review order -----------------------------------------------------------

  bindReview() {
    this.els.settingsSheet.querySelectorAll('[data-order]').forEach(button => {
      button.addEventListener('click', () => {
        Feed.order = button.dataset.order;
        // Just the choice: opening the sheet again would also reset the key
        // fields, losing a key typed but not yet saved
        setChecked(this.els.settingsSheet, 'order', Feed.order);
        ReviewApp.savePrefs();
        if (!ReviewUI.feedStarted()) return;
        Feed.start(Feed.categoryId);
        ReviewUI.advance();
      });
    });
  },

  // ---- Keys -------------------------------------------------------------------

  bindKeys() {
    const els = this.els;
    els.tmdbSave.addEventListener('click', () => {
      TMDB.key = els.tmdbKey.value.trim();
      Posters.recheck();
      ReviewApp.savePrefs();
      TitleSearch.refreshRecent();
      this.close();
      Toast.show(TMDB.key ? 'TMDB key saved on this device' : 'TMDB key removed', 'check');
      if (ReviewUI.feedStarted() && Catalog.isTv(Feed.categoryId)) ReviewUI.switchCategory(Feed.categoryId, { announce: false });
    });
    els.omdbSave.addEventListener('click', () => this.saveOmdbKey());
    els.region.addEventListener('change', () => {
      TMDB.region = els.region.value;
      ReviewApp.savePrefs();
    });
  },

  // The country Where to watch is for. The choices are TMDB's, so they need a
  // key; until they're here (or if they can't be had) it's the one in use
  regions: null,
  async showRegion() {
    const select = this.els.region;
    const show = () => {
      const current = { code: TMDB.region, name: TMDB.regionName(TMDB.region) };
      const known = this.regions || [];
      const choices = known.some(r => r.code === current.code) ? known : [current, ...known];
      select.innerHTML = html`${choices.map(r => html`<option value="${r.code}">${r.name}</option>`)}`;
      select.value = TMDB.region;
      select.disabled = !TMDB.hasKey() || choices.length < 2;
    };
    show();
    if (this.regions || !TMDB.hasKey()) return;
    try {
      const regions = await TMDB.regions();
      if (regions.length) this.regions = regions;
      show();
    } catch (error) {
      console.warn('Could not load the regions:', error);
    }
  },

  // Checked with OMDb first, so a mistyped key isn't saved and then quietly
  // replaced by the demo key on every visit. Problems show in the sheet: a
  // toast would sit behind it
  async saveOmdbKey() {
    const els = this.els;
    const key = els.omdbKey.value.trim();
    const button = els.omdbSave;
    const problem = message => {
      els.omdbError.textContent = message;
      els.omdbError.hidden = false;
    };
    els.omdbError.hidden = true;
    if (!key) {
      OMDb.setPersonalKey('');
      this.close();
      Toast.show('OMDb key removed: using the app’s key', 'check');
      return;
    }
    if (!OMDb.KEY_SHAPE.test(key)) {
      problem('An OMDb key is 8 characters, like 1a2b3c4d.');
      return;
    }
    button.disabled = true;
    try {
      const result = await OMDb.checkKey(key);
      if (result === 'rejected') {
        problem('OMDb didn’t accept that key. If it’s new, open the activation link in OMDb’s email first.');
        return;
      }
      OMDb.setPersonalKey(key);
      this.close();
      Toast.show(result === 'limit' ? 'OMDb key saved (its quota is used up for today)' : 'OMDb key saved on this device', 'check');
    } catch (error) {
      problem(`${error.message}, so the key wasn’t saved. Try again.`);
    } finally {
      button.disabled = false;
    }
  },

  // ---- Upkeep -------------------------------------------------------------------

  // Run cleanup: tidy and repair (Library.cleanup), save, then read back
  // what's stored and check it against what's on screen
  async runCleanup() {
    const out = this.els.cleanupReport;
    const button = this.els.runCleanup;
    const show = (lines, ok) => {
      out.hidden = false;
      out.classList.toggle('problem', !ok);
      out.innerHTML = html`<ul>${lines.map(line => html`<li>${line}</li>`)}</ul>`;
    };
    if (Store.blocked) return show([`Nothing was changed: ${Store.blocked}`], false);

    button.disabled = true;
    try {
      const report = Library.cleanup();
      await Store.flush();
      const stored = await Store.load(CONFIG.STORAGE.TITLES_KEY);
      const matches = JSON.stringify(stored || []) === JSON.stringify(Library.all());
      const titles = Library.all();
      const hidden = titles.filter(t => !t.want && !t.verdict).length;
      const odd = titles.filter(t => t.verdict === 'down' && t.stars >= 4).length;
      const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

      const lines = [`Checked ${plural(report.titles, 'title')}.`];
      for (const { field, change, count } of report.renamed) lines.push(`${field === 'tag' ? 'Tag' : 'Platform'} ${change} (${plural(count, 'title')})`);
      if (report.repaired) lines.push(`Repaired ${plural(report.repaired, 'title')} with values an older version left behind.`);
      if (report.merged) lines.push(`Merged ${plural(report.merged, 'duplicate')}.`);
      if (report.renumbered) lines.push(`Gave ${plural(report.renumbered, 'title')} a new ID (two shared one).`);
      if (!report.changed) lines.push('Nothing needed tidying.');
      if (odd) lines.push(`${plural(odd, 'title')} rated 👎 with 4 or 5 stars; check them in Rated.`);
      if (hidden) lines.push(`${plural(hidden, 'title')} kept for review history only (not on a list, no verdict).`);
      if (Library.unreadable.length) lines.push(`${plural(Library.unreadable.length, 'stored record')} couldn’t be read as a title this visit and ${Library.unreadable.length === 1 ? 'was' : 'were'} set aside, not deleted.`);
      lines.push(matches
        ? `Saved on this device: ${plural((stored || []).length, 'title')}, matching what you see.`
        : 'What’s saved on this device doesn’t match what you see. Export a backup, then reload.');
      if (navigator.storage && navigator.storage.estimate) {
        const { usage, quota } = await navigator.storage.estimate();
        const persisted = navigator.storage.persisted ? await navigator.storage.persisted() : false;
        lines.push(`Storage: ${(usage / 1e6).toFixed(1)} MB used of ${(quota / 1e9).toFixed(1)} GB${persisted ? ', kept by the browser' : ''}.`);
      }
      show(lines, matches);
      this.showBackup();
      Toast.show(report.changed ? 'Cleanup done' : 'Everything was already tidy', 'check');
    } catch (error) {
      console.error('Cleanup failed:', error);
      show([`Cleanup couldn’t finish: ${error.message}. Nothing was lost; export a backup to be safe.`], false);
    } finally {
      button.disabled = false;
    }
  },

  // Titles from the old pages: shown only if they saved any here
  async offerOldPages() {
    const count = await OldPages.count();
    this.els.oldPages.hidden = !count;
    this.els.bringIn.textContent = `Bring in ${count} title${count === 1 ? '' : 's'} from the old pages`;
  },

  async bringIn() {
    const button = this.els.bringIn;
    button.disabled = true;
    try {
      const { added, updated } = await OldPages.bringIn();
      Toast.show(added || updated ? `From the old pages: ${added} new, ${updated} updated` : 'Everything from the old pages was already here', 'check');
    } catch (error) {
      Toast.show(`Couldn’t bring them in: ${error.message}`);
    } finally {
      button.disabled = false;
    }
  }
};
