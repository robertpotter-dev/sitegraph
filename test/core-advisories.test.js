/** What Checks says about a site: what is asked for, what is not, and what cannot be right. */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { advisories, ASKED, askedOf } from '../src/core/advisories.js';
import { index } from '../src/core/graph.js';
import { applyAll } from '../src/core/ops.js';
import * as plans from '../src/core/plans.js';
import { resolveRole, roleOptions } from '../src/core/roles.js';
import { BUILTIN_ROLES, NODE_TYPES } from '../src/core/schema.js';
import { validate } from '../src/core/validate.js';
import { named, network, sample } from './helpers.js';

const run = (doc, plan) => applyAll(doc, plan(index(doc)).ops);

/** What is still missing from a record, in the order it is asked for, or from the site itself. */
const missing = (doc, name) => {
  const id = name && named(doc, name).id;
  return advisories(index(doc))
    .filter(({ needs, nodeId }) => needs && nodeId === id)
    .map(({ needs }) => needs);
};

/** What cannot be right in a site: the kind, and the sentence about it. */
const wrong = (doc) =>
  advisories(index(doc))
    .filter(({ needs }) => !needs)
    .map(({ code, message }) => [code, message]);

/* ---------------------------------- what is still missing ---------------------------------- */

const GEAR = ['a management address', 'a hostname', 'a serial number', 'a model'];
const HARDWARE = ['a MAC address', 'a serial number', 'a model'];

/** What a device is asked for when it has a name and a role, and nothing else yet. */
const NEW = {
  firewall: ['a location', 'ports', ...GEAR],
  router: ['a location', 'ports', ...GEAR],
  'wifi-router': ['a location', 'ports', ...GEAR],
  'core-switch': ['a location', 'ports', ...GEAR],
  switch: ['a location', 'ports', ...GEAR],
  server: ['a location', 'a cable', ...GEAR],
  pbx: ['a location', 'a cable', ...GEAR],
  nvr: ['a location', 'a cable', ...GEAR],
  modem: ['a location'],
  ap: ['a location', 'a cable', 'an IP address', ...HARDWARE],
  ups: ['a location', 'a cable', 'an IP address', ...HARDWARE],
  printer: ['a location', 'a cable', 'a network', ...HARDWARE],
  mfp: ['a location', 'a cable', 'a network', ...HARDWARE],
  desktop: ['a location', 'a cable', 'a network', 'a hostname', 'a MAC address'],
  phone: ['a location', 'a cable', 'a network', 'a MAC address', 'an extension'],
  camera: ['a location', 'a cable', 'a network', 'a MAC address'],
  tv: ['a location', 'a cable', 'a network', 'a MAC address'],
  iot: ['a location', 'a network', 'a MAC address'],
  other: ['a location'], // which may well be no network device at all
  laptop: ['a location or a user', 'a network', 'a hostname', 'a MAC address'],
  mobile: ['a location or a user', 'a network'],
  tablet: ['a location or a user', 'a network'],
};

/** Add a device the way the form does it: with the ports and the IP assignment of its role. */
function add(doc, role, { name = 'New', attrs = {}, ...more } = {}) {
  const { defaultIpAssignment = 'none', defaultPorts = 0 } = resolveRole(doc, role).behavior;
  const device = {
    ...{ type: 'device', name, portCount: defaultPorts },
    attrs: { role, ipAssignment: defaultIpAssignment, ...attrs },
    ...more,
  };
  run(doc, (idx) => plans.createRecord(idx, device));
  return doc;
}

test('a device is asked for what someone will need of one like it, and for nothing else', () => {
  const roles = roleOptions(network({ devices: {} })).map(({ id }) => id);
  const asked = roles.map((role) => [role, missing(add(network({ devices: {} }), role), 'New')]);
  assert.deepEqual(Object.fromEntries(asked), NEW);
});

