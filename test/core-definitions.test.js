import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  KINDS,
  basesFor,
  define,
  definedIn,
  insteadOf,
  recordsWith,
  undefine,
} from '../src/core/definitions.js';
import { blankDocument } from '../src/core/document.js';
import { index } from '../src/core/graph.js';
import { createRecord } from '../src/core/plans.js';
import { customValue } from '../src/core/roles.js';
import { CUSTOM_VALUE_TYPES } from '../src/core/schema.js';
import { createStore } from '../src/store/store.js';
import { everything, roundTrip } from './helpers.js';

const FIELD = { label: 'Lease', valueType: 'text', appliesTo: ['device'] };
const NEW = {
  fields: FIELD,
  roles: { label: 'Lift', extends: 'endpoint' },
  locationTypes: { label: 'Workshop' },
};

/** A site with PCs that have something in a custom field of their own, and what can be done. */
function leased(definition, ...values) {
  const doc = blankDocument('Leased');
  const run = (plan) => roundTrip(doc, plan);
  const { id } = define(index(doc), 'fields', null, { ...FIELD, ...definition });
  run(define(index(doc), 'fields', null, { ...FIELD, ...definition }));
  values.forEach((value, i) =>
    run(
      createRecord(index(doc), {
        type: 'device',
        name: `PC ${i + 1}`,
        attrs: {
          role: 'desktop',
          ipAssignment: 'dhcp',
          ...(value === undefined ? {} : { custom: { [id]: value } }),
        },
      }),
    ),
  );
  return {
    doc,
    run,
    change: (input) =>
      define(index(doc), 'fields', id, { ...doc.definitions.fields[id], ...input }),
    definition: () => doc.definitions.fields[id],
    values: () => doc.nodes.map((node) => customValue(node, id)),
  };
}

test('what a site defines can be added, changed and deleted, and all of that undone', () => {
  for (const make of [() => blankDocument('New'), everything])
    for (const kind of /** @type {const} */ (['fields', 'roles', 'locationTypes'])) {
      const doc = make();
      const added = define(index(doc), kind, null, NEW[kind]);
      assert.equal(added.summary, `Added ${KINDS[kind].label} ${NEW[kind].label}`);
      roundTrip(doc, added);
      assert.deepEqual(definedIn(doc, kind)[added.id], NEW[kind]);
      const renamed = define(index(doc), kind, added.id, { ...NEW[kind], label: 'Other name' });
      assert.match(renamed.summary, /^Renamed .* to Other name$/);
      assert.equal(renamed.id, added.id, 'what refers to it still does');
      roundTrip(doc, renamed);
      assert.deepEqual(
        define(index(doc), kind, added.id, { ...NEW[kind], label: ' Other name ' }).ops,
        [],
      );
      roundTrip(doc, undefine(index(doc), kind, added.id));
      assert.equal(Object.hasOwn(definedIn(doc, kind), added.id), false);
    }
});

test('it gets an id that nothing has, whatever it is called', () => {
  const idx = index(everything());
  const idOf = (kind, label) => define(idx, kind, null, { ...NEW[kind], label }).id;
  assert.equal(idOf('fields', 'Lease no. 7'), 'lease-no-7');
  assert.equal(idOf('fields', 'MY-TEXT!'), 'my-text-2');
  assert.equal(idOf('fields', '租约'), 'field');
  assert.equal(idOf('roles', 'Core-Switch.'), 'core-switch-2', 'a built-in one has the other');
  assert.equal(idOf('locationTypes', 'Room (cold)'), 'room-cold');
  assert.equal(idOf('locationTypes', 'Room!'), 'room-2');
});

