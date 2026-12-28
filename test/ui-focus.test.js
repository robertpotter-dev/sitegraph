/**
 * Getting around with the keyboard: it stays where it was when the page is drawn again, and
 * every link leads to something.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { advisories } from '../src/core/advisories.js';
import { index } from '../src/core/graph.js';
import { arrowTo, focusFirst, placesFor, purposeOf, spotOf } from '../src/ui/focus.js';
import { routeOf } from '../src/ui/sections.js';
import { shell } from '../src/ui/shell.js';
import { checksPage, historyPage } from '../src/ui/views/checks.js';
import { cablingPage, devicesPage, networksPage, peoplePage } from '../src/ui/views/lists.js';
import { definitionsPage } from '../src/ui/views/definitions.js';
import { mapPage } from '../src/ui/views/map.js';
import { overviewPage } from '../src/ui/views/overview.js';
import { placesPage } from '../src/ui/views/places.js';
import { recordPage } from '../src/ui/views/record.js';
import { find, searchPage } from '../src/ui/views/search.js';
import { startPage } from '../src/ui/views/start.js';
import { exportPage } from '../src/ui/views/export.js';
import { everything, named, pageOf, sample } from './helpers.js';

const PAGES = {
  overview: overviewPage,
  devices: devicesPage,
  places: placesPage,
  networks: networksPage,
  cabling: cablingPage,
  people: peoplePage,
  map: mapPage,
  checks: checksPage,
  history: historyPage,
  export: exportPage,
  fields: definitionsPage,
};

/** A page of the app in its frame, as a browser would have it. */
function screen(doc, address, { ui = {}, store = {}, query } = {}) {
  const idx = index(doc);
  const route = routeOf(address);
  const found = query ? find(idx, query) : null;
  const ctx = {
    idx,
    store: { doc, dirty: false, session: [], undoLabel: null, redoLabel: null, ...store },
    workspace: { fileName: 'office.json', fileState: 'asks', copyFailed: false },
    ui: { filters: {}, mapZoom: 1, ...ui },
    route,
    search: query ? { state: { query, scope: 'all' }, found, scope: 'all' } : null,
    found: null,
  };
  const page = found
    ? searchPage(found, 'all')
    : route.view === 'record'
      ? recordPage(ctx, route.id)
      : PAGES[route.view](ctx);
  return pageOf(shell(ctx, page));
}

/** The address of every page there is, with those of a few records of each type. */
const addresses = (doc) => [
  ...Object.keys(PAGES).map((view) => `#/${view}`),
  ...Object.values(Object.groupBy(doc.nodes, ({ type }) => type))
    .flatMap((nodes) => [nodes[0], nodes[nodes.length >> 1], nodes.at(-1)])
    .map((node) => `#/r/${node.id}`),
];

const CONTROLS = 'a[href], button, input, select, textarea, summary';
const wordsOf = (element) =>
  element.attrs['aria-label'] ??
  [element, ...element.querySelectorAll('span, strong, title')].map(({ text }) => text).join(' ');

/** Give the keyboard to the control with this label in one page, and find it in another. */
function after(before, label, now) {
  const control = before.querySelectorAll(CONTROLS).find((one) => wordsOf(one).trim() === label);
  assert.ok(control, `there is a control "${label}"`);
  return focusFirst(placesFor(spotOf(control), now), now);
}

/* ---------- the keyboard ---------- */

test('every control on every page is found again when the page is drawn again', () => {
  for (const doc of [sample(), everything()])
    for (const address of addresses(doc)) {
      const before = screen(doc, address).querySelectorAll(CONTROLS);
      const page = screen(doc, address);
      const now = page.querySelectorAll(CONTROLS);
      before.forEach((control, i) =>
        assert.equal(
          placesFor(spotOf(control), page)[0],
          now[i],
          `${address}: ${wordsOf(control)}`,
        ),
      );
    }
});

test('no two buttons that do different things are taken for one another', () => {
  for (const doc of [sample(), everything()])
    for (const address of addresses(doc)) {
      const known = new Map();
      for (const button of screen(doc, address).querySelectorAll('button')) {
        if ('next' in button.dataset) continue; // it stands for its place in a list, as below
        const part = button.closest('[id][tabindex="-1"]')?.id;
        const purpose = `${part} ${purposeOf(button)}`;
        const words = wordsOf(button).replace(/\s+/g, ' ').trim();
        assert.equal(known.get(purpose) ?? words, words, `${address}: ${purpose}`);
        known.set(purpose, words);
      }
    }
});