test('whatever a role asks for is a field, with words for it and where to find it', () => {
  for (const [role, { behavior }] of Object.entries(BUILTIN_ROLES))
    for (const field of behavior?.asksFor ?? [])
      assert.match(ASKED[field] ?? '', /^an? /, `${role} asks for ${field}`);
  for (const field of Object.keys(ASKED)) assert.ok(NODE_TYPES.device.fields[field].where, field);
});

/** A small site that nothing is missing from. */
function whole() {
  const doc = network({
    devices: { Router: 'router' },
    circuits: [['Line', 'Router']],
    places: { Closet: null, Office: null },
    at: { Router: 'Closet' },
    networks: {
      '10.0.0.0/24': { gatewayIp: '10.0.0.1', dhcpRanges: ['10.0.0.100 - 10.0.0.200'] },
    },
    addresses: { '10.0.0.1': 'Router' },
  });
  doc.meta.site.address = '1 Example Road';
  named(doc, 'Line').attrs.circuitId = 'EX-1';
  Object.assign(named(doc, 'Router').attrs, { hostname: 'gw', serial: 'EX-2', model: 'R-1' });
  assert.deepEqual(advisories(index(doc)), []);
  return doc;
}
/** Do what a piece of advice about a device asks for. Someone who cannot find it writes none. */
function settle(doc, { code, field }) {
  const plan = {
    'device.no-ports': (idx) => plans.addPorts(idx, 'dev-new', { count: 8 }),
    'device.unconnected': (idx) =>
      plans.connect(idx, idx.portsOf('dev-new')[0].id, { deviceId: 'dev-router', name: 'lan 1' }),
  }[code];
  const answer = {
    place: { place: { locationId: 'loc-office' } },
    network: { networkId: 'pfx-10-0-0-0-24' },
    address: { address: '10.0.0.9' },
  }[field] ?? { attrs: { [field]: 'none' } };
  run(doc, plan ?? ((idx) => plans.updateRecord(idx, 'dev-new', answer)));
}

test('whatever is asked of a device can be answered, of one in use and of a spare', () => {
  for (const role of Object.keys(NEW))
    for (const isSpare of [false, true]) {
      const doc = whole();
      add(doc, role, isSpare ? { attrs: { ipAssignment: 'none' }, portCount: 24 } : {});
      const steps = [];
      for (let next; (next = advisories(index(doc))[0]) && steps.length < 9; steps.push(next.needs))
        settle(doc, next);
      const says = `${role}, ${isSpare ? 'a spare' : 'in use'}: ${steps}`;
      assert.deepEqual(advisories(index(doc)), [], says);
      assert.deepEqual(validate(doc), [], says);
      assert.equal(new Set(steps).size, steps.length, `${says}: nothing comes back`);
      if (isSpare) assert.ok(!steps.includes('a cable') && !steps.includes('a network'), says);
    }
});

test('a role of the site itself asks for what the one it is based on does', () => {
  const doc = network({ devices: { Kiosk: 'kiosk', PC: 'desktop' } });
  doc.definitions.roles.kiosk = { label: 'Kiosk', extends: 'desktop' };
  for (const { attrs } of doc.nodes) attrs.ipAssignment = 'dhcp';
  assert.deepEqual(missing(doc, 'Kiosk'), missing(doc, 'PC'));
  assert.ok(missing(doc, 'Kiosk').includes('a hostname'));
});

test('only what is on a network is asked for what it is known by there', () => {
  const { behavior } = resolveRole(sample(), 'printer');
  const asked = (ipAssignment) => askedOf(behavior, { ipAssignment });
  assert.deepEqual(asked('dhcp'), ['mac', 'serial', 'model'], 'in the order of the form');
  assert.deepEqual(asked('none'), ['serial', 'model'], 'support asks for these of a spare too');
  // Most phones make up a new address for each network, so one is only asked for where it counts.
  const mobile = resolveRole(sample(), 'mobile').behavior;
  assert.deepEqual(askedOf(mobile, { ipAssignment: 'dhcp' }), []);
  assert.deepEqual(askedOf(mobile, { ipAssignment: 'dhcp-reservation' }), ['mac']);
});

