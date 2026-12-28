/**
 * Search across the whole site.
 *
 * One query is matched against every record and cable, by every field they have. A list page
 * (devices, cabling, people) narrows in place to what matched; any other page is replaced by
 * the matches grouped by section, and ⌘K shows the best of each section in a short list.
 * Nothing here changes the document: it only decides what to show.
 */

import { html } from '../html.js';
import {
  asTyped,
  empty,
  icon,
  pageHead,
  placeText,
  plural,
  recordHref,
  typeLabel,
} from '../parts.js';
import { filledIn } from '../../core/fields.js';
import { inOrder } from '../../core/graph.js';
import { PHONE_NUMBERS } from '../../core/schema.js';

/** The sections a match can belong to, in the order they are shown. */
export const SECTIONS = [
  ['devices', 'Devices', 'device', 'devices'],
  ['places', 'Places', 'place', 'places'],
  ['networks', 'Networks', 'network, address or circuit', 'networks, addresses and circuits'],
  ['cabling', 'Cabling', 'cable', 'cables'],
  ['ports', 'Ports', 'port', 'ports'],
  ['people', 'People', 'person', 'people'],
];

/** Sections whose own page is a list that can narrow in place. */
export const LISTS = new Set(['devices', 'cabling', 'people']);

const SECTION_OF = {
  device: 'devices',
  location: 'places',
  rack: 'places',
  patch_panel: 'places',
  prefix: 'networks',
  ip_address: 'networks',
  circuit: 'networks',
  connected_to: 'cabling',
  interface: 'ports',
  person: 'people',
};

/** How many matches each section shows before "Show all": on the page, and in the short list. */
const PREVIEW = 3;
const SHORTLIST = 6;

const wordsOf = (query) => query.toLowerCase().split(/\s+/).filter(Boolean);
const holds = (text, word) => String(text).toLowerCase().includes(word);

/**
 * What a search goes by, for one record or cable.
 * @typedef {object} Entry
 * @property {string} title
 * @property {string} about              a short line that tells it apart from its neighbors
 * @property {[string, string][]} own    label and text of everything it says about itself;
 *   no label for what its title and the line under it show already
 * @property {string[]} [names]          what else it is called, such as the address of a device
 * @property {string[]} [around]         names it goes by together with its own, like that of
 *   the device a port is on
 */

/** The numbers a phone is known by. */
const numbersIn = (attrs) => PHONE_NUMBERS.map(({ key }) => attrs[key]).filter(Boolean);

/** @returns {Entry} */
function entryOf(idx, record) {
  const own = filledIn(idx.doc, record)
    // Nearly every port is in access mode, so that says nothing to find one by.
    .filter(({ key }) => !(key === 'portMode' && record.attrs.portMode === 'access'))
    .map(({ label, text }) => [label, text]);
  const place = () => placeText(idx, record.id);
  const words = (...parts) => parts.filter(Boolean).join(' · ') || typeLabel(record);
  /** @returns {Entry} */
  const entry = (about, more = [], around = []) => ({
    title: record.name,
    about,
    own: [['', record.name], ...own, ...more.filter(([, text]) => text)],
    around,
  });
  switch (record.type) {
    case 'device': {
      const addresses = idx.ipsOf(record.id).map((ip) => ip.name);
      return {
        ...entry(words(idx.role(record).label, place()), [
          ['Address', addresses.join(', ')],
          ['DHCP network', idx.target(record.id, 'leases_from')?.name],
          ['Used by', idx.userOf(record.id)?.name],
          ['Place', place()],
        ]),
        names: [record.attrs.hostname, ...numbersIn(record.attrs), ...addresses].filter(Boolean),
      };
    }
    case 'person':
      return {
        ...entry(words(record.attrs.title, record.attrs.department), [
          ...PHONE_NUMBERS.map(({ key, label }) => [label, idx.numbersOf(record.id, key)]),
          ['Place', place()],
        ]),
        names: idx.phonesOf(record.id).flatMap(({ attrs }) => numbersIn(attrs)),
      };
    case 'interface': {
      const device = idx.ownerOf(record.id);
      const link = idx.linkOf(record.id);
      const [circuit] = idx.sources(record.id, 'terminated_at');
      const about = link
        ? `Cabled to ${link.device.name} ${link.port.name}`
        : circuit
          ? `Circuit ${circuit.name}`
          : 'Free';
      return { ...entry(about, [], [device.name]), title: `${device.name} ${record.name}` };
    }
    case 'ip_address': {
      const holder = idx.holderOf(record.id);
      const about = holder ? `Assigned to ${holder.name}` : 'Not assigned to anything';
      return entry(about, [], holder ? [holder.name] : []);
    }
    case 'connected_to': {
      const ends = [record.from, record.to].map(
        (id) => `${idx.ownerOf(id).name} ${idx.byId.get(id).name}`,
      );
      const { jack, category, length } = record.attrs ?? {};
      return {
        title: ends.join(' to '),
        about: [jack, category, length].filter(Boolean).join(' · ') || 'Cable',
        own: [...ends.map((end) => /** @type {[string, string]} */ (['', end])), ...own],
      };
    }
    case 'prefix':
      return entry(words(record.attrs.description), [['', typeLabel(record)]]);
    case 'circuit':
      return entry(words(record.attrs.provider), [['', typeLabel(record)]]);
    case 'location':
      return entry(words(typeLabel(record), place()), [['', typeLabel(record)]]);
    default:
      return entry(words(typeLabel(record), place()), [
        ['', typeLabel(record)],
        ['Place', place()],
      ]);
  }
}

