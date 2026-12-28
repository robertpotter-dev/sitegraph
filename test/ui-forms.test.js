import assert from 'node:assert/strict';
import { test } from 'node:test';

import { define, definedIn } from '../src/core/definitions.js';
import { blankDocument } from '../src/core/document.js';
import { fieldsFor, valueIn } from '../src/core/fields.js';
import { index } from '../src/core/graph.js';
import { applyAll } from '../src/core/ops.js';
import * as plans from '../src/core/plans.js';
import { CUSTOM_VALUE_TYPES, ENUMS, NODE_TYPES } from '../src/core/schema.js';
import { validate } from '../src/core/validate.js';
import { createStore } from '../src/store/store.js';
import { definitionForm, readDefinition } from '../src/ui/defining.js';
import {
  applies,
  cableForm,
  readCableForm,
  readRecordForm,
  readSiteForm,
  recordForm,
  siteForm,
  syncForm,
} from '../src/ui/forms.js';
import { everything, formOf, network, sample, untouched } from './helpers.js';

const named = (doc, name) => doc.nodes.find((node) => node.name === name);

/**
 * The fixture, plus values that are allowed in a site file but that a form cannot show and
 * hand back exactly as they are.
 */
function awkward() {
  const doc = sample();
  Object.assign(doc.definitions.fields, {
    seats: { label: 'Seats', valueType: 'integer', appliesTo: ['device'] },
    insured: { label: 'Insured', valueType: 'boolean', appliesTo: ['device'] },
  });
  const pc = named(doc, 'Service PC 01');
  Object.assign(pc.attrs, {
    role: 'endpoint', // allowed, though the list of roles leaves it out
    model: 'OptiPlex 7090\nSmall form factor',
    mac: 'AA:BB:CC:00:11:22 (wifi)',
    hostname: ' svc-pc-01 ',
    notes: '\nStarts with an empty line and ends with one.\n',
    custom: { ...pc.attrs.custom, seats: 4, insured: false },
  });
  // A circuit that lands on a computer, which the list of ports leaves out.
  const [port] = index(doc).portsOf(pc.id);
  const circuit = named(doc, 'ISP Coax Backup');
  doc.edges = doc.edges.filter(
    (edge) => !(edge.from === circuit.id && edge.type === 'terminated_at'),
  );
  doc.edges.push({ from: circuit.id, type: 'terminated_at', to: port.id });
  const cable = doc.edges.find((edge) => edge.type === 'connected_to');
  cable.attrs = { ...cable.attrs, jack: 'B-12\n(behind the desk)', notes: '\nLabelled twice. ' };
  doc.meta.site.address = '404 Highway 1\nPrairie Marsh';
  assert.deepEqual(validate(doc), [], 'all of this is allowed in a site file');
  return { doc, idx: index(doc), pc, circuit, port, cable };
}

/** Open a record's form, change some of its controls, and plan what Save would do. */
function edit(idx, node, changes = {}) {
  const markup = recordForm(idx, node.type, node);
  const drawn = untouched(markup);
  const data = untouched(markup);
  for (const [key, value] of Object.entries(changes)) data.set(key, value);
  return plans.updateRecord(
    idx,
    node.id,
    readRecordForm(data, idx.doc, node.type, { node, drawn }),
  );
}

/** The site after a plan, checked. */
function after(doc, plan) {
  const next = structuredClone(doc);
  applyAll(next, plan.ops);
  assert.deepEqual(validate(next), []);
  return next;
}

test('saving a record without editing it changes nothing, whatever it holds', () => {
  const { doc, idx } = awkward();
  assert.ok(new Set(doc.nodes.map((node) => node.type)).size > 7);
  for (const node of doc.nodes)
    assert.deepEqual(edit(idx, node).ops, [], `${node.type} ${node.name}`);
});

