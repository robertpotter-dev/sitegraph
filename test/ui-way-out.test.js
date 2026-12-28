/**
 * What the pages say about the way out: "Path to the internet" and "If this fails" on the
 * page of a device, and the boxes on Overview. The answers are tested in
 * core-way-out.test.js. Here it is the words, and above all that no page calls something
 * safe when the file does not say enough to know.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { index } from '../src/core/graph.js';
import { validate } from '../src/core/validate.js';
import { overviewPage } from '../src/ui/views/overview.js';
import { recordPage } from '../src/ui/views/record.js';
import { named, office, pageOf as pageAt, sample, textOf } from './helpers.js';

/** What the page of a device says about the way out. A section that is not there is null. */
function pageOf(doc, name) {
  const page = String(recordPage({ idx: index(doc), ui: {} }, named(doc, name).id));
  const under = (heading) => {
    const sheet = page.split('<section').find((part) => part.includes(`>${heading}</h2>`));
    return sheet
      ? textOf(sheet.slice(sheet.indexOf('</header>'), sheet.indexOf('</section>')))
      : null;
  };
  return { path: under('Path to the internet'), fails: under('If this fails') };
}

/** The boxes on Overview, as { device: what it says relies on it }. */
function overview(doc) {
  const page = String(overviewPage({ idx: index(doc), store: { session: [] } }));
  const boxes = page.split('<a class="shape-box"').slice(1);
  return Object.fromEntries(
    boxes.map((box) => {
      const [, name, , reliance] = box.split(/<(?:strong|span class="muted")>/);
      return [textOf(name.split('</')[0]), textOf(reliance.split('</')[0])];
    }),
  );
}

const ONE_MODEM = {
  devices: { Modem: 'modem', Firewall: 'firewall' },
  cables: [
    ['Modem', 'Firewall'],
    ['Firewall', 'Core Switch'],
  ],
};
const TWO_MODEMS = {
  devices: { ...ONE_MODEM.devices, 'Cable Modem': 'modem' },
  cables: [...ONE_MODEM.cables, ['Cable Modem', 'Firewall']],
};
const NO_MODEM = { devices: { Firewall: 'firewall' }, cables: [['Firewall', 'Core Switch']] };

test('the path runs through the modem to its circuit, on every page', () => {
  const doc = office({ ...ONE_MODEM, circuits: [['Fiber', 'Modem']] });
  assert.deepEqual(validate(doc), []);
  assert.equal(
    pageOf(doc, 'PC 3').path,
    'PC 3 out p1 cable Core Switch in p3 · out p1 cable Firewall in p2 · out p1 cable Modem in p1 ' +
      'Fiber Example Telecom · on wan fiber',
  );
  assert.equal(pageOf(doc, 'Modem').path, 'Modem Fiber Example Telecom · on wan fiber');
});

test('two lines at the end of a path are one stop, as it is one or the other', () => {
  const both = {
    circuits: [
      ['Fiber', 'Firewall'],
      ['Cable', 'Firewall'],
    ],
  };
  const doc = office({ ...NO_MODEM, ...both });
  assert.match(
    pageOf(doc, 'PC 3').path,
    /Firewall in p1 Cable .* on wan cable or Fiber .* on wan fiber$/,
  );
  const page = pageAt(recordPage({ idx: index(doc), ui: {} }, named(doc, 'PC 3').id));
  const stops = page
    .querySelectorAll('li')
    .filter(({ around }) => around[0].attrs.class === 'path');
  assert.equal(stops.length, 4, 'the PC, the switch, the firewall and the internet');
});

test('the page of the modem lists the firewall and everything behind it as failing with it', () => {
  const doc = office({ ...ONE_MODEM, circuits: [['Fiber', 'Modem']] });
  const { fails } = pageOf(doc, 'Modem');
  assert.match(fails, /^6 devices 3 desktops · 1 firewall · 1 core switch · 1 switch Show them /);
  assert.match(
    pageOf(doc, 'Firewall').fails,
    /^5 devices 3 desktops · 1 core switch · 1 switch Show them /,
  );
  assert.equal(pageOf(doc, 'PC 1').fails, null);
});