/** The part of a long text around a word, on one line. */
function excerpt(text, word) {
  const flat = text.replace(/\s+/g, ' ').trim();
  const at = flat.toLowerCase().indexOf(word);
  const from = at > 40 ? flat.lastIndexOf(' ', at - 20) + 1 : 0;
  const some = flat.slice(from, from + 120);
  return `${from ? '…' : ''}${some}${from + 120 < flat.length ? '…' : ''}`;
}

/**
 * Whether an entry matches. Every word of the query has to appear somewhere, in any order,
 * so "printer finance" finds the printers in the finance office. The names around an entry
 * complete a match but do not make one: "core p12" finds that port, while "core" does not
 * list every port of the core switch.
 * @param {string[]} words
 * @param {Entry} entry
 * @returns {string|null}  null when it does not; otherwise the line to show with it, which
 *   is why it matches unless its title says so
 */
function match(words, { title, about, own, around = [] }) {
  const inOwn = (word) => own.find(([, text]) => holds(text, word));
  if (!words.every((word) => inOwn(word) || around.some((name) => holds(name, word)))) return null;
  if (!words.some(inOwn)) return null;
  for (const word of words) {
    if (holds(title, word) || holds(about, word)) continue;
    const [label, text] = inOwn(word) ?? [];
    if (label) return `${label}: ${excerpt(text, word)}`;
  }
  return about;
}

/**
 * How well an entry answers a query: 0 is what is called just that.
 * @param {Entry} entry
 * @param {string[]} words
 */
function rank({ title, names = [] }, words) {
  const query = words.join(' ');
  const text = title.toLowerCase();
  if ([text, ...names.map((name) => name.toLowerCase())].includes(query)) return 0;
  if (text.startsWith(query)) return 1;
  return words.every((word) => text.includes(word)) ? 2 : 3;
}

/**
 * Find everything that matches a query, the best matches of each section first.
 * @returns {{ query: string, total: number,
 *   groups: Record<string, {title: string, line: string, href: string, rank: number}[]>,
 *   ids: Set<string>, cables: Set<object> }}
 */
export function find(idx, query) {
  const words = wordsOf(query);
  const groups = Object.fromEntries(SECTIONS.map(([key]) => [key, []]));
  const ids = new Set();
  const cables = new Set();
  const cabling = idx.doc.edges.filter((edge) => edge.type === 'connected_to');
  for (const record of [...idx.doc.nodes, ...cabling]) {
    const entry = entryOf(idx, record);
    // The id of a record is in the address of its page. Someone can have it from there.
    if (words.length === 1 && record.id === words[0]) entry.own.push(['Id', record.id]);
    const line = match(words, entry);
    if (line === null) continue;
    if (record.id) ids.add(record.id);
    else cables.add(record);
    groups[SECTION_OF[record.type]].push({
      title: entry.title,
      line,
      href: recordHref(record.id ?? record.from),
      rank: rank(entry, words),
    });
  }
  for (const list of Object.values(groups))
    list.sort((a, b) => a.rank - b.rank || inOrder(a.title, b.title));
  const total = Object.values(groups).reduce((sum, list) => sum + list.length, 0);
  return { query: query.trim(), total, groups, ids, cables };
}