test('editing one field changes that field and leaves the rest exactly as it was', () => {
  const { doc, idx, pc } = awkward();
  const expected = structuredClone(doc);
  named(expected, 'Service PC 01').attrs.assetTag = 'A-1001';
  assert.deepEqual(after(doc, edit(idx, pc, { 'f.assetTag': ' A-1001 ' })), expected);

  named(expected, 'Service PC 01').attrs.custom.seats = 5;
  delete named(expected, 'Service PC 01').attrs.assetTag;
  assert.deepEqual(after(doc, edit(idx, pc, { 'c.seats': '5' })), expected);

  delete named(expected, 'Service PC 01').attrs.custom.seats;
  assert.deepEqual(after(doc, edit(idx, pc, { 'c.seats': '' })), expected);
});

test('typing something and putting it back, or adding a space, is not a change', () => {
  const { idx, pc } = awkward();
  const printer = named(idx.doc, 'Office Printer');
  assert.deepEqual(edit(idx, printer, { 'f.model': `${printer.attrs.model} ` }).ops, []);
  assert.deepEqual(edit(idx, printer, { name: ' Office Printer ' }).ops, []);
  assert.deepEqual(edit(idx, pc, { 'f.assetTag': '  ' }).ops, []);
});

test('a form shows what is recorded, also when that is not one of its choices', () => {
  const { idx, pc, circuit, port } = awkward();
  assert.equal(untouched(recordForm(idx, 'device', pc)).get('f.role'), 'endpoint');
  const shown = recordForm(idx, 'circuit', circuit);
  assert.equal(untouched(shown).get('r.termination'), port.id);
  assert.match(String(shown), /Service PC 01 · /);
  // A new record starts from the same choices as before.
  assert.equal(untouched(recordForm(idx, 'device', null)).get('f.role'), 'desktop');
});

test('place, user and termination change on their own', () => {
  const { doc, idx, circuit } = awkward();
  const laptop = named(doc, 'GM Laptop');
  const room = named(doc, 'Back Office');
  const moved = index(after(doc, edit(idx, laptop, { 'r.place': `loc:${room.id}` })));
  assert.equal(moved.placeOf(laptop.id).location.name, 'Back Office');
  assert.equal(moved.userOf(laptop.id).name, 'Tom Higgins');
  assert.deepEqual(moved.byId.get(laptop.id).attrs, laptop.attrs);

  const nobody = index(after(doc, edit(idx, laptop, { 'r.user': '' })));
  assert.equal(nobody.userOf(laptop.id) ?? null, null);

  const core = named(doc, 'Core Switch');
  const lifted = index(after(doc, edit(idx, core, { 'r.rackU': '12' })));
  assert.equal(lifted.placeOf(core.id).rackU, 12);
  assert.equal(lifted.placeOf(core.id).rack.name, 'Main Rack');

  const unlinked = index(after(doc, edit(idx, circuit, { 'r.termination': '' })));
  assert.equal(unlinked.target(circuit.id, 'terminated_at') ?? null, null);
});

test('a move, a new user or another port is recorded in the history of the record', () => {
  const { doc } = awkward();
  const store = createStore();
  store.open(doc);
  const saveWith = (name, changes) => {
    const before = named(store.doc, name);
    assert.deepEqual(store.commit(edit(store.idx, before, changes)), { ok: true });
    const now = named(store.doc, name);
    assert.equal(now.history.length, before.history.length + 1);
    assert.equal(now.history.at(-1).summary, `Edited ${name}`);
    assert.equal(now.updatedAt, now.history.at(-1).ts);
  };
  saveWith('GM Laptop', { 'r.place': `loc:${named(doc, 'Back Office').id}` });
  saveWith('GM Laptop', { 'r.user': '' });
  saveWith('ISP Coax Backup', { 'r.termination': '' });
});

