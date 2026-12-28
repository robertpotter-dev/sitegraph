/** The pages of records: all that is filled in is shown, and what deleting one says first. */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { filledIn } from '../src/core/fields.js';
import { index } from '../src/core/graph.js';
import { applyAll } from '../src/core/ops.js';
import * as plans from '../src/core/plans.js';
import { consequences } from '../src/ui/deleting.js';
import { connectForm, newPortName, portChoices, recordForm, syncForm } from '../src/ui/forms.js';
import { html } from '../src/ui/html.js';
import { cablingPage, devicesPage } from '../src/ui/views/lists.js';
import { mapPage } from '../src/ui/views/map.js';
import { overviewPage } from '../src/ui/views/overview.js';
import { portLabels, recordPage, vlanTones } from '../src/ui/views/record.js';
import { counted, dotted, mid, midLink } from '../src/ui/parts.js';
import { freshView } from '../src/ui/state.js';
import { everything, formOf, named, network, office, pageOf, sample, textOf } from './helpers.js';

const squeeze = (text) => text.replace(/\s+/g, ' ').trim();

test('the page of a record shows all that is filled in on it, and on its cable', () => {
  const doc = everything();
  const idx = index(doc);
  const cable = doc.edges.find((edge) => edge.type === 'connected_to');
  const missing = [];
  for (const node of doc.nodes) {
    const page = textOf(recordPage({ idx, ui: {} }, node.id));
    const facts = filledIn(doc, node);
    if (node.type === 'interface') facts.push(...filledIn(doc, cable));
    for (const { key, label, text } of facts) {
      const shown = page.includes(squeeze(text));
      if (!shown) missing.push(`${node.type}: ${label} "${text}"`);
      // A custom field means nothing without its name.
      if (key.startsWith('my-') && !page.includes(`${label} ${text}`))
        missing.push(`${node.type}: "${label}" beside its value`);
    }
  }
  assert.deepEqual(missing, []);
  assert.match(textOf(recordPage({ idx, ui: {} }, 'loc-yard')), /The Yard Location Yard /);
});

test('what people take over into other programs can be copied, once, and nothing else can', () => {
  const doc = everything();
  const copied = (id) =>
    pageOf(recordPage({ idx: index(doc), ui: freshView() }, id))
      .querySelectorAll('button')
      .filter(({ attrs }) => attrs['data-action'] === 'copy')
      .map(({ attrs }) => attrs['data-text']);
  const { 'my-identifier': own } = doc.nodes[0].attrs.custom;
  const fields = (id, ...keys) => [...keys.map((key) => `${id} ${key}`), own];
  assert.deepEqual(copied('dev-b'), [
    '10.0.0.6',
    ...fields('dev-b', 'hostname', 'mac', 'assetTag', 'serial', 'extension', 'did'),
  ]);
  assert.deepEqual(copied('if-b'), copied('dev-b'), 'nor again with a port open');
  assert.deepEqual(
    copied('ckt-a'),
    fields('ckt-a', 'circuitId', 'wanIp', 'staticBlock', 'ispGateway'),
  );
  assert.deepEqual(copied('ip-a'), ['10.0.0.5', own]);
  assert.deepEqual(copied('pfx-a'), ['10.0.0.0/24', '10.0.0.1', own], 'no VLAN and no ranges');
  assert.deepEqual(copied('per-a'), ['dev-b extension', 'dev-b did', ...fields('per-a', 'email')]);
  assert.deepEqual(copied('rack-a'), [own], 'and no height');
});

test('where a record is leads to each of the places it is in', () => {
  const doc = sample();
  const idx = index(doc);
  const linksOn = (name) =>
    pageOf(recordPage({ idx, ui: {} }, named(doc, name).id))
      .querySelectorAll('a')
      .map(({ attrs, text }) => [text, attrs.href]);
  const to = (name) => [name, `#/r/${named(doc, name).id}`];
  for (const place of ['Main Building', 'Main Server Room', 'Main Rack'])
    assert.ok(linksOn('PMM Edge Firewall').some(same(to(place))), place);
  assert.ok(linksOn('Main Server Room').some(same(to('Main Building'))));
  assert.match(
    textOf(recordPage({ idx, ui: {} }, named(doc, 'PMM Edge Firewall').id)),
    /Location Main Building › Main Server Room › Main Rack U42 /,
  );
  doc.edges = doc.edges.filter(({ from }) => from !== named(doc, 'PMM Edge Firewall').id);
  const loose = recordPage({ idx: index(doc), ui: {} }, named(doc, 'PMM Edge Firewall').id);
  assert.match(textOf(loose), /Location Not placed /);
});
const same = (link) => (other) => String(other) === String(link);