test('the keyboard stays with a button whose record was changed', () => {
  const doc = sample();
  const sw = named(doc, 'Core Switch');
  const before = screen(doc, `#/r/${sw.id}`);
  sw.name = 'Core Switch 2';
  sw.attrs.notes = 'Moved to the other rack';
  const now = screen(doc, `#/r/${sw.id}`);
  assert.equal(purposeOf(after(before, 'Edit', now)), purposeOf(after(before, 'Edit', before)));
  // A link in the navigation is not mistaken for one on the page that leads to the same place.
  const devices = after(before, `Devices ${index(doc).ofType('device').length}`, now);
  assert.ok(devices.around.some(({ id }) => id === 'rail'));
});

test('when a button has gone, the keyboard goes to the part of the page it was in', () => {
  const doc = sample();
  const idx = index(doc);
  const sw = named(doc, 'Core Switch');
  const address = `#/r/${sw.id}`;
  const [port] = idx.portsOf(sw.id).filter(({ id }) => idx.linkOf(id));
  const cable = idx.linkOf(port.id).edge;
  const plugged = screen(doc, address, { ui: { port: port.id } });
  const unplugged = structuredClone(doc);
  unplugged.edges = unplugged.edges.filter(
    ({ type, from }) => !(type === 'connected_to' && from === cable.from),
  );
  const now = screen(unplugged, address, { ui: { port: port.id } });
  assert.equal(after(plugged, 'Unplug', now).id, 'part-port');
  assert.equal(after(plugged, 'Edit cable', now).attrs['aria-label'], `Port ${port.name}`);

  // Closing the details of a port goes back to the port.
  const closed = screen(doc, address);
  const back = after(plugged, 'Close port details', closed);
  assert.equal(back.dataset.id, port.id);
  assert.match(back.attrs.class, /^port /);

  const [ip] = idx.ipsOf(sw.id);
  const released = structuredClone(doc);
  released.nodes = released.nodes.filter(({ id }) => id !== ip.id);
  released.edges = released.edges.filter(({ from }) => from !== ip.id);
  assert.equal(after(closed, 'Release', screen(released, address)).id, 'part-addresses');

  const some = screen(doc, '#/history', { store: { undoLabel: 'Added Kiosk' } });
  assert.equal(after(some, 'Undo', screen(doc, '#/history')).id, 'main', 'nothing left to undo');
  assert.equal(after(closed, 'Release', pageOf(startPage({ aside: [] }))).id, 'main');
});

test('when a line of Checks is settled, the keyboard goes on to the next one', () => {
  const doc = sample();
  const lines = () =>
    screen(doc, '#/checks')
      .querySelectorAll('button')
      .filter(({ dataset }) => 'next' in dataset);
  const settle = (line) => {
    const { attrs } = doc.nodes.find(({ id }) => id === line.dataset.id);
    for (const { nodeId, field } of advisories(index(doc)))
      if (nodeId === line.dataset.id) attrs[field] = `EX ${nodeId} ${field}`;
  };
  while (lines().length > 1) {
    const before = screen(doc, '#/checks');
    const [first, second] = lines().map(wordsOf);
    settle(lines()[0]);
    assert.equal(wordsOf(after(before, first, screen(doc, '#/checks'))), second);
  }
  // Nothing comes after the last one, and its part of the page goes with it.
  const before = screen(doc, '#/checks');
  const [last] = lines();
  settle(last);
  assert.equal(after(before, wordsOf(last), screen(doc, '#/checks')).id, 'main');
});

test('a field keeps what is typed in it, and nothing has the keyboard when nothing had it', () => {
  const [field] = screen(sample(), `#/r/${named(sample(), 'Core Switch').id}`).querySelectorAll(
    'input[required]',
  );
  Object.assign(field, { value: '10.50.0.', selectionStart: 8, selectionEnd: 8 });
  assert.deepEqual(spotOf(field).typed, { text: '10.50.0.', from: 8, to: 8 });
  assert.equal(spotOf(null), null);
  assert.equal(spotOf(/** @type {any} */ ({ localName: 'body' })), null);
});

