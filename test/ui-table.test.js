/** The lists: which columns there are, what someone chose, and the order of the rows. */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { index } from '../src/core/graph.js';
import { ipToInt } from '../src/core/net.js';
import { validate } from '../src/core/validate.js';
import { endingOf } from '../src/ui/parts.js';
import {
  arrange,
  chosenColumns,
  keepList,
  nextSort,
  readLists,
  sorted,
  table,
  ticksAround,
} from '../src/ui/table.js';
import { freshView } from '../src/ui/state.js';
import { cablingPage, devicesPage, networksPage, peoplePage } from '../src/ui/views/lists.js';
import { find } from '../src/ui/views/search.js';
import { campus, everything, named, office, pageOf, sample, textOf } from './helpers.js';

/** A list page, read the way it is seen: the headings, and the rows by heading. */
function read(draw, doc, { lists = {}, filters = {}, at = 0 } = {}) {
  assert.deepEqual(validate(doc), []);
  const ui = { ...freshView(), lists, filters };
  const page = pageOf(draw({ idx: index(doc), ui }));
  const box = page.querySelectorAll('table')[at];
  const inBox = (selector) => box?.querySelectorAll(selector) ?? []; // nothing may be left
  const text = (element) => {
    const all = [element, ...element.querySelectorAll('a, span, strong')];
    const isWord = ({ localName, attrs }) => localName === 'a' || attrs.class === 'mono';
    return all
      .filter(({ attrs }) => !attrs['aria-hidden'])
      .map((one) => (isWord(one) ? ` ${one.text}` : one.text))
      .join('')
      .replace(/\s+/g, ' ')
      .trim();
  };
  const headings = inBox('th').map(text);
  const rows = inBox('tr')
    .map((row) => row.querySelectorAll('td').map(text))
    .filter((cells) => cells.length);
  const menu = page.querySelectorAll('input[data-column]');
  return {
    headings,
    rows,
    /** The columns that can be chosen, with a + for those that are ticked. */
    menu: menu.map(
      ({ attrs, parentElement }) => ('checked' in attrs ? '+' : '') + parentElement.text.trim(),
    ),
    column: (label) => rows.map((cells) => cells[headings.indexOf(label)]),
  };
}

/* ---------------------------------- columns ---------------------------------- */

test('Devices starts with what it takes to find one, and has the rest to choose from', () => {
  const { headings, menu } = read(devicesPage, sample());
  assert.deepEqual(headings, ['Device', 'Role', 'Address', 'Place', 'Used by']);
  assert.deepEqual(
    menu.filter((label) => label.startsWith('+')),
    ['+Role', '+Address', '+Place', '+Used by'],
  );
  for (const label of ['Ports', 'Rack', 'MAC', 'Model', 'Updated'])
    assert.ok(menu.includes(label), label);
});

test('a column that someone asks for is there, and one that they do not want is not', () => {
  const lists = { devices: { columns: ['ports', 'address'] } };
  const { headings, column } = read(devicesPage, sample(), { lists });
  assert.deepEqual(headings, ['Device', 'Address', 'Ports']);
  assert.match(column('Ports')[0], /^\d+\/\d+$/);
  // It stays there in a narrow window as well, where the usual ones step aside.
  const page = String(devicesPage({ idx: index(sample()), ui: { ...freshView(), lists } }));
  assert.doesNotMatch(page, /class="[^"]*min-/);
});

test('every field of a record can be a column, also those that a site made up itself', () => {
  const doc = everything();
  const every = read(devicesPage, doc).menu.map((label) => label.replace('+', ''));
  for (const label of [
    'Hostname',
    'Asset tag',
    'Serial',
    'Extension',
    'Notes',
    'My choice',
    'My date',
  ])
    assert.ok(every.includes(label), label);
  const lists = { devices: { columns: ['model', 'custom.my-boolean', 'custom.my-integer'] } };
  const { headings, rows } = read(devicesPage, doc, { lists });
  assert.deepEqual(headings, ['Device', 'Model', 'My boolean', 'My integer']);
  assert.deepEqual(rows[0].slice(1), [named(doc, 'Phone A').attrs.model, 'Yes', '7']);
  for (const [draw, name] of [
    [cablingPage, 'cabling'],
    [peoplePage, 'people'],
    [networksPage, 'circuits'],
  ])
    assert.deepEqual(
      read(draw, doc, { lists: { [name]: { columns: ['custom.my-text'] } } }).headings.at(-1),
      'My text',
    );
});

