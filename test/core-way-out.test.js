/**
 * Where the internet comes in, the way out from each device, and what fails with it.
 * Each layout below is a small site with the same office behind it. The ones that show how
 * an unclear case is read say so in their name.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { index } from '../src/core/graph.js';
import { validate } from '../src/core/validate.js';
import { named, network, office, sample } from './helpers.js';

const names = (devices) => devices.map((device) => device.name);

/** "PC 1 > Front Switch > … > Modem | Fiber": the stops, then the circuits it ends on. */
function wayOut(idx, name) {
  const hops = idx.pathToGateway(named(idx.doc, name).id);
  if (!hops) return 'no way out';
  const lines = idx.wayOut().lines.get(hops.at(-1).device.id) ?? [];
  const circuits = lines.map(({ circuit }) => circuit.name).join(' + ');
  return `${hops.map((hop) => hop.device.name).join(' > ')} | ${circuits || 'no circuit'}`;
}
const fails = (idx, name) => idx.dependentsOf(named(idx.doc, name).id).length;

/** Check a site against { device: [way out, how many others fail with it] }. */
function check(doc, expected) {
  assert.deepEqual(validate(doc), []);
  const idx = index(doc);
  const found = Object.keys(expected).map((name) => [name, [wayOut(idx, name), fails(idx, name)]]);
  assert.deepEqual(Object.fromEntries(found), expected);
  return idx;
}

test('a modem in front of the firewall is where the way out ends', () => {
  const idx = check(
    office({
      devices: { Modem: 'modem', Firewall: 'firewall' },
      cables: [
        ['Modem', 'Firewall'],
        ['Firewall', 'Core Switch'],
      ],
      circuits: [['Fiber', 'Modem']],
    }),
    {
      Modem: ['Modem | Fiber', 6],
      Firewall: ['Firewall > Modem | Fiber', 5],
      'Core Switch': ['Core Switch > Firewall > Modem | Fiber', 4],
      'Front Switch': ['Front Switch > Core Switch > Firewall > Modem | Fiber', 2],
      'PC 1': ['PC 1 > Front Switch > Core Switch > Firewall > Modem | Fiber', 0],
    },
  );
  // The nearest to the internet come first in the list.
  assert.deepEqual(names(idx.dependentsOf(named(idx.doc, 'Modem').id)), [
    'Firewall',
    'Core Switch',
    'Front Switch',
    'PC 3',
    'PC 1',
    'PC 2',
  ]);
});

test('a line on the firewall itself: the way out ends there', () => {
  check(
    office({
      devices: { Firewall: 'firewall' },
      cables: [['Firewall', 'Core Switch']],
      circuits: [
        ['Fiber', 'Firewall'],
        ['Cable', 'Firewall'],
      ],
    }),
    {
      Firewall: ['Firewall | Cable + Fiber', 5], // in the order of the ports they are on
      'Core Switch': ['Core Switch > Firewall | Cable + Fiber', 4],
      'PC 3': ['PC 3 > Core Switch > Firewall | Cable + Fiber', 0],
    },
  );
});

test('a provider’s router in front of the firewall takes everything behind it down', () => {
  check(
    office({
      devices: { 'ISP Router': 'router', Firewall: 'firewall', 'Lobby PC': 'desktop' },
      cables: [
        ['ISP Router', 'Firewall'],
        ['ISP Router', 'Lobby PC'],
        ['Firewall', 'Core Switch'],
      ],
      circuits: [['Fiber', 'ISP Router']],
    }),
    {
      'ISP Router': ['ISP Router | Fiber', 7],
      Firewall: ['Firewall > ISP Router | Fiber', 5],
      'Lobby PC': ['Lobby PC > ISP Router | Fiber', 0], // straight out, not in through the firewall
      'PC 3': ['PC 3 > Core Switch > Firewall > ISP Router | Fiber', 0],
    },
  );
});