test('a page does not tell about itself in its own tables', () => {
  const doc = sample();
  const idx = index(doc);
  const ui = freshView();
  const screen = (id) => pageOf(recordPage({ idx, ui }, id));
  const headings = (id) =>
    screen(id)
      .querySelectorAll('th')
      .map(({ attrs }) => attrs['data-col'])
      .join(' ');
  const person = doc.nodes.find(({ type, id }) => type === 'person' && idx.devicesOf(id).length);
  assert.match(headings(person.id), /^name role (address )?place$/);
  const office = named(doc, 'Back Office');
  assert.match(headings(office.id), /^name role (address )?user$/);
  const rack = named(doc, 'Main Rack');
  const links = screen(rack.id).querySelectorAll('a[href]');
  assert.ok(!links.some(({ attrs }) => attrs.href === `#/r/${rack.id}`), 'no link to this page');
});

test('a person is shown with the numbers of the phones they use, which lead there', () => {
  const doc = sample();
  const [desk, spare] = ['dev-per-gm-phone-2', 'dev-per-om-phone-1'].map((id) =>
    doc.nodes.find((node) => node.id === id),
  );
  const page = (id) => recordPage({ idx: index(doc), ui: freshView() }, id);
  const details = (id) => /Details (.*) History/.exec(textOf(page(id)))[1];
  const none = details('per-gm');
  assert.doesNotMatch(none, /Extension|DID/);

  Object.assign(desk.attrs, { extension: '200', did: '555-0110' });
  assert.equal(details('per-gm'), `Extension 200 DID 555-0110 ${none}`);
  assert.match(String(page('per-gm')), new RegExp(`href="#/r/${desk.id}"[^<]*>200</a`));

  // With two of them it says which is which, also where both ring on the same extension.
  const given = doc.edges.find(({ from, type }) => from === spare.id && type === 'used_by');
  Object.assign(spare, { name: 'Cordless', attrs: { ...spare.attrs, extension: '200' } });
  given.to = 'per-gm';
  const both = 'Extension 200 Cordless 200 VoIP Phone DID 555-0110 VoIP Phone';
  assert.equal(details('per-gm'), `${both} ${none}`);
  assert.match(textOf(page('per-gm')), /Uses .*Cordless .*VoIP Phone .*Details/, 'by name');

  // Whoever gets the phone gets its number, and someone else no longer has it.
  given.to = 'per-om';
  assert.match(details('per-om'), /^Extension 200 /);
  assert.equal(details('per-gm'), `Extension 200 DID 555-0110 ${none}`);
  // A number is something to show, also where nothing else is known.
  doc.nodes.find(({ id }) => id === 'per-om').attrs = {};
  assert.equal(details('per-om'), 'Extension 200');
});

test('a line of short facts can break between two of them, and never starts with a dot', () => {
  const parts = pageOf(html`<p>${dotted(['in p3', undefined, 'out p1', ''])}</p>`)
    .querySelectorAll('span')
    .map(({ attrs, text }) => [attrs.class, text]);
  assert.deepEqual(parts, [
    ['part', 'in p3 ·'],
    ['part', 'out p1'],
  ]);
  assert.equal(textOf(html`${dotted(['in p3', 'out p1'])}`), 'in p3 · out p1');
  assert.equal(textOf(html`${dotted(['alone'])}`), 'alone');
});

test('what is known of a port starts with what it is cabled to', () => {
  const doc = office({
    devices: { Firewall: 'firewall' },
    cables: [['Firewall', 'Core Switch']],
    circuits: [['Fiber', 'Firewall']],
  });
  const idx = index(doc);
  const said = (port) =>
    pageOf(recordPage({ idx, ui: {} }, port.id))
      .querySelectorAll('[id]')
      .find(({ attrs }) => attrs.id === 'part-port')
      .querySelectorAll('h4, dt')
      .map(({ text }) => text);
  const ports = idx.portsOf(named(doc, 'Firewall').id);
  const cabled = ports.find(({ id }) => idx.linkOf(id));
  const outside = ports.find(({ id }) => idx.sources(id, 'terminated_at').length);
  assert.deepEqual(said(cabled).slice(0, 2), ['Cabled to', 'Mode']);
  assert.deepEqual(said(outside).slice(0, 3), ['Cabled to', 'Circuit', 'Mode']);
});