test('what someone carries around is with them, and needs no location as well', () => {
  const doc = network({ devices: { Laptop: 'laptop', Phone: 'phone' } });
  for (const name of ['Laptop', 'Phone']) {
    assert.match(missing(doc, name)[0], /^a location/);
    run(doc, (idx) => plans.createRecord(idx, { type: 'person', name: `${name} user`, attrs: {} }));
    const userId = named(doc, `${name} user`).id;
    run(doc, (idx) => plans.updateRecord(idx, named(doc, name).id, { userId }));
  }
  assert.ok(!missing(doc, 'Laptop').some((needs) => needs.startsWith('a location')));
  assert.equal(missing(doc, 'Phone')[0], 'a location', 'a desk phone stays on its desk');
});

/* ---------- cables ---------- */

test('a cable is only missed on what has a port for one, and a network on what has neither', () => {
  const doc = network({
    devices: {
      ...{ PC: 'desktop', Laptop: 'laptop', Loaner: 'loaner', Switch: 'switch' },
      ...{ Phone: 'phone', Bulb: 'iot', 'New Phone': 'mobile', 'New Bulb': 'iot', UPS: 'ups' },
    },
    networks: { '10.0.0.0/24': {} },
    leases: { Phone: '10.0.0.0/24', Laptop: '10.0.0.0/24', PC: '10.0.0.0/24' },
    addresses: { '10.0.0.9': 'Bulb' },
  });
  doc.definitions.roles.loaner = { label: 'Loaner laptop', extends: 'laptop' };
  for (const name of ['New Phone', 'New Bulb']) named(doc, name).attrs.ipAssignment = 'dhcp';
  // A laptop has a port as well, and is seldom plugged in there.
  for (const name of ['PC', 'Laptop', 'Loaner'])
    run(doc, (idx) => plans.addPorts(idx, named(doc, name).id, { count: 1 }));
  assert.deepEqual(validate(doc), []);
  const about = ['ports', 'a cable', 'a network'];
  const said = idxed(doc, (name) => missing(doc, name).filter((needs) => about.includes(needs)));
  assert.deepEqual(said, {
    ...{ PC: ['a cable'], Laptop: [], Loaner: [], Switch: ['ports'], Phone: [], Bulb: [] },
    ...{ 'New Phone': ['a network'], 'New Bulb': ['a network'], UPS: [] },
  });
  const kind = (name) => index(doc).connectionOf(named(doc, name));
  assert.deepEqual(['PC', 'Laptop', 'Phone', 'Bulb', 'UPS'].map(kind), [
    ...['unplugged', 'wireless', 'wireless', 'wireless', 'none'],
  ]);
});
/** What something gives for each device, by name. */
function idxed(doc, of) {
  const names = index(doc)
    .ofType('device')
    .map(({ name }) => name);
  return Object.fromEntries(names.map((name) => [name, of(name)]));
}

test('a router that the internet comes in on is not asked for a cable, and a modem is', () => {
  const alone = (role, circuits = [['Cable', 'Box']]) =>
    missing(network({ devices: { Box: role }, circuits }), 'Box').filter((needs) =>
      ['ports', 'a cable'].includes(needs),
    );
  for (const role of ['wifi-router', 'firewall']) {
    assert.deepEqual(alone(role), []);
    assert.deepEqual(alone(role, []), ['ports']);
  }
  assert.deepEqual(alone('modem'), ['a cable'], 'though it has no address either');
});