test('another router further in is a stop on the way, not the end of it', () => {
  check(
    office({
      devices: { Firewall: 'firewall', 'Guest Router': 'router', 'Guest PC': 'desktop' },
      cables: [
        ['Firewall', 'Core Switch'],
        ['Front Switch', 'Guest Router'],
        ['Guest Router', 'Guest PC'],
      ],
      circuits: [['Fiber', 'Firewall']],
    }),
    {
      Firewall: ['Firewall | Fiber', 7],
      'Core Switch': ['Core Switch > Firewall | Fiber', 6],
      'Guest Router': ['Guest Router > Front Switch > Core Switch > Firewall | Fiber', 1],
      'PC 1': ['PC 1 > Front Switch > Core Switch > Firewall | Fiber', 0],
    },
  );
});

test('with two lines, losing one of them cuts nothing off', () => {
  const twoModems = office({
    devices: { 'Cable Modem': 'modem', 'Fiber Modem': 'modem', Firewall: 'firewall' },
    cables: [
      ['Fiber Modem', 'Firewall'],
      ['Cable Modem', 'Firewall'],
      ['Firewall', 'Core Switch'],
    ],
    circuits: [
      ['Fiber', 'Fiber Modem'],
      ['Cable', 'Cable Modem'],
    ],
  });
  const idx = check(twoModems, {
    'Fiber Modem': ['Fiber Modem | Fiber', 0],
    'Cable Modem': ['Cable Modem | Cable', 0],
    Firewall: ['Firewall > Fiber Modem | Fiber', 5],
    'PC 3': ['PC 3 > Core Switch > Firewall > Fiber Modem | Fiber', 0],
  });
  const others = idx.wayOut().others(named(idx.doc, 'Fiber Modem').id);
  assert.deepEqual(
    others.map(({ circuit, device }) => `${circuit.name} on ${device.name}`),
    ['Cable on Cable Modem'],
  );
  check(
    office({
      devices: { Modem: 'modem', Firewall: 'firewall' },
      cables: [
        ['Modem', 'Firewall'],
        ['Firewall', 'Core Switch'],
      ],
      circuits: [
        ['Fiber', 'Modem'],
        ['Cable', 'Firewall'],
      ],
    }),
    {
      Modem: ['Modem | Fiber', 0],
      Firewall: ['Firewall | Cable', 5],
      'PC 3': ['PC 3 > Core Switch > Firewall | Cable', 0],
    },
  );
});

test('what a second line passes on its way to the firewall is outside, not behind it', () => {
  const twoLines = (cables) =>
    office({
      devices: {
        Modem: 'modem',
        'Cable Modem': 'modem',
        Converter: 'other',
        'WAN Switch': 'switch',
        Firewall: 'firewall',
      },
      cables: [...cables, ['Firewall', 'Core Switch']],
      circuits: [
        ['Fiber', 'Modem'],
        ['Cable', 'Cable Modem'],
      ],
    });
  check(
    twoLines([
      ['Modem', 'Firewall'],
      ['Cable Modem', 'Converter'],
      ['Converter', 'Firewall'],
    ]),
    {
      Converter: ['Converter > Cable Modem | Cable', 0],
      'Cable Modem': ['Cable Modem | Cable', 1],
      Firewall: ['Firewall > Modem | Fiber', 5],
      'PC 3': ['PC 3 > Core Switch > Firewall > Modem | Fiber', 0],
    },
  );
  // The same where the lines meet before they get to the firewall.
  check(
    twoLines([
      ['Modem', 'WAN Switch'],
      ['Cable Modem', 'Converter'],
      ['Converter', 'WAN Switch'],
      ['WAN Switch', 'Firewall'],
    ]),
    {
      Converter: ['Converter > Cable Modem | Cable', 0],
      'Cable Modem': ['Cable Modem | Cable', 0],
      'WAN Switch': ['WAN Switch > Modem | Fiber', 6],
      Firewall: ['Firewall > WAN Switch > Modem | Fiber', 5],
      'PC 3': ['PC 3 > Core Switch > Firewall > WAN Switch > Modem | Fiber', 0],
    },
  );
  // And where they meet on a switch that the whole office shares with the firewall.
  check(
    twoLines([
      ['Modem', 'Core Switch'],
      ['Cable Modem', 'Converter'],
      ['Converter', 'Core Switch'],
    ]),
    {
      Converter: ['Converter > Cable Modem | Cable', 0],
      'Core Switch': ['Core Switch > Modem | Fiber', 5],
      Firewall: ['Firewall > Core Switch > Modem | Fiber', 4],
      'PC 3': ['PC 3 > Core Switch > Firewall > Core Switch > Modem | Fiber', 0],
    },
  );
  // The core switch stays behind the firewall when it is the one a second modem is plugged into.
  check(
    twoLines([
      ['Modem', 'Firewall'],
      ['Cable Modem', 'Core Switch'],
    ]),
    {
      'Core Switch': ['Core Switch > Firewall > Modem | Fiber', 4],
      Firewall: ['Firewall > Modem | Fiber', 5],
      'PC 3': ['PC 3 > Core Switch > Firewall > Modem | Fiber', 0],
    },
  );
});