test('a port that changes its mode gives up the VLANs of the other one', () => {
  const doc = network({
    devices: { Core: 'core-switch', Switch: 'switch', PC: 'desktop' },
    cables: [
      ['Core', 'Switch'],
      ['Switch', 'PC'],
    ],
  });
  const [trunk, access] = ['if-switch-1', 'if-switch-2'].map((id) =>
    doc.nodes.find((node) => node.id === id),
  );
  Object.assign(trunk.attrs, { portMode: 'trunk', nativeVlan: 1, allowedVlans: '10,20' });
  access.attrs.accessVlan = 20;
  const idx = index(doc);
  const now = (next, { id }) => next.nodes.find((node) => node.id === id).attrs;
  assert.deepEqual(edit(idx, access).ops, []);
  const asTrunk = now(after(doc, edit(idx, access, { 'f.portMode': 'trunk' })), access);
  assert.deepEqual([asTrunk.portMode, asTrunk.accessVlan], ['trunk', undefined]);
  const asAccess = now(after(doc, edit(idx, trunk, { 'f.portMode': 'access' })), trunk);
  assert.deepEqual(
    [asAccess.portMode, asAccess.nativeVlan, asAccess.allowedVlans],
    ['access', undefined, undefined],
  );
  // Each of them is on the form only in its own mode.
  const form = String(recordForm(idx, 'interface', access));
  for (const [name, mode] of [
    ['f.accessVlan', 'access'],
    ['f.nativeVlan', 'trunk'],
    ['f.allowedVlans', 'trunk'],
  ])
    assert.match(form, new RegExp(`data-when="mode:${mode}"[^]*?name="${name}"`), name);
});

test('a phone that becomes something else gives up what only a phone has', () => {
  const doc = sample();
  const phone = named(doc, 'VoIP Phone');
  Object.assign(phone.attrs, { extension: '101', did: '555-0101' });
  const idx = index(doc);
  assert.deepEqual(edit(idx, phone).ops, []);
  const next = named(
    after(doc, edit(idx, phone, { 'f.role': 'desktop', name: 'Spare PC' })),
    'Spare PC',
  );
  assert.equal(next.attrs.extension, undefined);
  assert.equal(next.attrs.did, undefined);
  // Typed before the role was changed away from a phone: hidden by then, so not recorded.
  const laptop = named(doc, 'GM Laptop');
  assert.deepEqual(edit(idx, laptop, { 'f.extension': '204' }).ops, []);
});

test('a new record takes everything the form holds', () => {
  const { doc, idx } = awkward();
  const data = untouched(recordForm(idx, 'device', null));
  for (const [key, value] of Object.entries({
    name: ' Kiosk 1 ',
    'f.model': 'NUC 13',
    'f.mac': 'aabb.cc00.1123',
    'c.seats': '2',
    'c.insured': 'true',
    'r.place': `loc:${named(doc, 'Back Office').id}`,
    'r.portCount': '2',
  }))
    data.set(key, value);
  const input = readRecordForm(data, doc, 'device');
  assert.equal(input.name, 'Kiosk 1');
  assert.equal(input.attrs.role, 'desktop');
  assert.equal(input.attrs.model, 'NUC 13');
  assert.equal(input.attrs.mac, 'AA:BB:CC:00:11:23');
  assert.deepEqual(input.attrs.custom, { insured: true, seats: 2 });
  assert.deepEqual(input.place, { locationId: named(doc, 'Back Office').id });
  assert.equal(input.portCount, 2);
});

test('the form for a copy shows what comes along, and adds that when nobody touches it', () => {
  const { idx, pc } = awkward();
  const copy = plans.copyOf(idx, pc.id);
  const markup = recordForm(idx, 'device', null, copy);
  const drawn = untouched(markup);
  assert.equal(drawn.get('name'), 'Service PC 03');
  assert.equal(drawn.get('r.place'), `loc:${idx.placeOf(pc.id).location.id}`);
  assert.equal(drawn.get('r.user'), '', 'it is not decided who uses it');
  assert.equal(drawn.get('f.hostname'), '');
  assert.equal(drawn.has('r.portCount'), false, 'it gets the ports of the other one');
  const read = (data) => readRecordForm(data, idx.doc, 'device', { node: copy, drawn });
  const phoneOnly = { extension: '', did: '' }; // which it does not have anyway
  assert.deepEqual(read(drawn), { attrs: phoneOnly });

  const data = untouched(markup);
  data.set('name', 'Service PC 12');
  data.set('f.serial', 'SN-12');
  data.set('r.place', '');
  assert.deepEqual(read(data), {
    name: 'Service PC 12',
    attrs: { serial: 'SN-12', ...phoneOnly },
    place: {},
  });
});