test('a column that nothing on the site is in is not offered', () => {
  const { headings, menu } = read(devicesPage, campus());
  assert.deepEqual(headings, ['Device', 'Role', 'Place']);
  assert.ok(!menu.some((label) => /Used by|Address|MAC|Serial/.test(label)), menu.join());
  // What a filter hides still counts, so typing does not make the columns jump.
  const doc = sample();
  const some = read(devicesPage, doc, { filters: { devices: 'office printer' } });
  assert.equal(some.rows.length, 1);
  assert.deepEqual(some.headings, read(devicesPage, doc).headings);
});

test('ticking a column keeps those that only another site has something for', () => {
  const ticks = [
    ['role', true],
    ['ports', false],
    ['place', true],
  ];
  assert.deepEqual(chosenColumns(ticks), ['role', 'place']);
  assert.deepEqual(chosenColumns(ticks, ['ports', 'custom.door']), [
    'role',
    'place',
    'custom.door',
  ]);
});

test('the boxes in the menu are about the list, and the filters above it are not', () => {
  const page = pageOf(devicesPage({ idx: index(sample()), ui: freshView() }));
  const boxes = page.querySelectorAll('input[data-column]');
  for (const box of boxes) box.checked = 'checked' in box.attrs;
  boxes[0].checked = false;
  const { list, ticks } = ticksAround(boxes[0]);
  assert.equal(list, 'devices');
  assert.deepEqual(ticks.slice(0, 2), [
    ['role', false],
    ['address', true],
  ]);
  assert.equal(ticks.length, boxes.length);
  assert.equal(ticksAround(page.getElementById('filter-role')), null);
});

