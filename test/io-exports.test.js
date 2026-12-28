import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { index } from '../src/core/graph.js';
import { applyAll } from '../src/core/ops.js';
import { assignIp } from '../src/core/plans.js';
import { NODE_TYPES } from '../src/core/schema.js';
import { validate } from '../src/core/validate.js';
import { toCypher } from '../src/io/cypher.js';
import { toDigest } from '../src/io/digest.js';
import { tables } from '../src/io/tables.js';

const sample = () =>
  JSON.parse(readFileSync(new URL('./fixtures/small-dealership.json', import.meta.url), 'utf8'));

const tableNamed = (idx, name) => tables(idx).find((table) => table.name === name);
const rowNamed = (table, name) => table.rows.find((row) => row.name === name);

/* ---------------------------------- tables ---------------------------------- */

test('tables: the ten projections, each with a row per record', () => {
  const doc = sample();
  const all = tables(index(doc));
  assert.deepEqual(
    all.map((table) => table.name),
    [
      'Devices',
      'Ports',
      'Cables',
      'Networks',
      'Addresses',
      'Locations',
      'Racks',
      'Patch panels',
      'Circuits',
      'People',
    ],
  );
  const count = (type) => doc.nodes.filter((node) => node.type === type).length;
  const rows = Object.fromEntries(all.map((table) => [table.name, table.rows.length]));
  assert.equal(rows.Devices, count('device'));
  assert.equal(rows.Ports, count('interface'));
  assert.equal(rows.Cables, doc.edges.filter((edge) => edge.type === 'connected_to').length);
  assert.equal(rows.Networks, count('prefix'));
  assert.equal(rows.Addresses, count('ip_address'));
  assert.equal(rows.People, count('person'));
});

test('tables: every cell is text or a finite number, and every column has a cell', () => {
  for (const table of tables(index(sample()))) {
    const keys = table.columns.map((column) => column.key);
    assert.equal(new Set(keys).size, keys.length, `${table.name} has duplicate column keys`);
    for (const row of table.rows)
      for (const key of keys) {
        const value = row[key];
        const ok =
          typeof value === 'string' || (typeof value === 'number' && Number.isFinite(value));
        assert.ok(ok, `${table.name}.${key} is ${String(value)}`);
      }
  }
});

test('tables: device columns come from the schema and the document', () => {
  const doc = sample();
  const devices = tableNamed(index(doc), 'Devices');
  const keys = devices.columns.map((column) => column.key);
  for (const [key, field] of Object.entries(NODE_TYPES.device.fields))
    assert.equal(keys.includes(key), field.kind !== 'custom', key);
  for (const id of Object.keys(doc.definitions.fields))
    assert.ok(keys.includes(`custom.${id}`), id);
  // A field added to the document shows up without any change to the exporter.
  doc.definitions.fields['warranty-ends'] = {
    label: 'Warranty ends',
    valueType: 'date',
    appliesTo: ['device'],
  };
  const labels = tableNamed(index(doc), 'Devices').columns.map((column) => column.label);
  assert.ok(labels.includes('Warranty ends'));
});

test('tables: a device lists all of its addresses, lowest first', () => {
  const idx = index(sample());
  const firewall = rowNamed(tableNamed(idx, 'Devices'), 'PMM Edge Firewall');
  assert.equal(
    firewall.ips,
    '10.50.0.1, 10.50.20.1, 10.50.30.1, 10.50.40.1, 10.50.50.1, 10.50.99.1',
  );
  assert.equal(firewall.location, 'Main Building › Main Server Room');
  assert.equal(firewall.rack, 'Main Rack');
  assert.equal(firewall.rackU, 42);
  assert.equal(firewall.portCount, 3);
  assert.equal(firewall.role, 'Firewall');
});

test('tables: relationship columns on ports, cables, addresses and networks', () => {
  const doc = sample();
  doc.nodes.find((node) => node.id === 'pfx-mgmt').attrs.dhcpRanges = [
    '10.50.0.100 - 10.50.0.120',
    '10.50.0.200 - 10.50.0.220',
  ];
  const idx = index(doc);

  const ports = tableNamed(idx, 'Ports');
  assert.deepEqual(
    ports.columns.slice(0, 2).map((column) => column.label),
    ['Device', 'Port name'],
  );
  const uplink = ports.rows.find((row) => row.device === 'Core Switch' && row.name === 'p24');
  assert.equal(uplink.cabledDevice, 'PMM Edge Firewall');
  assert.equal(uplink.cabledPort, 'lan1');
  const wan = ports.rows.find((row) => row.device === 'PMM Edge Firewall' && row.name === 'wan1');
  assert.equal(wan.circuit, 'ISP Fiber Main');

  const cables = tableNamed(idx, 'Cables');
  const cable = cables.rows.find((row) => row.deviceA === 'Showroom AP');
  assert.equal(cable.deviceB, 'Main PoE Switch');
  assert.equal(cable.portB, 'p1');
  assert.equal(cable.category, 'cat6');

  const address = rowNamed(tableNamed(idx, 'Addresses'), '10.50.0.1');
  assert.deepEqual(
    [address.network, address.device, address.port],
    ['10.50.0.0/24', 'PMM Edge Firewall', 'lan1'],
  );

  const phones = tableNamed(idx, 'Devices').rows.filter((row) => row.name === 'VoIP Phone');
  assert.ok(phones.length > 5 && phones.every((row) => row.dhcpNetwork === '10.50.30.0/24'));

  const network = rowNamed(tableNamed(idx, 'Networks'), '10.50.0.0/24');
  assert.equal(network.used, 5);
  assert.equal(network.usable, 254);
  assert.equal(network.dhcpRanges, '10.50.0.100 - 10.50.0.120; 10.50.0.200 - 10.50.0.220');

  const person = rowNamed(tableNamed(idx, 'People'), 'Wayne Anderson');
  assert.equal(person.devices, 'Bodyshop Manager PC 01, VoIP Phone');
});