test('saving a cable or the site without editing it changes nothing either', () => {
  const { doc, idx, cable } = awkward();
  const drawn = untouched(cableForm(doc, cable));
  const jack = untouched(cableForm(doc, cable));
  const patch = () => readCableForm(jack, doc, { cable, drawn });
  assert.deepEqual(plans.updateCable(idx, cable.from, patch()).ops, [], 'the cable');
  jack.set('f.jack', 'B-13');
  const recabled = after(doc, plans.updateCable(idx, cable.from, patch()));
  assert.deepEqual(
    recabled.edges.find((edge) => edge.from === cable.from && edge.to === cable.to).attrs,
    { ...cable.attrs, jack: 'B-13' },
  );

  const siteDrawn = untouched(siteForm(doc));
  const site = untouched(siteForm(doc));
  assert.deepEqual(plans.updateSite(idx, readSiteForm(site, siteDrawn)).ops, [], 'the site');
  site.set('f.name', ' Prairie Marsh Motors West ');
  const renamed = after(doc, plans.updateSite(idx, readSiteForm(site, siteDrawn)));
  assert.deepEqual(renamed.meta.site, { ...doc.meta.site, name: 'Prairie Marsh Motors West' });
  site.set('f.notes', ' ');
  const cleared = after(doc, plans.updateSite(idx, readSiteForm(site, siteDrawn)));
  assert.ok(!Object.hasOwn(cleared.meta.site, 'notes'));
});

/* ---------- every field there is ---------- */

/** Something else to put in a field than what is in there: as typed, and as recorded. */
function another({ field, definition }) {
  if (definition)
    return {
      text: ['Other text', 'Other text'],
      identifier: ['ID-8', 'ID-8'],
      date: ['2026-03-01', '2026-03-01'],
      choice: ['First choice', 'First choice'],
      integer: ['3', 3],
      number: ['3.5', 3.5],
      boolean: ['false', false],
    }[definition.valueType];
  const [first] = ENUMS[field.options] ?? [];
  return {
    text: ['Other text', 'Other text'],
    int: ['9', 9],
    enum: [first, first],
    role: ['tablet', 'tablet'],
    locationType: ['room', 'room'],
    ip: ['10.0.0.2', '10.0.0.2'],
    list: ['10.0.0.30 - 10.0.0.40\n', ['10.0.0.30 - 10.0.0.40']],
  }[field.kind];
}
const control = ({ key, definition }) => `${definition ? 'c' : 'f'}.${key}`;

