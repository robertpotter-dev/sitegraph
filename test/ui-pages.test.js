/**
 * What the pages around the records say: the first screen, a site with nothing in it yet,
 * the status of the site's file and the messages after a save. And what is kept, or put
 * away, on the way from one page to another.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { blankDocument } from '../src/core/document.js';
import { index } from '../src/core/graph.js';
import { applyAll } from '../src/core/ops.js';
import { addPorts, removeRecord } from '../src/core/plans.js';
import { validate } from '../src/core/validate.js';
import { createStore, UNDO_LIMIT } from '../src/store/store.js';
import { arrivedQuestion, saveMessage, unsavedQuestion, watchOtherTabs } from '../src/ui/saving.js';
import { shell } from '../src/ui/shell.js';
import { arriveAt, closeSearch, freshView, portShown } from '../src/ui/state.js';
import { titleOf } from '../src/ui/sections.js';
import { checksPage, findings, historyPage, WRONG } from '../src/ui/views/checks.js';
import { definitionsPage } from '../src/ui/views/definitions.js';
import { devicesPage, networksPage } from '../src/ui/views/lists.js';
import { mapPage } from '../src/ui/views/map.js';
import { overviewPage } from '../src/ui/views/overview.js';
import { placesPage } from '../src/ui/views/places.js';
import { recordPage } from '../src/ui/views/record.js';
import { startPage } from '../src/ui/views/start.js';
import { exportPage } from '../src/ui/views/export.js';
import { everything, named, network, pageOf, sample, textOf } from './helpers.js';

const store = { session: [], dirty: false, undoLabel: null, redoLabel: null };

/* ---------------------------------- the first screen ---------------------------------- */

test('the first screen says nothing about kept sites when there are none', () => {
  assert.doesNotMatch(String(startPage({ aside: [] })), /start-aside/);
});

test('the first screen shows a kept site that no longer opens, why, and what to do', () => {
  const issues = Array.from({ length: 7 }, (_, i) => `Rule ${i + 1} is broken.`);
  const kept = { name: 'office <1>.json', text: '{}', date: new Date().toISOString(), issues };
  const page = String(startPage({ aside: [kept] }));
  const text = textOf(page);
  assert.match(text, /A site kept in this browser could not be opened/);
  assert.match(text, /Nothing was removed\. Download the copy to keep it, or to correct/);
  assert.match(text, /office <1>\.json just now Rule 1 is broken\./);
  assert.match(text, /Rule 5 is broken\. And 2 more\. Download office <1>\.json Remove/);
  assert.match(page, /data-action="aside-download" data-index="0"/);
  assert.match(page, /data-action="aside-remove"\s+data-index="0"/);
  assert.match(textOf(startPage({ aside: [kept, kept] })), /Sites kept in this browser could not/);
});

/* ---------------------------------- a new site ---------------------------------- */

test('a site with nothing in it says what to do first, and counts nothing', () => {
  const doc = blankDocument('Warehouse');
  const idx = index(doc);
  const page = textOf(overviewPage({ idx, store }));
  assert.match(page, /^Warehouse Edit Add the first device .* Add device$/);
  assert.match(
    textOf(devicesPage({ idx, ui: freshView() })),
    /Add the first device .* Add device$/,
  );
});

test('a site with places and no devices has the same first step', () => {
  const doc = everything();
  doc.nodes = doc.nodes.filter(({ type }) => type === 'location');
  doc.edges = doc.edges.filter(({ from, to }) => from.startsWith('loc-') && to.startsWith('loc-'));
  const page = textOf(overviewPage({ idx: index(doc), store }));
  assert.match(page, /Add the first device/);
});

test('Overview shows whatever a file has for the address and the notes of a site', () => {
  const doc = sample();
  Object.assign(doc.meta.site, { address: { street: '1 Example Road' }, notes: ['Gate <2>', 7] });
  const page = textOf(overviewPage({ idx: index(doc), store }));
  assert.match(page, /\{"street":"1 Example Road"\} Edit \["Gate <2>",7\]/);
});

