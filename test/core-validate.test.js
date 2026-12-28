import assert from 'node:assert/strict';
import { test } from 'node:test';

import { blankDocument, readDocument, writeDocument } from '../src/core/document.js';
import { index } from '../src/core/graph.js';
import { ISO_RE } from '../src/core/schema.js';
import { validate } from '../src/core/validate.js';
import { codes, everything, sample } from './helpers.js';

test('the sample site, a blank site and a site with one of everything are valid', () => {
  assert.deepEqual(validate(sample()), []);
  assert.deepEqual(validate(blankDocument('Test')), []);
  assert.deepEqual(validate(everything()), []);
});

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

/** What a file can hold where something else belongs. `undefined` stands for leaving it out. */
const STRANGE = [
  undefined,
  null,
  true,
  0,
  -1,
  1.5,
  1e21,
  '',
  ' ',
  'x'.repeat(5000),
  'constructor',
  '__proto__',
  '\u0000',
  '\ud800',
  '10.0.0.5',
  [],
  [null],
  ['10.0.0.1'],
  [['a']],
  {},
  { label: 'x' },
  { toString: null, valueOf: null },
];

/** One path to every kind of place in a site: the hostname of a device, the first of a list. */
function placesIn(site) {
  const places = new Map();
  const walk = (value, path, kind) => {
    if (path.length) places.set(kind, places.get(kind) ?? path);
    if (value === null || typeof value !== 'object') return;
    for (const [key, item] of Object.entries(value))
      walk(item, [...path, key], `${kind}/${Array.isArray(value) ? (item?.type ?? '#') : key}`);
  };
  walk(site, [], '');
  return [...places.values()];
}

/** A site with something strange in one place. */
function withStrange(site, path, value) {
  const doc = structuredClone(site);
  const holder = path.slice(0, -1).reduce((at, key) => at[key], doc);
  if (value === undefined) delete holder[path.at(-1)];
  else holder[path.at(-1)] = value;
  return doc;
}

test('validate never throws, whatever it is given', () => {
  const hostile = [
    null,
    undefined,
    42,
    'text',
    [],
    {},
    { meta: null, nodes: [null], edges: [null] },
    { ...blankDocument('x'), nodes: [null, 7, { id: 'a', type: 'constructor', name: 'x' }] },
    { ...blankDocument('x'), edges: [null, { from: 'a', type: '__proto__', to: 'b' }] },
    { ...blankDocument('x'), definitions: { roles: { 'a-role': { extends: 'a-role' } } } },
  ];
  for (const input of hostile) {
    const issues = validate(input);
    assert.ok(Array.isArray(issues) && issues.length > 0, JSON.stringify(input));
    for (const issue of issues) assert.equal(typeof issue.message, 'string');
  }

  // Everything a file can hold, in every kind of place there is. The net under validate()
  // must not be what holds it up: that would say nothing of what is wrong or where.
  const site = everything();
  const places = placesIn(site);
  assert.ok(places.length > 200, `${places.length} places`);
  for (const path of places)
    for (const value of STRANGE) {
      const what = `${path.join('.')} = ${JSON.stringify(value)?.slice(0, 40)}`;
      const issues = validate(withStrange(site, path, value));
      assert.ok(Array.isArray(issues), what);
      assert.ok(!codes(issues).includes('shape.unchecked'), `${what}: ${issues[0]?.message}`);
      for (const issue of issues) assert.equal(typeof issue.message, 'string', what);
    }

  // Something no file can hold: an object that will not be looked at.
  const closed = Object.defineProperty({}, 'meta', {
    get() {
      throw new Error('closed');
    },
  });
  assert.deepEqual(codes(validate(closed)), ['shape.unchecked']);
});

test('a value of the wrong kind is refused, not read as if it were text', () => {
  const gateway = everything();
  gateway.nodes.find((node) => node.type === 'prefix').attrs.gatewayIp = ['10.0.0.1'];
  assert.deepEqual(codes(validate(gateway)), ['attr.invalid']);
  const address = everything();
  address.nodes.find((node) => node.type === 'ip_address').name = ['10.0.0.5'];
  assert.deepEqual(codes(validate(address)), ['node.name']);
});

test('a name that is missing or wrong is one fault, not several', () => {
  const faults = (id, name) => {
    const doc = everything();
    doc.nodes.find((node) => node.id === id).name = name;
    return codes(validate(doc));
  };
  for (const id of ['pfx-a', 'ip-a', 'dev-a']) assert.deepEqual(faults(id, ' '), ['node.name'], id);
  assert.deepEqual(faults('pfx-a', 'banana'), ['prefix.cidr']);
  assert.deepEqual(faults('ip-a', 'banana'), ['ip.address']);
});

/** Break the sample in one way and return the issue codes. */
function broken(change) {
  const doc = sample();
  change(doc, index(doc));
  return codes(validate(doc));
}