test('every field of every record and cable is on its form, and can be changed there', () => {
  const doc = everything();
  const idx = index(doc);
  const [cable] = doc.edges.filter((edge) => edge.type === 'connected_to');
  const forms = [
    ...doc.nodes.map((node) => ({
      record: node,
      draw: () => recordForm(idx, node.type, node),
      plan: (data, drawn) =>
        plans.updateRecord(idx, node.id, readRecordForm(data, doc, node.type, { node, drawn })),
      find: (next) => next.nodes.find(({ id }) => id === node.id),
    })),
    {
      record: cable,
      draw: () => cableForm(doc, cable),
      plan: (data, drawn) =>
        plans.updateCable(idx, cable.from, readCableForm(data, doc, { cable, drawn })),
      find: (next) => next.edges.find(({ type }) => type === 'connected_to'),
    },
  ];
  const seen = new Set();
  for (const { record, draw, plan, find } of forms) {
    assert.deepEqual(plan(untouched(draw()), untouched(draw())).ops, [], record.type);
    for (const slot of fieldsFor(doc, record.type)) {
      const drawn = untouched(draw());
      const name = control(slot);
      assert.ok(drawn.has(name), `${record.type}: ${slot.label} is on the form`);
      if (slot.key === 'ipAssignment') continue; // these hold an address, which settles it
      // What goes with being a phone, and stopping to be one, is tested on its own, above.
      if (slot.field?.only && !valueIn(record, slot)) continue;
      if (slot.key === 'role' && record.attrs.extension) continue;
      if (slot.key === 'portMode') continue; // and so is what goes with the mode of a port
      const [typed, recorded] = another(slot);
      const data = untouched(draw());
      data.set(name, typed);
      const next = find(after(doc, plan(data, drawn)));
      assert.deepEqual(valueIn(next, slot), recorded, `${record.type}: ${slot.label}`);
      const others = fieldsFor(doc, record.type).filter((other) => control(other) !== name);
      for (const other of others)
        assert.deepEqual(valueIn(next, other), valueIn(record, other), 'and nothing else');
      seen.add(`${record.type} ${name}`);
    }
  }
  assert.equal(
    [...seen].filter((name) => name.includes(' c.')).length,
    CUSTOM_VALUE_TYPES.length * (Object.keys(NODE_TYPES).length + 1),
    'a custom field of every kind, on everything that takes one',
  );
});

test('a number field has the limits that the rules have', () => {
  const { elements } = formOf(recordForm(index(everything()), 'rack', null));
  const limits = ({ attrs: { min, max, step } }) => [min, max, step];
  assert.deepEqual(limits(elements['f.heightU']), ['1', '99', '1']);
  assert.deepEqual(limits(elements['c.my-number']), [undefined, undefined, 'any']);
  assert.deepEqual(limits(elements['c.my-integer']), [undefined, undefined, '1']);
});

test('the network that a device leases from is picked from the networks there are', () => {
  const { doc, idx, pc } = awkward();
  const drawn = formOf(recordForm(idx, 'device', pc));
  const { 'r.network': network } = drawn.elements;
  assert.deepEqual(
    network
      .querySelectorAll('option')
      .slice(0, 3)
      .map(({ text }) => text.trim()),
    ['Not recorded', '10.50.0.0/24 · Management', '10.50.20.0/24 · Staff Data'],
  );
  const from = (site, { id }) => index(site).target(id, 'leases_from')?.name;
  assert.equal(from(doc, pc), '10.50.20.0/24');
  assert.equal(network.value, named(doc, '10.50.20.0/24').id);

  const phones = named(doc, '10.50.30.0/24').id;
  assert.equal(from(after(doc, edit(idx, pc, { 'r.network': phones })), pc), '10.50.30.0/24');
  assert.equal(from(after(doc, edit(idx, pc, { 'r.network': '' })), pc), undefined);

  // It goes when the device gets its address another way, as that part of the form is off then.
  drawn.elements['f.ipAssignment'].value = 'static';
  syncForm(drawn, doc);
  const data = drawn.data();
  assert.equal(data.has('r.network'), false);
  const input = readRecordForm(data, doc, 'device', {
    node: pc,
    drawn: untouched(recordForm(idx, 'device', pc)),
  });
  assert.equal(from(after(doc, plans.updateRecord(idx, pc.id, input)), pc), undefined);

  // One that the site does not have yet can be added from there.
  for (const site of [doc, blankDocument('New')]) {
    const { 'r.network': list } = formOf(recordForm(index(site), 'device', null)).elements;
    assert.equal(list.querySelectorAll('option').at(-1).text.trim(), 'New network…');
    assert.equal(list.dataset.adds, 'prefix');
  }

  // The same list is there for something new.
  const add = untouched(recordForm(idx, 'device', null));
  add.set('name', 'Kiosk');
  add.set('r.network', phones);
  const made = plans.createRecord(idx, { ...readRecordForm(add, doc, 'device'), type: 'device' });
  assert.equal(from(after(doc, made), made), '10.50.30.0/24');
});