/* ---------------------------------- the frame around a page ---------------------------------- */

/** What the frame says about the file of a site: the lines under its name, and Save. */
function fileOf(fileState, { dirty = false, copyFailed = false, isShared = false } = {}) {
  const workspace = { fileName: 'office.json', fileState, copyFailed };
  const route = { view: 'overview' };
  const ctx = {
    idx: index(sample()),
    store: { ...store, dirty },
    workspace,
    isShared,
    ui: freshView(),
    route,
  };
  const page = String(shell(ctx, ''));
  const [, block] = /<p class="site-name">[\s\S]*?<\/p>([\s\S]*?)<nav/.exec(page);
  const [, saves, button] = /data-action="save"\s+title="(.*?) \(.*?>([^<]*)</s.exec(page);
  return { says: textOf(block), saves, button: button.trim() };
}

test('a page is called what the menu calls it', () => {
  const idx = index(sample());
  const ctx = { idx, store: { ...store, session: [] }, ui: freshView(), route: {} };
  const called = (page) => /<h1[^>]*>([\s\S]*?)<\/h1>/.exec(String(page))[1].trim();
  for (const [section, draw] of Object.entries({
    places: placesPage,
    networks: networksPage,
    map: mapPage,
    checks: checksPage,
    history: historyPage,
    export: exportPage,
    fields: definitionsPage,
  }))
    assert.equal(called(draw(ctx)), titleOf(section));
  // The other lists count what is in them, by the same name.
  assert.equal(called(devicesPage(ctx)), `${idx.ofType('device').length} devices`);
});

test('Networks says how many addresses are in none of them, and leads to those', () => {
  const doc = sample();
  const draw = (page) =>
    page({ idx: index(doc), ui: freshView(), route: {}, store: { session: [] } });
  assert.doesNotMatch(textOf(draw(networksPage)), /in no network/);
  applyAll(doc, removeRecord(index(doc), named(doc, '10.50.0.0/24').id).ops);
  assert.match(textOf(draw(networksPage)), /5 addresses are in no network yet\. Show them/);
  assert.match(String(draw(networksPage)), /href="#\/checks\/ip\.no-network"/);
  assert.match(
    textOf(draw(checksPage)),
    /Addresses that fit no network ?5 Add the network .*? 10\.50\.0\.\d+ is in none .*? Add network/,
  );
});

/* ---------------------------------- Checks ---------------------------------- */

const checks = (doc, route = {}) => checksPage({ idx: index(doc), route });
/** The groups on Checks: what each is called, whether it is open, and the names of its buttons. */
const groupsOf = (page) => {
  const titles = [...String(page).matchAll(/<summary>([^]*?)<span class="count">/g)];
  return pageOf(page)
    .querySelectorAll('details')
    .map((group, i) => ({
      title: textOf(titles[i][1]),
      isOpen: 'open' in group.attrs,
      lines: group.querySelectorAll('button').map(({ attrs }) => attrs['aria-label']),
    }));
};

