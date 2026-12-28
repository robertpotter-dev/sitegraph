/**
 * How a page was left: how far it was scrolled, and what was folded open in it. A redraw
 * replaces every element, and a page that someone goes back to is drawn again. Both put it
 * back the way it was.
 */

/**
 * What scrolls the page: the panel beside the navigation, or on a phone the document itself,
 * so that the browser can run the page under its own bars.
 * @param {HTMLElement} root
 */
export function scroller(root) {
  const main = root.querySelector('.main');
  return getComputedStyle(main).overflowY === 'auto' ? main : document.scrollingElement;
}

/** The tables that can be scrolled sideways. */
const tables = (root) => [...root.querySelectorAll('.table-scroll')];
const folds = (root) => [...root.querySelectorAll('.main details[id]')];

/**
 * @typedef {object} Position
 * @property {number} top
 * @property {number[]} across  of each table
 * @property {{left: number, top: number}|null} map
 * @property {Record<string, boolean>} open  by the id of what folds
 */

/** @returns {Position|null}  null when no site is open */
export function positionOf(root) {
  if (!root.querySelector('.main')) return null;
  const frame = root.querySelector('.map-frame');
  return {
    top: scroller(root).scrollTop,
    across: tables(root).map((table) => table.scrollLeft),
    map: frame && { left: frame.scrollLeft, top: frame.scrollTop },
    open: Object.fromEntries(folds(root).map(({ id, open }) => [id, open])),
  };
}

/**
 * The way each page was left. Every entry in the browser's history has a number of its own, so
 * one that someone goes back to is found by that.
 * @param {number} entry  the one on screen
 */
export function createTrail(entry) {
  const left = new Map();
  return {
    /**
     * Someone goes from the page on screen to another.
     * @param {object|null} position  how it is left; null when no site is open
     * @param {number} to
     * @returns {object|null}  how the other one was left, if it was there before
     */
    follow(position, to) {
      if (position) left.set(entry, position);
      entry = to;
      return left.get(to) ?? null;
    },
    /** Another site is open. Its pages have the same addresses, and nothing else in common. */
    clear: () => left.clear(),
  };
}

/** @param {Position} position */
export function putBack(root, { top, across, map, open }) {
  // What is open decides how long the page is, so that comes first.
  for (const fold of folds(root)) if (fold.id in open) fold.open = open[fold.id];
  tables(root).forEach((table, i) => (table.scrollLeft = across[i] ?? 0));
  if (map) root.querySelector('.map-frame')?.scrollTo({ ...map, behavior: 'instant' });
  scroller(root).scrollTop = top;
}

/**
 * Hold on to what is at the top of what can be seen, to put it back there. A phone that is
 * unfolded or turned gives everything another width, and something else scrolls then, so a
 * number of pixels would say nothing.
 * @returns {(() => void)|null}  null at the top of a page, which is where that stays
 */
export function holdTop(root) {
  const page = root.querySelector('.page');
  if (!page || !scroller(root).scrollTop) return null;
  const line = () => root.querySelector('.topbar').getBoundingClientRect().bottom;
  const { left, width } = page.getBoundingClientRect();
  for (let y = line() + 1; y < innerHeight; y += 12) {
    let element = document.elementFromPoint(left + width / 4, y);
    // Not the space between two things, and not what sticks to the window.
    if (!page.contains(element) || element.closest('thead, .port-panel')) continue;
    if (element.matches('.page, .columns')) continue;
    const { top, height } = element.getBoundingClientRect();
    const gone = (line() - top) / height;
    return () => {
      let now = element.getBoundingClientRect();
      while (!now.height) {
        element = element.parentElement; // a column can be hidden, and its row is there
        if (!element) return; // the page has been drawn again since
        now = element.getBoundingClientRect();
      }
      scroller(root).scrollTop += now.top + gone * now.height - line();
    };
  }
  return null;
}