/* ---------- parts that come and go ---------- */

test('a part of a form that does not apply is switched off, so it cannot stop the form', () => {
  const { doc, idx } = awkward();
  const form = formOf(recordForm(idx, 'device', null));
  const rack = `rack:${named(doc, 'Main Rack').id}`;
  const room = `loc:${named(doc, 'Back Office').id}`;
  form.elements['r.place'].value = rack;
  form.elements['r.rackU'].value = '500'; // the browser refuses this
  syncForm(form, doc);
  assert.equal(form.elements['r.rackU'].disabled, false);
  form.elements['r.place'].value = room;
  syncForm(form, doc);
  assert.equal(form.elements['r.rackU'].disabled, true, 'a hidden field has no say');
  assert.ok(form.elements['r.rackU'].around.some(({ hidden }) => hidden));
  assert.deepEqual(readRecordForm(form.data(), doc, 'device').place, {
    locationId: named(doc, 'Back Office').id,
  });

  assert.equal(form.elements['r.network'].disabled, false, 'a desktop leases its address');
  form.elements['f.ipAssignment'].value = 'static';
  syncForm(form, doc, /** @type {any} */ (form.elements['f.ipAssignment']));
  assert.equal(form.elements['r.network'].disabled, true);

  // A role brings its usual way to get an address, and the list comes or goes with that.
  const other = formOf(recordForm(idx, 'device', null));
  const { 'f.role': role, 'r.network': network } = other.elements;
  for (const [name, off] of Object.entries({ switch: true, phone: false, server: true })) {
    role.value = name;
    syncForm(other, doc, /** @type {any} */ (role));
    assert.equal(network.disabled, off, name);
  }

  assert.equal(form.elements['f.extension'].disabled, true);
  form.elements['f.role'].value = 'phone';
  syncForm(form, doc);
  assert.equal(form.elements['f.extension'].disabled, false);
  assert.throws(() => applies('something else', () => '', doc), /Nothing says when/);
});

test('a new device gets its address the way its role does, until someone chooses', () => {
  const { doc, idx, pc } = awkward();
  const form = formOf(recordForm(idx, 'device', null));
  const { 'f.role': role, 'f.ipAssignment': assignment } = form.elements;
  assert.equal(assignment.value, 'dhcp', 'a desktop');
  const become = (next) => {
    role.value = next;
    syncForm(form, doc, /** @type {any} */ (role));
    return assignment.value;
  };
  assert.equal(become('switch'), 'static');
  assert.equal(become('ap'), 'dhcp-reservation');
  assignment.value = 'none';
  syncForm(form, doc, /** @type {any} */ (assignment));
  assert.equal(become('switch'), 'none', 'it was chosen');

  // A device that is already there keeps what is recorded.
  const present = formOf(recordForm(idx, 'device', pc));
  const before = present.elements['f.ipAssignment'].value;
  present.elements['f.role'].value = 'switch';
  syncForm(present, doc, /** @type {any} */ (present.elements['f.role']));
  assert.equal(present.elements['f.ipAssignment'].value, before);
});

test('a new device has the ports its role usually has, until someone says how many', () => {
  const { doc, idx } = awkward();
  const form = formOf(recordForm(idx, 'device', null));
  const { 'f.role': role, 'r.portCount': ports } = form.elements;
  const become = (next) => {
    role.value = next;
    syncForm(form, doc, /** @type {any} */ (role));
    return [String(ports.value), readRecordForm(form.data(), doc, 'device').portCount];
  };
  assert.equal(ports.value, '1', 'a desktop is on a cable');
  assert.deepEqual(become('mobile'), ['0', 0], 'a mobile phone is on Wi-Fi');
  assert.deepEqual(become('switch'), ['', 0], 'nobody knows how many a switch has');
  assert.deepEqual(become('camera'), ['1', 1]);
  ports.value = '3';
  syncForm(form, doc, /** @type {any} */ (ports));
  assert.deepEqual(become('mobile'), ['3', 3], 'it was chosen');
});