test('the port that a device is plugged into can say which network it is on', () => {
  const doc = network({
    devices: { Switch: 'switch', PC: 'desktop' },
    cables: [['Switch', 'PC']],
    networks: { '10.0.0.0/24': { vlanId: 20 } },
  });
  named(doc, 'PC').attrs.ipAssignment = 'dhcp';
  const port = doc.nodes.find(({ id }) => id === 'if-switch-1').attrs;
  const isAsked = () => missing(doc, 'PC').includes('a network');
  assert.ok(isAsked());
  port.accessVlan = 20;
  assert.ok(!isAsked());
  port.accessVlan = 30;
  assert.ok(isAsked(), 'nothing says which network that is');
  Object.assign(port, { portMode: 'trunk', accessVlan: 20 });
  assert.ok(isAsked(), 'a trunk carries several');
});

/* ---------- the site, its networks and its circuits ---------- */

test('a new site is asked where it is, for a network and for an internet circuit', () => {
  const doc = network({ devices: {} });
  assert.deepEqual(missing(doc), ['an address', 'a network', 'an internet circuit']);
  doc.meta.site.address = '  ';
  assert.equal(missing(doc).length, 3);
  doc.meta.site.address = '1 Example Road';
  run(doc, (idx) => plans.createRecord(idx, { type: 'prefix', name: '10.0.0.0/24', attrs: {} }));
  const line = { type: 'circuit', name: 'Line', attrs: { circuitType: 'internet' } };
  run(doc, (idx) => plans.createRecord(idx, line));
  assert.deepEqual(missing(doc), []);
  assert.deepEqual(missing(doc, 'Line'), ['the port it is plugged into', 'a circuit ID']);
  // These come in over another line, and have a number to call about all the same.
  for (const circuitType of ['sip', 'pots']) {
    named(doc, 'Line').attrs.circuitType = circuitType;
    assert.deepEqual(missing(doc, 'Line'), ['a circuit ID'], circuitType);
  }
});

test('a network that something leases from needs a gateway and a DHCP range', () => {
  const doc = network({
    devices: { PC: 'desktop', Router: 'router' },
    networks: { '10.0.0.0/24': {}, '10.0.9.0/24': {} },
    leases: { PC: '10.0.0.0/24' },
  });
  assert.deepEqual(missing(doc, '10.0.9.0/24'), [], 'a storage network may have neither');
  assert.deepEqual(missing(doc, '10.0.0.0/24'), ['a gateway', 'a DHCP range']);
  const { attrs } = named(doc, '10.0.0.0/24');
  Object.assign(attrs, { gatewayIp: '10.0.0.1', dhcpRanges: ['10.0.0.100 - 10.0.0.200'] });
  assert.deepEqual(missing(doc, '10.0.0.0/24'), ['a device for its gateway 10.0.0.1']);
  run(doc, (idx) => plans.assignIp(idx, 'dev-router', '10.0.0.1'));
  assert.deepEqual(missing(doc, '10.0.0.0/24'), []);
});

/* ---------------------------------- what cannot be right ---------------------------------- */

test('equipment that is not cabled to the rest of the site is pointed out, once', () => {
  const cameras = { Recorder: 'nvr', 'Cam 1': 'camera', 'Cam 2': 'camera' };
  const site = (more = {}) =>
    network({
      devices: {
        ...{ Router: 'router', Core: 'core-switch', PC: 'desktop' },
        ...{ Switch: 'switch', 'PC 2': 'desktop', 'PC 3': 'desktop', ...cameras },
      },
      cables: [
        ...[
          ['Router', 'Core'],
          ['Core', 'PC'],
          ['Switch', 'PC 2'],
        ],
        ...[
          ['Switch', 'PC 3'],
          ['Recorder', 'Cam 1'],
          ['Recorder', 'Cam 2'],
        ],
      ],
      circuits: [['Line', 'Router']],
      networks: { '10.0.0.0/24': {}, '10.0.9.0/24': {} },
      leases: {
        ...{ PC: '10.0.0.0/24', 'PC 2': '10.0.0.0/24', 'PC 3': '10.0.0.0/24' },
        ...{ 'Cam 1': '10.0.9.0/24', 'Cam 2': '10.0.9.0/24' },
      },
      ...more,
    });
  const uplink = 'Switch, with 2 devices on it, is not cabled to the rest of the site';
  assert.deepEqual(wrong(site()), [['device.cut-off', uplink]], 'the cameras are on their own');
  // Without a way in there is no rest of the site yet, and that is what is asked for first.
  assert.deepEqual(wrong(site({ devices: { Switch: 'switch', PC: 'desktop' }, circuits: [], networks: {}, leases: {}, cables: [['Switch', 'PC']] })), []); // prettier-ignore
  const connected = site();
  const far = { deviceId: 'dev-core', name: 'uplink' };
  run(connected, (idx) => plans.addPorts(idx, 'dev-switch', { names: ['up'] }));
  run(connected, (idx) => plans.connect(idx, named(connected, 'up').id, far));
  assert.deepEqual(wrong(connected), []);
});

