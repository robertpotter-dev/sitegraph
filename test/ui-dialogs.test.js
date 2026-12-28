import assert from 'node:assert/strict';
import { test } from 'node:test';

import { closeOnBackdrop, readingsDiffer, startOf } from '../src/ui/dialogs.js';

/**
 * A dialog from 100,100 to 500,400 on the page, and a mouse. The browser reports a click
 * on whatever element holds both the press and the release. For a drag out of a field that
 * is the dialog itself, exactly as when the space around the dialog is clicked.
 */
function panel(isTouched = undefined) {
  const handlers = {};
  const dialog = {
    open: true,
    close() {
      this.open = false;
    },
    getBoundingClientRect: () => ({ left: 100, top: 100, right: 500, bottom: 400 }),
    addEventListener: (type, handler) => (handlers[type] = handler),
  };
  const field = { name: 'a field inside the dialog' };
  closeOnBackdrop(/** @type {any} */ (dialog), isTouched);
  return {
    dialog,
    field,
    /** Press on one element at a point, and let go on another somewhere else. */
    drag(from, [x, y], to, [clientX, clientY]) {
      handlers.pointerdown({ target: from, clientX: x, clientY: y });
      handlers.click({ target: from === to ? from : dialog, clientX, clientY });
      return dialog.open;
    },
  };
}

const INSIDE = [300, 200];
const OUTSIDE = [40, 200];

test('a click beside a dialog closes it', () => {
  const { dialog, drag } = panel();
  assert.equal(drag(dialog, OUTSIDE, dialog, OUTSIDE), false);
});

test('a click beside a dialog in which something was changed does not lose that', () => {
  let isTouched = true;
  const { dialog, drag } = panel(() => isTouched);
  assert.equal(drag(dialog, OUTSIDE, dialog, OUTSIDE), true);
  isTouched = false;
  assert.equal(drag(dialog, OUTSIDE, dialog, OUTSIDE), false);
});

test('selecting text and letting go beside the dialog keeps it open', () => {
  const { dialog, field, drag } = panel();
  assert.equal(drag(field, INSIDE, dialog, OUTSIDE), true);
  assert.equal(drag(dialog, OUTSIDE, dialog, OUTSIDE), false, 'a click beside it still works');
});

test('a press beside the dialog that ends inside it keeps it open', () => {
  const { dialog, field, drag } = panel();
  assert.equal(drag(dialog, OUTSIDE, field, INSIDE), true);
});

test('clicks inside a dialog keep it open, on its edge as well', () => {
  const { dialog, field, drag } = panel();
  assert.equal(drag(field, INSIDE, field, INSIDE), true);
  assert.equal(drag(dialog, [100, 250], dialog, [100, 250]), true, 'on the border');
});

test('a question that Undo cannot help with starts on Cancel, so that Return does no harm', () => {
  /** A form that has these, each under a part of the selector that finds it. */
  const form = (has) => ({
    querySelector: (selector) => has[Object.keys(has).find((part) => selector.includes(part))],
  });
  const question = { 'data-close': 'Cancel', 'type=submit': 'Go ahead' };
  assert.equal(startOf(form(question)), 'Go ahead');
  assert.equal(startOf(form(question), true), 'Cancel');
  assert.equal(startOf(form({ input: 'the first field', ...question }), true), 'the first field');
});

test('a form that nobody touched holds nothing to lose, and one that was does', () => {
  const reading = (...entries) => {
    const data = new FormData();
    for (const [name, value] of entries) data.append(name, value);
    return data;
  };
  const drawn = reading(['name', 'PC 1'], ['a.notes', '']);
  assert.equal(readingsDiffer(drawn, reading(['name', 'PC 1'], ['a.notes', ''])), false);
  assert.equal(readingsDiffer(drawn, reading(['name', 'PC 1'], ['a.notes', 'by the door'])), true);
  assert.equal(readingsDiffer(drawn, reading(['name', 'PC 1'])), true, 'a field went away');
});