test('two with the same name are refused, also when one of them is built in', () => {
  const idx = index(everything());
  const refused = (kind, input, message) =>
    assert.throws(() => define(idx, kind, null, { ...NEW[kind], ...input }), {
      name: 'Error',
      message,
    });
  refused('fields', { label: ' serial ' }, 'Devices have a field named Serial already.');
  refused('fields', { label: 'My text' }, 'Devices have a field named My text already.');
  refused(
    'fields',
    { label: 'Wall Jack', appliesTo: ['rack', 'connected_to'] },
    'Cables have a field named Wall jack already.',
  );
  refused('fields', { label: 'Port name', appliesTo: ['interface'] }, /^Ports have a field/);
  refused('roles', { label: 'desk phone' }, 'There is a role named Desk phone already.');
  refused('roles', { label: 'Badge Reader' }, 'There is a role named Badge reader already.');
  refused('locationTypes', { label: 'idf' }, 'There is a kind of location named IDF already.');
  refused('locationTypes', { label: 'Yard' }, /named Yard already/);
  for (const kind of /** @type {const} */ (['fields', 'roles', 'locationTypes']))
    refused(kind, { label: ' ' }, 'Give it a name.');
  // The other types of record have no such field, so there it is fine.
  assert.equal(
    define(idx, 'fields', null, { ...FIELD, label: 'Serial', appliesTo: ['rack'] }).id,
    'serial',
  );
});

test('a field with the name of another in the file can still be edited', () => {
  const doc = everything();
  doc.definitions.fields['my-date'].label = 'Serial'; // as another program may have written it
  const before = doc.definitions.fields['my-date'];
  const plan = define(index(doc), 'fields', 'my-date', { ...before, description: 'As a date' });
  roundTrip(doc, plan);
  assert.equal(doc.definitions.fields['my-date'].description, 'As a date');
});

test('a field that gets another type takes its values along', () => {
  const day = '2029-03-31';
  const cases = [
    ['date', [day, '3/31/2029', '31/3/2029', '2029-3-31 00:00'], [day, day, day, day]],
    ['number', ['12.5', '-3'], [12.5, -3]],
    ['integer', ['7', '+8'], [7, 8]],
    ['boolean', ['Yes', 'n'], [true, false]],
    ['identifier', ['A-1', 'A-2'], ['A-1', 'A-2']],
  ];
  for (const [valueType, texts, after] of cases) {
    const { run, change, values } = leased({}, ...texts, undefined);
    const plan = change({ valueType });
    assert.equal(plan.summary, 'Edited field Lease');
    run(plan);
    assert.deepEqual(values(), [...after, undefined], valueType);
  }
  const { run, change, values } = leased({ valueType: 'boolean' }, true, false);
  run(change({ valueType: 'text' }));
  assert.deepEqual(values(), ['Yes', 'No'], 'the way people read them');
  run(change({ valueType: 'choice', choices: ['no', 'yes', 'maybe'] }));
  assert.deepEqual(values(), ['yes', 'no']);
});

test('a type that a value does not fit is refused, and says where that is', () => {
  const one = leased({}, '2029-03-31', 'n/a');
  assert.throws(() => one.change({ valueType: 'date' }), {
    message:
      'One value does not fit: “n/a” on PC 2, which must be a date written YYYY-MM-DD. Change it first.',
  });
  const more = leased({}, 'two', 'three', '4');
  assert.throws(() => more.change({ valueType: 'integer' }), {
    message:
      '2 values do not fit. The first is “two” on PC 1, which must be a whole number. Change them first.',
  });
});

test('a choice that is written differently is the same choice, and a used one cannot go', () => {
  const choices = ['Owned', 'Leasd', 'Rented'];
  const { run, change, values } = leased({ valueType: 'choice', choices }, 'Leasd', 'Owned');
  run(change({ choices: ['Owned', 'Leased', 'Rented'] }));
  assert.deepEqual(values(), ['Leased', 'Owned']);
  run(change({ choices: ['Rented', 'Leased', 'Owned', 'Borrowed'] }));
  assert.deepEqual(values(), ['Leased', 'Owned'], 'the order means nothing');
  run(change({ choices: ['Leased', 'Owned'] }));
  assert.throws(() => change({ choices: ['Owned', 'Rented', 'Borrowed'] }), {
    message:
      'One value does not fit: “Leased” on PC 1, which must be one of: Owned, Rented, Borrowed. Change it first.',
  });
  assert.throws(() => change({ choices: ['Owned'] }), /at least two choices/);
});