test('many ports go across the page, so that the details of one are beside them', () => {
  // Under the ports of a big switch they were out of sight: choosing one seemed to do nothing.
  const desks = Array.from({ length: 9 }, (_, i) => `Desk ${i + 1}`);
  const doc = network({
    devices: { Hub: 'switch', ...Object.fromEntries(desks.map((name) => [name, 'desktop'])) },
    cables: desks.map((name) => ['Hub', name]),
  });
  const idx = index(doc);
  const across = (id) => {
    const ports = pageOf(recordPage({ idx, ui: {} }, id)).getElementById('part-ports');
    return !ports.around.some(({ attrs }) => attrs.class === 'columns');
  };
  assert.ok(across('dev-hub'));
  assert.ok(!across('dev-desk-1'));
});

test('nobody is asked to select a port on a device that has none', () => {
  const idx = index(office({ devices: { Kiosk: 'desktop' } }));
  const page = textOf(recordPage({ idx, ui: {} }, 'dev-kiosk'));
  assert.match(page, /This device has no ports yet\. Add one to cable it to something\. Path/);
});

test('the field for an address does not show one, which would be from another site', () => {
  const doc = sample();
  const page = pageOf(recordPage({ idx: index(doc), ui: {} }, named(doc, 'Core Switch').id));
  const hints = page.querySelectorAll('input').map(({ attrs }) => attrs.placeholder);
  assert.deepEqual(hints, ['IP address']);
});

test('a port is called by its device too, wherever it is named alone', () => {
  const idx = index(sample());
  const device = named(idx.doc, 'Core Switch');
  const [port] = idx.portsOf(device.id);
  assert.equal(plans.called(idx, port), `Core Switch ${port.name}`);
  assert.equal(plans.called(idx, device), 'Core Switch');
});

test('a circuit is offered the ports of the firewall before those of any switch', () => {
  const doc = sample();
  const idx = index(doc);
  const form = formOf(html`<form>${recordForm(idx, 'circuit')}</form>`);
  const [, ...options] = form.elements['r.termination'].querySelectorAll('option');
  const names = options.map(({ text }) => text.trim());
  const firewall = idx.portsOf(named(doc, 'PMM Edge Firewall').id).length;
  assert.ok(names.slice(0, firewall).every((name) => name.startsWith('PMM Edge Firewall · ')));
  assert.ok(names.length > firewall);
});

test('how many there are of something is said the way people say it', () => {
  for (const [count, label, said] of [
    [1, 'Server', '1 server'],
    [2, 'Core switch', '2 core switches'],
    [3, 'NVR', '3 NVRs'],
    [2, 'UPS', '2 UPSes'],
    [4, 'Access point', '4 access points'],
    [2, 'Battery', '2 batteries'],
    [2, 'Key tray', '2 key trays'],
    [2, 'Mailbox', '2 mailboxes'],
    [0, 'Phone', '0 phones'],
  ])
    assert.equal(counted(count, label), said);
});

test('a name in two pieces is there whole for screen readers, copying and finding', () => {
  const long = 'Warehouse North Access Point 12';
  const { attrs } = pageOf(midLink({ id: 'a', name: long })).querySelectorAll('a')[0];
  assert.equal(attrs.title, long);
  const spans = pageOf(mid(long)).querySelectorAll('span').slice(1);
  assert.deepEqual(
    spans.map((span) => [span.attrs['aria-hidden'] ?? 'read', span.text]),
    [
      ['read', long],
      ['true', 'Warehouse North Access '],
      ['true', 'Point 12'],
    ],
  );
  // A name that is not long is not cut, so it is there once.
  assert.equal(pageOf(mid('Service Switch')).querySelectorAll('span').length, 2);
});

/* ---------- ports ---------- */

test('Tab stops once at the ports of a device: at the one that is open, or the first', () => {
  const doc = sample();
  const idx = index(doc);
  const { id } = named(doc, 'Core Switch');
  const ports = idx.portsOf(id);
  const stops = (port) =>
    pageOf(recordPage({ idx, ui: { port } }, id))
      .querySelectorAll('button[role="option"]')
      .filter(({ attrs }) => attrs.tabindex === '0')
      .map(({ dataset }) => dataset.id);
  assert.deepEqual(stops(null), [ports[0].id]);
  assert.deepEqual(stops(ports[7].id), [ports[7].id]);
});

