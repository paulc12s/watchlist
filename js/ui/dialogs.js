// Copyright (c) 2026 Paul Constantinides. Licensed under the MIT License; see LICENSE.
// ============================================================================
// What every sheet (<dialog>) on the page does the same way: its close
// button closes it, and so do Escape and a tap on the backdrop around it.
// A sheet with changes that only its Save button keeps (guard) asks before
// any of those throws them away. Saving closes the sheet itself, unasked.
// ============================================================================

const Dialogs = {
  // dialog -> whether it holds changes that aren't saved
  guards: new Map(),
  DISCARD: 'Discard your changes?',

  init() {
    document.querySelectorAll('dialog [data-close]').forEach(button => {
      button.addEventListener('click', () => this.dismiss(button.closest('dialog')));
    });
    document.querySelectorAll('dialog').forEach(dialog => {
      // A tap has to start on the backdrop as well as end there: selecting
      // text and letting go outside the sheet isn't one
      let pressed = false;
      dialog.addEventListener('pointerdown', event => { pressed = event.target === dialog; });
      dialog.addEventListener('click', event => {
        if (event.target === dialog && pressed) this.dismiss(dialog);
      });
      // Escape, or a phone's back gesture
      dialog.addEventListener('cancel', event => {
        if (event.target === dialog && !this.mayClose(dialog)) event.preventDefault();
      });
    });
  },

  guard(dialog, unsaved) {
    this.guards.set(dialog, unsaved);
  },

  mayClose(dialog) {
    const unsaved = this.guards.get(dialog);
    return !unsaved || !unsaved() || window.confirm(this.DISCARD);
  },

  dismiss(dialog) {
    if (this.mayClose(dialog)) dialog.close();
  }
};