test('two firewalls share the load: neither takes the site down, the switch before them does', () => {
  check(
    office({
      devices: {
        Modem: 'modem',
        'Outer Switch': 'switch',
        'Firewall A': 'firewall',
        'Firewall B': 'firewall',
      },
      cables: [
        ['Modem', 'Outer Switch'],
        ['Outer Switch', 'Firewall A'],
        ['Outer Switch', 'Firewall B'],
        ['Firewall A', 'Core Switch'],
        ['Firewall B', 'Core Switch'],
      ],
      circuits: [['Fiber', 'Modem']],
    }),
    {
      Modem: ['Modem | Fiber', 8],
      'Outer Switch': ['Outer Switch > Modem | Fiber', 7],
      'Firewall A': ['Firewall A > Outer Switch > Modem | Fiber', 0],
      'Firewall B': ['Firewall B > Outer Switch > Modem | Fiber', 0],
      'PC 3': ['PC 3 > Core Switch > Firewall A > Outer Switch > Modem | Fiber', 0],
    },
  );
});

test('a modem without a firewall or router still leads out', () => {
  check(
    office({
      devices: { Modem: 'modem' },
      cables: [['Modem', 'Core Switch']],
      circuits: [['Fiber', 'Modem']],
    }),
    {
      Modem: ['Modem | Fiber', 5],
      'Core Switch': ['Core Switch > Modem | Fiber', 4],
      'PC 3': ['PC 3 > Core Switch > Modem | Fiber', 0],
    },
  );
});

test('a line with no port recorded: the modem stands in for it, else the firewall, else the router', () => {
  const behind = (devices, first) => ({
    devices,
    cables: [
      ...Object.keys(devices)
        .slice(1)
        .map((name, i) => [Object.keys(devices)[i], name]),
      [first, 'Core Switch'],
    ],
    circuits: [['Fiber', null]],
  });
  const idx = check(office(behind({ Modem: 'modem', Firewall: 'firewall' }, 'Firewall')), {
    Modem: ['Modem | no circuit', 6],
    Firewall: ['Firewall > Modem | no circuit', 5],
    'PC 3': ['PC 3 > Core Switch > Firewall > Modem | no circuit', 0],
  });
  assert.deepEqual(names(idx.wayOut().unplaced), ['Fiber']);
  assert.equal(
    idx.wayOut().partOf(named(idx.doc, 'PC 3').id).recorded,
    false,
    'a guess, and says so',
  );
  check(office(behind({ Firewall: 'firewall' }, 'Firewall')), {
    Firewall: ['Firewall | no circuit', 5],
    'PC 3': ['PC 3 > Core Switch > Firewall | no circuit', 0],
  });
  check(office(behind({ Router: 'router' }, 'Router')), {
    Router: ['Router | no circuit', 5],
    'PC 3': ['PC 3 > Core Switch > Router | no circuit', 0],
  });
  check(office({}), { 'PC 3': ['no way out', 0], 'Core Switch': ['no way out', 0] });
});

