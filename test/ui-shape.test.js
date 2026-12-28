/** The drawing on Overview: whole for a small site, closet by closet for a bigger one. */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { index } from '../src/core/graph.js';
import { validate } from '../src/core/validate.js';
import { circuitsShown } from '../src/ui/views/map.js';
import { shapeOf, siteShape } from '../src/ui/views/shape.js';
import { campus, named, network, office, pageOf, sample, textOf } from './helpers.js';

/** The boxes by name, and the lines of each closet. "·" stands for one step to the right. */
function drawn(doc) {
  assert.deepEqual(validate(doc), []);
  const idx = index(doc);
  const name = (id) => idx.byId.get(id).name;
  const { layers, closets } = shapeOf(idx);
  return {
    boxes: layers.map((layer) => layer.map(name)),
    closets: Object.fromEntries(
      closets.map(({ place, rows }) => [
        place?.name ?? 'nowhere',
        rows.map(({ id, depth }) => `${'·'.repeat(depth)}${name(id)}`),
      ]),
    ),
  };
}
/** What the line of a device says about it. */
function lineOf(doc, name) {
  const rows = String(siteShape(index(doc)))
    .split('<a class="closet-row"')
    .slice(1);
  const row = rows.map((text) => textOf(`<a ${text.split('</a>')[0]}`));
  return row.find((text) => text.startsWith(name)).slice(name.length + 1);
}

const CORE = [['Firewall'], ['Core Switch']];
const CLOSETS = ['MDF', 'IDF 1', 'IDF 2', 'IDF 3', 'IDF 4'];

test('a small site is drawn whole', () => {
  for (const doc of [sample(), office({ devices: { Firewall: 'firewall' } })])
    assert.deepEqual(drawn(doc).closets, {});
  const cables = [['Firewall', 'Core Switch']];
  const { boxes } = drawn(office({ devices: { Firewall: 'firewall' }, cables }));
  assert.deepEqual(boxes, [...CORE, ['Front Switch']]);
});

test('a site with more switches than that shows them by closet, under what they hang from', () => {
  const { boxes, closets } = drawn(campus());
  assert.deepEqual(boxes, CORE);
  assert.deepEqual(Object.keys(closets), CLOSETS);
  for (const closet of CLOSETS)
    assert.deepEqual(
      closets[closet],
      [1, 2, 3].map((n) => `${closet} Switch ${n}`),
    );
  assert.match(lineOf(campus(), 'IDF 2 Switch 3'), /2 of 2 ports used 1 device relies on it$/);
});

test('a switch that hangs from another one in its closet is set in under that one', () => {
  assert.deepEqual(drawn(campus('lead')).closets['IDF 3'], [
    'IDF 3 Switch 1',
    '·IDF 3 Switch 2',
    '·IDF 3 Switch 3',
  ]);
  assert.deepEqual(drawn(campus('chain')).closets['IDF 3'], [
    'IDF 3 Switch 1',
    '·IDF 3 Switch 2',
    '··IDF 3 Switch 3',
  ]);
});

test('an uplink is only mentioned when the drawing does not show it', () => {
  const page = textOf(siteShape(index(campus('lead'))));
  assert.doesNotMatch(page, /Uplink|No uplink/);

  // From closet to closet.
  const across = campus('lead', ({ cables }) => {
    cables.find(([, to]) => to === 'IDF 2 Switch 1')[0] = 'IDF 1 Switch 1';
  });
  assert.match(lineOf(across, 'IDF 2 Switch 1'), /Uplink to IDF 1 Switch 1 · 5 devices rely on it/);
  assert.doesNotMatch(lineOf(across, 'IDF 2 Switch 2'), /Uplink/);

  // Two core switches with as many on the one as on the other.
  const two = campus('star', ({ devices, cables, at }) => {
    devices['Core Switch B'] = 'core-switch';
    at['Core Switch B'] = 'MDF';
    for (const cable of cables)
      if (cable[0] === 'Core Switch' && /IDF [34]|Switch 2/.test(cable[1])) cable[0] += ' B';
    cables.push(['Firewall', 'Core Switch B']);
  });
  assert.deepEqual(drawn(two).boxes, [['Firewall'], ['Core Switch', 'Core Switch B']]);
  assert.match(lineOf(two, 'IDF 1 Switch 1'), /Uplink to Core Switch · 1 device relies/);
  assert.match(lineOf(two, 'IDF 1 Switch 2'), /Uplink to Core Switch B · 1 device relies/);
});

test('a switch with no uplink on record says so, on a small site too', () => {
  const cut = (site) => {
    site.cables = site.cables.filter(([, to]) => to !== 'IDF 4 Switch 1');
  };
  const big = campus('lead', cut);
  assert.match(lineOf(big, 'IDF 4 Switch 1'), /No uplink recorded · 5 devices behind it/);
  assert.match(lineOf(big, 'IDF 4 Switch 2'), /used 1 device behind it/);

  const small = office({
    devices: { Firewall: 'firewall', 'Shed Switch': 'switch', Camera: 'camera' },
    cables: [
      ['Firewall', 'Core Switch'],
      ['Shed Switch', 'Camera'],
    ],
    circuits: [['Fiber', 'Firewall']],
  });
  assert.deepEqual(drawn(small).boxes, CORE);
  assert.match(lineOf(small, 'Shed Switch'), /No uplink recorded · 1 device behind it/);
});

