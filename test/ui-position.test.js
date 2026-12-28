/** A page looks the way it did when it is drawn again, or when someone goes back to it. */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createTrail, positionOf, putBack } from '../src/ui/position.js';

/** As much of a page as this needs: what can be scrolled in it, and what folds. */
function pageWith({ folds = {}, tables = 0, map = false } = {}) {
  const main = { scrollTop: 0 };
  const frame = map && {
    scrollLeft: 0,
    scrollTop: 0,
    scrollTo({ left, top }) {
      Object.assign(frame, { scrollLeft: left, scrollTop: top });
    },
  };
  const sideways = Array.from({ length: tables }, () => ({ scrollLeft: 0 }));
  const details = Object.entries(folds).map(([id, open]) => ({ id, open }));
  return {
    main,
    frame,
    sideways,
    details,
    querySelector: (selector) => ({ '.main': main, '.map-frame': frame || null })[selector],
    querySelectorAll: (selector) => (selector === '.table-scroll' ? sideways : details),
  };
}

const paper = { scrollTop: 0 };
let scrolls = 'auto';
Object.assign(globalThis, {
  document: { scrollingElement: paper },
  getComputedStyle: () => ({ overflowY: scrolls }),
});

test('a page is put back the way it was left', () => {
  const before = pageWith({ folds: { few: true, many: false }, tables: 2, map: true });
  before.main.scrollTop = 1500;
  before.sideways[1].scrollLeft = 80;
  before.frame.scrollTo({ left: 500, top: 300 });
  before.details[1].open = true;
  const now = pageWith({ folds: { few: true, many: false }, tables: 2, map: true });
  putBack(now, positionOf(before));
  assert.deepEqual(positionOf(now), positionOf(before));
  assert.deepEqual(
    now.details.map(({ open }) => open),
    [true, true],
  );
});

test('what is new on a page stays the way it is drawn', () => {
  const position = positionOf(pageWith({ folds: { few: false }, tables: 1 }));
  const now = pageWith({ folds: { few: true, more: true }, tables: 2, map: true });
  putBack(now, position);
  assert.deepEqual(
    now.details.map(({ id, open }) => [id, open]),
    [
      ['few', false],
      ['more', true],
    ],
  );
  assert.deepEqual([now.frame.scrollLeft, now.sideways[1].scrollLeft], [0, 0]);
});

test('on a phone it is the document that is scrolled', () => {
  scrolls = 'visible';
  paper.scrollTop = 640;
  const position = positionOf(pageWith());
  paper.scrollTop = 0;
  const now = pageWith();
  putBack(now, position);
  assert.deepEqual([paper.scrollTop, now.main.scrollTop], [640, 0]);
});

test('a page is found the way it was left, by its place in the history of the browser', () => {
  const trail = createTrail(1);
  assert.equal(trail.follow({ top: 1500 }, 2), null, 'a page that is new starts at its top');
  assert.deepEqual(trail.follow({ top: 0 }, 1), { top: 1500 });
  assert.deepEqual(trail.follow({ top: 80 }, 2), { top: 0 });
  assert.deepEqual(trail.follow({ top: 0 }, 1), { top: 80 }, 'the way it was left the last time');
  trail.clear();
  assert.equal(trail.follow({ top: 9 }, 2), null, 'another site is open');
});

test('going back and on while no site is open leaves nothing to put back', () => {
  const position = positionOf({ querySelector: () => null });
  assert.equal(position, null);
  const trail = createTrail(1);
  for (const to of [2, 1, 2, 1]) assert.equal(trail.follow(position, to), null);
});