test('a MAC address with something missing is pointed out, and a word in its place is not', () => {
  const said = (mac) => {
    const doc = network({ devices: { PC: 'desktop' } });
    named(doc, 'PC').attrs.mac = mac;
    return wrong(doc).map(([, message]) => /“(.*)”/.exec(message)[1]);
  };
  const right = '00:1A:2B:3C:4D:5E';
  for (const fine of [right, `${right}, 00:1A:2B:3C:4D:5F`, '001a.2b3c.4d5e', 'none', 'random'])
    assert.deepEqual(said(fine), [], fine);
  for (const word of ['not readable', 'see label', `${right} (wireless)`, 'behind the TV', ''])
    assert.deepEqual(said(word), [], word);
  for (const typo of ['00:1A:2B:3C:4D', '00-1A-2B-3C-4D-5', '001A2B3C4D', '0O:1A:2B:3C:4D:5E'])
    assert.deepEqual(said(typo), [typo], typo);
  assert.deepEqual(said(`${right}, 00:1A:2B:3C`), ['00:1A:2B:3C'], 'one of two');
});

test('a device on one network and its port on another cannot both be right', () => {
  const doc = network({
    devices: { Switch: 'switch', PC: 'desktop', Phone: 'phone', Server: 'server' },
    cables: ['PC', 'Phone', 'Server'].map((name) => ['Switch', name]),
    networks: { '10.0.2.0/24': { vlanId: 20 }, '10.0.3.0/24': { vlanId: 30 } },
    leases: Object.fromEntries(['PC', 'Phone', 'Server'].map((name) => [name, '10.0.2.0/24'])),
  });
  const ports = ['1', '2', '3'].map((n) => doc.nodes.find(({ id }) => id === `if-switch-${n}`));
  for (const { attrs } of ports) attrs.accessVlan = 20;
  assert.deepEqual(wrong(doc), []);
  for (const { attrs } of ports) attrs.accessVlan = 30;
  // A desk phone has a VLAN of its own, and a server can be on several.
  assert.deepEqual(wrong(doc), [
    [
      'device.other-vlan',
      'PC is on 10.0.2.0/24, but Switch p1 is on VLAN 30, which is 10.0.3.0/24',
    ],
  ]);
  ports[0].attrs = { portMode: 'trunk' };
  assert.deepEqual(wrong(doc), []);
  Object.assign(ports[0].attrs, { portMode: 'access', accessVlan: 99 });
  assert.deepEqual(wrong(doc), [], 'no network is known to be on that one');
});