test('the squares of a network are for the eye; its table has the same in words', () => {
  const doc = sample();
  const idx = index(doc);
  const network = named(doc, '10.50.0.0/24');
  const page = pageOf(recordPage({ idx, ui: freshView() }, network.id));
  const [squares] = page.querySelectorAll('div[class="address-map"]');
  assert.equal(squares.attrs['aria-hidden'], 'true');
  const links = squares.querySelectorAll('a');
  assert.equal(links.length, idx.membersOf(network.id).length);
  assert.ok(links.every(({ attrs }) => attrs.tabindex === '-1'));
  const rows = page
    .querySelectorAll('td')
    .flatMap((cell) => cell.querySelectorAll('a'))
    .map(({ text }) => text.trim());
  for (const { name } of idx.membersOf(network.id)) assert.ok(rows.includes(name), name);
});

test('a port shows which VLAN it is on, in the color that VLAN has on every device', () => {
  const doc = network({
    devices: { Core: 'core-switch', Access: 'switch', PC: 'desktop', Phone: 'phone' },
    cables: [
      ['Core', 'Access'],
      ['Access', 'PC'],
      ['Access', 'Phone'],
      ['Core', 'Phone'],
    ],
    networks: {
      '10.0.2.0/24': { vlanId: 20, description: 'Staff' },
      '10.0.3.0/24': { vlanId: 30 },
    },
  });
  const port = (id) => doc.nodes.find((node) => node.id === id).attrs;
  port('if-access-1').portMode = 'trunk';
  port('if-access-2').accessVlan = 20;
  port('if-access-3').accessVlan = 99;
  port('if-core-2').accessVlan = 99;
  const idx = index(doc);
  assert.deepEqual(
    [...vlanTones(idx)],
    [
      [20, 1],
      [30, 2],
      [99, 3],
    ],
  );
  const page = (name) => String(recordPage({ idx, ui: {} }, named(doc, name).id));
  const access = page('Access');
  const classes = [...access.matchAll(/class="port ([^"]*)"/g)].map(([, found]) => found.trim());
  assert.deepEqual(classes, ['port-trunk', 'port-cabled vlan-1', 'port-cabled vlan-3']);
  assert.match(access, /title="p2 → PC p1, VLAN 20"/);
  const keys = textOf(access.slice(access.lastIndexOf('class="legend"') - 3));
  assert.match(keys, /^VLAN 20 Staff VLAN 99\b/);
  // The same VLAN has the same color on the other switch, and a network without ports has none.
  assert.match(page('Core'), /class="port port-cabled vlan-3"/);
  assert.doesNotMatch(page('Core'), /vlan-2/);
});

test('every port of a device can be told from the others on its faceplate', () => {
  const run = (prefix, count) => Array.from({ length: count }, (_, i) => `${prefix}${i + 1}`);
  assert.deepEqual(portLabels(['p1', 'p2', 'SFP1']), ['1', '2', 'SFP1']);
  assert.deepEqual(portLabels(['Port 1', 'Port 24']), ['1', '24']);
  assert.deepEqual(portLabels(['Gi1/0/23', 'gi1/0/24']), ['1/0/23', '1/0/24']);
  const uplinks = ['Gi1/0/1', 'Gi1/1/1', 'Te1/1/1', 'Te1/1/2'];
  assert.deepEqual(portLabels(uplinks), ['1/0/1', 'Gi1/1/1', 'Te1/1/1', '1/1/2']);
  for (const whole of [['eth0'], ['eth0', 'pc'], ['pc', 'lan', 'phone', 'test'], ['Ethernet 24']])
    assert.deepEqual(portLabels(whole), whole);
  for (const names of [
    [...run('p', 48), ...run('SFP', 4)],
    [...run('GigabitEthernet1/0/', 48), ...run('GigabitEthernet2/0/', 48)],
    ['1', 'p1', 'eth1', 'port 1', 'Port-1'],
    ['wan1', 'wan2', 'lan1', 'lan2', 'mgmt', 'mgmt2'],
  ])
    assert.equal(new Set(portLabels(names)).size, names.length, names.slice(0, 3).join());
});

test('the page of a port opens it, lets another one be chosen, and changes nothing itself', () => {
  const doc = sample();
  const idx = index(doc);
  const [first, second] = idx.portsOf(named(doc, 'Core Switch').id);
  const open = (port) => {
    const ui = Object.freeze({ port });
    const page = pageOf(recordPage({ idx, ui }, first.id));
    const chosen = page.querySelectorAll('button[aria-selected="true"]');
    return [chosen.length, chosen[0]?.dataset.id, Boolean(page.getElementById('part-port'))];
  };
  assert.deepEqual(open(undefined), [1, first.id, true]);
  assert.deepEqual(open(second.id), [1, second.id, true]);
  assert.deepEqual(open(null), [0, undefined, false]);
});