test('a second line is named under the path, and on the page of the modem it covers for', () => {
  const two = office({
    ...TWO_MODEMS,
    circuits: [
      ['Fiber', 'Modem'],
      ['Cable', 'Cable Modem'],
    ],
  });
  for (const name of ['PC 1', 'Firewall', 'Modem'])
    assert.match(
      pageOf(two, name).path,
      / Fiber Example Telecom · on wan fiber Cable on Cable Modem also connects the site\.$/,
    );
  assert.equal(
    pageOf(two, 'Modem').fails,
    'No other device loses its path to the internet. Cable on Cable Modem still connects the site.',
  );
  assert.match(pageOf(two, 'Firewall').fails, /^5 devices /);

  const three = office({
    devices: { ...TWO_MODEMS.devices, 'LTE Modem': 'modem' },
    cables: [...TWO_MODEMS.cables, ['LTE Modem', 'Firewall']],
    circuits: [
      ['Fiber', 'Modem'],
      ['Cable', 'Cable Modem'],
      ['LTE', 'LTE Modem'],
    ],
  });
  const others = 'Cable on Cable Modem and LTE on LTE Modem';
  assert.ok(pageOf(three, 'PC 1').path.endsWith(` ${others} also connect the site.`));
  assert.ok(pageOf(three, 'Modem').fails.endsWith(` ${others} still connect the site.`));
});

test('a path that stops short says which circuit needs a port', () => {
  const because = (circuits) => {
    const { path } = pageOf(office({ ...NO_MODEM, circuits }), 'Core Switch');
    assert.match(path, /^Core Switch out p1 cable Firewall in p1 The path stops here because /);
    return path.split('because ')[1];
  };
  assert.equal(
    because([['Fiber', null]]),
    'Fiber has no port recorded. Edit the circuit to choose the port it lands on.',
  );
  assert.equal(
    because([
      ['Fiber', null],
      ['Cable', null],
    ]),
    'Fiber and Cable have no port recorded. Edit each circuit to choose the port it lands on.',
  );
  assert.equal(
    because([]),
    'no internet circuit is recorded. Add one under Networks, with the port it lands on.',
  );
});

test('a path that stops short says when the circuit is on something it is not cabled to', () => {
  const apart = { devices: ONE_MODEM.devices, cables: [['Firewall', 'Core Switch']] };
  const [stops, next] = pageOf(
    office({
      ...apart,
      circuits: [
        ['Fiber', 'Modem'],
        ['Cable', null],
      ],
    }),
    'Firewall',
  ).path.split(/(?<=\.) /);
  assert.equal(
    stops,
    'Firewall The path stops here because no cabling is recorded from here to Fiber on Modem, ' +
      'and Cable has no port recorded.',
  );
  assert.equal(next, 'Edit the circuit to choose the port it lands on.');
  assert.match(
    pageOf(office({ ...apart, circuits: [['Fiber', 'Modem']] }), 'Firewall').path,
    /no cabling is recorded from here to Fiber on Modem\.$/,
  );
});

test('a device that is not cabled to a way out has no path', () => {
  assert.deepEqual(pageOf(office(), 'Core Switch'), {
    path: 'No cabled path from here to the internet.',
    fails: null,
  });
});

test('a wireless device says so where the cable would be, and what it can be on', () => {
  const wifi = (...points) =>
    office({
      devices: {
        ...NO_MODEM.devices,
        Tablet: 'tablet',
        ...Object.fromEntries(points.map((name) => [name, 'ap'])),
      },
      cables: [...NO_MODEM.cables, ...points.map((name) => ['Core Switch', name])],
      circuits: [['Fiber', 'Firewall']],
      networks: { '10.0.0.0/24': {} },
      leases: { Tablet: '10.0.0.0/24' },
    });
  const line = 'Fiber Example Telecom · on wan fiber';
  assert.equal(
    pageOf(wifi('AP 1'), 'Tablet').path,
    `Tablet wireless AP 1 out p1 cable Core Switch in p2 · out p1 cable Firewall in p1 ${line}`,
  );
  assert.equal(
    pageOf(wifi('AP 1', 'AP 2'), 'Tablet').path,
    `Tablet wireless, by one of 2 access points Core Switch out p1 cable Firewall in p1 ${line}`,
  );
  assert.equal(
    pageOf(wifi(), 'Tablet').path,
    'This device is wireless. Its path shows once the site has a cabled access point or Wi-Fi ' +
      'router, or once the gateway of its network is assigned to a device.',
  );
  assert.match(pageOf(wifi('AP 1'), 'AP 1').fails, /^1 device 1 tablet /);
  const ports = (name) =>
    /Ports Add ports (.*?\.) (?:Path|Add one)/.exec(
      textOf(recordPage({ idx: index(wifi()), ui: {} }, named(wifi(), name).id)),
    )?.[1];
  assert.equal(ports('Tablet'), 'No ports, so this device counts as wireless.');
});

