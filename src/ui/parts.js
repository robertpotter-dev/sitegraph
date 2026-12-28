/** Small pieces of markup and text shared by several views. */

import { html } from './html.js';
import { isNone } from '../core/advisories.js';
import { nodeType } from '../core/schema.js';
import { lower, plural } from '../core/words.js';

export { lower, plural };

/** Inline icons, drawn on a 16-unit grid with the current text color. */
const PATHS = {
  overview: 'M2.5 2.5h4.5v5h-4.5zM9 2.5h4.5v3H9zM9 7.5h4.5v6H9zM2.5 9.5h4.5v4h-4.5z',
  devices: 'M2.5 3.5h11v7h-11zM6 13.5h4M8 10.5v3',
  places:
    'M8 14s4.5-4.2 4.5-7.5a4.5 4.5 0 0 0-9 0C3.5 9.8 8 14 8 14zM8 8.2a1.7 1.7 0 1 0 0-3.4 1.7 1.7 0 0 0 0 3.4z',
  networks: 'M8 2.5v3M3.5 13.5v-3h9v3M8 8.5v2M6.5 5.5h3v3h-3zM2 13.5h3M6.5 13.5h3M11 13.5h3',
  cabling: 'M3 3.5v3a2 2 0 0 0 2 2h6a2 2 0 0 1 2 2v2M1.5 3.5h3M11.5 12.5h3',
  people: 'M8 8a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM3 13.5c.4-2.4 2.4-3.5 5-3.5s4.6 1.1 5 3.5',
  map: 'M8 2.5v3M8 5.5H4v3M8 5.5h4v3M2.5 8.5h3v3h-3zM10.5 8.5h3v3h-3zM6.5 1h3v1.5h-3z',
  checks: 'M3 8.5l3 3 7-7',
  history: 'M8 4.5V8l2.5 1.5M2.5 8a5.5 5.5 0 1 0 1.6-3.9M2.5 2.5v2h2',
  export: 'M8 10V2.5M5 5.5l3-3 3 3M2.5 9v4.5h11V9',
  fields: 'M2.5 2.5h5.2l5.8 5.8-5.2 5.2-5.8-5.8zM5.4 4.6a.8.8 0 1 0 0 1.6.8.8 0 0 0 0-1.6z',
  search: 'M7 11.5a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9zM10.5 10.5l3 3',
  plus: 'M8 3v10M3 8h10',
  minus: 'M3 8h10',
  edit: 'M10.5 2.5l3 3L6 13H3v-3zM8.5 4.5l3 3',
  back: 'M9.5 3.5L5 8l4.5 4.5',
  theme: 'M8 2.5a5.5 5.5 0 1 0 0 11a5.5 5.5 0 1 0 0-11z',
  undo: 'M5.5 3.5l-3 3 3 3M2.5 6.5h7a3.5 3.5 0 0 1 0 7H6',
  redo: 'M10.5 3.5l3 3-3 3M13.5 6.5h-7a3.5 3.5 0 0 0 0 7H10',
  close: 'M4 4l8 8M12 4l-8 8',
  columns: 'M2.5 3.5h11v9h-11zM6.2 3.5v9M9.8 3.5v9',
  copy: 'M5.5 5.5h8v8h-8zM10.5 5.5v-3h-8v8h3',
  up: 'M8 13V3.5M4.5 7L8 3.5 11.5 7',
  down: 'M8 3v9.5M4.5 9L8 12.5 11.5 9',
  sort: 'M4.5 6L8 2.5 11.5 6M4.5 10L8 13.5 11.5 10',
  filter: 'M2.5 3.5h11l-4.25 5v4l-2.5 1v-5z',
  menu: 'M2.5 4.5h11M2.5 8h11M2.5 11.5h11',
};

/** Parts of an icon that are filled rather than outlined. */
const FILLS = {
  theme: 'M8 2.5a5.5 5.5 0 0 0 0 11z', // the dark half of the disc
};

export function icon(name) {
  return html`<svg class="icon" viewBox="0 0 16 16" aria-hidden="true">
    ${FILLS[name] ? html`<path class="solid" d="${FILLS[name]}" />` : ''}
    <path d="${PATHS[name]}" />
  </svg>`;
}

/**
 * A value as text. The rules hold every field of a record to its kind, but not what a file
 * says about the site: anything can be in there, and is shown the way the file has it.
 */
export function asText(value) {
  if (value === undefined || value === null) return '';
  return typeof value === 'object' ? JSON.stringify(value) : String(value);
}