test('a port that a circuit lands on is in use on every page, and does not say it is free', () => {
  // Two ports of the firewall: one for the line and one for the switch.
  const doc = office({
    devices: { Firewall: 'firewall' },
    cables: [['Firewall', 'Core Switch']],
    circuits: [['Fiber', 'Firewall']],
  });
  const idx = index(doc);
  const ui = { filters: {}, lists: { devices: { columns: ['ports'] } } };
  const row = pageOf(devicesPage({ idx, ui }))
    .querySelectorAll('tr[data-href]')
    .find(({ dataset }) => dataset.href === '#/r/dev-firewall');
  assert.equal(row.querySelectorAll('td').at(-1).text.trim(), '2/2');
  assert.match(
    textOf(overviewPage({ idx, store: { session: [] } })),
    /Firewall\s*2 of 2 ports used/,
  );
  assert.match(textOf(mapPage({ idx, ui })), /FIREWALL · 2\/2/);
  const titles = pageOf(recordPage({ idx, ui }, 'dev-firewall'))
    .querySelectorAll('button[role="option"]')
    .map(({ attrs }) => attrs.title);
  assert.deepEqual(titles, ['p1 → Core Switch p1', 'wan fiber → Fiber']);
  assert.match(textOf(cablingPage({ idx, ui })), /^5 cables/, 'a circuit is not a cable');
});

test('a new cable is offered a free port first, and a port with a circuit last', () => {
  const doc = office({
    devices: { Firewall: 'firewall' },
    cables: [['Firewall', 'Core Switch']],
    circuits: [['Fiber', 'Firewall']],
  });
  const choices = () => {
    const { elements } = formOf(
      html`<select name="port">
        ${portChoices(index(doc), 'dev-firewall')}
      </select>`,
    );
    const options = elements.port.querySelectorAll('option');
    const [chosen, ...more] = options.filter(({ attrs }) => 'selected' in attrs);
    assert.deepEqual(more, []);
    return { offers: options.map(({ text }) => text.trim()), chosen: chosen.text.trim() };
  };
  assert.deepEqual(choices(), {
    offers: ['New port…', 'wan fiber (has a circuit)'],
    chosen: 'New port…',
  });
  doc.edges = doc.edges.filter(({ type }) => type !== 'connected_to');
  assert.deepEqual(choices(), {
    offers: ['p1', 'New port…', 'wan fiber (has a circuit)'],
    chosen: 'p1',
  });
});

test('a new cable goes nowhere until a device is chosen, and the likely ones come first', () => {
  const doc = office({
    devices: { Firewall: 'firewall', 'PC 4': 'desktop', 'AP 1': 'ap', Bulb: 'iot' },
    networks: { '10.0.0.0/24': {} },
    leases: { Bulb: '10.0.0.0/24' },
  });
  doc.edges = doc.edges.filter(({ from }) => from !== 'if-core-switch-1');
  const idx = index(doc);
  const form = formOf(connectForm(idx, named(doc, 'PC 1'), idx.portsOf(named(doc, 'PC 1').id)));
  const { device, port, newPort } = form.elements;
  const options = device.querySelectorAll('option');
  assert.equal(options.find(({ attrs }) => 'selected' in attrs).text.trim(), 'Choose a device');
  assert.equal(device.value, '');
  assert.ok('required' in device.attrs, 'the browser stops the form and says so');
  assert.deepEqual(
    options.slice(1).map(({ text }) => text.trim()),
    [
      ...['Core Switch (1 free)', 'Firewall', 'Front Switch (1 free)'], // network equipment
      ...['AP 1', 'PC 4'], // not cabled yet
      ...['Bulb', 'PC 2', 'PC 3'], // cabled, or on Wi-Fi
    ],
  );
  const inUse = () => {
    syncForm(/** @type {any} */ (form), doc);
    return [port, newPort].map(({ disabled }) => !disabled);
  };
  assert.deepEqual(inUse(), [false, false], 'nothing else to fill in yet');
  device.value = 'dev-firewall';
  assert.deepEqual(inUse(), [true, true], 'it has no port, so a new one needs a name');
  port.value = 'if-firewall-1';
  assert.deepEqual(inUse(), [true, false]);
});