test('a port takes one cable', () => {
  const found = broken((doc) => {
    const cable = doc.edges.find((edge) => edge.type === 'connected_to');
    const other = doc.nodes.find(
      (node) =>
        node.type === 'interface' &&
        node.id !== cable.to &&
        !doc.edges.some(
          (e) => e.type === 'connected_to' && (e.from === node.id || e.to === node.id),
        ),
    );
    doc.edges.push({ from: cable.from, type: 'connected_to', to: other.id });
  });
  assert.ok(found.includes('port.two-cables'), found.join());
});

test('what is wrong with a port says which device it is on, as many have a "p1"', () => {
  const said = (change) => {
    const doc = sample();
    const at = (device, port) =>
      index(doc)
        .portsOf(doc.nodes.find(({ name }) => name === device).id)
        .find(({ name }) => name === port);
    change(doc, at);
    return validate(doc).map(({ message }) => message);
  };
  const cable = (from, to) => ({ from: from.id, type: 'connected_to', to: to.id });
  assert.deepEqual(
    said((doc, at) =>
      doc.edges.push(cable(at('PMM Edge Firewall', 'wan2'), at('Core Switch', 'p24'))),
    ),
    ['Core Switch p24 has two cables; a port takes one'],
  );
  assert.match(
    said((doc, at) => (at('Core Switch', 'p24').attrs.portMode = 'sideways'))[0],
    /^"Core Switch p24": /,
  );
  const own = (doc, name, port) =>
    doc.edges.push({
      from: doc.nodes.find((node) => node.name === name).id,
      type: 'has_interface',
      to: port.id,
    });
  assert.deepEqual(
    said((doc, at) => own(doc, 'Bodyshop Switch', at('Core Switch', 'p1'))).filter((m) =>
      /only/.test(m),
    ),
    ['Port p1 is on Core Switch and on Bodyshop Switch; it can only be on one'],
  );
  assert.equal(
    said((doc, at) => own(doc, 'Core Switch', at('Core Switch', 'p24'))).length > 0,
    true,
    'the same port twice on one device is a fault as well',
  );
  assert.deepEqual(
    said((doc, at) => {
      const { id } = at('PMM Edge Firewall', 'wan2');
      doc.edges = doc.edges.filter(({ to }) => to !== id);
    }),
    ['Port wan2 is not on any device'],
  );
});

test('a file that cannot be read says so in plain words, with the line where it can', () => {
  const said = (text) => readDocument(text).issues.map(({ message }) => message);
  assert.deepEqual(said(''), ['The file is empty.']);
  assert.deepEqual(said(' \n'), ['The file is empty.']);
  assert.match(
    said('PK\u0003\u0004 a picture')[0],
    /^This is some other kind of file, or it is damaged/,
  );
  const [broken] = said('{\n  "meta": {\n    "schemaVersion": 5,,\n  }\n}');
  assert.match(broken, /^(The file is damaged: line 3 cannot be read|This is some other kind)/);
});

test('an address can be in no network, and a device leases from no more than one', () => {
  const doc = everything();
  doc.nodes.find(({ id }) => id === 'ip-a').name = '192.0.2.200';
  assert.deepEqual(validate(doc), []);

  const leasing = (from, to) => {
    const site = everything();
    const prefix = site.nodes.find(({ id }) => id === 'pfx-a');
    site.nodes.push({ ...prefix, id: 'pfx-b', name: '10.0.0.0/16' });
    site.edges.push({ from, type: 'leases_from', to });
    return validate(site).map(({ message }) => message);
  };
  assert.deepEqual(leasing('dev-a', 'pfx-b'), []);
  assert.deepEqual(leasing('dev-b', 'pfx-b'), ['Phone B already leases from something else']);
  assert.equal(leasing('if-a', 'pfx-b').length, 1, 'a port does not lease');
  assert.equal(leasing('dev-a', 'loc-yard').length, 1, 'nor does a place lease out');
});

test('a location cannot be inside itself, and the loop is reported once', () => {
  const found = broken((doc) => {
    const inside = doc.edges.find(
      (edge) =>
        edge.type === 'located_in' &&
        doc.nodes.find((n) => n.id === edge.from)?.type === 'location',
    );
    doc.edges.push({ from: inside.to, type: 'located_in', to: inside.from });
  });
  assert.equal(found.filter((code) => code === 'location.cycle').length, 1, found.join());
});

test('edges must join records that exist', () => {
  const found = broken((doc) => {
    doc.edges.push({ from: 'nobody', type: 'used_by', to: 'nowhere' });
  });
  assert.ok(found.length > 0);
});

test('timestamps must be real dates', () => {
  assert.ok(ISO_RE.test('2026-01-15T15:00:00.000Z'));
  const found = broken((doc) => {
    doc.nodes[0].updatedAt = '2026-99-99T99:99:99Z';
  });
  assert.ok(found.length > 0, 'an impossible date is rejected');
});