test('everything that can look wrong has a title, and says what to do', () => {
  const source = readFileSync(new URL('../src/core/advisories.js', import.meta.url), 'utf8');
  const codes = [
    ...[...source.matchAll(/\bwrong\(\s*'([^']+)'/g)].map(([, code]) => code),
    ...[...source.matchAll(/\bduplicates\('([^']+)'/g)].map(([, field]) => `duplicate.${field}`),
  ];
  assert.deepEqual([...new Set(codes)].sort(), Object.keys(WRONG).sort());
  for (const { title, step } of Object.values(WRONG)) assert.match(`${title}. ${step}`, /\.$/);
});

test('Checks starts with what there is to do, and Overview leads to it', () => {
  const headings = (page) =>
    [...String(page).matchAll(/<h2 class="eyebrow">(.*?)<\/h2>/g)].map(([, title]) => title);
  const overview = (doc) => overviewPage({ idx: index(doc), store });
  const doc = sample();
  assert.deepEqual(headings(checks(doc)), ['Still missing', 'Hard rules']);
  named(doc, 'GM PC 01').attrs.hostname = named(doc, 'Core Switch').attrs.hostname;
  assert.deepEqual(headings(checks(doc)), ['Looks wrong', 'Still missing', 'Hard rules']);
  assert.equal(headings(overview(doc))[0], 'Worth a look');
  const { devices, complete, missing } = findings(index(doc));
  assert.ok(complete > 0 && complete < devices);
  assert.match(textOf(checks(doc)), new RegExp(`Still missing ${complete} of ${devices} devices complete`)); // prettier-ignore
  assert.match(
    textOf(overview(doc)),
    new RegExp(
      `Hostnames used twice ?1 Still missing ?${missing.length} ${complete} of ${devices} devices complete\\.`,
    ),
  );
  // With nothing left to do, both say so.
  const none = network({ devices: {} });
  none.meta.site.address = '1 Example Road';
  Object.assign(none, {
    nodes: sample().nodes.filter(({ type }) => type === 'prefix' || type === 'circuit'),
  });
  for (const { type, attrs } of none.nodes) {
    if (type === 'circuit') Object.assign(attrs, { circuitType: 'sip', circuitId: 'EX-1' });
    else delete attrs.gatewayIp;
  }
  for (const page of [checks(none), overview(none)])
    assert.match(textOf(page), /Worth a look (All checks )?Nothing looks wrong, and nothing is missing\./); // prettier-ignore
  assert.deepEqual(headings(checks(none)), ['Worth a look', 'Hard rules']);
});

test('what is missing is listed by room, with one line for each device', () => {
  const doc = network({
    devices: {
      ...{ 'PC 2': 'desktop', 'PC 10': 'desktop', Switch: 'switch', TV: 'tv' },
      ...{ Laptop: 'laptop', Tablet: 'tablet', Done: 'other' },
    },
    places: { Main: null, Office: 'Main', Closet: 'Main', Annex: null },
    at: { 'PC 2': 'Office', 'PC 10': 'Office', Switch: 'Office', TV: 'Annex', Done: 'Annex' },
    networks: { '10.0.0.0/24': {} },
    leases: { 'PC 2': '10.0.0.0/24', TV: '10.0.0.0/24', Laptop: '10.0.0.0/24' },
  });
  doc.meta.site.address = '1 Example Road';
  named(doc, 'Switch').attrs.hostname = 'none';
  named(doc, 'PC 10').attrs.model = 'P-1'; // is not asked for
  Object.assign(named(doc, 'PC 10').attrs, { ipAssignment: 'dhcp', hostname: 'none' });
  // A laptop goes by the room of whoever carries it around.
  doc.nodes.push({ ...named(doc, 'Annex'), id: 'per-a', type: 'person', name: 'Sam', attrs: {} });
  doc.edges.push({ from: 'per-a', type: 'located_in', to: named(doc, 'Closet').id });
  doc.edges.push({ from: named(doc, 'Laptop').id, type: 'used_by', to: 'per-a' });
  assert.deepEqual(validate(doc), []);
  assert.deepEqual(
    groupsOf(checks(doc)).map(({ title, lines }) => [title, lines]),
    [
      [
        'The site',
        ['Add circuit: The site needs an internet circuit', 'Fill in: 10.0.0.0/24 needs a gateway'],
      ],
      ['No location yet', ['Fill in: Tablet needs a location or a user']],
      ['Annex', ['Fill in: TV needs a MAC address']],
      ['Main › Closet', ['Fill in: Laptop needs a hostname']],
      [
        'Main › Office',
        [
          'Add ports: Switch needs ports', // what the others are plugged into comes first
          'Fill in: PC 2 needs a hostname',
          'Fill in: PC 10 needs a network',
        ],
      ],
    ],
  );
  // The line itself says all that is needed, and the button starts with the first.
  const text = textOf(checks(doc));
  assert.match(text, /PC 10 needs a network and a MAC address Fill in/);
  assert.match(text, /Switch needs ports, a serial number and a model Add ports/);
  assert.match(text, /10\.0\.0\.0\/24 needs a gateway and a DHCP range Fill in/);
  assert.match(text, /1 of 7 devices complete/);
});

test('a long list opens when it is asked for, and a short one is open', () => {
  const rooms = (many) =>
    network({
      devices: Object.fromEntries(
        Array.from({ length: many + 1 }, (_, i) => [i ? `Switch ${i}` : 'AP', i ? 'switch' : 'ap']),
      ),
      places: { Closet: null, Lobby: null },
      at: {
        AP: 'Lobby',
        ...Object.fromEntries(
          Array.from({ length: many }, (_, i) => [`Switch ${i + 1}`, 'Closet']),
        ),
      },
    });
  const open = (doc, id) =>
    groupsOf(checks(doc, { view: 'checks', id }))
      .filter(({ isOpen }) => isOpen)
      .map(({ title }) => title);
  assert.deepEqual(open(rooms(12)), ['The site', 'Closet', 'Lobby']);
  assert.deepEqual(open(rooms(13)), ['The site', 'Lobby']);
  assert.deepEqual(open(rooms(13), 'loc-closet'), ['The site', 'Closet', 'Lobby']);
});

test('the page of a record says what Checks has to say about it, with the same buttons', () => {
  const doc = sample();
  const page = (name) => recordPage({ idx: index(doc), ui: freshView() }, named(doc, name).id);
  const part = (name) =>
    textOf(/<section[^>]*id="part-checks"[^]*?<\/section>/.exec(page(name))?.[0] ?? '');
  assert.equal(part('GM PC 01'), 'Still needs a MAC address Fill in');
  assert.equal(part('ISP Fiber Main'), 'Still needs a circuit ID Fill in');
  named(doc, 'GM PC 01').attrs.mac = '00:1A:2B:3C:4D';
  assert.equal(part('GM PC 01'), 'GM PC 01 has “00:1A:2B:3C:4D” as a MAC address Edit');
  named(doc, 'GM PC 01').attrs.mac = '00:1A:2B:3C:4D:5E';
  assert.equal(part('GM PC 01'), '', 'nothing left to say');
  assert.equal(part('Core Switch'), 'Still needs a serial number and a model Fill in');
});

test('each line has the button that settles it', () => {
  const buttons = (doc) =>
    Object.fromEntries(
      pageOf(checks(doc))
        .querySelectorAll('button')
        .map(({ attrs, dataset: { action, ...data } }) => {
          assert.ok(delete data.next, 'the keyboard goes on from there');
          return [attrs['aria-label'].split(': ')[1], [action, data]];
        }),
    );
  const site = { networks: { '10.0.0.0/24': { gatewayIp: '10.0.0.1' } } };
  const gateway = '10.0.0.0/24 needs a device for its gateway 10.0.0.1';
  // Without any device there is none to give the address to, so the router is what comes next.
  assert.deepEqual(buttons(network({ devices: {}, ...site })), {
    'The site needs an address': ['edit-site', { field: 'address' }],
    'The site needs an internet circuit': ['add', { type: 'circuit', stay: 'yes' }],
    [gateway]: ['add', { type: 'device', role: 'router', address: '10.0.0.1', stay: 'yes' }],
  });
  const doc = network({
    ...{ devices: { Router: 'router', Spare: 'switch', TV: 'tv', Full: 'switch', PC: 'desktop' } },
    ...{ cables: [['Full', 'PC']], circuits: [['Line', 'Router'], ['Backup', null]] },
    addresses: { '192.0.2.9': 'TV' },
    ...site,
  }); // prettier-ignore
  doc.meta.site.address = '1 Example Road';
  applyAll(doc, addPorts(index(doc), 'dev-tv', { count: 1 }).ops);
  const found = buttons(doc);
  assert.deepEqual(found[gateway], ['assign', { address: '10.0.0.1' }]);
  assert.deepEqual(found['Backup needs the port it is plugged into'], [
    ...['edit', { id: 'ckt-backup', field: 'termination' }],
  ]);
  assert.deepEqual(found['TV needs a location'], ['edit', { id: 'dev-tv', field: 'place' }]);
  assert.deepEqual(found['192.0.2.9 is in none of the networks'], [
    ...['add', { type: 'prefix', stay: 'yes' }],
  ]);
  doc.edges.push({ from: 'dev-tv', type: 'located_in', to: 'loc-room' });
  doc.nodes.push({ ...named(doc, 'TV'), id: 'loc-room', type: 'location', name: 'Room', attrs: { locationType: 'room' } }); // prettier-ignore
  assert.deepEqual(buttons(doc)['TV needs a cable'], ['connect', { id: 'dev-tv' }]);
});

test('a circuit that is named after its provider says so once', () => {
  const doc = network({ devices: { Router: 'router' }, circuits: [['Fiber', 'Router']] });
  const said = () =>
    /Fiber (.*?) On Router/.exec(textOf(overviewPage({ idx: index(doc), store })))[1];
  const page = (id) => textOf(recordPage({ idx: index(doc), ui: freshView() }, id));
  assert.equal(said(), 'Example Telecom');
  assert.match(page('ckt-fiber'), /Circuit Example Telecom · Internet/);
  assert.match(page('dev-router'), /Router Fiber Example Telecom · on wan fiber/);
  for (const provider of ['fiber', undefined]) {
    named(doc, 'Fiber').attrs.provider = provider;
    assert.equal(said(), 'Circuit');
    assert.match(page('ckt-fiber'), /Circuit Internet/);
    assert.match(page('dev-router'), /Router Fiber on wan fiber/);
  }
});

test('what a site defines for itself is listed with what it is and how much it is used', () => {
  const doc = everything();
  doc.definitions.fields['my-text'].appliesTo.pop();
  delete doc.edges.find(({ attrs }) => attrs?.custom).attrs.custom['my-text'];
  const page = textOf(definitionsPage({ idx: index(doc) }));
  for (const about of [
    'My integer Whole number, on everything. Filled in 14 times.',
    'My choice One of a list (First choice, Second choice), on everything.',
    'circuits, networks, IP addresses and people. Filled in 13 times.',
    'Badge reader Based on Endpoint. 1 device. Door Edit',
    'Yard 2 locations. Edit',
  ])
    assert.ok(page.includes(about), `${about}\n${page}`);
  const none = textOf(definitionsPage({ idx: index(blankDocument('New')) }));
  assert.match(none, /Add field None yet\. .* Add role None of your own yet\. .* Add kind None/);
});

test('under the name of the site is whether it is saved, and nothing else while all is well', () => {
  for (const state of ['same', 'asks', 'shares', 'downloads']) {
    assert.equal(fileOf(state).says, 'No unsaved changes');
    assert.equal(fileOf(state, { dirty: true }).says, 'Kept in this browser only');
    assert.equal(fileOf(state, { dirty: true, isShared: true }).says, 'Unsaved changes');
  }
  assert.equal(fileOf('unchecked').says, 'Not compared with its file yet Check the file');
  assert.equal(
    fileOf('unchecked', { dirty: true }).says,
    'Kept in this browser only Check the file',
  );
  assert.equal(fileOf('changed').says, 'Its file was changed elsewhere Choose what to keep');
  assert.match(
    fileOf('missing', { dirty: true }).says,
    /not where it was\. Save to write it again/,
  );
  const failed = (state) => fileOf(state, { dirty: true, copyFailed: true }).says;
  assert.equal(failed('same'), 'Unsaved changes This browser could not keep a copy. Save now.');
  assert.match(failed('shares'), /could not keep a copy\. Save now\.$/);
  assert.match(failed('downloads'), /could not keep a copy\. Download now\.$/);
});

test('the button for the file says what it does, and where to when it is pointed at', () => {
  const says = (state) => [fileOf(state).button, fileOf(state).saves];
  assert.deepEqual(says('same'), ['Save', 'Save to office.json']);
  assert.deepEqual(says('asks'), ['Save', 'Choose where to save office.json']);
  assert.deepEqual(says('shares'), ['Save', 'Save or send office.json']);
  assert.deepEqual(says('downloads'), ['Download', 'Download office.json']);
});

test('History says how far back Undo goes', () => {
  const doc = sample();
  const page = textOf(historyPage({ idx: index(doc), store }));
  assert.match(page, new RegExp(`The last ${UNDO_LIMIT} changes can be undone, until the site is`));
});

/* ---------------------------------- from page to page ---------------------------------- */

/** A switch with two ports, and what is plugged into them. */
const twoPorts = () =>
  network({
    devices: { Hub: 'switch', Desk: 'desktop', Till: 'desktop' },
    cables: [
      ['Hub', 'Desk'],
      ['Hub', 'Till'],
    ],
  });

test('the address of a port opens that port, until another is chosen or it is closed', () => {
  const idx = index(twoPorts());
  assert.equal(portShown(idx, 'if-hub-1', undefined), 'if-hub-1');
  assert.equal(portShown(idx, 'if-hub-1', 'if-hub-2'), 'if-hub-2', 'another one was chosen');
  assert.equal(portShown(idx, 'if-hub-1', null), null, 'it was closed');
  assert.equal(portShown(idx, 'dev-hub', undefined), null);
  assert.equal(portShown(idx, 'dev-hub', 'if-hub-1'), 'if-hub-1');
});

test('a device with one port shows what it is cabled to right away', () => {
  const idx = index(twoPorts());
  const ui = freshView();
  assert.equal(portShown(idx, 'dev-desk', ui.port), 'if-desk-1');
  ui.port = null;
  assert.equal(portShown(idx, 'dev-desk', ui.port), null, 'it was closed');
  arriveAt(ui, { view: 'record' });
  assert.equal(portShown(idx, 'dev-till', ui.port), 'if-till-1', 'that was another device');
  assert.equal(portShown(idx, 'dev-till', 'if-hub-2'), 'if-till-1', 'chosen on the last page');
});

test('going back to a device finds its port still open, and a link to a port opens that one', () => {
  const idx = index(twoPorts());
  const ui = freshView();
  const record = { view: 'record' };
  ui.port = 'if-hub-1';
  const { port } = ui;
  arriveAt(ui, record);
  assert.equal(portShown(idx, 'if-hub-2', ui.port), 'if-hub-2', 'a link to another port');
  arriveAt(ui, record, { search: null, port });
  assert.equal(portShown(idx, 'dev-hub', ui.port), 'if-hub-1', 'and back');
  arriveAt(ui, record, { search: null, port: null });
  assert.equal(portShown(idx, 'dev-desk', ui.port), null, 'it was closed when the page was left');
  arriveAt(ui, { view: 'devices' });
  arriveAt(ui, record);
  assert.equal(portShown(idx, 'dev-hub', ui.port), null, 'a link to the device opens none');
});

test('a search goes along from list to list, gives way to a record, and is there on the way back', () => {
  const ui = freshView();
  ui.search = { query: 'switch', scope: 'all' };
  arriveAt(ui, { view: 'devices' });
  assert.deepEqual(ui.search, { query: 'switch', scope: null }, 'narrowed to this list');
  const left = { search: ui.search, port: undefined };
  arriveAt(ui, { view: 'record' });
  assert.equal(ui.search, null);
  assert.equal(ui.lastQuery, 'switch', 'offered the next time the search opens');
  arriveAt(ui, { view: 'devices' }, left);
  assert.equal(ui.search.query, 'switch');
  arriveAt(ui, { view: 'devices' }, { search: null, port: undefined });
  assert.equal(ui.search, null, 'there was none on that page');
  closeSearch(ui);
  assert.equal(ui.lastQuery, 'switch', 'closing it twice does no harm');
});

/* ---------------------------------- after a save ---------------------------------- */

test('after a save it only says saved when everything on screen is in the file', () => {
  const say = (outcome, now) => saveMessage({ outcome, name: 'office.json' }, now);
  assert.deepEqual(say('saved'), { saved: true, text: 'Saved office.json' });
  assert.match(say('saved', { unsaved: true }).text, /Changes you made while .* not in it yet/);
  for (const outcome of ['downloaded', 'shared']) {
    const { saved, text } = say(outcome);
    assert.equal(saved, true, outcome);
    assert.match(text, /^D.*office\.json.* somewhere safe\.$/, 'nobody knows where it went');
  }
  for (const outcome of ['cancelled', 'again', 'refused', 'original', 'changed', 'missing']) {
    const { saved, text } = say(outcome);
    assert.equal(saved, false, outcome);
    assert.doesNotMatch(text, /^Saved/, outcome);
  }
  assert.match(say('refused').text, /not allowed to write to office\.json/);
  assert.match(say('original').text, /left as it was\. Choose another name/);
  assert.match(say('changed', { asking: true }).text, /changed again .* Continue again/);
});

test('before a site gives way to another, it says that changes are lost, and offers to keep them', () => {
  for (const button of /** @type {const} */ (['Save', 'Download'])) {
    const { title, text, keep, lose } = unsavedQuestion('Warehouse', button);
    assert.equal(title, `${button} your changes first?`);
    assert.match(text, /^Warehouse has changes that are not in a file yet\. .* would be lost\.$/);
    assert.deepEqual([keep, lose], [button, 'Discard changes'], 'it is not only a file that goes');
  }
});

test('a download can still be called off, so someone has to say that the file is there', () => {
  for (const [state, where] of [
    [
      'downloads',
      'It was downloaded with your changes in it. Look for it in your downloads first.',
    ],
    [
      'shares',
      'It was saved or sent with your changes in it. Look for it first, in Files or wherever you sent it.',
    ],
  ]) {
    const { title, text, keep } = arrivedQuestion('office.json', state);
    assert.equal(title, 'Has office.json arrived?');
    assert.equal(text, `${where} Once you go on, they are nowhere else.`);
    assert.equal(keep, 'Go on');
  }
});

test('with a site open in two tabs, each says so once, while it is the one being used', () => {
  const ends = [new EventTarget(), new EventTarget()];
  const [first, second] = ends.map((end, i) => {
    const postMessage = (data) => ends[1 - i].dispatchEvent(new MessageEvent('message', { data }));
    const tab = { store: createStore(), told: [], heard: 0 };
    const on = { heard: () => (tab.heard += 1), tell: (text) => tab.told.push(text) };
    watchOtherTabs(tab.store, on, Object.assign(end, { postMessage }));
    return tab;
  });
  const told = () => [first, second].map((tab) => tab.told.length);
  const heard = () => [first, second].map((tab) => tab.heard);
  first.store.open(sample());
  assert.deepEqual(told(), [0, 0], 'the other tab has no site open');
  assert.deepEqual(heard(), [0, 0]);
  second.store.open(sample());
  assert.deepEqual(told(), [0, 1]);
  assert.deepEqual(heard(), [1, 1], 'neither can count on the copy in the browser any more');
  assert.match(second.told[0], /open in another tab too\. .* save them to a file before you close/);
  second.store.markUnsaved();
  assert.deepEqual(told(), [0, 1], 'once is enough');
  first.store.markUnsaved();
  assert.deepEqual(told(), [1, 1]);
  assert.deepEqual(heard(), [1, 1]);
});
