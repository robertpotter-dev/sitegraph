/**
 * Keeping the keyboard where it was.
 *
 * A redraw replaces every element, so the control that had the keyboard is gone even when the
 * page looks the same. It is remembered by what it is for, which stays the same, and found
 * again afterwards. Once that is done, as when a cable has been unplugged, the keyboard goes
 * to the part of the page it was in. It is never left nowhere: the next Tab would then start
 * at the top of the window again.
 */

const CONTROL = 'a[href], button, input, select, textarea, summary';

/** What can take the keyboard without being a control: the page itself and its sections. */
const PART = '[id][tabindex="-1"]';

/**
 * What a control is for, going by its markup. Its label can be on many others: "Edit". One with
 * data-next settles a thing in a list of them, and stands for whatever is in that place next.
 */
export function purposeOf(element) {
  if (element.id) return `#${element.id}`;
  if ('next' in /** @type {HTMLElement} */ (element).dataset) return 'next';
  const tells = (name) => /^(data-.+|href|name|type|popovertarget|aria-controls)$/.test(name);
  const words = element.getAttributeNames().filter(tells);
  return [element.localName, ...words.map((name) => `${name}=${element.getAttribute(name)}`)].join(
    ' ',
  );
}

const alike = (part, purpose) =>
  [...part.querySelectorAll(CONTROL)].filter((element) => purposeOf(element) === purpose);

/**
 * Where something is on the page, in words that still hold once the page is drawn again.
 * @typedef {object} Spot
 * @property {string} purpose
 * @property {number} nth      which one it is of those in the same part with that purpose
 * @property {string[]} parts  ids of the parts it is in, the nearest first
 * @property {{text: string, from: number, to: number}|null} typed
 *   what is typed in a text field, and where the caret is
 */

/**
 * @param {Element|null} element  what has the keyboard
 * @returns {Spot|null}  null when nothing has it
 */
export function spotOf(element) {
  if (!element || element.localName === 'body') return null;
  const parts = [];
  for (let part = element.closest(PART); part; part = part.parentElement?.closest(PART))
    parts.push(part);
  const purpose = purposeOf(element);
  const among = alike(parts[0] ?? element.ownerDocument, purpose);
  const { value, selectionStart, selectionEnd } = /** @type {HTMLInputElement} */ (element);
  return {
    purpose,
    nth: Math.max(0, among.indexOf(element)),
    parts: parts.map(({ id }) => id),
    typed:
      typeof selectionStart === 'number'
        ? { text: value, from: selectionStart, to: selectionEnd }
        : null,
  };
}

/**
 * Where the keyboard can go on the page as it is now, the best place first.
 * @param {Spot|null} spot
 * @param {Document} [page]
 * @returns {HTMLElement[]}
 */
export function placesFor(spot, page = document) {
  const places = [];
  const lookIn = (part) => {
    const found = alike(part, spot.purpose);
    if (found.length) places.push(found[spot.nth] ?? found.at(-1));
  };
  for (const id of spot?.parts ?? []) {
    const part = page.getElementById(id);
    if (!part) continue;
    lookIn(part);
    places.push(part);
  }
  if (spot && !spot.parts.length) lookIn(page);
  return [...places, page.getElementById('main')].filter(Boolean);
}

/**
 * Give the keyboard to the first of these that takes it. One that is hidden or switched off
 * does not.
 * @param {(HTMLElement|null)[]} elements
 * @returns {HTMLElement|null}  what has it now
 */
export function focusFirst(elements, page = document) {
  for (const element of elements) {
    element?.focus({ preventScroll: true });
    if (element && page.activeElement === element) return element;
  }
  return null;
}

/**
 * Give the keyboard to a button or a link that is clicked. Safari does not do that, and gives
 * it to the section around the button. That is what would have it again when the dialog that
 * the button opens is closed.
 * @param {MouseEvent} event
 */
export function focusClicked({ target, detail }, page = document) {
  const control = /** @type {Element} */ (target).closest('a[href], button, summary');
  // Without a pointer there is no need to: then it was pressed with the keyboard, or by code.
  if (detail && control && !control.contains(page.activeElement)) focusFirst([control], page);
}

/**
 * Keep the ring that shows where the keyboard is for those who use one. Browsers do that too,
 * but Safari also draws it when a dialog was closed with a tap. The stylesheet does the rest.
 */
export function watchForKeys(page = document) {
  const note = (pointed) => () => page.documentElement.toggleAttribute('data-pointed', pointed);
  page.addEventListener('pointerdown', note(true), true);
  page.addEventListener('keydown', note(false), true);
}

/** Give the keyboard back to a spot, or else to what is nearest to it. */
export function focusOn(spot) {
  const element = /** @type {HTMLInputElement} */ (focusFirst(placesFor(spot)));
  if (!spot?.typed || !element || purposeOf(element) !== spot.purpose) return;
  const { text, from, to } = spot.typed;
  if (element.value !== text) element.value = text;
  element.setSelectionRange(from, to);
}

/**
 * Where a key leads among things that are set in rows, such as the ports of a device: along
 * them with the arrows to the side, to the next row with the others, to the ends with Home
 * and End.
 * @param {{left: number, top: number}[]} boxes  where they are, in their order
 * @param {number} at   which one has the keyboard
 * @param {string} key  as the event names it
 * @returns {number|null}  which one gets it, or null when the key is for something else
 */
export function arrowTo(boxes, at, key) {
  const last = boxes.length - 1;
  const along = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: last }[key];
  if (along !== undefined) return Math.min(last, Math.max(0, along));
  const down = { ArrowUp: -1, ArrowDown: 1 }[key];
  if (!down) return null;
  const rows = [...new Set(boxes.map(({ top }) => top))].sort((a, b) => a - b);
  const row = rows[rows.indexOf(boxes[at].top) + down];
  const across = (i) => Math.abs(boxes[i].left - boxes[at].left);
  const inRow = [...boxes.keys()].filter((i) => boxes[i].top === row);
  return inRow.sort((a, b) => across(a) - across(b))[0] ?? at;
}