test('a modem with no circuit asks for one, and is not said to matter or not to', () => {
  const spare = (...unplaced) =>
    pageOf(
      office({
        ...TWO_MODEMS,
        circuits: [['Fiber', 'Modem'], ...unplaced.map((name) => [name, null])],
      }),
      'Cable Modem',
    );
  const asks = (what) =>
    `No internet circuit is recorded on this modem. If ${what} lands here, edit the circuit to choose the port.`;
  assert.deepEqual(spare(), { path: asks('one'), fails: null });
  assert.deepEqual(spare('Cable'), { path: asks('Cable'), fails: null });
  assert.deepEqual(spare('Cable', 'LTE'), { path: asks('one'), fails: null });
});

test('a circuit with no port is named beside what fails, since it is not counted', () => {
  const doc = office({
    ...ONE_MODEM,
    circuits: [
      ['Fiber', 'Modem'],
      ['Cable', null],
    ],
  });
  const caveat = 'Cable has no port recorded, so it is not counted as a way out.';
  assert.match(pageOf(doc, 'Modem').fails, /^6 devices /);
  assert.ok(pageOf(doc, 'Modem').fails.endsWith(caveat));
  assert.ok(pageOf(doc, 'Firewall').fails.endsWith(caveat));
  assert.doesNotMatch(pageOf(doc, 'Core Switch').fails, /not counted/);
});

test('where the way in is a guess between several, no page says that nothing fails', () => {
  const vendor = {
    devices: { ...NO_MODEM.devices, 'Vendor Firewall': 'firewall' },
    cables: [...NO_MODEM.cables, ['Core Switch', 'Vendor Firewall']],
  };
  const why = 'Fiber has no port recorded.';
  for (const [layout, guesses] of [
    [TWO_MODEMS, ['Modem', 'Cable Modem']],
    [vendor, ['Firewall', 'Vendor Firewall']],
  ]) {
    const doc = office({ ...layout, circuits: [['Fiber', null]] });
    for (const name of guesses)
      assert.equal(pageOf(doc, name).fails, `This cannot be worked out while ${why}`);
    for (const name of ['Core Switch', 'Front Switch'])
      assert.ok(pageOf(doc, name).fails.endsWith(` There may be more, because ${why}`));
    for (const { name, type } of doc.nodes)
      if (type === 'device') assert.doesNotMatch(pageOf(doc, name).fails ?? '', /No other device/);
    const boxes = overview(doc);
    assert.equal(boxes['Core Switch'], 'At least 4 devices rely on it');
    for (const name of guesses) assert.equal(boxes[name], 'Not clear what relies on it');
  }
});

test('a port that belongs to another device is named with it', () => {
  // The circuit is recorded on the port of the firewall that the modem is plugged into.
  const doc = office({ ...ONE_MODEM, circuits: [['Fiber', 'Firewall']] });
  const wan = index(doc)
    .neighbors('dev-firewall')
    .find(({ device }) => device.name === 'Modem').port;
  doc.edges.find((edge) => edge.type === 'terminated_at').to = wan.id;
  assert.deepEqual(validate(doc), []);
  assert.equal(pageOf(doc, 'Modem').path, 'Modem Fiber Example Telecom · on Firewall p1');
  assert.match(pageOf(doc, 'Modem').fails, /^6 devices /);
});

test('a phone trunk is not shown as a way to the internet', () => {
  const doc = office({
    ...NO_MODEM,
    circuits: [
      ['Fiber', 'Firewall'],
      ['Phone Trunk', 'Firewall', 'sip'],
    ],
  });
  assert.equal(pageOf(doc, 'Firewall').path, 'Firewall Fiber Example Telecom · on wan fiber');
});