test('a VLAN from the mode a port is not in is pointed out, and can be taken away', () => {
  const doc = network({ devices: { Switch: 'switch', PC: 'desktop' }, cables: [['Switch', 'PC']] });
  const port = doc.nodes.find(({ id }) => id === 'if-switch-1');
  const said = (of) => wrong(of).filter(([code]) => code === 'port.other-mode');
  Object.assign(port.attrs, { accessVlan: 20 });
  assert.deepEqual(said(doc), []);
  Object.assign(port.attrs, { nativeVlan: 1, allowedVlans: 'all' });
  assert.deepEqual(said(doc), [
    [
      'port.other-mode',
      'Switch p1 is an access port, but has Native VLAN and Allowed VLANs filled in',
    ],
  ]);
  const trunk = structuredClone(doc);
  trunk.nodes.find(({ id }) => id === port.id).attrs = { portMode: 'trunk', accessVlan: 20 };
  assert.deepEqual(said(trunk), [
    ['port.other-mode', 'Switch p1 is a trunk, but has Access VLAN filled in'],
  ]);
  run(doc, (idx) => plans.clearOtherMode(idx, port.id));
  assert.deepEqual(said(doc), []);
  const { attrs } = doc.nodes.find(({ id }) => id === port.id);
  assert.deepEqual(attrs, { portMode: 'access', accessVlan: 20 });
  assert.throws(() => plans.clearOtherMode(index(doc), port.id), /Nothing is left over/);
});

test('a trunk on the way to the gateway has to allow the VLAN of a device behind it', () => {
  const doc = network({
    devices: { Firewall: 'firewall', Core: 'core-switch', Access: 'switch', PC: 'desktop' },
    cables: [
      ['Firewall', 'Core'],
      ['Core', 'Access'],
      ['Access', 'PC'],
    ],
    circuits: [['Line', 'Firewall']],
  });
  const port = (id) => doc.nodes.find((node) => node.id === id).attrs;
  const said = () => wrong(doc).filter(([code]) => code.startsWith('port.'));
  port('if-access-2').accessVlan = 20;
  const trunk = [port('if-core-2'), port('if-access-1')];
  const allow = (allowedVlans, more) =>
    trunk.forEach((attrs) => Object.assign(attrs, { portMode: 'trunk', allowedVlans, ...more }));
  allow('10,30');
  assert.deepEqual(said(), [
    ['port.vlan-not-allowed', 'Access p1 does not allow VLAN 20, which PC is on'],
    ['port.vlan-not-allowed', 'Core p2 does not allow VLAN 20, which PC is on'],
  ]);
  for (const fine of ['10,20-30', 'all', '', '10, 20'])
    assert.deepEqual((allow(fine), said()), [], fine);
  assert.deepEqual((allow('10', { nativeVlan: 20 }), said()), [], 'the native VLAN goes through');
  allow('twenty', { nativeVlan: undefined });
  assert.deepEqual(said(), [
    ['port.vlans-unreadable', 'Core p2 allows “twenty”, which is not a list of VLANs'],
    ['port.vlans-unreadable', 'Access p1 allows “twenty”, which is not a list of VLANs'],
  ]);
  // Past the gateway of its network a VLAN goes no further, so nothing there has to allow it.
  allow('20');
  Object.assign(port('if-firewall-1'), { portMode: 'trunk', allowedVlans: '10' });
  Object.assign(port('if-core-1'), { portMode: 'trunk', allowedVlans: '10' });
  assert.equal(said().length, 2);
  const withGateway = network({
    devices: { Firewall: 'firewall', Core: 'core-switch', Access: 'switch', PC: 'desktop' },
    cables: [
      ['Firewall', 'Core'],
      ['Core', 'Access'],
      ['Access', 'PC'],
    ],
    circuits: [['Line', 'Firewall']],
    networks: { '10.0.2.0/24': { vlanId: 20, gatewayIp: '10.0.2.1' } },
    addresses: { '10.0.2.1': 'Core' },
  });
  for (const node of withGateway.nodes) {
    const now = doc.nodes.find(({ id }) => id === node.id);
    if (node.type === 'interface') node.attrs = { ...now.attrs };
  }
  const there = wrong(withGateway).filter(([code]) => code.startsWith('port.'));
  assert.deepEqual(there, []);
});