test('columns that are there together have room next to each other', () => {
  const css = readFileSync(new URL('../styles/app.css', import.meta.url), 'utf8');
  const steps = [...css.matchAll(/@container table \(width < (\d+)rem\) \{\s*\.min-(\d+)/g)];
  assert.ok(steps.length >= 5 && steps.every(([, at, name]) => at === name));
  const widths = steps.map(([, at]) => Number(at));
  const doc = everything();
  for (const [draw, name] of [
    [devicesPage, 'devices'],
    [cablingPage, 'cabling'],
    [peoplePage, 'people'],
    [networksPage, 'circuits'],
  ]) {
    const page = pageOf(draw({ idx: index(doc), ui: freshView() }));
    const columns = page.querySelectorAll('th').map(({ attrs }) => ({
      from: Number(/min-(\d+)/.exec(attrs.class)?.[1] ?? 0),
      width: Number(/width:([\d.]+)rem/.exec(attrs.style ?? '')?.[1] ?? 9),
    }));
    for (const { from } of columns) assert.ok(!from || widths.includes(from), `min-${from}`);
    for (const room of [22, ...widths]) {
      const takes = columns
        .filter(({ from }) => from <= room)
        .reduce((sum, { width }) => sum + width, 0);
      assert.ok(takes <= room, `${name} takes ${takes}rem of ${room}`);
    }
  }
});

/* ---------------------------------- sorting ---------------------------------- */

test('a heading sorts one way, then the other, then not at all', () => {
  const once = nextSort(undefined, 'name');
  assert.deepEqual(once, { key: 'name', down: false });
  const twice = nextSort(once, 'name');
  assert.deepEqual(twice, { key: 'name', down: true });
  assert.equal(nextSort(twice, 'name'), null);
  assert.deepEqual(
    nextSort(twice, 'role'),
    { key: 'role', down: false },
    'another one starts anew',
  );
  // Dates and counts are looked at for the latest and the most.
  const latest = nextSort(null, 'updated', true);
  assert.deepEqual(latest, { key: 'updated', down: true });
  assert.deepEqual(nextSort(latest, 'updated', true), { key: 'updated', down: false });
  assert.equal(nextSort({ key: 'updated', down: false }, 'updated', true), null);
});

test('rows are sorted the way people count, with the empty ones last both ways', () => {
  const column = { value: ({ is }) => is };
  const by = (list, down) =>
    sorted(
      list.map((is) => ({ is })),
      column,
      down,
    ).map(({ is }) => is);
  const names = ['Camera 10', '', 'camera 9', 'Bay 2', undefined];
  assert.deepEqual(by(names), ['Bay 2', 'camera 9', 'Camera 10', '', undefined]);
  assert.deepEqual(by(names, true), ['Camera 10', 'camera 9', 'Bay 2', '', undefined]);
  assert.deepEqual(by([10, 9, undefined, 0]), [0, 9, 10, undefined]);
  // Those that are alike keep the order that they had.
  const rows = ['b', 'a', 'c'].map((name) => ({ name, is: 'same' }));
  for (const down of [false, true]) assert.deepEqual(sorted(rows, column, down), rows);
});

test('Devices can be sorted by address, by place and by how many ports there are', () => {
  const sort = (key, down = false, columns) => ({
    lists: { devices: { sort: { key, down }, columns } },
  });
  const doc = sample();
  const addresses = read(devicesPage, doc, sort('address')).column('Address');
  const numbers = addresses
    .map((text) => /^[\d.]+/.exec(text)?.[0])
    .map((ip) => ip && ip.split('.').reduce((sum, part) => sum * 256 + Number(part), 0));
  const filled = numbers.filter(Boolean);
  assert.ok(filled.length > 3);
  assert.deepEqual(
    filled,
    filled.toSorted((a, b) => a - b),
  );
  assert.deepEqual(numbers.slice(0, filled.length), filled, 'those without one are last');

  const ports = read(devicesPage, doc, sort('ports', true, ['ports'])).column('Ports');
  const counts = ports.map((text) => Number(text.split('/')[1] ?? 0));
  assert.deepEqual(
    counts,
    counts.toSorted((a, b) => b - a),
  );

  // The heading says so, to the eye and to a screen reader.
  const page = String(
    devicesPage({ idx: index(doc), ui: { ...freshView(), ...sort('role', true) } }),
  );
  assert.equal(page.match(/aria-sort="descending"/g).length, 1);
  assert.match(page, /data-col="role"\s+aria-sort="descending"/);
  const [headings] = /<thead>[^]+<\/thead>/.exec(page);
  const marks = headings.match(/<path d="[^"]+"/g);
  assert.equal(marks.length, headings.match(/data-action="sort"/g).length, 'the others can too');
  assert.equal(new Set(marks).size, 2, 'and it is seen which one it is');
});

test('Devices can show which network each one leases its address from, and sort by it', () => {
  const doc = sample();
  const lists = {
    devices: { columns: ['dhcpNetwork'], sort: { key: 'dhcpNetwork', down: false } },
  };
  const { headings, rows, column } = read(devicesPage, doc, { lists });
  assert.deepEqual(headings, ['Device', 'DHCP network']);
  const idx = index(doc);
  for (const [name, network] of rows)
    assert.equal(network, idx.target(named(doc, name).id, 'leases_from')?.name ?? '', name);
  const networks = column('DHCP network').filter(Boolean);
  assert.ok(new Set(networks).size > 1);
  assert.deepEqual(networks, networks.toSorted());
  assert.equal(rows.at(-1)[1], '', 'those that lease nothing are last');
});

test('sorting by a column that is not shown does nothing', () => {
  const lists = { devices: { columns: ['role'], sort: { key: 'address', down: false } } };
  const doc = sample();
  const usual = read(devicesPage, doc).column('Device');
  const without = read(devicesPage, doc, { lists }).column('Device');
  assert.deepEqual(without.length, usual.length);
  assert.ok(usual.every((text, i) => text.startsWith(without[i])));
});

test('cables run from the switch to what hangs from it, the network before the desks', () => {
  const doc = office({
    devices: { Firewall: 'firewall', 'A Phone': 'phone', 'A PC': 'desktop' },
    cables: [
      ['Firewall', 'Core Switch'],
      ['A PC', 'A Phone'],
      ['A Phone', 'Front Switch'],
    ],
  });
  const { rows } = read(cablingPage, doc);
  assert.deepEqual(
    rows.map(([from, to]) => `${from} → ${to}`),
    [
      'Firewall p1 → Core Switch p1',
      'Core Switch p2 → Front Switch p2',
      'Core Switch p3 → PC 3 p1',
      'Front Switch p1 → A Phone p2',
      'Front Switch p3 → PC 1 p1',
      'Front Switch p4 → PC 2 p1',
      'A Phone p1 → A PC p1',
    ],
  );
});

/* ---------------------------------- what is in them ---------------------------------- */

test('a site in one building does not say so on every line', () => {
  assert.deepEqual(
    new Set(read(devicesPage, campus()).column('Place')),
    new Set(['MDF', 'IDF 1', 'IDF 2', 'IDF 3', 'IDF 4', '']),
  );
  const two = campus('star', ({ places }) => (places['Body Shop'] = null));
  assert.equal(read(devicesPage, two).column('Place')[0], 'Building › MDF');
  const inIt = campus('star', ({ at }) => (at.Firewall = 'Building'));
  assert.equal(read(devicesPage, inIt).column('Place')[0], 'Building');
});

test('the filter finds what is in the columns that are shown', () => {
  const doc = sample();
  const [device] = doc.nodes.filter(({ type }) => type === 'device');
  device.attrs.department = 'Lost and found';
  const find = (lists) =>
    read(devicesPage, doc, { lists, filters: { devices: 'lost and' } }).rows.length;
  assert.equal(find({}), 0);
  assert.equal(find({ devices: { columns: ['department'] } }), 1);
});

test('the filter finds what can be read in a row, and not what it is sorted by', () => {
  const doc = sample();
  const count = (devices, ...columns) =>
    read(devicesPage, doc, { lists: { devices: { columns } }, filters: { devices } }).rows.length;
  const all = count('');
  // An address is sorted by its number: this is how that of 10.50.0.x starts.
  const [first] = /^[\d.]+/.exec(read(devicesPage, doc).column('Address').find(Boolean));
  const number = String(ipToInt(first));
  assert.ok(count(first) >= 1);
  assert.equal(count(number.slice(0, 5), 'address'), 0);
  assert.ok(count('dhcp', 'address') > 0);
  const [used] = read(devicesPage, doc, { lists: { devices: { columns: ['ports'] } } })
    .column('Ports')
    .filter((text) => text.length > 3);
  assert.ok(count(used, 'ports') >= 1, used);
  assert.equal(count(used, 'role'), 0, 'there is no such column');
  assert.equal(count(' ago', 'updated'), all);
  assert.equal(count('T00:00', 'updated'), 0);
});

test('a list with nothing left says so, and offers everything again', () => {
  const doc = sample();
  for (const [draw, name] of [
    [devicesPage, 'devices'],
    [cablingPage, 'cables'],
    [peoplePage, 'people'],
  ]) {
    const nothing = 'no such thing';
    const filters = { devices: nothing, cabling: nothing, people: nothing };
    const page = String(draw({ idx: index(doc), ui: { ...freshView(), filters } }));
    assert.match(textOf(page), new RegExp(`0 shown .*No ${name} match .* Show all ${name}$`));
    assert.match(page, /data-action="show-all"/);
  }
});

test('a role that no device has any more is still chosen, for all to see', () => {
  const doc = sample();
  const [only] = doc.nodes.filter(({ attrs }) => attrs.role === 'ap');
  only.attrs.role = 'other';
  const page = pageOf(
    devicesPage({ idx: index(doc), ui: { ...freshView(), filters: { deviceRole: 'ap' } } }),
  );
  assert.equal(page.getElementById('filter-role').value, 'ap');
  const usual = pageOf(devicesPage({ idx: index(doc), ui: freshView() }));
  const roles = usual.getElementById('filter-role').querySelectorAll('option');
  assert.ok(!roles.some(({ value }) => value === 'ap'), 'nor is it offered');
});

test('a list on paper says what the search of the site left of it', () => {
  const idx = index(sample());
  const draw = (page, query, found) =>
    textOf(page({ idx, ui: { ...freshView(), search: { query, scope: null } }, found }));
  for (const page of [devicesPage, cablingPage])
    assert.match(draw(page, ' Printer ', find(idx, 'printer')), /\d+ shown for “Printer”/);
  assert.doesNotMatch(draw(devicesPage, '', null), /shown|”/);
  assert.doesNotMatch(draw(cablingPage, 'e', find(idx, 'e')), /shown/, 'every cable is there');
});

test('People has the extension of the phone that someone uses', () => {
  const doc = everything();
  const { column } = read(peoplePage, doc);
  assert.match(column('Extension')[0], /dev-b extension/);
  const lists = { people: { columns: ['place'] } };
  const found = read(peoplePage, doc, { lists, filters: { people: 'dev-b ext' } });
  assert.equal(found.rows.length, 1, 'it can be looked for when it is not shown');
});

test('a long name is cut before a word, and keeps enough of its start', () => {
  const ending = (name, keep) => name.slice(endingOf(name, keep));
  assert.equal(ending('Main Building › Server Room', 14), 'Server Room');
  assert.equal(ending('Main Building › Body Shop › Wall Rack U9', 14), 'Wall Rack U9');
  assert.equal(ending('Warehouse South Access Point 12'), 'Point 12');
  assert.equal(ending('IDF 1 Switch 1'), '1');
  assert.equal(ending('GigabitEthernet1/0/24', 6), '1/0/24', 'what tells a port from the next');
  assert.equal(ending('TenGigabitEthernet1/1/1', 6), '1/1/1');
  assert.equal(ending('Edge Firewall'), 'wall', 'the whole word would leave too little before it');
  assert.equal(ending('robin.example@example.com', 12), 'mple.com');
  assert.equal(ending('PC 1'), '', 'too short to cut');
  for (const { name } of sample().nodes) assert.ok(ending(name).length <= name.length / 2, name);
});

/* ---------------------------------- from visit to visit ---------------------------------- */

test('what someone chose is kept, whatever else is found in its place', () => {
  const kept = new Map();
  const real = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const use = (value) =>
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value });
  try {
    use({ getItem: (key) => kept.get(key) ?? null, setItem: (key, text) => kept.set(key, text) });
    assert.deepEqual(readLists(), {});
    const devices = { columns: ['ports'], sort: { key: 'ports', down: true } };
    keepList('devices', devices);
    keepList('people', { sort: { key: 'name', down: false } });
    assert.deepEqual(readLists(), { devices, people: { sort: { key: 'name', down: false } } });
    keepList('people', {});
    assert.deepEqual(readLists(), { devices, people: {} });

    const [key] = kept.keys();
    for (const text of ['', '{', '7', 'null', '"text"', '[]', '{"devices":null}', '{"devices":5}'])
      assert.ok(
        !Object.values((kept.set(key, text), readLists())).some((one) => one.columns),
        text,
      );
    kept.set(
      key,
      '{"devices":{"columns":["ports",7,null],"sort":{"key":5}},"people":{"columns":"all"}}',
    );
    assert.deepEqual(readLists(), { devices: { columns: ['ports'] }, people: {} });

    use({
      getItem() {
        throw new Error('storage is switched off');
      },
    });
    assert.deepEqual(readLists(), {});
    keepList('devices', devices);
  } finally {
    if (real) Object.defineProperty(globalThis, 'localStorage', real);
    else delete globalThis.localStorage;
  }
});

test('a table that is not a list has nothing to click in its headings', () => {
  const columns = [{ label: 'Name', cell: (row) => row }];
  assert.doesNotMatch(String(table(columns, ['a'])), /<button/);
  assert.equal(textOf(table(columns, ['a'])), 'Name a');
  assert.deepEqual(arrange([], []).shown, []);
});
