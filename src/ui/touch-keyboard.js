/**
 * The keyboard on the screen of a phone. It covers the bottom of the page without making the
 * page any shorter. What sits down there, the search field or a dialog, moves above it.
 *
 * A phone also slides the page up when it takes the field that is being typed in to be hidden,
 * and leaves it there when the keyboard goes. The page is then somewhere else than before, and
 * in Safari a tap goes to what was there until then. Whatever moves by itself does not need
 * that, so the page is put back.
 */

/**
 * @param {{scale: number, height: number, offsetTop: number}} seen
 *   the part of the window that can be seen, which is what a browser calls visualViewport
 * @param {number} height   how high the window is
 * @param {boolean} moves   whether what is being typed in moves above the keyboard by itself
 * @returns {{covered: number, slid: boolean}}
 *   how much of the bottom is covered, and whether the page was slid up and has to go back
 */
export function underKeyboard(seen, height, moves) {
  // Someone who zoomed in sees a part of the window as well, and moves it as they like.
  if (seen.scale > 1.01) return { covered: 0, slid: false };
  const slid = moves && seen.offsetTop > 0;
  const covered = height - seen.height - (slid ? 0 : seen.offsetTop);
  return { covered: Math.max(0, Math.round(covered)), slid };
}