test('Overview has a box for each modem, with the number from its own page', () => {
  assert.deepEqual(overview(office({ ...ONE_MODEM, circuits: [['Fiber', 'Modem']] })), {
    Modem: '6 devices rely on it',
    Firewall: '5 devices rely on it',
    'Core Switch': '4 devices rely on it',
    'Front Switch': '2 devices rely on it',
  });
  const both = [
    ['Fiber', 'Modem'],
    ['Cable', 'Cable Modem'],
  ];
  assert.deepEqual(overview(office({ ...TWO_MODEMS, circuits: both })), {
    Modem: 'Nothing relies on it alone',
    'Cable Modem': 'Nothing relies on it alone',
    Firewall: '5 devices rely on it',
    'Core Switch': '4 devices rely on it',
    'Front Switch': '2 devices rely on it',
  });
  const doc = sample();
  const idx = index(doc);
  for (const [name, reliance] of Object.entries(overview(doc)))
    assert.equal(parseInt(reliance), idx.dependentsOf(named(doc, name).id).length, name);
});

test('Overview shows what the site hangs from, whatever kind of device that is', () => {
  const converter = {
    devices: { ...ONE_MODEM.devices, Converter: 'other' },
    cables: [
      ['Modem', 'Converter'],
      ['Converter', 'Firewall'],
      ['Firewall', 'Core Switch'],
    ],
  };
  assert.deepEqual(overview(office({ ...converter, circuits: [['Fiber', 'Modem']] })), {
    Modem: '7 devices rely on it',
    Converter: '6 devices rely on it',
    Firewall: '5 devices rely on it',
    'Core Switch': '4 devices rely on it',
    'Front Switch': '2 devices rely on it',
  });
  const shared = {
    devices: ONE_MODEM.devices,
    cables: [
      ['Modem', 'Core Switch'],
      ['Firewall', 'Core Switch'],
      ['Firewall', 'Core Switch'],
    ],
  };
  assert.deepEqual(overview(office({ ...shared, circuits: [['Fiber', 'Modem']] })), {
    Modem: '6 devices rely on it',
    'Core Switch': '5 devices rely on it',
    Firewall: '4 devices rely on it',
    'Front Switch': '2 devices rely on it',
  });
});

test('Overview says which device each circuit is on, in the order those are drawn', () => {
  const lines = (doc) => {
    const page = String(overviewPage({ idx: index(doc), store: { session: [] } }));
    const boxes = page.split('<a class="shape-box shape-source"').slice(1);
    return boxes.map((box) =>
      [...box.split('</a>')[0].matchAll(/<(strong|span)[^>]*>([\s\S]*?)<\/\1\s*>/g)]
        .map(([, , text]) => textOf(text))
        .join(' | '),
    );
  };
  // The modem that comes first by name has the line that comes last in the file.
  const doc = office({
    ...TWO_MODEMS,
    circuits: [
      ['Fiber', 'Modem'],
      ['Phone Trunk', 'Firewall', 'sip'],
      ['Spare Line', null],
      ['Cable', 'Cable Modem'],
    ],
  });
  assert.deepEqual(lines(doc), [
    'Cable | Example Telecom | On Cable Modem',
    'Fiber | Example Telecom | On Modem',
    'Phone Trunk | Example Telecom | On Firewall',
    'Spare Line | Example Telecom | No port recorded',
  ]);
  // Recorded on the port of the firewall that the modem is plugged into.
  const indirect = office({ ...ONE_MODEM, circuits: [['Fiber', 'Firewall']] });
  const [wan] = index(indirect).neighbors('dev-firewall');
  indirect.edges.find((edge) => edge.type === 'terminated_at').to = wan.port.id;
  assert.equal(wan.device.name, 'Modem');
  assert.deepEqual(lines(indirect), ['Fiber | Example Telecom | On Modem']);
  // A backup that is plugged in further down is still named.
  const backup = office({
    devices: TWO_MODEMS.devices,
    cables: [...ONE_MODEM.cables, ['Front Switch', 'Cable Modem']],
    circuits: [
      ['Cable', 'Cable Modem'],
      ['Fiber', 'Modem'],
    ],
  });
  assert.deepEqual(lines(backup), [
    'Fiber | Example Telecom | On Modem',
    'Cable | Example Telecom | On Cable Modem',
  ]);
});

test('Overview counts what is behind a switch while no way out is recorded', () => {
  assert.deepEqual(overview(office()), {
    'Core Switch': '4 devices behind it',
    'Front Switch': '2 devices behind it',
  });
});
