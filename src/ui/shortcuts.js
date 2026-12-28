/**
 * What a key press asks for, given what is on screen. It is kept apart from the page so
 * that it can be tested without one.
 */

/** What to press with a letter, as this computer's keyboard has it: ⌘K, or Ctrl K. */
export const pressed = (letter, platform = navigator.platform) =>
  /^(Mac|iP)/.test(platform) ? `⌘${letter}` : `Ctrl ${letter}`;

/**
 * @param {{key?: string, metaKey?: boolean, ctrlKey?: boolean, shiftKey?: boolean}} press
 * @param {object} screen
 * @param {boolean} [screen.site]                  a site is open
 * @param {boolean} [screen.menu]                  the menu lies over the page
 * @param {boolean} [screen.search]                the search field is open
 * @param {'form'|'palette'|null} [screen.dialog]  what lies over everything else
 * @param {boolean} [screen.typing]                the key went to a field
 * @returns {'close-menu'|'close-search'|'palette'|'save'|'finish-first'|'undo'|'redo'|'nothing'|null}
 *   'finish-first' for a save while a form is open: what is typed there is not in the site
 *   yet, so "Saved" would not be true of it. 'nothing' when the key is ours but has nothing
 *   to do, and null when it belongs to the browser
 */
export function shortcut(press, { site, menu, search, dialog, typing }) {
  const key = String(press.key ?? '').toLowerCase(); // filling in a form can send no key at all
  if (key === 'escape') {
    if (dialog) return null; // the dialog closes itself
    return menu ? 'close-menu' : search ? 'close-search' : null;
  }
  if (!press.metaKey && !press.ctrlKey) return null;
  if (key === 'k') return dialog ? 'nothing' : 'palette';
  if (key === 's' && site) return dialog === 'form' ? 'finish-first' : 'save';
  if (key === 'z' && site && !dialog && !typing) return press.shiftKey ? 'redo' : 'undo';
  return null;
}