test('a field stays where it is filled in, and can be for more', () => {
  const doc = everything();
  const field = doc.definitions.fields['my-text'];
  const change = (appliesTo) => define(index(doc), 'fields', 'my-text', { ...field, appliesTo });
  assert.throws(() => change(['device', 'person', 'interface', 'connected_to']), {
    message:
      'It is filled in on 2 locations, 1 rack, 1 patch panel, 1 circuit, 1 network and 2 IP addresses. ' +
      'Empty it there first, or leave that ticked.',
  });
  assert.throws(() => change([]), /^Error: Tick at least one place to fill it in\.$/);
  const { run, change: also, definition } = leased({}, 'x');
  run(also({ appliesTo: ['device', 'rack'] }));
  assert.deepEqual(definition().appliesTo, ['device', 'rack']);
});

test('deleting a field empties it everywhere, on cables as well, and leaves the others', () => {
  const doc = everything();
  const holders = recordsWith(doc, 'fields', 'my-text').length;
  assert.equal(holders, doc.nodes.length + 1, 'every record, and the cable');
  roundTrip(doc, undefine(index(doc), 'fields', 'my-text'));
  assert.equal(recordsWith(doc, 'fields', 'my-text').length, 0);
  assert.equal(recordsWith(doc, 'fields', 'my-number').length, holders);
  for (const valueType of CUSTOM_VALUE_TYPES.filter((type) => type !== 'text'))
    roundTrip(doc, undefine(index(doc), 'fields', `my-${valueType}`));
  assert.ok(
    [...doc.nodes, ...doc.edges].every((record) => !record.attrs?.custom),
    'nothing empty is left behind',
  );
});

test('a field that is no longer one of a list has no choices left, and an emptied line goes', () => {
  const doc = everything();
  const field = () => doc.definitions.fields['my-choice'];
  const change = (input) =>
    roundTrip(doc, define(index(doc), 'fields', 'my-choice', { ...field(), ...input }));
  change({ label: 'Pick' });
  assert.deepEqual(field().choices, ['First choice', 'Second choice']);
  change({ valueType: 'text' });
  assert.equal('choices' in field(), false);
  change({ description: '' });
  assert.equal('description' in field(), false);
});

test('the devices of a role that is deleted get another one, and so do roles based on it', () => {
  const doc = everything();
  const sub = define(index(doc), 'roles', null, { label: 'Side door', extends: 'badge-reader' });
  roundTrip(doc, sub);
  assert.equal(insteadOf(doc, 'roles', sub.id), 'badge-reader');
  assert.equal(insteadOf(doc, 'roles', 'badge-reader'), 'other', 'nothing is just an endpoint');
  roundTrip(doc, undefine(index(doc), 'roles', 'badge-reader', 'camera'));
  assert.equal(doc.definitions.roles[sub.id].extends, 'endpoint');
  assert.equal(doc.nodes.find(({ id }) => id === 'dev-a').attrs.role, 'camera');

  roundTrip(doc, undefine(index(doc), 'locationTypes', 'yard'));
  assert.ok(
    doc.nodes.every(({ type, attrs }) => type !== 'location' || attrs.locationType === 'other'),
  );
});

test('a role is not based on itself, nor on what is based on it', () => {
  const doc = everything();
  const idx = () => index(doc);
  roundTrip(doc, define(idx(), 'roles', null, { label: 'Side door', extends: 'badge-reader' }));
  const bases = (id) => basesFor(doc, id).map((role) => role.id);
  assert.ok(bases(null).includes('infrastructure') && bases(null).includes('side-door'));
  assert.ok(!bases('badge-reader').includes('badge-reader'));
  assert.ok(!bases('badge-reader').includes('side-door'));
  assert.ok(bases('side-door').includes('badge-reader'));
});

test('a role that cannot hold what its devices have is refused by the rules', () => {
  const doc = everything();
  const store = createStore();
  store.open(doc);
  const added = define(store.idx, 'roles', null, { label: 'Door phone', extends: 'phone' });
  assert.ok(store.commit(added).ok);
  const phone = { op: 'setNode', id: 'dev-b', attrs: { role: added.id } };
  assert.ok(store.commit({ summary: 'It is a door phone', ops: [phone] }).ok);
  const { ok, issues } = store.commit(undefine(store.idx, 'roles', added.id, 'desktop'));
  assert.equal(ok, false);
  assert.match(issues[0].message, /Phone B/);
  assert.ok(store.commit(undefine(store.idx, 'roles', added.id)).ok, 'a phone can have it');
});