test('a line with no port recorded: a router further in is not mistaken for the way in', () => {
  check(
    office({
      devices: { 'Guest Router': 'router', 'Guest PC': 'desktop', Firewall: 'firewall' },
      cables: [
        ['Firewall', 'Core Switch'],
        ['Core Switch', 'Guest Router'],
        ['Guest Router', 'Guest PC'],
      ],
      circuits: [['Fiber', null]],
    }),
    {
      Firewall: ['Firewall | no circuit', 7],
      'Guest PC': ['Guest PC > Guest Router > Core Switch > Firewall | no circuit', 0],
    },
  );
});

test('a line with no port recorded: when several could be the one, none is said to be', () => {
  for (const [role, first, second, cables] of [
    ['modem', 'Modem', 'Old Modem', ['Old Modem', 'Firewall']],
    ['firewall', 'Firewall', 'Vendor Firewall', ['Front Switch', 'Vendor Firewall']],
  ]) {
    const doc = office({
      devices: { [first]: role, [second]: role, Firewall: 'firewall' },
      cables: [
        ['Firewall', 'Core Switch'],
        cables,
        ...(role === 'modem' ? [[first, 'Firewall']] : []),
      ],
      circuits: [['Fiber', null]],
    });
    const idx = check(doc, {
      [first]: [`${first} | no circuit`, 0],
      [second]: [`${second} | no circuit`, 0],
    });
    const part = idx.wayOut().partOf(named(idx.doc, 'PC 3').id);
    assert.equal(part.recorded, false);
    assert.deepEqual(names(part.ends.map((id) => idx.byId.get(id))).sort(), [first, second].sort());
  }
});

test('unclear case: a modem and a firewall on one switch, traffic goes through the firewall', () => {
  check(
    office({
      devices: { Modem: 'modem', Firewall: 'firewall' },
      cables: [
        ['Modem', 'Core Switch'],
        ['Firewall', 'Core Switch'],
        ['Firewall', 'Core Switch'],
      ],
      circuits: [['Fiber', 'Modem']],
    }),
    {
      Modem: ['Modem | Fiber', 6],
      'Core Switch': ['Core Switch > Modem | Fiber', 5],
      Firewall: ['Firewall > Core Switch > Modem | Fiber', 4],
      'PC 3': ['PC 3 > Core Switch > Firewall > Core Switch > Modem | Fiber', 0],
    },
  );
});

test('unclear case: what is plugged into both the modem and the firewall goes through the firewall', () => {
  check(
    office({
      devices: { Modem: 'modem', Firewall: 'firewall', 'Phone System': 'pbx' },
      cables: [
        ['Modem', 'Firewall'],
        ['Modem', 'Phone System'],
        ['Phone System', 'Firewall'],
        ['Firewall', 'Core Switch'],
      ],
      circuits: [['Fiber', 'Modem']],
    }),
    {
      Modem: ['Modem | Fiber', 7],
      Firewall: ['Firewall > Modem | Fiber', 6],
      'Phone System': ['Phone System > Firewall > Modem | Fiber', 0],
    },
  );
});

test('unclear case: a modem and a router on one switch, the router serves only its own', () => {
  check(
    office({
      devices: { Modem: 'modem', 'Wi-Fi Router': 'router', Tablet: 'tablet' },
      cables: [
        ['Modem', 'Core Switch'],
        ['Core Switch', 'Wi-Fi Router'],
        ['Wi-Fi Router', 'Tablet'],
      ],
      circuits: [['Fiber', 'Modem']],
    }),
    {
      Modem: ['Modem | Fiber', 7],
      'Wi-Fi Router': ['Wi-Fi Router > Core Switch > Modem | Fiber', 1],
      'PC 3': ['PC 3 > Core Switch > Modem | Fiber', 0],
    },
  );
});