test('the name suggested for a new port is one that the device does not have', () => {
  const doc = office();
  const [first, second] = index(doc).portsOf('dev-core-switch');
  assert.equal(newPortName(index(doc), 'dev-core-switch'), 'eth0');
  first.name = 'Eth0 ';
  second.name = 'eth1';
  assert.equal(newPortName(index(doc), 'dev-core-switch'), 'eth2');
});

/* ---------- addresses ---------- */

test('a device says which network each of its addresses is in, and where it leases one', () => {
  const doc = sample();
  const pageFor = (name) =>
    textOf(recordPage({ idx: index(doc), ui: freshView() }, named(doc, name).id));
  const said = (name) => /Addresses (.*?) Address Assign/.exec(pageFor(name))[1];
  assert.equal(said('Core Switch'), '10.50.0.2 10.50.0.0/24 Release');
  assert.match(said('Service PC 01'), /^Leases an address by DHCP from 10\.50\.20\.0\/24\.$/);

  // Without the network, neither of them points at anything.
  const gone = ['10.50.0.0/24', '10.50.20.0/24'].map((name) => named(doc, name).id);
  for (const id of gone) applyAll(doc, plans.removeRecord(index(doc), id).ops);
  assert.equal(said('Core Switch'), '10.50.0.2 In no network Release');
  assert.equal(
    said('Service PC 01'),
    'Leases an address by DHCP. Edit the device to choose its DHCP network.',
  );
  assert.match(pageFor('10.50.0.2'), /Network None Assigned to Core Switch/);
});

/* ---------- before deleting ---------- */

const before = (doc, id) => consequences(doc, plans.removeRecord(index(doc), id).impact);

test('deleting says what goes and what each record is left without', () => {
  const doc = everything();
  assert.deepEqual(before(doc, 'dev-a'), [
    'Deletes its notes and custom fields.',
    'Also deletes 1 port and 1 IP address, with the notes or custom fields of left and 10.0.0.5.',
    'Unplugs 1 cable.',
    'Leaves Line A without a port.',
  ]);
  assert.deepEqual(before(doc, 'per-a').slice(1), ['Leaves Phone B without a user.']);
  assert.deepEqual(before(doc, 'pfx-a').slice(1), [
    'Leaves 10.0.0.5 and 10.0.0.6 without a network.',
    'Leaves Phone B without a DHCP network.',
  ]);
  const wider = { ...doc.nodes.find(({ id }) => id === 'pfx-a'), id: 'pfx-b', name: '10.0.0.0/16' };
  doc.nodes.push(wider);
  assert.deepEqual(before(doc, 'pfx-a').slice(1), ['Leaves Phone B without a DHCP network.']);
});

test('what has nothing else to it is deleted without a question', () => {
  const doc = sample();
  const idx = index(doc);
  const bare = idx.ofType('interface').find((port) => !idx.linkOf(port.id) && !port.attrs.notes);
  assert.deepEqual(before(doc, bare.id), []);
  bare.attrs.notes = 'Broken latch';
  assert.deepEqual(before(doc, bare.id), ['Deletes its notes.']);
  const address = named(doc, '10.50.40.54');
  assert.deepEqual(before(doc, address.id), [], 'releasing an address');
  address.attrs.notes = 'Kept for the label printer';
  assert.deepEqual(before(doc, address.id), ['Deletes its notes.']);

  const floor = named(doc, 'Showroom Floor');
  const count = idx.childrenOf(floor.id).length;
  assert.ok(count > 6);
  const sentence = before(doc, floor.id).at(-1);
  assert.match(
    sentence,
    new RegExp(`^Leaves (.+, ){5}.+ and ${count - 6} more without a place\\.$`),
  );
});

test('a hostname is beside the name of a device only when it says something else', () => {
  const shown = (hostname) => {
    const doc = sample();
    const device = named(doc, 'GM PC 01');
    device.attrs.hostname = hostname;
    const ctx = { idx: index(doc), ui: freshView() };
    const row = textOf(devicesPage(ctx)).split('GM PC 01').slice(1).join('GM PC 01');
    const page = textOf(recordPage(ctx, device.id)).split('Desktop')[1];
    return [row, page].map((text) => text.trim().split(' ').slice(0, 3).join(' '));
  };
  const [plainRow, plainPage] = shown('');
  for (const hostname of ['GM PC 01', 'gm pc 01 ', 'none'])
    assert.deepEqual(shown(hostname), [plainRow, plainPage], hostname);
  const [row, page] = shown('gm-7');
  assert.match(row, /^gm-7 /);
  assert.match(page, /^gm-7 /);
});