/* ---------- where links lead ---------- */

test('every link leads to a page or a record that is there', () => {
  for (const doc of [sample(), everything()]) {
    const ids = new Set(doc.nodes.map(({ id }) => id));
    const pages = addresses(doc).map((address) => screen(doc, address));
    pages.push(screen(doc, '#/', { query: 'a' }), pageOf(startPage({ aside: [] })));
    for (const page of pages)
      for (const { attrs } of page.querySelectorAll('a[href]')) {
        const { view, id } = routeOf(attrs.href);
        if (view === 'record') assert.ok(ids.has(id), attrs.href);
        else assert.ok(view !== 'overview' || attrs.href === '#/', `${attrs.href} is not a page`);
      }
  }
});

test('what is worth a look on Overview leads to the part of Checks that lists it', () => {
  const doc = sample();
  // More of one kind than a part shows without being asked.
  const { attrs, ...device } = named(doc, 'Showroom AP');
  for (let i = 0; i < 14; i++) {
    const twin = { ...attrs, hostname: 'spare', ipAssignment: 'none' };
    doc.nodes.push({ ...device, id: `spare-${i}`, name: `Spare ${i}`, attrs: twin });
  }
  const links = screen(doc, '#/')
    .querySelectorAll('a[href]')
    .map(({ attrs }) => attrs.href)
    .filter((href) => href.startsWith('#/checks/'));
  assert.deepEqual(links, ['#/checks/duplicate.hostname', '#/checks/missing']);
  const parts = links.map((href) => {
    const { view, id } = routeOf(href);
    assert.equal(view, 'checks');
    return screen(doc, href)
      .querySelectorAll('[id]')
      .find((part) => part.id === `group-${id}`);
  });
  assert.deepEqual(
    parts.map(({ localName }) => localName),
    ['details', 'section'],
  );
  assert.ok('open' in parts[0].attrs, 'though there are many');
});

test('an address that means nothing still shows a page', () => {
  assert.deepEqual(routeOf('#/r/%'), { view: 'record', id: '%' });
  assert.match(String(recordPage({ idx: index(sample()), ui: {} }, '%')), /That record is gone/);
  for (const hash of ['', '#', '#/', '#/r', '#/r/', '#/nothing', '#main', '#/constructor'])
    assert.deepEqual(routeOf(hash), { view: 'overview' }, hash);
});

test('there is one main part on every page, and the way to skip to it stays on the page', () => {
  for (const address of addresses(sample())) {
    const page = screen(sample(), address);
    const mains = page.querySelectorAll('main');
    assert.deepEqual(
      mains.map(({ attrs }) => [attrs.id, attrs.tabindex]),
      [['main', '-1']],
      address,
    );
    const [first] = page.querySelectorAll(CONTROLS);
    assert.equal(wordsOf(first), 'Skip to content');
    assert.equal(first.localName, 'button');
    // What skipping is for: the navigation and the top bar are not in there.
    assert.deepEqual(mains[0].querySelectorAll('[aria-label="Sections"]'), []);
    assert.ok(page.querySelectorAll('nav').length >= 3);
  }
});

test('the arrows go along the ports of a device and from row to row', () => {
  // Two rows of four, and one of two.
  const boxes = Array.from({ length: 10 }, (_, i) => ({ left: (i % 4) * 40, top: 34 * (i >> 2) }));
  const from = (at, key) => arrowTo(boxes, at, key);
  assert.deepEqual([from(1, 'ArrowRight'), from(1, 'ArrowLeft'), from(3, 'ArrowRight')], [2, 0, 4]);
  assert.deepEqual([from(1, 'ArrowDown'), from(5, 'ArrowDown'), from(9, 'ArrowUp')], [5, 9, 5]);
  assert.equal(from(7, 'ArrowDown'), 9, 'the nearest in a shorter row');
  assert.deepEqual([from(5, 'Home'), from(5, 'End')], [0, 9]);
  assert.deepEqual([from(0, 'ArrowLeft'), from(9, 'ArrowRight')], [0, 9], 'it stops at the ends');
  assert.deepEqual([from(2, 'ArrowUp'), from(8, 'ArrowDown')], [2, 8]);
  for (const key of ['Enter', ' ', 'Tab', 'a']) assert.equal(from(3, key), null);
});