test('unclear case: a line on a port that is cabled to a modem or router comes in through that', () => {
  for (const [name, role] of [
    ['Modem', 'modem'],
    ['ISP Router', 'router'],
  ]) {
    const doc = office({
      devices: { [name]: role, Firewall: 'firewall' },
      cables: [
        [name, 'Firewall'],
        ['Firewall', 'Core Switch'],
      ],
      circuits: [['Fiber', 'Firewall']],
    });
    const before = index(doc);
    const [wan] = before.portsOf(named(before.doc, 'Firewall').id);
    assert.equal(before.linkOf(wan.id).device.name, name);
    doc.edges.find((edge) => edge.type === 'terminated_at').to = wan.id;
    const idx = check(doc, {
      [name]: [`${name} | Fiber`, 6],
      Firewall: [`Firewall > ${name} | Fiber`, 5],
    });
    const [line] = idx.wayOut().lines.get(named(idx.doc, name).id);
    assert.equal(line.port, idx.byId.get(wan.id), 'the port stays the one that was recorded');
    // Recorded on the other end of that cable it is on the modem or router already.
    doc.edges.find((edge) => edge.type === 'terminated_at').to = before.linkOf(wan.id).port.id;
    check(doc, { [name]: [`${name} | Fiber`, 6], Firewall: [`Firewall > ${name} | Fiber`, 5] });
  }
});

test('unclear case: circuits that are not for the internet are not a way out', () => {
  check(
    office({
      devices: { Firewall: 'firewall', PBX: 'pbx' },
      cables: [
        ['Firewall', 'Core Switch'],
        ['Core Switch', 'PBX'],
      ],
      circuits: [
        ['Phone lines', 'PBX', 'sip'],
        ['Head office', 'Core Switch', 'mpls'],
      ],
    }),
    {
      Firewall: ['Firewall | no circuit', 6],
      PBX: ['PBX > Core Switch > Firewall | no circuit', 0],
      'PC 3': ['PC 3 > Core Switch > Firewall | no circuit', 0],
    },
  );
});

test('unclear case: a modem with no line recorded is not a way out, nor a backup', () => {
  const idx = check(
    office({
      devices: { Modem: 'modem', 'Old Modem': 'modem', Firewall: 'firewall' },
      cables: [
        ['Modem', 'Firewall'],
        ['Old Modem', 'Firewall'],
        ['Firewall', 'Core Switch'],
      ],
      circuits: [['Fiber', 'Modem']],
    }),
    {
      Modem: ['Modem | Fiber', 6],
      'Old Modem': ['no way out', 0],
      Firewall: ['Firewall > Modem | Fiber', 5],
    },
  );
  assert.equal(idx.wayOut().spare(named(idx.doc, 'Old Modem').id), true);
  assert.equal(idx.wayOut().spare(named(idx.doc, 'Modem').id), false);
});

test('parts of a site that are not cabled together do not answer for each other', () => {
  const idx = check(
    office({
      devices: { Modem: 'modem', Firewall: 'firewall', 'Annex Modem': 'modem', Kiosk: 'desktop' },
      cables: [
        ['Firewall', 'Core Switch'],
        ['Annex Modem', 'Kiosk'],
      ],
      circuits: [
        ['Fiber', 'Modem'], // recorded, but its modem is not cabled to anything
        ['Cable', 'Annex Modem'],
      ],
    }),
    {
      Modem: ['Modem | Fiber', 0],
      Kiosk: ['Kiosk > Annex Modem | Cable', 0],
      'Annex Modem': ['Annex Modem | Cable', 1],
      Firewall: ['Firewall | no circuit', 5],
    },
  );
  assert.deepEqual(idx.wayOut().others(named(idx.doc, 'Annex Modem').id), []);
});