test('a new device is asked for its address when it always has the same one', () => {
  const { doc, idx, pc } = awkward();
  const form = formOf(recordForm(idx, 'device', null));
  const { 'f.ipAssignment': assignment, 'r.address': address } = form.elements;
  const asked = (value) => {
    assignment.value = value;
    syncForm(form, doc, /** @type {any} */ (assignment));
    address.value = '10.50.0.9';
    return readRecordForm(form.data(), doc, 'device').address;
  };
  assert.deepEqual(['static', 'dhcp-reservation', 'dhcp', 'none'].map(asked), [
    ...['10.50.0.9', '10.50.0.9'],
    ...[undefined, undefined],
  ]);
  assert.ok(
    'r.address' in formOf(recordForm(idx, 'device', null, plans.copyOf(idx, pc.id))).elements,
  );
  // Its page has the addresses of a device. One without any can be given one with the rest.
  const addressOf = (device) => formOf(recordForm(idx, 'device', device)).elements['r.address'];
  assert.ok(addressOf(pc));
  assert.equal(addressOf(named(doc, 'Core Switch')), undefined);
});

test('something new starts in the only place and on the only network there is', () => {
  const site = {
    devices: { PC: 'desktop' },
    places: { House: null },
    networks: { '10.0.0.0/24': {} },
  };
  const starts = (type, doc, copy) => {
    const { elements } = formOf(recordForm(index(doc), type, null, copy));
    return ['r.place', 'r.network', 'f.locationType'].map((name) => elements[name]?.value);
  };
  const one = network(site);
  assert.deepEqual(starts('device', one), ['loc:loc-house', 'pfx-10-0-0-0-24', undefined]);
  assert.deepEqual(starts('rack', one)[0], 'loc:loc-house');
  assert.deepEqual(starts('location', one), ['', undefined, 'room'], 'which may be beside it');
  // A copy is where the first one is, which here is nowhere.
  assert.deepEqual(starts('device', one, plans.copyOf(index(one), 'dev-pc')).slice(0, 2), ['', '']);
  site.places.Shed = null;
  site.networks['10.0.4.0/24'] = {};
  assert.deepEqual(starts('device', network(site)).slice(0, 2), ['', '']);
  const none = network({ devices: {} });
  assert.deepEqual(starts('location', none), ['', undefined, 'building']);
});

test('a circuit can land on a port that is not there yet, and what is in use says so', () => {
  const doc = network({
    devices: { Router: 'wifi-router', Modem: 'modem', PC: 'desktop' },
    cables: [['Modem', 'Router']],
    circuits: [['Cable', 'Router']],
  });
  applyAll(doc, plans.addPorts(index(doc), 'dev-router', { names: ['WAN', 'lan'] }).ops);
  const options = (circuit) =>
    formOf(recordForm(index(doc), 'circuit', circuit))
      .elements['r.termination'].querySelectorAll('option')
      .map(({ text }) => text.trim());
  const [modem, router] = [
    ['Modem · new port WAN', 'Modem · p1 (cabled)'],
    ['Router · lan', 'Router · WAN', 'Router · new port WAN 2', 'Router · p1 (cabled)'],
  ];
  assert.deepEqual(options(), [
    ...['Not recorded', ...modem],
    ...[...router, 'Router · wan cable (has a circuit)'],
  ]);
  // The port that this one is on is not in its own way.
  assert.ok(options(named(doc, 'Cable')).includes('Router · wan cable'));

  const landing = edit(index(doc), named(doc, 'Cable'), { 'r.termination': '+:dev-router:WAN 2' });
  const next = index(after(doc, landing));
  assert.equal(next.target('ckt-cable', 'terminated_at').name, 'WAN 2');
  assert.deepEqual(landing.ops.length, 4, 'off the old port, and the new one with its circuit');
});