test('switches with no place, or all in one place, are still listed once each', () => {
  const everySwitch = CLOSETS.flatMap((closet) => [1, 2, 3].map((n) => `${closet} Switch ${n}`));
  const nowhere = drawn(campus('star', (site) => (site.at = {})));
  assert.deepEqual(nowhere.boxes, CORE);
  assert.deepEqual(Object.keys(nowhere.closets), ['nowhere']);
  assert.deepEqual(nowhere.closets.nowhere.sort(), everySwitch.sort());

  const oneRoom = campus('star', ({ at }) => {
    for (const name of Object.keys(at)) at[name] = 'MDF';
  });
  assert.deepEqual(Object.keys(drawn(oneRoom).closets), ['MDF']);

  const half = campus('star', ({ at }) => {
    for (const name of Object.keys(at)) if (/IDF [34]/.test(name)) delete at[name];
  });
  assert.deepEqual(Object.keys(drawn(half).closets), ['MDF', 'IDF 1', 'IDF 2', 'nowhere']);
});

test('what everything hangs from is found without a role that says so', () => {
  const plain = campus('lead', ({ devices }) => (devices['Core Switch'] = 'switch'));
  assert.deepEqual(drawn(plain).boxes, CORE);

  const noFirewall = campus('star', (site) => {
    delete site.devices.Firewall;
    delete site.at.Firewall;
    Object.assign(site, { cables: site.cables.slice(1), circuits: [] });
  });
  assert.deepEqual(drawn(noFirewall).boxes, [['Core Switch']]);
});

test('modems in front of the firewall are part of what everything hangs from', () => {
  const doc = campus('star', ({ devices, cables, circuits }) => {
    Object.assign(devices, { 'Fiber Modem': 'modem', 'Cable Modem': 'modem' });
    cables.push(['Fiber Modem', 'Firewall'], ['Cable Modem', 'Firewall']);
    circuits.splice(0, 1, ['Fiber', 'Fiber Modem'], ['Cable', 'Cable Modem']);
  });
  const { boxes, closets } = drawn(doc);
  assert.deepEqual(boxes, [['Cable Modem', 'Fiber Modem'], ...CORE]);
  assert.deepEqual(Object.keys(closets), CLOSETS);
});

test('circuits stand in the order of the ports they are on, the same as on the map', () => {
  // The file lists them by name, which put a backup before the line that everybody uses.
  const doc = office({
    devices: { Firewall: 'firewall' },
    cables: [['Firewall', 'Core Switch']],
    circuits: ['Spare', 'Fiber', 'Cable'].map((name) => [name, 'Firewall']),
  });
  const port = (name) => doc.nodes.find((node) => node.name === `wan ${name}`);
  port('fiber').name = 'wan1';
  port('cable').name = 'wan2';
  port('spare').name = 'wan3';
  const idx = index(doc);
  const inOrder = ['Fiber', 'Cable', 'Spare'];
  assert.deepEqual(
    [...circuitsShown(idx).values()].flat().map(({ name }) => name),
    inOrder,
  );
  const page = pageOf(siteShape(idx));
  const names = page.querySelectorAll('strong').map(({ text }) => text);
  assert.deepEqual(names.slice(0, 3), inOrder);
});

test('closets with the same name are told apart by the building they are in', () => {
  const headings = (doc) =>
    [...String(siteShape(index(doc))).matchAll(/<h2>([\s\S]*?)<\/h2>/g)].map(([, text]) =>
      textOf(text),
    );
  assert.deepEqual(headings(campus()), CLOSETS, 'one building, which goes without saying');
  const doc = campus('star', ({ places }) => {
    Object.assign(places, { 'Body Shop': null, 'IDF 3': 'Body Shop', 'IDF 4': 'Body Shop' });
  });
  named(doc, 'IDF 3').name = 'IDF 1';
  named(doc, 'IDF 4').name = 'IDF 2';
  assert.deepEqual(headings(doc), [
    'MDF in Building',
    'IDF 1 in Building',
    'IDF 1 in Body Shop',
    'IDF 2 in Building',
    'IDF 2 in Body Shop',
  ]);
});

test('switches come in the order that people count in', () => {
  const names = Array.from({ length: 12 }, (_, i) => `Switch ${12 - i}`);
  const doc = network({
    devices: Object.fromEntries(
      names.flatMap((name) => [
        [name, 'switch'],
        [`${name} PC`, 'desktop'],
      ]),
    ),
    cables: names.map((name) => [name, `${name} PC`]),
  });
  assert.deepEqual(drawn(doc).closets.nowhere, names.toReversed());
});