test('tables: People has the numbers of the phones they use, once', () => {
  const doc = sample();
  const phone = doc.nodes.find(({ id }) => id === 'dev-per-gm-phone-2');
  Object.assign(phone.attrs, { extension: '200', did: '555-0110' });
  const table = tableNamed(index(doc), 'People');
  const { extension, did } = rowNamed(table, 'Tom Higgins');
  assert.deepEqual([extension, did], ['200', '555-0110']);
  const labels = table.columns.map(({ label }) => label);
  assert.deepEqual(
    labels.filter((label) => /ext|did/i.test(label)),
    ['Extension', 'DID'],
  );
  assert.match(toDigest(index(doc)), /VoIP Phone.*ext 200.*DID 555-0110/);
});

/* ---------------------------------- cypher ---------------------------------- */

test('cypher: a constraint, one MERGE per record and per relationship', () => {
  const doc = sample();
  const script = toCypher(index(doc));
  const lines = script.split('\n');
  assert.match(lines[1], /^CREATE CONSTRAINT .* REQUIRE n\.id IS UNIQUE;$/);
  assert.equal(lines.filter((line) => line.startsWith('MERGE (n:')).length, doc.nodes.length);
  const addresses = doc.nodes.filter((node) => node.type === 'ip_address').length;
  assert.equal(
    lines.filter((line) => line.startsWith('MATCH (a:')).length,
    doc.edges.length + addresses,
    'and one for the network that each address is in',
  );
  assert.match(script, /SET n:Device, n \+= \{name: 'PMM Edge Firewall', hostname: 'FW-PMM-01'/);
  assert.match(script, /SET n:IpAddress, /);
  assert.match(script, /MERGE \(a\)-\[r:CONNECTED_TO\]-\(b\) SET r \+= \{cableColor: 'white'/);
  assert.match(script, /MERGE \(a\)-\[r:MOUNTED_IN\]->\(b\) SET r \+= \{rackU: 42\};/);
  assert.match(script, /custom_asset_tag: 'PMM-1004'/);
  const mgmt = doc.nodes.find((node) => node.name === '10.50.0.2');
  assert.ok(
    script.includes(
      `{id: '${mgmt.id}'}), (b:SiteGraph {id: 'pfx-mgmt'}) MERGE (a)-[r:MEMBER_OF]->(b);`,
    ),
  );
  assert.match(script, /'pfx-phones'}\) MERGE \(a\)-\[r:LEASES_FROM\]->\(b\);/);
  assert.equal(toCypher(index(doc)), script);
});

test('every export says the same, whichever end a cable was plugged in from', () => {
  const doc = sample();
  const turned = sample();
  for (const edge of turned.edges)
    if (edge.type === 'connected_to') [edge.from, edge.to] = [edge.to, edge.from];
  assert.equal(toCypher(index(turned)), toCypher(index(doc)));
  assert.equal(toDigest(index(turned)), toDigest(index(doc)));
  assert.deepEqual(tables(index(turned)), tables(index(doc)));
});

test('cypher: quotes, backslashes and line breaks in a name are escaped', () => {
  const doc = sample();
  const device = doc.nodes.find((node) => node.id === 'dev-fw1');
  device.name = 'O\'Brien\'s "edge" \\ box\nsecond line';
  device.attrs.notes = 'tab\there\r\n';
  const line = toCypher(index(doc))
    .split('\n')
    .find((text) => text.includes("{id: 'dev-fw1'}) SET"));
  assert.ok(line.includes("name: 'O\\'Brien\\'s \\\"edge\\\" \\\\ box\\nsecond line'"), line);
  assert.ok(line.includes("notes: 'tab\\there\\r\\n'"), line);
  // The statement stays on one line, so nothing in a name can start a statement of its own.
  assert.ok(line.endsWith('};'));
});