/* ---------- what the rules do not check ---------- */

test('site details that are not text are shown as the file has them, and kept', () => {
  const doc = sample();
  doc.meta.site.address = { street: '404 Highway 1', toString: 'no' };
  doc.meta.site.notes = ['one', null, { two: 2 }];
  assert.deepEqual(validate(doc), []);
  const idx = index(doc);
  const drawn = untouched(siteForm(doc));
  assert.equal(drawn.get('f.address'), '{"street":"404 Highway 1","toString":"no"}');
  assert.equal(drawn.get('f.notes'), '["one",null,{"two":2}]');
  const data = untouched(siteForm(doc));
  assert.deepEqual(plans.updateSite(idx, readSiteForm(data, drawn)).ops, []);
  data.set('f.name', 'West');
  const { site } = after(doc, plans.updateSite(idx, readSiteForm(data, drawn))).meta;
  assert.deepEqual(site, { ...doc.meta.site, name: 'West' });
});

/* ---------------------------------- fields, roles and kinds ---------------------------------- */

const KINDS = /** @type {const} */ (['fields', 'roles', 'locationTypes']);

test('saving a field, a role or a kind without editing it changes nothing', () => {
  const doc = everything();
  Object.assign(doc.definitions.fields['my-choice'], {
    choices: ['Two\u00a0 words', ' B ', 'A'],
    description: ' As another\nprogram wrote it. ',
  });
  for (const node of [...doc.nodes, ...doc.edges])
    if (node.attrs?.custom?.['my-choice']) node.attrs.custom['my-choice'] = ' B ';
  assert.deepEqual(validate(doc), []);
  for (const kind of KINDS)
    for (const id of Object.keys(definedIn(doc, kind))) {
      const form = () => untouched(definitionForm(doc, kind, id));
      const input = readDefinition(form(), kind, form());
      assert.deepEqual(input, {}, id);
      assert.deepEqual(define(index(doc), kind, id, input).ops, []);
      const data = form();
      data.set('def.label', ' Another name ');
      const [op] = define(index(doc), kind, id, readDefinition(data, kind, form())).ops;
      assert.deepEqual(op.value, { ...definedIn(doc, kind)[id], label: 'Another name' });
    }
});

test('a new field, role or kind takes everything the form holds', () => {
  const doc = sample();
  const made = (kind, changes, type) => {
    const data = untouched(definitionForm(doc, kind, null, type));
    for (const [key, value] of Object.entries({ label: 'New', ...changes }))
      data.set(`def.${key}`, value);
    return define(index(doc), kind, null, readDefinition(data, kind)).ops[0].value;
  };
  assert.deepEqual(made('fields', { description: ' On the back ' }, 'rack'), {
    label: 'New',
    valueType: 'text',
    description: 'On the back',
    appliesTo: ['rack'],
  });
  assert.deepEqual(made('fields', { valueType: 'choice', choices: 'A\n\n B \nA' }).choices, [
    'A',
    'B',
  ]);
  assert.deepEqual(made('roles', {}), { label: 'New', extends: 'endpoint' });
  assert.deepEqual(made('locationTypes', {}), { label: 'New' });
});

test('custom fields are together under a heading of their own', () => {
  const doc = everything();
  const markup = String(recordForm(index(doc), 'device', named(doc, 'Phone A')));
  const headings = [...markup.matchAll(/<(?:legend|h3)[^>]*>([^<]*)</g)].map((found) => ({
    at: found.index,
    text: found[1].trim(),
  }));
  for (const valueType of CUSTOM_VALUE_TYPES) {
    const at = markup.indexOf(`name="c.my-${valueType}"`);
    assert.ok(at > 0, valueType);
    assert.equal(headings.findLast((heading) => heading.at < at).text, 'Custom fields');
  }
});
