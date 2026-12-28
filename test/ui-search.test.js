/**
 * What a search finds: every record and cable, by anything that is filled in on it, and the
 * same matches wherever the search is started from.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { filledIn } from '../src/core/fields.js';
import { index } from '../src/core/graph.js';
import { CUSTOM_VALUE_TYPES } from '../src/core/schema.js';
import { validate } from '../src/core/validate.js';
import { find, searchPage, SECTIONS, shortlist } from '../src/ui/views/search.js';
import { everything, named, sample, textOf } from './helpers.js';

const isCable = (edge) => edge.type === 'connected_to';
const listed = (found, section) => found.groups[section].map((item) => item.title);

test('every record and cable is found by its name and by all that is filled in on it', () => {
  const doc = everything();
  const idx = index(doc);
  const missed = [];
  for (const record of [...doc.nodes, ...doc.edges.filter(isCable)]) {
    const facts = filledIn(doc, record);
    assert.ok(
      facts.length > CUSTOM_VALUE_TYPES.length,
      `${record.type} has its own fields and one of each custom kind`,
    );
    for (const { label, text } of [{ label: 'Name', text: record.name ?? 'left' }, ...facts]) {
      const found = find(idx, text);
      const hit = record.id ? found.ids.has(record.id) : found.cables.has(record);
      if (!hit) missed.push(`${record.type}: ${label} "${text}"`);
      assert.equal(
        found.total,
        found.ids.size + found.cables.size,
        'whatever is found is in one of the groups',
      );
    }
  }
  assert.deepEqual(missed, []);
  // A page address holds the id of a record. It finds the record when it is typed whole.
  const site = sample();
  const { id } = named(site, 'Tom Higgins');
  assert.deepEqual(listed(find(index(site), id), 'people'), ['Tom Higgins']);
  assert.equal(find(index(site), 'per-').total, 0);
});

test('the line under a match says why it is one', () => {
  const doc = everything();
  const idx = index(doc);
  const line = (query, section) => find(idx, query).groups[section][0].line;
  assert.equal(line('phone id-7', 'devices'), 'My identifier: ID-7');
  assert.equal(line('cablecolor', 'cabling'), 'Cable color: connected_to cableColor');
  assert.equal(line('10.0.0.5', 'networks'), 'Assigned to Phone A');
  assert.equal(line('phone left', 'ports'), 'Cabled to Phone B right');
  assert.equal(line('robin', 'people'), 'per-a title · per-a department');
  named(doc, 'Panel A').attrs.notes =
    `${'Labels were checked in March. '.repeat(3)}\nThe key is\nin the red cabinet. ${'x'.repeat(200)}`;
  const long = line('cabinet', 'places');
  assert.match(long, /^Notes: …(The )?key is in the red cabinet\. x+…$/);
  assert.ok(long.length < 140, 'the part around the word is enough');
});

test('a search finds what it was asked for, and not how it is stored', () => {
  const doc = sample();
  const pc = named(doc, 'Service PC 01');
  pc.attrs.custom = { 'dms-id': 'D-100' };
  assert.deepEqual(validate(doc), []);
  const idx = index(doc);
  assert.equal(find(idx, 'object').total, 0);
  assert.equal(find(idx, 'dms-id').total, 0, 'the id of a custom field');
  assert.deepEqual(listed(find(idx, 'd-100'), 'devices'), ['Service PC 01']);
});

test('a port is found by the name of its device too, but not by that alone', () => {
  const doc = sample();
  const idx = index(doc);
  const core = named(doc, 'Core Switch');
  const [port] = idx.portsOf(core.id);
  assert.deepEqual(listed(find(idx, `core switch ${port.name}`), 'ports').slice(0, 1), [
    `Core Switch ${port.name}`,
  ]);
  assert.deepEqual(listed(find(idx, 'core switch'), 'ports'), []);
  assert.deepEqual(listed(find(idx, 'core'), 'devices'), ['Core Switch']);
  // Nearly every port is in access mode.
  assert.deepEqual(listed(find(idx, 'access'), 'ports'), []);
  port.attrs.notes = 'Uplink to the annex';
  const found = find(index(doc), 'annex');
  assert.deepEqual(listed(found, 'ports'), [`Core Switch ${port.name}`]);
  assert.equal(found.groups.ports[0].href, `#/r/${port.id}`);
});

test('an address nobody holds is found, by its notes as well', () => {
  const doc = sample();
  const free = named(doc, '10.50.40.54');
  doc.edges = doc.edges.filter((edge) => !(edge.from === free.id && edge.type === 'assigned_to'));
  free.attrs.notes = 'Kept for the label printer';
  assert.deepEqual(validate(doc), []);
  const idx = index(doc);
  assert.deepEqual(find(idx, '10.50.40.54').groups.networks, [
    { title: '10.50.40.54', line: 'Not assigned to anything', href: `#/r/${free.id}`, rank: 0 },
  ]);
  assert.deepEqual(listed(find(idx, 'label printer'), 'networks'), ['10.50.40.54']);
});

test('the short list under ⌘K has the same matches, and says when there are more', () => {
  const doc = sample();
  const idx = index(doc);
  let ran = 0;
  const commands = [
    { label: 'Add device', run: () => ran++ },
    { label: 'Open the map', hint: 'Go to', run: () => ran++ },
  ];
  assert.deepEqual(
    shortlist(idx, commands, '').results.map(({ label, hint }) => [label, hint]),
    [
      ['Add device', 'Command'],
      ['Open the map', 'Go to'],
    ],
  );
  assert.deepEqual(
    shortlist(null, commands, 'map').results.map(({ label }) => label),
    ['Open the map'],
  );

  for (const query of ['core', 'printer', '10.50', 'p1', 'higgins', 'main', 'nothing like it']) {
    const found = find(idx, query);
    const { results, total, shown } = shortlist(idx, [], query);
    assert.equal(total, found.total, query);
    assert.equal(results.length, shown, query);
    const hrefs = new Set(Object.values(found.groups).flatMap((list) => list.map((i) => i.href)));
    for (const result of results) assert.ok(hrefs.has(result.href), `${query}: ${result.label}`);
    for (const [key] of SECTIONS)
      assert.equal(
        found.groups[key].length > 0,
        results.some(({ label }) => listed(found, key).includes(label)),
        `${query}: something of every section that has a match`,
      );
  }
  // What was typed in full comes first in its section.
  const [first] = shortlist(idx, [], 'main poe switch').results;
  assert.equal(first.label, 'Main PoE Switch');
});

test('what is called just what was typed comes first, whatever kind of record it is', () => {
  const idx = index(sample());
  const commands = [{ label: 'Add a main rack', run() {} }];
  const top = (query, count = 1) =>
    shortlist(idx, commands, query)
      .results.slice(0, count)
      .map(({ label }) => label);
  // A device is called by its address, its extension and its hostname as well.
  assert.deepEqual(top('10.50.0.1', 2), ['PMM Edge Firewall', '10.50.0.1']);
  assert.deepEqual(top('sw-poe-01'), ['Main PoE Switch']);
  assert.deepEqual(top('Tom Higgins'), ['Tom Higgins']);
  assert.deepEqual(top('main rack', 2), ['Main Rack', 'Add a main rack']);
  assert.deepEqual(top('main ra', 1), ['Add a main rack']);
  // So does the page with all that was found.
  const [first] = find(idx, '10.50.0.1').groups.devices;
  assert.equal(first.title, 'PMM Edge Firewall');
});

test('someone is found by the numbers of the phone they use', () => {
  const doc = sample();
  const phone = doc.nodes.find(({ id }) => id === 'dev-per-gm-phone-2');
  Object.assign(phone.attrs, { extension: '200', did: '555-0110' });
  const idx = index(doc);
  const labels = shortlist(idx, [], '200').results.map(({ label }) => label);
  assert.deepEqual(labels.slice(0, 2), ['VoIP Phone', 'Tom Higgins']);
  for (const [query, why] of [
    ['200', /Tom Higgins Extension: 200/],
    ['0110', /Tom Higgins DID: 555-0110/],
  ]) {
    assert.match(textOf(searchPage(find(idx, query), 'people')), why);
  }
});

test('the search page has a section for whatever was found', () => {
  const idx = index(everything());
  const page = textOf(searchPage(find(idx, 'mine-nothing'), 'all'));
  assert.match(page, /Nothing matches/);
  const all = textOf(searchPage(find(idx, 'text on record'), 'all'));
  for (const [, label] of SECTIONS) assert.match(all, new RegExp(`${label} · \\d`), label);
  assert.match(all, /Show all 4 networks, addresses and circuits/);
});