test('of two equally short ways the lower port wins, whatever order the file lists things in', () => {
  const doc = office({
    devices: { 'Modem A': 'modem', 'Modem B': 'modem', Firewall: 'firewall' },
    cables: [
      ['Firewall', 'Modem B'],
      ['Firewall', 'Modem A'],
      ['Firewall', 'Core Switch'],
      ['Firewall', 'Core Switch'],
    ],
    circuits: [
      ['Fiber', 'Modem A'],
      ['Cable', 'Modem B'],
    ],
  });
  const backwards = { ...doc, nodes: doc.nodes.toReversed(), edges: doc.edges.toReversed() };
  for (const site of [doc, backwards]) {
    const idx = index(site);
    const hops = idx.pathToGateway(named(idx.doc, 'PC 3').id);
    assert.deepEqual(
      hops.map(({ inPort, device, outPort }) =>
        [inPort?.name, device.name, outPort?.name].filter(Boolean).join(' '),
      ),
      ['PC 3 p1', 'p4 Core Switch p1', 'p3 Firewall p1', 'p1 Modem B'],
    );
    for (const [i, hop] of hops.slice(0, -1).entries())
      assert.deepEqual(
        [hop.cable.from, hop.cable.to].sort(),
        [hop.outPort.id, hops[i + 1].inPort.id].sort(),
      );
  }
});

/* ---------- without a cable ---------- */

/** The office with one firewall, and a tablet that is on no cable. */
const withTablet = ({ devices = {}, cables = [], ...more } = {}) =>
  office({
    devices: { Firewall: 'firewall', Tablet: 'tablet', ...devices },
    cables: [['Firewall', 'Core Switch'], ...cables],
    circuits: [['Fiber', 'Firewall']],
    networks: { '10.0.0.0/24': { gatewayIp: '10.0.0.1' } },
    leases: { Tablet: '10.0.0.0/24' },
    ...more,
  });

test('what is wireless goes out by the only access point, and fails with all on that way', () => {
  check(
    withTablet({ devices: { 'AP 1': 'ap' }, cables: [['Front Switch', 'AP 1']] }), //
    {
      Tablet: ['Tablet > AP 1 > Front Switch > Core Switch > Firewall | Fiber', 0],
      'AP 1': ['AP 1 > Front Switch > Core Switch > Firewall | Fiber', 1],
      'Front Switch': ['Front Switch > Core Switch > Firewall | Fiber', 4],
      Firewall: ['Firewall | Fiber', 7],
    },
  );
});

test('of several access points it can be any: the way goes on where theirs meet', () => {
  const idx = check(
    withTablet({
      devices: { 'AP 1': 'ap', 'AP 2': 'ap', 'AP 3': 'ap', 'Old AP': 'ap' },
      cables: [
        ['Front Switch', 'AP 1'],
        ['Front Switch', 'AP 2'],
        ['Core Switch', 'AP 3'],
      ],
    }),
    {
      Tablet: ['Tablet > Core Switch > Firewall | Fiber', 0],
      'AP 1': ['AP 1 > Front Switch > Core Switch > Firewall | Fiber', 0],
      'Front Switch': ['Front Switch > Core Switch > Firewall | Fiber', 4], // AP 3 is still there
      'Core Switch': ['Core Switch > Firewall | Fiber', 8],
    },
  );
  const [first, second] = idx.pathToGateway(named(idx.doc, 'Tablet').id);
  assert.equal(first.points, 3, 'the one that is in a drawer is not counted');
  assert.equal(second.inPort, undefined);
});