/**
 * The short list under ⌘K: what is called just what was typed, then the commands that match,
 * then the best matches of each section.
 * @param {import('../../core/graph.js').Index | null} idx
 * @param {{label: string, hint?: string, run: () => void}[]} commands
 * @param {string} query
 * @returns {{results: {label: string, hint: string, run?: () => void, href?: string}[],
 *   total: number, shown: number}}  how many records match, and how many of them it lists
 */
export function shortlist(idx, commands, query) {
  const words = wordsOf(query);
  const orders = commands
    .filter(({ label }) => words.every((word) => holds(label, word)))
    .map(({ label, hint = 'Command', run }) => ({ label, hint, run }));
  if (!idx || !words.length) return { results: orders, total: 0, shown: 0 };
  const { groups, total } = find(idx, query);
  const best = SECTIONS.flatMap(([key]) => groups[key].slice(0, SHORTLIST));
  const as = ({ title, line, href }) => ({ label: title, hint: line, href });
  const meant = best.filter((item) => item.rank === 0);
  const others = best.filter((item) => item.rank > 0);
  return {
    results: [...meant.map(as), ...orders, ...others.map(as)],
    total,
    shown: best.length,
  };
}

/** Where a search is looking: one list narrowed in place, one section, or everything. */
export function scopeOf(search, view) {
  return search.scope ?? (LISTS.has(view) ? view : 'all');
}

/** The row of choices under the top bar: everything, or one section that has matches. */
export function scopeChips(found, scope) {
  const chip = (key, label, count) =>
    html`<button
      type="button"
      class="chip"
      data-action="search-scope"
      data-scope="${key}"
      aria-pressed="${key === scope ? 'true' : 'false'}"
    >
      ${label} ${count}
    </button>`;
  return html`<div class="scopes" role="group" aria-label="Where to look">
    ${chip('all', 'All', found.total)}
    ${SECTIONS.filter(([key]) => found.groups[key].length).map(([key, label]) => chip(key, label, found.groups[key].length))}
  </div>`;
}

/** The matches grouped by section, shown on any page that is not itself a list. */
export function searchPage(found, scope) {
  const shown = SECTIONS.filter(
    ([key]) => found.groups[key].length && (scope === 'all' || scope === key),
  );
  const result = (item) =>
    html`<li>
      <a class="result" href="${item.href}">
        <strong>${item.title}</strong>
        <span class="muted">${item.line}</span>
      </a>
    </li>`;
  return html`<div class="page">
    ${pageHead('Search', {
      sub: `${plural(found.total, 'match', 'matches')} for “${found.query}” across the site`,
    })}
    ${
      found.total
        ? shown.map(([key, label, one, many]) => {
            const list = found.groups[key];
            const some = scope === 'all' ? list.slice(0, PREVIEW) : list;
            return html`<section class="sheet">
              <header class="sheet-head">
                <h2 class="eyebrow">${label} · ${list.length}</h2>
              </header>
              <ul class="results">
                ${some.map(result)}
              </ul>
              ${
                some.length < list.length
                  ? html`<button
                      type="button"
                      class="btn btn-quiet"
                      data-action="search-scope"
                      data-scope="${key}"
                    >
                      Show all ${plural(list.length, one, many)}
                    </button>`
                  : ''
              }
            </section>`;
          })
        : empty(
            `Nothing matches “${found.query}”`,
            'Try part of a name, an address, a serial number or a wall jack.',
            html`<button type="button" class="btn" data-action="search-clear">
              Clear search
            </button>`,
          )
    }
  </div>`;
}

/** The search field at the bottom of the page while a search is open. */
export function searchBar(search, found) {
  return html`<form class="searchbar" data-form="search" role="search">
    <label class="searchbar-field">
      ${icon('search')}
      <span class="sr-only">Search the whole site</span>
      <input
        id="site-search"
        type="search"
        placeholder="Search the site"
        value="${search.query}"
        data-search
        enterkeyhint="search"
        ${asTyped}
      />
      ${found ? html`<span class="searchbar-count">${plural(found.total, 'match', 'matches')}</span>` : ''}
      <button
        type="button"
        class="btn btn-quiet icon-btn"
        data-action="search-close"
        aria-label="Close search"
      >
        ${icon('close')}
      </button>
    </label>
  </form>`;
}