/**
 * What a field takes down exactly as it is typed. A phone starts a line with a capital and
 * corrects what it takes for a mistake, which makes another name of p24 or idf1-sw2.
 */
export const asTyped = html`autocomplete="off" autocapitalize="none" autocorrect="off"
spellcheck="false"`;

/** Link to a record's page. */
export const recordHref = (id) => `#/r/${id}`;

export function recordLink(node, label) {
  return node ? html`<a class="link" href="${recordHref(node.id)}">${label ?? node.name}</a>` : '';
}

/**
 * Where the ending of a name starts that is still shown when there is no room for all of it. It
 * is at the start of a word if there is one nearby, so that "Main Building › Server Room" ends in
 * "Server Room" and not in "rver Room", or where a number starts, so that GigabitEthernet1/0/24
 * ends in 1/0/24. A short name keeps a shorter ending, so that some of its start is left.
 */
export function endingOf(name, keep = 8) {
  const best = Math.min(keep, Math.floor(name.length / 3));
  if (best < 2) return name.length;
  const most = Math.min(keep + 2, name.length / 2);
  const sizes = [...name.matchAll(/(?<=\s)[^\s›]|(?<=[a-z])\d(?=.{3})/gi)]
    .map(({ index }) => name.length - index)
    .filter((size) => size <= most)
    .sort((a, b) => Math.abs(a - best) - Math.abs(b - best));
  return name.length - (sizes[0] ?? best);
}

/**
 * The inside of a name that shortens the way Finder shortens a file name: when there is
 * not room for all of it the middle goes, so the start and the end both stay readable.
 * The browser does the cutting as the space changes. Put it in an element with class
 * "mid" and give that element the whole text as its title.
 */
export function cut(text, keep = 8) {
  const value = String(text ?? '');
  const at = endingOf(value, keep);
  if (value.length < 2 * keep || at === value.length)
    return html`<span class="mid-a">${value}</span>`;
  // Two pieces are not one name to a screen reader, to copy, or to find in the page. So the
  // whole name is there as well, for those, and the pieces are only for the eye.
  return html`<span class="sr-only">${value}</span
    ><span class="mid-a" aria-hidden="true">${value.slice(0, at)}</span
    ><span class="mid-b" aria-hidden="true">${value.slice(at)}</span>`;
}

/** Text that shortens in the middle when it does not fit. */
export function mid(text, keep) {
  return text ? html`<span class="mid" title="${text}">${cut(text, keep)}</span>` : '';
}

/** A link to a record whose name shortens in the middle when it does not fit. */
export function midLink(node, keep) {
  return node
    ? html`<a class="link mid" href="${recordHref(node.id)}" title="${node.name}"
        >${cut(node.name, keep)}</a
      >`
    : '';
}

/** A device's first address, and a count of the rest so every row stays one line tall. */
export const addressCell = (addresses, fallback = '') =>
  addresses.length
    ? html`<span title="${addresses.join(', ')}"
        >${addresses[0]}${addresses.length > 1 ? html` <span class="muted">+${addresses.length - 1}</span>` : ''}</span
      >`
    : html`<span class="muted">${fallback}</span>`;

/**
 * "in p3 · out p1". What does not fit goes on in the next line, but never halfway a part, and
 * no line starts with a dot.
 */
export const dotted = (parts) =>
  parts
    .filter(Boolean)
    .map(
      (part, i, { length }) =>
        html`${i > 0 && ' '}<span class="part">${part}${i + 1 < length && ' ·'}</span>`,
    );

/** What each color of a drawing means: [class of the square, what it is]. */
export const legend = (keys) =>
  html`<p class="legend">
    ${keys.map(([name, label]) => html`<span><span class="key ${name}"></span>${label}</span> `)}
  </p>`;

/** A device role, shown as a quiet tag colored by what the role does. */
export function roleTag(idx, device) {
  const role = idx.role(device);
  const tone = role.behavior.gateway
    ? 'red'
    : role.behavior.generatesPorts
      ? 'amber'
      : role.class === 'infrastructure'
        ? 'violet'
        : 'blue';
  return html`<span class="tag tag-${tone}">${role.label}</span>`;
}

export const typeLabel = (node) => nodeType(node.type)?.label ?? node.type;

/** Who a circuit is from, unless its name says that already. */
export const providerOf = ({ name, attrs: { provider = '' } }) =>
  lower(provider) === lower(name) ? '' : provider;