test('a router with Wi-Fi is an access point too, also when nothing is cabled to it', () => {
  const home = {
    devices: { Router: 'wifi-router', Tablet: 'tablet', Bulb: 'iot' },
    circuits: [['Cable', 'Router']],
    networks: { '10.0.0.0/24': {}, '10.0.4.0/24': {} },
    leases: { Tablet: '10.0.0.0/24', Bulb: '10.0.4.0/24' },
  };
  check(network(home), {
    Tablet: ['Tablet > Router | Cable', 0],
    Bulb: ['Bulb > Router | Cable', 0],
    Router: ['Router | Cable', 2],
  });
});

test('without an access point on record, it goes out by the gateway of its network', () => {
  const addresses = { '10.0.0.1': 'Firewall' };
  check(withTablet({ addresses }), {
    Tablet: ['Tablet > Firewall | Fiber', 0],
    Firewall: ['Firewall | Fiber', 6],
  });
  check(withTablet(), { Tablet: ['no way out', 0], Firewall: ['Firewall | Fiber', 5] });
  const apart = { devices: { 'AP 1': 'ap' } }; // which is cabled to nothing
  check(withTablet(apart), { Tablet: ['no way out', 0], 'AP 1': ['no way out', 0] });
});

test('where two buildings each have a firewall, the gateway says which of them it is in', () => {
  check(
    withTablet({
      devices: { 'AP 1': 'ap', 'Annex Firewall': 'firewall', 'Annex AP': 'ap', Phone: 'mobile' },
      cables: [
        ['Core Switch', 'AP 1'],
        ['Annex Firewall', 'Annex AP'],
      ],
      circuits: [
        ['Fiber', 'Firewall'],
        ['Cable', 'Annex Firewall'],
      ],
      networks: {
        '10.0.0.0/24': { gatewayIp: '10.0.0.1' },
        '10.0.4.0/24': { gatewayIp: '10.0.4.1' },
      },
      addresses: { '10.0.0.1': 'Firewall', '10.0.4.1': 'Annex Firewall' },
      leases: { Tablet: '10.0.0.0/24', Phone: '10.0.4.0/24' },
    }),
    {
      Tablet: ['Tablet > AP 1 > Core Switch > Firewall | Fiber', 0],
      Phone: ['Phone > Annex AP > Annex Firewall | Cable', 0],
      'Annex Firewall': ['Annex Firewall | Cable', 2],
      Firewall: ['Firewall | Fiber', 7],
    },
  );
});

test('nothing recorded, nothing cabled, nobody there: no way out and nothing fails', () => {
  const idx = index(sample());
  assert.equal(idx.pathToGateway('not-a-record'), null);
  assert.deepEqual(idx.dependentsOf('not-a-record'), []);
  const empty = index(network({ devices: {} }));
  assert.deepEqual([...empty.wayOut().ends], []);
});

/** Small networks of every shape, the same ones each time. */
function* networks(count) {
  let seed = 7;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const pick = (list) => list[Math.floor(random() * list.length)];
  const roles = [
    'firewall',
    'router',
    'modem',
    'core-switch',
    'switch',
    'switch',
    'desktop',
    'server',
  ];
  for (let n = 0; n < count; n++) {
    const list = Array.from({ length: 3 + Math.floor(random() * 12) }, (_, i) => `D${i}`);
    const cables = list
      .slice(1)
      .filter(() => random() < 0.93)
      .map((name) => [list[Math.floor(random() * list.indexOf(name))], name]);
    // Every other network has loops.
    for (let extra = n % 2 ? Math.floor(random() * 5) : 0; extra > 0; extra--) {
      const [a, b] = [pick(list), pick(list)];
      if (a !== b) cables.push([a, b]);
    }
    yield {
      loops: n % 2 === 1,
      doc: network({
        devices: Object.fromEntries(list.map((name) => [name, pick(roles)])),
        cables,
        circuits: ['L1', 'L2', 'L3']
          .slice(Math.floor(random() * 4))
          .map((name) => [name, random() < 0.85 ? pick(list) : null, pick(['internet', 'sip'])]),
      }),
    };
  }
}

