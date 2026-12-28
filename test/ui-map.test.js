/** The map: what goes in the top row, what is drawn between the boxes, and what is named. */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { index } from '../src/core/graph.js';
import { applyAll } from '../src/core/ops.js';
import { addPorts } from '../src/core/plans.js';
import { validate } from '../src/core/validate.js';
import { clipName, drawing, mapPage, mapSize, spanningTree } from '../src/ui/views/map.js';
import { overviewPage } from '../src/ui/views/overview.js';
import { network, office, sample, textOf } from './helpers.js';

/** Every upright and level piece of a path made of M, V and H. */
function pieces(d) {
  const out = [];
  for (const [, x0, y0, rest] of d.matchAll(/M([\d.]+) ([\d.]+)([^M]*)/g)) {
    let [x, y] = [Number(x0), Number(y0)];
    for (const [, way, value] of rest.matchAll(/([VH])([\d.]+)/g)) {
      const to = Number(value);
      out.push(
        way === 'V'
          ? { upright: true, at: x, from: Math.min(y, to), to: Math.max(y, to) }
          : { upright: false, at: y, from: Math.min(x, to), to: Math.max(x, to) },
      );
      if (way === 'V') y = to;
      else x = to;
    }
  }
  return out;
}

/** What is on the map: boxes, blocks, the small labels in them, lines and circuit names. */
function draw(doc) {
  assert.deepEqual(validate(doc), []);
  const page = String(mapPage({ idx: index(doc), ui: {} }));
  const all = (pattern, make) =>
    [...page.matchAll(pattern)].map((match) => make(...match.slice(1)));
  const rect = (x, y, w, h) => ({ x: Number(x), y: Number(y), w: Number(w), h: Number(h) });
  const size = String.raw`x="([\d.]+)"\s+y="([\d.]+)"\s+width="([\d.]+)"\s+height="([\d.]+)"`;
  const boxes = all(
    new RegExp(
      `class="map-node[^>]*>\\s*<title>(.*?) \\([^)]*\\)</title>\\s*<rect\\s+class="map-box"\\s+${size}`,
      'g',
    ),
    (name, ...at) => ({ name: textOf(name), ...rect(...at) }),
  );
  const [width, height] = /class="map"\s+viewBox="0 0 ([\d.]+) ([\d.]+)"/
    .exec(page)
    .slice(1)
    .map(Number);
  return {
    page,
    width,
    height,
    boxes,
    blocks: all(new RegExp(`class="map-block"\\s+${size}`, 'g'), rect),
    chips: all(/class="map-chip[^>]*>\s*<title>(.*?) \(/g, textOf),
    // Lines that leave the top row for something the tree already has a place for.
    joins: all(/class="map-over" d="(.*?)"/g, (d) => d),
    links: all(/class="map-link"\s+d="(M[\d.]+ [\d.]+V[\d.]+H[\d.]+V[\d.]+)"/g, (d) => d),
    circuits: all(
      /<g class="map-wan">([\s\S]*?)<text class="map-meta" x="([\d.]+)" y="([\d.]+)"[^>]*>([\s\S]*?)<\/text/g,
      (before, x, y, shown) => ({
        shown: textOf(shown),
        full: textOf(/<title>(.*?)<\/title>/.exec(before)?.[1] ?? shown),
        x: Number(x),
        y: Number(y),
      }),
    ),
    box: (name) => boxes.find((box) => box.name === name),
  };
}
const middle = ({ x, w }) => x + w / 2;

/** The names of the devices that are on Overview, in a box or on a line of a closet. */
const onOverview = (idx) =>
  [
    ...String(overviewPage({ idx, store: { session: [] } })).matchAll(
      /<a class="(?:shape-box|closet-row)" [^>]*>\s*<strong>(.*?)<\/strong>/g,
    ),
  ].map((match) => textOf(match[1]));

const MODEM = {
  devices: { Modem: 'modem', Firewall: 'firewall' },
  cables: [
    ['Modem', 'Firewall'],
    ['Firewall', 'Core Switch'],
  ],
};
const TWO_MODEMS = {
  devices: { ...MODEM.devices, 'Cable Modem': 'modem' },
  cables: [...MODEM.cables, ['Cable Modem', 'Firewall']],
};

test('a line comes in at the top, above its modem, with the firewall below', () => {
  const { box, circuits, joins } = draw(office({ ...MODEM, circuits: [['Fiber', 'Modem']] }));
  assert.deepEqual(
    circuits.map(({ full, x }) => [full, x]),
    [['Fiber', middle(box('Modem'))]],
  );
  assert.ok(circuits[0].y < box('Modem').y);
  assert.ok(box('Modem').y < box('Firewall').y);
  assert.ok(box('Firewall').y < box('Core Switch').y);
  assert.deepEqual(joins, []);
});

test('a line on the port of the firewall that a modem is plugged into shows above the modem', () => {
  const doc = office({ ...MODEM, circuits: [['Fiber', 'Firewall']] });
  const [wan] = index(doc).neighbors('dev-firewall');
  doc.edges.find((edge) => edge.type === 'terminated_at').to = wan.port.id;
  const { box, circuits } = draw(doc);
  assert.deepEqual(
    circuits.map(({ full, x }) => [full, x]),
    [['Fiber', middle(box('Modem'))]],
  );
});

test('two modems stand side by side, each with a line down to the firewall', () => {
  const { box, circuits, joins } = draw(
    office({
      ...TWO_MODEMS,
      circuits: [
        ['Fiber', 'Modem'],
        ['Cable', 'Cable Modem'],
      ],
    }),
  );
  assert.equal(box('Modem').y, box('Cable Modem').y);
  assert.equal(box('Modem').x, box('Cable Modem').x + box('Cable Modem').w + 28);
  assert.deepEqual(
    circuits.map(({ full, x }) => [full, x]),
    [
      ['Cable', middle(box('Cable Modem'))],
      ['Fiber', middle(box('Modem'))],
    ],
  );
  assert.equal(joins.length, 1);
  const down = pieces(joins[0]);
  assert.equal(down[0].at, middle(box('Modem')));
  assert.equal(down.at(-1).to, box('Firewall').y);
});

test('a line between two boxes of the top row goes round what stands between them', () => {
  const { box, joins } = draw(
    office({
      ...TWO_MODEMS,
      circuits: [
        ['Fiber', 'Modem'],
        ['Cable', 'Cable Modem'],
        ['LTE', 'Firewall'],
      ],
    }),
  );
  const row = ['Firewall', 'Cable Modem', 'Modem'].map(box);
  assert.ok(row[0].x < row[1].x && row[1].x < row[2].x);
  const [across, round] = joins.map(pieces);
  assert.equal(across.length, 1);
  assert.ok(round.every(({ from, upright, at }) => (upright ? from : at) >= row[1].y + row[1].h));
});

test('what stands between the modem and the firewall has a box, whatever it is', () => {
  const { box, chips } = draw(
    office({
      devices: { ...MODEM.devices, Converter: 'other' },
      cables: [
        ['Modem', 'Converter'],
        ['Converter', 'Firewall'],
        ['Firewall', 'Core Switch'],
      ],
      circuits: [['Fiber', 'Modem']],
    }),
  );
  const down = ['Modem', 'Converter', 'Firewall', 'Core Switch', 'Front Switch'].map(box);
  for (const [i, one] of down.entries()) assert.ok(one && (!i || down[i - 1].y < one.y));
  assert.deepEqual(chips.sort(), ['PC 1', 'PC 2', 'PC 3']);
});

test('a firewall or router on the same switch as the modem has a box', () => {
  for (const [first, second] of [
    ['firewall', 'firewall'],
    ['router', 'router'],
  ]) {
    const { box } = draw(
      office({
        devices: { Modem: 'modem', 'Gate A': first, 'Gate B': second },
        cables: [
          ['Modem', 'Core Switch'],
          ['Gate A', 'Core Switch'],
          ['Gate A', 'Core Switch'],
          ['Gate B', 'Core Switch'],
        ],
        circuits: [['Fiber', 'Modem']],
      }),
    );
    for (const name of ['Gate A', 'Gate B']) assert.ok(box(name).y > box('Core Switch').y);
  }
});

test('a second line that comes in further down is drawn there, with its name', () => {
  const both = [
    ['Fiber', 'Modem'],
    ['Cable', 'Cable Modem'],
  ];
  const devices = { ...TWO_MODEMS.devices, Converter: 'other' };
  for (const [cables, above] of [
    [[...MODEM.cables, ['Cable Modem', 'Front Switch']], 'Front Switch'],
    [[...MODEM.cables, ['Cable Modem', 'Converter'], ['Converter', 'Firewall']], 'Converter'],
  ]) {
    const doc = office({ devices, cables, circuits: both });
    const { box, circuits } = draw(doc);
    const { roots, parent } = spanningTree(index(doc));
    assert.deepEqual(roots, ['dev-modem']);
    assert.equal(index(doc).byId.get(parent.get('dev-cable-modem')).name, above);
    const { x, y } = circuits.find(({ full }) => full === 'Cable');
    const modem = box('Cable Modem');
    assert.ok(x > modem.x && x < modem.x + modem.w && y < modem.y && y > modem.y - 22);
  }
});

test('a switch hangs from what it reaches the internet through, not from a way around that', () => {
  const { parent } = spanningTree(
    index(
      office({
        devices: { ...MODEM.devices, 'Phone System': 'pbx' },
        cables: [...MODEM.cables, ['Modem', 'Phone System'], ['Phone System', 'Front Switch']],
        circuits: [['Fiber', 'Modem']],
      }),
    ),
  );
  assert.equal(parent.get('dev-front-switch'), 'dev-core-switch');
  assert.equal(parent.get('dev-core-switch'), 'dev-firewall');
});

test('a circuit that is not for the internet stays with its device, wherever that is', () => {
  const { box, circuits } = draw(
    office({
      devices: { ...MODEM.devices, 'Branch Router': 'router' },
      cables: [...MODEM.cables, ['Core Switch', 'Branch Router']],
      circuits: [
        ['Fiber', 'Modem'],
        ['Phone Trunk', 'Firewall', 'sip'],
        ['Head Office', 'Firewall', 'mpls'],
        ['Warehouse', 'Branch Router', 'mpls'],
      ],
    }),
  );
  const at = Object.fromEntries(circuits.map((circuit) => [circuit.full, circuit]));
  assert.deepEqual(Object.keys(at).sort(), ['Fiber', 'Head Office · Phone Trunk', 'Warehouse']);
  assert.equal(at['Head Office · Phone Trunk'].shown, 'Head Office +1');
  for (const [name, device] of [
    ['Head Office · Phone Trunk', 'Firewall'],
    ['Warehouse', 'Branch Router'],
  ]) {
    const { x, y, w } = box(device);
    assert.ok(at[name].x > x && at[name].x < x + w && at[name].y < y && at[name].y > y - 22);
  }
});

test('long names of circuits are cut before they run into each other', () => {
  const { circuits } = draw(
    office({
      ...TWO_MODEMS,
      circuits: [
        ['Fiber Internet from Example Telecom', 'Modem'],
        ['Cable Backup from Another Telecom', 'Cable Modem'],
      ],
    }),
  );
  const [left, right] = circuits;
  const width = 6.65; // of a letter, in the font and size the map uses
  assert.ok(left.x + (left.shown.length / 2) * width < right.x - (right.shown.length / 2) * width);
  assert.equal(left.full, 'Cable Backup from Another Telecom');
  assert.equal(right.full, 'Fiber Internet from Example Telecom');
});

test('a modem in a drawer is not in the top row', () => {
  const doc = office({
    devices: { ...MODEM.devices, 'Old Modem': 'modem' },
    cables: MODEM.cables,
    circuits: [['Fiber', 'Modem']],
  });
  const { boxes, chips } = draw(doc);
  assert.ok(!boxes.some(({ name }) => name === 'Old Modem'));
  assert.ok(chips.includes('Old Modem'));
});

/** What is under the drawing: each heading, with the devices that follow it. */
function under(doc) {
  const groups = [];
  for (const { look, text, y, title, parts } of drawing(index(doc)).shapes) {
    if (look === 'meta') groups.push({ heading: text, y, chips: [] });
    else if (look === 'chip') groups.at(-1)?.chips.push({ title, ...parts[0] });
  }
  return groups;
}

test('what has no cable is under the drawing, by network, or by what is missing', () => {
  const doc = office({
    devices: {
      ...MODEM.devices,
      ...{ Bulb: 'iot', Camera: 'camera', Tablet: 'tablet', 'Lab Phone': 'mobile' },
      ...{ 'PC 4': 'desktop', 'Old Switch': 'switch', Badge: 'iot', UPS: 'ups' },
    },
    cables: MODEM.cables,
    circuits: [['Fiber', 'Modem']],
    networks: { '10.0.5.0/24': { description: 'Gadgets' }, '10.0.4.0/24': {} },
    leases: { Bulb: '10.0.5.0/24', Tablet: '10.0.4.0/24' },
    addresses: { '10.0.5.7': 'Camera', '192.0.2.8': 'Lab Phone' },
  });
  const { ops } = addPorts(index(doc), 'dev-pc-4', { count: 1 });
  applyAll(doc, ops);
  assert.deepEqual(
    under(doc).map(({ heading, chips }) => [heading, ...chips.map(({ title }) => title)]),
    [
      ['WIRELESS · 10.0.4.0/24', 'Tablet (Tablet)'],
      ['WIRELESS · GADGETS · 10.0.5.0/24', 'Bulb (IoT device)', 'Camera (Camera)'],
      ['WIRELESS', 'Lab Phone (Mobile phone)'],
      ['NOT CABLED', 'Old Switch (Switch)', 'PC 4 (Desktop)'],
      ['NO NETWORK', 'Badge (IoT device)', 'UPS (UPS)'],
    ],
  );
  // The office itself has none of that.
  assert.deepEqual(under(office({ ...MODEM, circuits: [['Fiber', 'Modem']] })), []);
});

test('under the drawing nothing runs into anything else, however much there is', () => {
  const devices = { Router: 'wifi-router' };
  const leases = {};
  for (let i = 1; i <= 40; i++) {
    devices[`Bulb ${i}`] = 'iot';
    if (i > 3) leases[`Bulb ${i}`] = i % 2 ? '10.0.0.0/24' : '10.0.4.0/24';
  }
  const networks = { '10.0.0.0/24': { description: 'x'.repeat(200) }, '10.0.4.0/24': {} };
  const doc = network({ devices, networks, leases, circuits: [['Cable', 'Router']] });
  const { width, height, boxes } = draw(doc);
  const groups = under(doc);
  assert.equal(groups.length, 3);
  let end = Math.max(...boxes.map(({ y, h }) => y + h));
  for (const { heading, y, chips } of groups) {
    assert.ok(y - 12 > end, `${heading} is below what is before it`);
    assert.ok(heading.length * 7.35 < width - 24, 'and fits');
    end = Math.max(...chips.map((chip) => chip.y + chip.h));
    const places = new Set(chips.map((chip) => `${chip.x} ${chip.y}`));
    assert.equal(places.size, chips.length);
    for (const chip of chips) assert.ok(chip.y > y && chip.x + chip.w < width);
  }
  assert.ok(end < height);

  // Without a drawing, it starts at the top.
  delete devices.Router;
  assert.equal(under(network({ devices, networks, leases }))[0].y, 36);
});

test('a router with everything on its Wi-Fi is on Overview, with what relies on it', () => {
  const doc = network({
    devices: { Router: 'wifi-router', Tablet: 'tablet' },
    circuits: [['Cable', 'Router']],
    networks: { '10.0.0.0/24': {} },
    leases: { Tablet: '10.0.0.0/24' },
  });
  assert.deepEqual(onOverview(index(doc)), ['Router']);
  assert.match(
    textOf(overviewPage({ idx: index(doc), store: { session: [] } })),
    /1 device relies/,
  );
});

test('a firewall in a drawer is not on Overview', () => {
  const doc = office({
    devices: { ...MODEM.devices, 'Old Firewall': 'firewall' },
    cables: MODEM.cables,
    circuits: [['Fiber', 'Modem']],
  });
  assert.deepEqual(onOverview(index(doc)), ['Modem', 'Firewall', 'Core Switch', 'Front Switch']);
});

test('a site whose lines land on the firewall is drawn from the firewall', () => {
  const doc = sample();
  const { roots, joins } = spanningTree(index(doc));
  assert.deepEqual(
    roots.map((id) => index(doc).byId.get(id).name),
    ['PMM Edge Firewall'],
  );
  assert.deepEqual(joins, []);
});

test('a router behind the firewall with nothing beneath it stays a small label', () => {
  const vendor = (site) => ({
    devices: { ...site.devices, 'Vendor Router': 'router' },
    cables: [...site.cables, ['Core Switch', 'Vendor Router']],
  });
  const direct = { devices: { Firewall: 'firewall' }, cables: [['Firewall', 'Core Switch']] };
  for (const [site, on] of [
    [direct, 'Firewall'],
    [MODEM, 'Modem'],
  ]) {
    const doc = office({ ...vendor(site), circuits: [['Fiber', on]] });
    assert.ok(draw(doc).chips.includes('Vendor Router'));
    const shown = onOverview(index(doc));
    assert.ok(shown.includes('Firewall') && !shown.includes('Vendor Router'));
  }
});

test('network gear behind a phone, a PC or an access point has a box, and so does that', () => {
  for (const role of ['phone', 'desktop', 'ap']) {
    const site = {
      devices: { ...MODEM.devices, 'Pass Through': role, 'Desk Switch': 'switch' },
      cables: [
        ...MODEM.cables,
        ['Front Switch', 'Pass Through'],
        ['Pass Through', 'Desk Switch'],
        ['Desk Switch', 'PC 4'],
      ],
      circuits: [['Fiber', 'Modem']],
    };
    const devices = { ...site.devices, 'PC 4': 'desktop' };
    const doc = office({ ...site, devices });
    const { box, chips } = draw(doc);
    const down = ['Front Switch', 'Pass Through', 'Desk Switch'].map(box);
    for (const [i, one] of down.entries()) assert.ok(one && (!i || down[i - 1].y < one.y), role);
    assert.deepEqual(chips.sort(), ['PC 1', 'PC 2', 'PC 3', 'PC 4']);
    const above = ['Modem', 'Firewall', 'Core Switch', 'Front Switch'];
    assert.deepEqual(onOverview(index(doc)), [...above, 'Pass Through', 'Desk Switch']);
  }
});

test('a PC behind a phone stays a small label under it', () => {
  const doc = office({
    devices: { ...MODEM.devices, Phone: 'phone', 'PC 4': 'desktop', 'Spare Switch': 'switch' },
    cables: [
      ...MODEM.cables,
      ['Front Switch', 'Phone'],
      ['Phone', 'PC 4'],
      ['PC 3', 'Spare Switch'], // with nothing plugged into it
    ],
    circuits: [['Fiber', 'Modem']],
  });
  const labels = ['PC 1', 'PC 2', 'PC 3', 'PC 4', 'Phone', 'Spare Switch'];
  assert.deepEqual(draw(doc).chips.sort(), labels);
  assert.deepEqual(onOverview(index(doc)), ['Modem', 'Firewall', 'Core Switch', 'Front Switch']);
});

test('on any network, everything is drawn once and no line misleads', () => {
  let seed = 9;
  const random = (below) => {
    seed = (seed * 48271) % 2147483647;
    return seed % below;
  };
  const pick = (list) => list[random(list.length)];
  const roles =
    'modem modem firewall firewall router core-switch switch switch ap server desktop phone';
  let joined = 0;
  let lower = 0;
  for (let site = 0; site < 300; site++) {
    const names = Array.from({ length: 3 + random(12) }, (_, i) => `Device ${i}`);
    const devices = Object.fromEntries(names.map((name) => [name, pick(roles.split(' '))]));
    const cables = names.slice(1).map((name, i) => [name, names[random(i + 1)]]);
    for (let extra = random(6); extra > 0; extra--) {
      const pair = [pick(names), pick(names)];
      if (pair[0] !== pair[1]) cables.push(pair);
    }
    const circuits = Array.from({ length: random(5) }, (_, i) => [
      `Circuit ${i}${' to the other side of town'.slice(random(26))}`,
      pick([...names, null]),
      pick(['internet', 'internet', 'sip']),
    ]);
    const doc = network({ devices, cables, circuits });
    const { page, width, height, boxes, blocks, chips, joins, links, ...drawn } = draw(doc);
    const say = `network ${site}: ${JSON.stringify({ devices, cables, circuits })}`;
    joined += joins.length;

    assert.doesNotMatch(page, /NaN|undefined|Infinity/, say);
    assert.deepEqual([...boxes.map(({ name }) => name), ...chips].sort(), [...names].sort(), say);
    const solid = [...boxes, ...blocks];
    for (const { x, y, w, h } of solid)
      assert.ok(x >= 0 && x + w <= width && y >= 0 && y + h <= height, `off the map, ${say}`);
    for (const [i, a] of solid.entries())
      for (const b of solid.slice(i + 1))
        assert.ok(
          a.x >= b.x + b.w || b.x >= a.x + a.w || a.y >= b.y + b.h || b.y >= a.y + a.h,
          `two boxes on one spot, ${say}`,
        );

    const labels = drawn.circuits
      .filter(({ y }) => y === 24) // above the boxes of the top row
      .map(({ x, shown }) => [x - (shown.length * 7.35) / 2, x + (shown.length * 7.35) / 2])
      .sort((a, b) => a[0] - b[0]);
    for (const [i, [left, right]] of labels.entries())
      assert.ok(left >= 0 && right <= (labels[i + 1]?.[0] ?? width), `a name is cut off, ${say}`);

    const isGear = (name) => /modem|firewall|router|switch/.test(devices[name]);
    const isCabled = (name) => cables.some((ends) => ends.includes(name));
    const shown = drawn.circuits.flatMap(({ full }) => full.split(' · '));
    assert.equal(new Set(shown).size, shown.length, `a circuit named twice, ${say}`);
    for (const [circuit, device] of circuits)
      if (device && isGear(device) && isCabled(device))
        assert.ok(shown.includes(circuit), `${circuit} is not named, ${say}`);

    // The drawing tells the same story as the pages.
    const idx = index(doc);
    const { roots, parent, children, joins: extra } = spanningTree(idx);
    const onIt = onOverview(idx);
    const overview = new Set(onIt);
    assert.equal(overview.size, onIt.length, `a device twice on Overview, ${say}`);
    const group = new Map([...parent.keys()].map((id) => [id, id]));
    const find = (id) => (group.get(id) === id ? id : find(group.get(id)));
    for (const [id, up] of [...parent, ...extra.map(({ from, to }) => [from, to])])
      if (up) group.set(find(id), find(up));
    const stops = (id) => idx.pathToGateway(id)?.map(({ device }) => device);
    for (const { id, name } of idx.ofType('device').filter((device) => isCabled(device.name))) {
      for (const { device } of idx.neighbors(id))
        assert.equal(find(id), find(device.id), `${name} looks cut off, ${say}`);
      if (isGear(name) && children.get(id).length) {
        assert.ok(
          boxes.some((box) => box.name === name),
          `${name} has no box, ${say}`,
        );
        // And neither page leaves out what it hangs from.
        for (let at = id; at; at = parent.get(at))
          assert.ok(overview.has(idx.byId.get(at).name), `${name} is not on Overview, ${say}`);
      }
      const up = parent.get(id);
      const { ends } = idx.wayOut().partOf(id);
      if (ends.some((end) => !roots.includes(end))) lower += 1;
      else if (up && stops(id) && stops(up))
        assert.ok(
          stops(id)[1].id === up || stops(up).length < stops(id).length,
          `${name} hangs from the wrong one, ${say}`,
        );
      if (!/firewall|router/.test(devices[name])) continue;
      if (stops(id).some((stop) => stop.id !== id && devices[stop.name] === 'firewall')) continue;
      assert.ok(
        boxes.some((box) => box.name === name),
        `${name} has no box, ${say}`,
      );
      assert.ok(overview.has(name), `${name} is not on Overview, ${say}`);
    }

    const lines = [...joins, ...links];
    for (const { upright, at, from, to } of lines.flatMap(pieces))
      for (const { x, y, w, h } of solid) {
        const [side, length] = upright ? [x, w] : [y, h];
        const [start, along] = upright ? [y, h] : [x, w];
        const within = at > side + 1 && at < side + length - 1;
        assert.ok(!(within && from < start + along - 1 && to > start + 1), `through a box, ${say}`);
      }
    // The links of one device share the piece they start with. Nothing else may overlap.
    const start = (d) => /^M[\d.]+ [\d.]+/.exec(d)[0];
    for (const [i, one] of lines.entries())
      for (const other of lines.slice(i + 1)) {
        if (start(one) === start(other)) continue;
        for (const a of pieces(one))
          for (const b of pieces(other))
            assert.ok(
              a.upright !== b.upright ||
                Math.abs(a.at - b.at) >= 2 ||
                Math.min(a.to, b.to) - Math.max(a.from, b.from) <= 1,
              `two lines run into one, ${say}`,
            );
      }
  }
  assert.ok(joined > 50, 'the networks have to be of the kind that needs extra lines');
  assert.ok(lower > 50, 'and of the kind with a line that comes in further down');
});

/* ---------- names and size ---------- */

test('a name that is cut on the map keeps the end that tells it from its neighbors', () => {
  const names = Array.from({ length: 40 }, (_, i) => `Warehouse North Access Point ${i + 1}`);
  const shown = names.map((name) => clipName(name, 10));
  assert.equal(new Set(shown).size, names.length);
  assert.equal(shown[11], 'Warehous…Point 12');
  assert.equal(clipName('Core Switch', 10), 'Core Switch');
  // Wide letters take the room of more narrow ones, so it is not a number of letters.
  assert.equal(clipName('Hall lift lighting', 10), 'Hall lift lighting');
  assert.match(clipName('WWW MMM WWW MMM', 10), /…/);
});

test('the map suits a window that is wider than it is high, for few switches and for many', () => {
  for (const [switches, each] of [
    [1, 12],
    [1, 40],
    [4, 30],
    [17, 24],
  ]) {
    const site = {
      devices: { Firewall: 'firewall' },
      cables: [],
      circuits: [['Fiber', 'Firewall']],
    };
    for (let i = 1; i <= switches; i++) {
      site.devices[`Switch ${i}`] = 'switch';
      site.cables.push(['Firewall', `Switch ${i}`]);
      for (let j = 1; j <= each; j++) {
        site.devices[`PC ${i}-${j}`] = 'desktop';
        site.cables.push([`Switch ${i}`, `PC ${i}-${j}`]);
      }
    }
    const { width, height, chips } = draw(network(site));
    assert.equal(chips.length, switches * each);
    const shape = width / height;
    assert.ok(shape > 0.8 && shape < 4, `${switches} with ${each}: ${width} by ${height}`);
  }
});

test('the device that the address names is marked, wherever on the map it is', () => {
  const idx = index(
    office({
      devices: { ...MODEM.devices, Phone: 'phone', PC: 'desktop', 'Spare Phone': 'phone' },
      cables: [...MODEM.cables, ['Core Switch', 'Phone'], ['Phone', 'PC']],
    }),
  );
  const marked = (id) =>
    [
      ...String(mapPage({ idx, ui: {}, route: { view: 'map', id } })).matchAll(
        /<a [^>]*aria-current="true" href="#\/r\/([^"]*)"/g,
      ),
    ].map(([, shown]) => shown);
  const all = idx.ofType('device').map(({ id }) => id);
  assert.ok(all.length > 5);
  // In a box, in a block, behind a phone, or with nothing plugged into it.
  for (const id of all) assert.deepEqual(marked(id), [id]);
  for (const id of [undefined, 'dev-gone']) assert.deepEqual(marked(id), []);
});

test('the map opens at a size that can be read, and all of it can be seen at once', () => {
  assert.match(mapSize(null, 1000), /^width:100%;min-width:850px;/);
  assert.match(mapSize('fit', 1000), /^width:100%;height:100%;/);
  assert.equal(mapSize(0.5, 1000), 'width:500px');
});