/** What a device is called on the network, unless its name says that already. */
export const hostnameOf = ({ name, attrs: { hostname = '' } }) =>
  isNone(hostname) || hostname.trim().toLowerCase() === name.toLowerCase() ? '' : hostname;

/** What a record is in, from the outside in: its locations, then its rack and the unit there. */
function stepsTo(idx, id) {
  const { location, rack, rackU } = idx.placeOf(id);
  const steps = (location ? idx.locationPath(location.id) : []).map((node) => ({ node, unit: '' }));
  if (rack) steps.push({ node: rack, unit: rackU ? ` U${rackU}` : '' });
  return steps;
}

/** With a name of its own where the label alone does not say what it is about. */
export const button = (label, action, data = {}, tone = '', name = '') =>
  html`<button
    type="button"
    class="btn ${tone}"
    data-action="${action}"
    ${Object.entries(data).map(([key, value]) => html` data-${key}="${value}"`)}
    ${name ? html`aria-label="${name}"` : ''}
  >
    ${label}
  </button>`;

/** "Main Building › Server Room", for any record that has a place. */
export const placeText = (idx, id) =>
  stepsTo(idx, id)
    .map(({ node, unit }) => node.name + unit)
    .join(' › ');

/** The same, with a link to each place in it. */
export const placeLinks = (idx, id) =>
  stepsTo(idx, id).map(({ node, unit }, i) => html`${i > 0 && ' › '}${recordLink(node)}${unit}`);

/** How many there are of something, by its label: "2 switches", "1 server", "3 NVRs". */
export function counted(count, label) {
  const one = lower(label);
  const stem = one.replace(/([^aeiou])y$/, '$1ie').replace(/(s|x|z|ch|sh)$/i, '$1e');
  return plural(count, one, `${stem}s`);
}

/** Text that can go on in a new line after an @, rather than in the middle of a word. */
export const breakable = (text) =>
  String(text)
    .split(/(?<=@)/)
    .map((part, i) => html`${i > 0 && html`<wbr />`}${part}`);

/**
 * Something that people take over into another program, with a button that copies it.
 * @param {string} text
 * @param {any} [shown]  the way it stands on the page, such as a link
 */
export const copyable = (text, shown = breakable(text)) =>
  html`<span class="copyable"
    ><span>${shown}</span
    ><button
      type="button"
      class="copy"
      data-action="copy"
      data-text="${text}"
      aria-label="Copy ${text}"
      title="Copy ${text}"
    >
      ${icon('copy')}
    </button></span
  >`;

/** "3 days ago", coarse on purpose. */
export function ago(iso) {
  const seconds = (Date.now() - Date.parse(iso)) / 1000;
  if (!Number.isFinite(seconds)) return '';
  const steps = [
    [60, 'second'],
    [60, 'minute'],
    [24, 'hour'],
    [30, 'day'],
    [12, 'month'],
    [Infinity, 'year'],
  ];
  let value = Math.max(0, seconds);
  for (const [size, unit] of steps) {
    if (value < size) {
      const whole = Math.floor(value);
      return unit === 'second' ? 'just now' : `${plural(whole, unit)} ago`;
    }
    value /= size;
  }
  return '';
}

/**
 * The top of every page. What can be done with all of it is at the right end of the first
 * line, so that a button is in the same spot wherever someone goes. The main one is the last.
 * @param {any} title
 * @param {object} [more]
 * @param {{href: string, label: string}} [more.up]  the list that a record is in
 * @param {boolean} [more.mono]
 * @param {any} [more.sub]      a line under the title
 * @param {any} [more.tools]    fields that narrow the page down
 * @param {any} [more.actions]
 */
export function pageHead(title, { up, mono, sub, tools, actions } = {}) {
  return html`<header class="page-head">
    ${up ? html`<a class="up" href="${up.href}">${icon('back')}${up.label}</a>` : ''}
    <h1 class="${mono ? 'mono' : ''}">${title}</h1>
    ${sub ? html`<p class="sub">${sub}</p>` : ''}
    ${tools ? html`<div class="filters">${tools}</div>` : ''}
    ${actions ? html`<div class="actions">${actions}</div>` : ''}
  </header>`;
}

/** An empty state: what this space is for and the one thing to do next. */
export function empty(title, body, action) {
  return html`<div class="empty">
    <h2>${title}</h2>
    <p>${body}</p>
    ${action}
  </div>`;
}