test('what holds on any network', () => {
  let compared = 0;
  for (const { doc, loops } of networks(400)) {
    const idx = index(doc);
    const way = idx.wayOut();
    const devices = idx.ofType('device');
    const lost = new Map(devices.map(({ id }) => [id, new Set(idx.dependentsOf(id))]));
    for (const device of devices) {
      const { ends, recorded } = way.partOf(device.id);
      const hops = idx.pathToGateway(device.id);
      if (!hops) {
        assert.ok(!ends.length || way.spare(device.id), 'only where there is no way out');
        for (const gone of lost.values()) assert.ok(!gone.has(device), 'has nothing to lose');
        continue;
      }
      const last = hops.at(-1).device.id;
      assert.equal(hops[0].device, device);
      assert.ok(ends.includes(last), 'ends where the internet comes in');
      if (recorded) assert.ok(way.lines.has(last), 'which is on a circuit, if one is recorded');
      for (const [i, { device: at, outPort, cable }] of hops.slice(0, -1).entries()) {
        const link = idx.linkOf(outPort.id);
        assert.equal(idx.ownerOf(outPort.id), at, 'leaves by a port of its own');
        assert.equal(link.edge, cable);
        assert.equal(link.port, hops[i + 1].inPort, 'over a cable that is there');
      }
      const on = new Set(hops.map((hop) => hop.device));
      const isFirewall = (node) => idx.role(node).chain.includes('firewall');
      for (const other of devices) {
        if (other === device) continue;
        const cut = lost.get(other.id).has(device);
        if (cut) assert.ok(on.has(other), 'what cuts a device off is on its way out');
        // Without loops, one way in and one firewall at most, there is no way around anything.
        if (loops || ends.length > 1 || devices.filter(isFirewall).length > 1) continue;
        compared += 1;
        assert.equal(cut, on.has(other), 'and everything on its only way out cuts it off');
      }
    }
  }
  assert.ok(compared > 1000, `${compared} pairs compared`);
});

test('what holds on any network for what is wireless', () => {
  let shared = 0;
  for (const { doc } of networks(400)) {
    // Some of the devices are access points, and one more is on Wi-Fi.
    const devices = doc.nodes.filter(({ type }) => type === 'device');
    for (const [i, { attrs }] of devices.entries()) if (i % 3 === 1) attrs.role = 'ap';
    const tablet = { ...structuredClone(devices[0]), id: 'dev-tablet', name: 'Tablet' };
    Object.assign(tablet.attrs, { role: 'tablet', ipAssignment: 'dhcp' });
    doc.nodes.push(tablet, { ...structuredClone(tablet), id: 'pfx-a', type: 'prefix', attrs: {} });
    doc.nodes.at(-1).name = '10.0.0.0/24';
    doc.edges.push({ from: 'dev-tablet', type: 'leases_from', to: 'pfx-a' });
    const idx = index(doc);
    assert.equal(idx.connectionOf(tablet), 'wireless');
    const ways = devices
      .filter((device) => idx.role(device).chain.includes('ap'))
      .map((device) => ({ device, stops: idx.pathToGateway(device.id)?.map((hop) => hop.device) }))
      .filter(({ stops }) => stops);
    const hops = idx.pathToGateway('dev-tablet');
    assert.equal(Boolean(hops), new Set(ways.map(({ stops }) => stops.at(-1))).size === 1);
    const onward = hops?.slice(1).map(({ device }) => device) ?? [];
    for (const { stops } of ways)
      if (hops) assert.deepEqual(stops.slice(-onward.length), onward, 'where they have met');
    if (hops && ways.length > 1) shared += 1;
    for (const { id } of devices) {
      const lost = idx.dependentsOf(id);
      const isCut = (device) => device.id === id || lost.includes(device);
      const all = ways.length > 0 && ways.every(({ device }) => isCut(device));
      assert.equal(lost.includes(tablet), all, 'it is cut off when every access point is');
    }
  }
  assert.ok(shared > 50, `${shared} with a choice of access points`);
});
