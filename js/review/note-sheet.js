// Copyright (c) 2026 Paul Constantinides. Licensed under the MIT License; see LICENSE.
// ============================================================================
// A note on a card (review mode, N): why you want to watch it, or what you
// thought. A note alone isn't a rating, so the card stays to be rated.
// ============================================================================

const NoteSheet = {
  els: {},
  // The title the open note is for, and the note as it was
  info: null,
  opened: '',

  init() {
    ['noteSheet', 'noteFilm', 'noteText', 'noteSave'].forEach(id => { this.els[id] = document.getElementById(id); });
    this.els.noteSave.addEventListener('click', () => this.save());
    Dialogs.guard(this.els.noteSheet, () => this.els.noteText.value.trim() !== this.opened.trim());
  },

  open(info) {
    const entry = Ratings.get(info.imdbID);
    this.info = info;
    this.els.noteFilm.textContent = `${info.title}${info.year ? ` (${info.year})` : ''}`;
    this.opened = entry ? entry.review : '';
    this.els.noteText.value = this.opened;
    this.els.noteSheet.showModal();
    this.els.noteText.focus();
  },

  save() {
    const info = this.info;
    if (!info) return;
    Ratings.update(info, { review: this.els.noteText.value });
    this.els.noteSheet.close();
    if (Feed.current() && MovieInfo.get(Feed.current()) === info) ReviewUI.renderCard(Feed.current(), info);
    const entry = Ratings.get(info.imdbID);
    if (entry && !entry.verdict) Toast.show('Saved. Swipe right or left to rate it.', 'check');
  }
};