test('cypher: a site name cannot break out of the header comment', () => {
  const doc = sample();
  doc.meta.site.name = 'Evil\nMATCH (n) DETACH DELETE n;';
  const lines = toCypher(index(doc)).split('\n');
  assert.equal(lines[0], '// SiteGraph export: Evil MATCH (n) DETACH DELETE n;');
  assert.ok(lines[1].startsWith('CREATE CONSTRAINT'));
});

test('cypher: lists become lists and custom fields are flattened', () => {
  const doc = sample();
  const prefix = doc.nodes.find((node) => node.id === 'pfx-mgmt');
  prefix.attrs.dhcpRanges = ['10.50.0.100 - 10.50.0.120'];
  const script = toCypher(index(doc));
  assert.match(script, /dhcpRanges: \['10\.50\.0\.100 - 10\.50\.0\.120'\]/);
  assert.match(script, /vlanId: 10/);
  assert.doesNotMatch(script, /custom: /);
});

/* ---------------------------------- digest ---------------------------------- */

test('digest: two calls give the same text, with no timestamps', () => {
  const doc = sample();
  const first = toDigest(index(doc));
  assert.equal(toDigest(index(doc)), first);
  assert.equal(toDigest(index(structuredClone(doc))), first);
  assert.doesNotMatch(first, /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/);
});

test('digest: does not depend on the order records are stored in', () => {
  const doc = sample();
  const shuffled = structuredClone(doc);
  shuffled.nodes.reverse();
  shuffled.edges.reverse();
  assert.equal(toDigest(index(shuffled)), toDigest(index(doc)));
});

test('digest: describes the site section by section', () => {
  const digest = toDigest(index(sample()));
  assert.ok(digest.startsWith('# Prairie Marsh Motors\n'));
  for (const heading of [
    '## Summary',
    '## Locations',
    '## Networks',
    '## Infrastructure',
    '## Endpoints by location',
    '## Circuits',
    '## People',
  ])
    assert.ok(digest.includes(`\n${heading}\n`), heading);
  assert.ok(digest.includes('- 43 devices, 143 ports, 37 cables'));
  assert.ok(digest.includes('  - Main Server Room (MDF) — rack Main Rack (42U)'));
  assert.ok(digest.includes('### 10.50.0.0/24 — Management'));
  assert.ok(digest.includes('- VLAN 10 · gateway 10.50.0.1 · 5 of 254 addresses recorded'));
  assert.ok(digest.includes('- 10.50.0.2 → Core Switch'));
  assert.ok(digest.includes('  - p24 → PMM Edge Firewall lan1'));
  assert.ok(digest.includes('  - wan1 → circuit ISP Fiber Main'));
  assert.ok(digest.includes('### Collision Center › Body Shop\n'));
  assert.ok(digest.includes('cabled to Bodyshop Switch p3'));
  assert.match(digest, /^- GM Laptop: Laptop .*· wireless$/m);
  assert.ok(digest.includes('terminates at PMM Edge Firewall wan1'));
  assert.ok(digest.includes('- Wayne Anderson'));
});

test('an address in no network is in every export all the same', () => {
  const doc = sample();
  doc.nodes = doc.nodes.filter((node) => node.id !== 'pfx-mgmt');
  doc.edges = doc.edges.filter((edge) => edge.to !== 'pfx-mgmt');
  assert.deepEqual(validate(doc), []);
  const idx = index(doc);
  assert.match(toDigest(idx), /\n### In no network\n\n- 10\.50\.0\.1 → PMM Edge Firewall lan1\n/);
  assert.equal(rowNamed(tableNamed(idx, 'Addresses'), '10.50.0.1').network, '');
  const script = toCypher(idx);
  assert.match(script, /SET n:IpAddress, n \+= \{name: '10\.50\.0\.1'/);
  assert.doesNotMatch(script, /pfx-mgmt/);
});

test('digest: follows the document when it changes', () => {
  const doc = sample();
  const before = toDigest(index(doc));
  applyAll(doc, assignIp(index(doc), 'dev-sw-core', '10.50.0.77').ops);
  assert.deepEqual(validate(doc), []);
  const after = toDigest(index(doc));
  assert.notEqual(after, before);
  assert.ok(after.includes('- 10.50.0.77 → Core Switch'));
});

test('digest: an empty site still reads sensibly', () => {
  const doc = {
    meta: { schemaVersion: 5, site: { name: 'Empty Site' }, log: [] },
    definitions: { roles: {}, fields: {} },
    nodes: [],
    edges: [],
  };
  const digest = toDigest(index(doc));
  assert.ok(digest.startsWith('# Empty Site\n'));
  assert.ok(digest.includes('No networks recorded.'));
  assert.deepEqual(
    tables(index(doc)).map((table) => table.rows.length),
    Array(10).fill(0),
  );
});