test('a fixed address that DHCP can give away is pointed out, and a reserved one is not', () => {
  const doc = network({
    devices: { Printer: 'printer', Camera: 'camera', Server: 'server' },
    networks: { '10.0.0.0/24': { dhcpRanges: ['10.0.0.50 - 10.0.0.60', '10.0.0.100 - 10.0.0.200'] } },
    addresses: { '10.0.0.200': 'Printer', '10.0.0.150': 'Camera', '10.0.0.99': 'Server' },
  }); // prettier-ignore
  named(doc, 'Camera').attrs.ipAssignment = 'dhcp-reservation';
  assert.deepEqual(wrong(doc), [
    ['ip.in-range', 'Printer is set to 10.0.0.200, which DHCP can give to another device'],
  ]);
});

test('an address that fits no network is pointed out, and one that no device can have', () => {
  const doc = network({
    devices: { Router: 'router', PC: 'desktop', TV: 'tv' },
    networks: { '10.0.0.0/16': { gatewayIp: '10.0.0.1' } },
    addresses: { '10.0.0.1': 'Router', '10.0.5.127': 'PC', '192.0.2.9': 'TV' },
  });
  const strange = ['ip.no-network', '192.0.2.9 is in none of the networks'];
  assert.deepEqual(wrong(doc), [strange]);
  for (const name of ['10.0.0.0/25', '10.0.5.0/25'])
    run(doc, (idx) => plans.createRecord(idx, { type: 'prefix', name, attrs: {} }));
  const last =
    '10.0.5.127 is the network or broadcast address of 10.0.5.0/25, so no device can use it';
  assert.deepEqual(wrong(doc), [['ip.unusable', last], strange]);
  assert.deepEqual(missing(doc, '10.0.0.0/16'), [], 'it is in a narrower network, and there');
  named(doc, '10.0.0.0/16').attrs.gatewayIp = '10.0.0.2';
  assert.deepEqual(missing(doc, '10.0.0.0/16'), ['a device for its gateway 10.0.0.2']);
});

test('a router that is recorded as an access point is pointed out, once', () => {
  const networks = {
    '10.0.0.0/24': { gatewayIp: '10.0.0.1' },
    '10.0.4.0/24': { gatewayIp: '10.0.4.1' },
  };
  const addresses = { '10.0.0.1': 'Box', '10.0.4.1': 'Box' };
  const said = (role) =>
    wrong(network({ devices: { Box: role }, networks, addresses, circuits: [['Cable', 'Box']] }));
  assert.deepEqual(said('ap'), [
    ['device.gateway-role', 'Box is the gateway of 10.0.0.0/24, but its role is Access point'],
  ]);
  for (const role of ['wifi-router', 'router', 'firewall', 'core-switch', 'server'])
    assert.deepEqual(said(role), [], role);
});

test('what only one device can have is pointed out on the second, but not that both have none', () => {
  const doc = network({ devices: { One: 'desktop', Two: 'desktop', Three: 'desktop' } });
  const fill = (name, attrs) => Object.assign(named(doc, name).attrs, attrs);
  for (const answer of ['none', 'None', 'n/a', 'unknown', '-', '?']) {
    for (const name of ['One', 'Two', 'Three'])
      fill(name, { hostname: answer, serial: answer, mac: answer });
    assert.deepEqual(wrong(doc), [], answer);
  }
  fill('One', { hostname: 'pc-1', serial: 'EX1', mac: '00:1A:2B:3C:4D:5E' });
  fill('Three', { hostname: 'PC-1 ', serial: 'ex1', mac: '00:1A:2B:3C:4D:5F, 001a2b3c4d5e' });
  assert.deepEqual(wrong(doc), [
    ['duplicate.hostname', 'Three has the same hostname as One: pc-1'],
    ['duplicate.mac', 'Three has the same MAC address as One: 00:1A:2B:3C:4D:5E'],
    ['duplicate.serial', 'Three has the same serial number as One: ex1'],
  ]);
  assert.deepEqual(validate(doc), [], 'none of it makes the site invalid');
});