test('reading reports problems instead of throwing', () => {
  assert.ok('issues' in readDocument('{ not json'));
  assert.ok('issues' in readDocument('[]'));
  assert.ok('issues' in readDocument(JSON.stringify({ meta: { schemaVersion: 99 } })));
  const says = (meta) => {
    const { issues } = readDocument(JSON.stringify({ ...sample(), meta }));
    assert.equal(issues.length, 1, 'nothing else about a file in another format');
    return issues[0].message;
  };
  assert.equal(
    says({ schemaVersion: 4 }),
    'This file is in format 4, from an older SiteGraph. This one opens only files in format 5.',
  );
  assert.equal(
    says({ schemaVersion: 6 }),
    'This file is in format 6, from a newer SiteGraph. Open it with that one.',
  );
  assert.equal(
    says({}),
    'This file does not say which format it is in. SiteGraph opens files in format 5.',
  );
  assert.ok('doc' in readDocument(JSON.stringify(sample())));

  // Whatever is let in can be written again, and reads back as the same site.
  const site = everything();
  let opened = 0;
  for (const path of placesIn(site))
    for (const value of STRANGE) {
      const what = `${path.join('.')} = ${JSON.stringify(value)?.slice(0, 40)}`;
      const read = readDocument(JSON.stringify(withStrange(site, path, value)));
      if ('issues' in read) {
        assert.ok(read.issues.length > 0, what);
        assert.ok(!codes(read.issues).includes('shape.unchecked'), what);
        continue;
      }
      opened++;
      const text = writeDocument(read.doc);
      const again = readDocument(text);
      assert.ok('doc' in again, what);
      assert.equal(writeDocument(again.doc), text, what);
    }
  assert.ok(opened > 500, `${opened} of them opened`);
});

test('a file nested thousands of levels deep is refused, as it could never be saved', () => {
  const deep = `${'['.repeat(20000)}${']'.repeat(20000)}`;
  const text = JSON.stringify({ ...sample(), added: 'HERE' }).replace('"HERE"', deep);
  assert.deepEqual(codes(readDocument(text).issues), ['shape.depth']);
  const shallow = `${'['.repeat(50)}${']'.repeat(50)}`;
  const fine = JSON.stringify({ ...sample(), added: 'HERE' }).replace('"HERE"', shallow);
  assert.ok('doc' in readDocument(fine));
});

/** The same thing, with the keys of every object in it in the opposite order. */
const turned = (value) =>
  Array.isArray(value)
    ? value.map(turned)
    : isObject(value)
      ? Object.fromEntries(
          Object.entries(value)
            .reverse()
            .map(([key, item]) => [key, turned(item)]),
        )
      : value;

/** One of everything, and in each place that allows it something only a later version knows. */
function withUnknownKeys() {
  const later = { zebra: [{ b: 1, a: 2 }], apple: { d: { f: 1, e: 2 }, c: null } };
  const doc = everything();
  for (const at of [doc, doc.meta, doc.meta.site, doc.meta.log[0], doc.definitions])
    at.later = later;
  for (const node of doc.nodes) Object.assign(node, { later }).history[0].later = later;
  for (const edge of doc.edges) edge.later = later;
  assert.deepEqual(validate(doc), []);
  return structuredClone(doc);
}

test('writing is canonical: same site, same bytes, whatever the order in memory', () => {
  for (const doc of [sample(), everything(), withUnknownKeys()]) {
    const text = writeDocument(doc);
    const shuffled = turned(doc);
    shuffled.nodes.reverse();
    shuffled.edges.reverse();
    // A cable is the same cable from either end.
    for (const edge of shuffled.edges)
      if (edge.type === 'connected_to') [edge.from, edge.to] = [edge.to, edge.from];
    assert.equal(writeDocument(shuffled), text);
    const again = readDocument(text);
    assert.ok('doc' in again);
    assert.equal(writeDocument(again.doc), text);
  }
});

test('writing puts the keys people look for first', () => {
  const file = JSON.parse(writeDocument(turned(withUnknownKeys())));
  assert.deepEqual(Object.keys(file), ['meta', 'definitions', 'nodes', 'edges', 'later']);
  assert.deepEqual(Object.keys(file.meta), ['schemaVersion', 'site', 'log', 'later']);
  assert.deepEqual(Object.keys(file.meta.site), ['name', 'address', 'notes', 'later']);
  assert.deepEqual(Object.keys(file.meta.log[0]), ['ts', 'summary', 'later']);
  assert.deepEqual(Object.keys(file.nodes[0]).slice(0, 3), ['id', 'type', 'name']);
  assert.deepEqual(Object.keys(file.edges[0]).slice(0, 3), ['from', 'type', 'to']);
  assert.deepEqual(Object.keys(file.definitions.fields['my-choice']).slice(0, 2), [
    'label',
    'valueType',
  ]);
});

test('writing keeps keys this version does not know', () => {
  const doc = withUnknownKeys();
  const file = JSON.parse(writeDocument(doc));
  const byId = (a, b) => (a.id < b.id ? -1 : 1);
  assert.deepEqual(file.nodes, [...doc.nodes].sort(byId), 'on records, and in their history');
  for (const edge of file.edges) assert.deepEqual(edge.later, doc.later, edge.type);
  assert.deepEqual(file.meta, doc.meta);
  assert.deepEqual(file.definitions, doc.definitions);
  assert.deepEqual(file.later, doc.later);
});
