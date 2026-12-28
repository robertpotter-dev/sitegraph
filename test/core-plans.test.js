import assert from 'node:assert/strict';
import { test } from 'node:test';

import { blankDocument, writeDocument } from '../src/core/document.js';
import { index } from '../src/core/graph.js';
import { apply, applyAll } from '../src/core/ops.js';
import * as plans from '../src/core/plans.js';
import { everything, network, roundTrip, sample } from './helpers.js';

const named = (idx, name) => idx.doc.nodes.find((node) => node.name === name);

test('every plan keeps the site valid and undoes exactly', () => {
  const doc = sample();
  const idx = () => index(doc);
  const sw = named(idx(), 'Main PoE Switch');
  const room = named(idx(), 'Main Server Room');
  const free = idx()
    .portsOf(sw.id)
    .filter((port) => !idx().linkOf(port.id));
  const cabled = idx()
    .portsOf(sw.id)
    .find((port) => idx().linkOf(port.id));

  roundTrip(
    doc,
    plans.createRecord(idx(), {
      type: 'device',
      name: 'New AP',
      attrs: { role: 'ap', ipAssignment: 'dhcp' },
      place: { locationId: room.id },
      portCount: 2,
    }),
  );
  roundTrip(
    doc,
    plans.createRecord(idx(), {
      type: 'location',
      name: 'Annex',
      attrs: { locationType: 'building' },
    }),
  );
  roundTrip(
    doc,
    plans.updateRecord(idx(), sw.id, { name: 'Renamed', attrs: { model: 'X-48', hostname: '' } }),
  );
  roundTrip(doc, plans.addPorts(idx(), sw.id, { names: ['mgmt'] }));
  roundTrip(
    doc,
    plans.connect(idx(), free[0].id, idx().portsOf(named(idx(), 'New AP').id)[0].id, {
      jack: 'A-01',
    }),
  );
  roundTrip(doc, plans.updateCable(idx(), cabled.id, { jack: 'B-12', notes: '' }));
  roundTrip(doc, plans.disconnect(idx(), cabled.id));
  roundTrip(
    doc,
    plans.connect(idx(), cabled.id, { deviceId: named(idx(), 'New AP').id, name: 'eth0' }),
  );
  roundTrip(
    doc,
    plans.createRecord(idx(), {
      type: 'circuit',
      name: 'Fiber',
      attrs: { provider: 'Example Telecom', circuitType: 'internet' },
      termination: free[1].id,
    }),
  );
  roundTrip(doc, plans.assignIp(idx(), named(idx(), 'New AP').id, '10.50.0.77'));
  roundTrip(doc, plans.updateRecord(idx(), named(idx(), '10.50.0.77').id, { name: '10.50.20.9' }));
  roundTrip(doc, plans.createRecord(idx(), { type: 'prefix', name: '10.50.0.0/27', attrs: {} }));
  roundTrip(
    doc,
    plans.updateRecord(idx(), named(idx(), '10.50.20.0/24').id, { name: '10.50.20.0/23' }),
  );
  roundTrip(doc, plans.removeRecord(idx(), named(idx(), '10.50.0.0/27').id));
  roundTrip(doc, plans.updateRecord(idx(), named(idx(), '10.50.20.9').id, { name: '192.0.2.9' }));
  const leasing = named(idx(), 'Service PC 01').id;
  const staff = named(idx(), '10.50.20.0/23').id;
  roundTrip(doc, plans.updateRecord(idx(), leasing, { networkId: '' }));
  roundTrip(doc, plans.updateRecord(idx(), leasing, { networkId: staff }));
  roundTrip(doc, plans.removeRecord(idx(), staff));
  roundTrip(doc, plans.placeRecord(idx(), named(idx(), 'New AP').id, {}));
  roundTrip(doc, plans.removeRecord(idx(), room.id));
  roundTrip(doc, plans.removeRecord(idx(), sw.id));
  for (const prefix of idx().ofType('prefix')) roundTrip(doc, plans.removeRecord(idx(), prefix.id));
});

test('plans refuse what the rules would refuse, with a sentence a person can read', () => {
  const idx = index(sample());
  const sw = named(idx, 'Main PoE Switch');
  const [used, alsoUsed] = idx.portsOf(sw.id).filter((port) => idx.linkOf(port.id));
  assert.throws(() => plans.connect(idx, used.id, alsoUsed.id), plans.PlanError);
  assert.throws(() => plans.connect(idx, used.id, used.id), plans.PlanError);
  assert.throws(() => plans.assignIp(idx, sw.id, '10.50.0.255'), plans.PlanError);
  assert.throws(() => plans.assignIp(idx, sw.id, 'not an address'), plans.PlanError);
  assert.throws(() => plans.removeRecord(idx, 'gone'), plans.PlanError);
});

test('deleting a device reports what goes with it, and blames nothing else', () => {
  const idx = index(sample());
  const sw = named(idx, 'Main PoE Switch');
  const { impact } = plans.removeRecord(idx, sw.id);
  assert.equal(impact.cables, idx.portsOf(sw.id).filter((port) => idx.linkOf(port.id)).length);
  assert.equal(impact.removed.length, 1 + idx.portsOf(sw.id).length + idx.ipsOf(sw.id).length);
  assert.deepEqual(impact.released, [], 'the rack it sat in loses nothing');

  const room = named(idx, 'Showroom Floor');
  const released = plans.removeRecord(idx, room.id).impact.released;
  assert.deepEqual(
    released.map(({ node }) => node.name).sort(),
    idx
      .childrenOf(room.id)
      .map((node) => node.name)
      .sort(),
  );
});

test('deleting says what each record is left without: a place, a user, a port or a network', () => {
  const idx = index(everything());
  const loses = (id) =>
    plans
      .removeRecord(idx, id)
      .impact.released.map(({ node, without }) => `${node.name}: ${without}`)
      .sort();
  assert.deepEqual(loses('loc-yard'), ['The Shed: a place']);
  assert.deepEqual(loses('rack-a'), ['Phone A: a place']);
  assert.deepEqual(loses('per-a'), ['Phone B: a user']);
  assert.deepEqual(loses('if-a'), ['Line A: a port']);
  assert.deepEqual(loses('dev-a'), ['Line A: a port']);
  assert.deepEqual(loses('pfx-a'), [
    '10.0.0.5: a network',
    '10.0.0.6: a network',
    'Phone B: a DHCP network',
  ]);
});

/* ---------- another one of the same ---------- */

test('a copy of a device has its details, place and ports, and nothing there is only one of', () => {
  const doc = everything();
  const idx = () => index(doc);
  const copy = plans.copyOf(idx(), 'dev-b');
  const plan = plans.createRecord(idx(), copy);
  roundTrip(doc, plan);
  const [from, to] = ['dev-b', plan.id].map((id) => idx().byId.get(id));
  const own = ['hostname', 'mac', 'assetTag', 'serial', 'extension', 'did', 'notes'];
  const without = ({ attrs: { custom, ...attrs } }) => {
    for (const key of own) assert.ok(attrs[key], `${key} is filled in on the first one`);
    const kept = Object.entries(attrs).filter(([key]) => !own.includes(key));
    const { 'my-identifier': id, ...others } = custom;
    assert.ok(id);
    return { ...Object.fromEntries(kept), custom: others };
  };
  assert.deepEqual(to.attrs, without(from));
  assert.equal(to.name, 'Phone B 2');
  assert.equal(idx().placeOf(to.id).location.name, 'The Shed');
  assert.equal(idx().userOf(to.id), undefined);
  assert.deepEqual(idx().ipsOf(to.id), []);
  assert.equal(idx().target(to.id, 'leases_from').name, '10.0.0.0/24');

  const [[was], [port]] = [from, to].map(({ id }) => idx().portsOf(id));
  assert.equal(port.name, was.name);
  const { notes, custom, ...settings } = was.attrs;
  const { 'my-identifier': id, ...others } = custom;
  assert.ok(notes && id);
  assert.deepEqual(port.attrs, { ...settings, custom: others });
  assert.equal(idx().inUse(port.id), false, 'nothing is plugged into it');
});

test('a copy of something in a rack is in the same rack, where there is no unit for it yet', () => {
  const doc = everything();
  const { rack, rackU } = index(doc).placeOf('dev-a');
  assert.ok(rackU);
  const plan = plans.createRecord(index(doc), plans.copyOf(index(doc), 'dev-a'));
  roundTrip(doc, plan);
  const place = index(doc).placeOf(plan.id);
  assert.equal(place.rack.id, rack.id);
  assert.equal(place.rackU, undefined);
});

test('a copy gets the next name in the row that is free', () => {
  const nameOf = (name, ...others) => {
    const { doc, run } = addressed([], []);
    const add = (called) =>
      plans.createRecord(index(doc), {
        type: 'device',
        name: called,
        attrs: { role: 'desktop', ipAssignment: 'dhcp' },
      });
    for (const other of others) run(add(other));
    const plan = add(name);
    run(plan);
    return plans.copyOf(index(doc), plan.id).name;
  };
  assert.equal(nameOf('Service PC 01'), 'Service PC 02');
  assert.equal(nameOf('Service PC 01', 'Service PC 02', 'service pc 03'), 'Service PC 04');
  assert.equal(nameOf('PMM-AP-9'), 'PMM-AP-10');
  assert.equal(nameOf('Lift 099'), 'Lift 100');
  assert.equal(nameOf('Edge Firewall'), 'Edge Firewall 2');
  assert.equal(nameOf('Edge Firewall', 'Edge Firewall 2'), 'Edge Firewall 3');
  assert.equal(nameOf('12'), '13');
});

/* ---------- networks and addresses that change ---------- */

/** A site with networks, and one device that holds the addresses given. */
function addressed(networks, addresses) {
  const doc = blankDocument('Addressed');
  const run = (plan) => roundTrip(doc, plan);
  const device = plans.createRecord(index(doc), {
    type: 'device',
    name: 'Firewall',
    attrs: { role: 'firewall', ipAssignment: 'static' },
  });
  run(device);
  for (const name of networks)
    run(plans.createRecord(index(doc), { type: 'prefix', name, attrs: {} }));
  for (const address of addresses) run(plans.assignIp(index(doc), device.id, address));
  return { doc, run, idx: () => index(doc), network: (name) => named(index(doc), name) };
}

/** Which network each address is in, by name. */
const homes = (idx) =>
  Object.fromEntries(idx.ofType('ip_address').map(({ name }) => [name, idx.prefixFor(name)?.name]));

/** What is left without something when a record goes, by name. */
const leftBy = (plan) => plan.impact.released.map(({ node, without }) => [node.name, without]);

test('a network that covers another range keeps its record, and whatever is in it', () => {
  const { run, idx, network } = addressed(['10.0.0.0/24'], ['10.0.0.1', '10.0.0.200']);
  const { id } = network('10.0.0.0/24');
  const phone = plans.createRecord(idx(), {
    type: 'device',
    name: 'Phone',
    attrs: { role: 'phone', ipAssignment: 'dhcp' },
    networkId: id,
  });
  run(phone);
  const attrs = { gatewayIp: '10.0.0.1', dhcpRanges: ['10.0.1.10 - 10.0.1.99'] };
  const wider = plans.updateRecord(idx(), id, { name: '10.0.0.0/23', attrs });
  assert.equal(wider.summary, 'Changed 10.0.0.0/24 to 10.0.0.0/23');
  run(wider);
  assert.equal(network('10.0.0.0/23').id, id, 'it is the same record');
  assert.deepEqual(homes(idx()), { '10.0.0.1': '10.0.0.0/23', '10.0.0.200': '10.0.0.0/23' });
  assert.equal(idx().target(phone.id, 'leases_from').name, '10.0.0.0/23');
});

test('an address is in the narrowest network around it, whichever of them came first', () => {
  const addresses = ['10.0.1.1', '10.0.1.127', '10.0.2.1'];
  const { run, idx, network } = addressed([], addresses);
  const add = (name) => plans.createRecord(idx(), { type: 'prefix', name, attrs: {} });
  assert.deepEqual(
    idx()
      .inNoNetwork()
      .map(({ name }) => name),
    addresses,
  );
  run(add('10.0.0.0/16'));
  assert.deepEqual(new Set(Object.values(homes(idx()))), new Set(['10.0.0.0/16']));
  const inside = add('10.0.1.0/25');
  assert.equal(inside.summary, 'Added network 10.0.1.0/25');
  assert.equal(inside.ops.length, 1, 'nothing else is written down');
  run(inside);
  assert.deepEqual(homes(idx()), {
    '10.0.1.1': '10.0.1.0/25',
    '10.0.1.127': '10.0.1.0/25', // its broadcast address, which Checks points out
    '10.0.2.1': '10.0.0.0/16',
  });

  const gone = plans.removeRecord(idx(), network('10.0.1.0/25').id);
  assert.deepEqual(leftBy(gone), [], 'there is a wider one around it');
  run(gone);
  const last = plans.removeRecord(idx(), network('10.0.0.0/16').id);
  assert.deepEqual(
    leftBy(last),
    addresses.map((name) => [name, 'a network']),
  );
  assert.equal(last.impact.removed.length, 1, 'no address goes with it');
  run(last);
  assert.equal(idx().inNoNetwork().length, 3);
});

test('a narrower range says how many addresses it leaves without a network', () => {
  const addresses = ['10.0.0.1', '10.0.0.130', '10.0.0.200'];
  const narrow = (/** @type {string[]} */ ...networks) => {
    const { run, idx, network } = addressed(networks, addresses);
    const plan = plans.updateRecord(idx(), network('10.0.0.0/24').id, { name: '10.0.0.0/25' });
    run(plan);
    return [plan.summary, Object.values(homes(idx()))];
  };
  assert.deepEqual(narrow('10.0.0.0/24'), [
    'Changed 10.0.0.0/24 to 10.0.0.0/25 and left 2 addresses without a network',
    ['10.0.0.0/25', undefined, undefined],
  ]);
  assert.deepEqual(narrow('10.0.0.0/24', '10.0.0.128/26'), [
    'Changed 10.0.0.0/24 to 10.0.0.0/25 and left 1 address without a network',
    ['10.0.0.0/25', '10.0.0.128/26', undefined],
  ]);
  assert.deepEqual(narrow('10.0.0.0/24', '10.0.0.0/16'), [
    'Changed 10.0.0.0/24 to 10.0.0.0/25',
    ['10.0.0.0/25', '10.0.0.0/16', '10.0.0.0/16'],
  ]);
});

test('an address can be changed to any that a device can have', () => {
  const { run, idx, network } = addressed(['10.0.0.0/24', '10.0.1.0/24'], ['10.0.0.5', '10.0.0.6']);
  const { id } = network('10.0.0.5');
  const holder = idx().holderOf(id).id;
  const change = (name) => plans.updateRecord(idx(), id, { name });
  run(change('10.0.1.7'));
  assert.equal(idx().holderOf(id).id, holder, 'the same device holds it');
  assert.deepEqual(homes(idx()), { '10.0.1.7': '10.0.1.0/24', '10.0.0.6': '10.0.0.0/24' });
  run(change('10.0.2.6'));
  assert.equal(homes(idx())['10.0.2.6'], undefined, 'its network can be added later');
  assert.throws(() => change('10.0.0.6'), /^Error: 10\.0\.0\.6 is already in this site\.$/);
  assert.throws(() => change('10.0.0.255'), /the network or broadcast address of 10\.0\.0\.0\/24/);
  assert.throws(() => change('front desk'), /front desk is not an IPv4 address/);
  const twin = plans.updateRecord.bind(null, idx(), network('10.0.1.0/24').id);
  assert.throws(() => twin({ name: '10.0.0.0/24' }), /10\.0\.0\.0\/24 is already in this site/);
});

test('an address that nobody holds is given to a device only if one can have it', () => {
  const { doc, run, idx, network } = addressed(['10.0.1.0/24'], ['10.0.1.126', '10.0.1.127']);
  const { id } = network('10.0.1.126');
  doc.edges = doc.edges.filter(({ type }) => type !== 'assigned_to'); // as a file can have it
  assert.equal(idx().holderOf(id), undefined);
  // A narrower network came later, and one of the two is its broadcast address.
  run(plans.createRecord(idx(), { type: 'prefix', name: '10.0.1.0/25', attrs: {} }));
  const give = (name) => plans.assignIp(idx(), network('Firewall').id, name);
  assert.throws(() => give('10.0.1.127'), /the network or broadcast address of 10\.0\.1\.0\/25/);
  run(give('10.0.1.126'));
  assert.equal(idx().holderOf(id).name, 'Firewall');
  assert.equal(idx().ofType('ip_address').length, 2, 'it is the record that was there');
});

test('a device leases from one network, for as long as it gets its address by DHCP', () => {
  const { doc, run, idx, network } = addressed(['10.0.0.0/24', '10.0.1.0/24'], []);
  const [first, second] = ['10.0.0.0/24', '10.0.1.0/24'].map((name) => network(name).id);
  const add = (name, ipAssignment) => {
    const attrs = { role: 'desktop', ipAssignment };
    const plan = plans.createRecord(idx(), { type: 'device', name, attrs, networkId: first });
    run(plan);
    return plan.id;
  };
  const from = (id) => idx().target(id, 'leases_from')?.name;
  const change = (id, input) => run(plans.updateRecord(idx(), id, input));

  const server = add('Server', 'static');
  assert.equal(from(server), undefined, 'it leases nothing');
  const pc = add('PC', 'dhcp');
  assert.equal(from(pc), '10.0.0.0/24');
  assert.deepEqual(plans.updateRecord(idx(), pc, { networkId: first }).ops, []);
  change(pc, { networkId: second });
  assert.equal(from(pc), '10.0.1.0/24');
  change(pc, { attrs: { ipAssignment: 'dhcp-reservation' } });
  assert.equal(from(pc), '10.0.1.0/24', 'a reserved address is leased too');
  run(plans.assignIp(idx(), pc, '10.0.1.20'));
  assert.equal(from(pc), '10.0.1.0/24', 'and can be written down');
  change(pc, { attrs: { ipAssignment: 'static' } });
  assert.equal(from(pc), undefined);

  const laptop = add('Laptop', 'dhcp');
  change(laptop, { networkId: '' });
  assert.equal(from(laptop), undefined);
  change(laptop, { networkId: second });
  run(plans.assignIp(idx(), laptop, '10.0.0.20'));
  assert.equal(idx().byId.get(laptop).attrs.ipAssignment, 'static');
  assert.equal(from(laptop), undefined, 'it holds an address of its own now');

  // A file can say so of any device. Its form has no list to change that with, so an edit does.
  doc.edges.push({ from: server, type: 'leases_from', to: first });
  assert.equal(from(server), '10.0.0.0/24');
  change(server, { attrs: { notes: 'In the back' } });
  assert.equal(from(server), undefined);
});

test('a plan says what was done in the words of its button', () => {
  const idx = index(sample());
  const summary = (name) => plans.removeRecord(idx, named(idx, name).id).summary;
  assert.equal(summary('10.50.40.54'), 'Released 10.50.40.54');
  assert.equal(summary('Core Switch'), 'Deleted Core Switch');
});

test('a rename says both names, and a port goes by the name of its device too', () => {
  const doc = sample();
  const said = (id, changes) => plans.updateRecord(index(doc), id, changes).summary;
  const core = named(index(doc), 'Core Switch');
  assert.equal(said(core.id, { name: 'Main Switch' }), 'Renamed Core Switch to Main Switch');
  assert.equal(said(core.id, { name: 'Core Switch', attrs: { notes: 'x' } }), 'Edited Core Switch');
  const [port] = index(doc).portsOf(core.id);
  const its = `Core Switch ${port.name}`;
  assert.equal(said(port.id, { name: 'uplink' }), `Renamed ${its} to uplink`);
  assert.equal(said(port.id, { attrs: { notes: 'x' } }), `Edited ${its}`);
  assert.equal(plans.removeRecord(index(doc), port.id).summary, `Deleted ${its}`);
  const added = { type: 'interface', deviceId: core.id, name: 'mgmt', attrs: {} };
  assert.equal(plans.createRecord(index(doc), added).summary, 'Added port mgmt to Core Switch');
});

test('spaces around a name are not part of it', () => {
  const idx = index(sample());
  const rename = (name, to) => plans.updateRecord(idx, named(idx, name).id, { name: to });
  assert.deepEqual(rename('Core Switch', ' Core Switch ').ops, [], 'it is the same name');
  assert.equal(rename('Core Switch', ' Core A ').ops[0].name, 'Core A');
  assert.deepEqual(rename('10.50.0.0/24', '10.50.0.0/24 ').ops, []);
});

/** The narrowest network around an address, found the long way: by comparing them bit by bit. */
function narrowest(networks, address) {
  const bits = (text) =>
    text
      .split('.')
      .map((part) => Number(part).toString(2).padStart(8, '0'))
      .join('');
  return networks
    .map((name) => ({
      name,
      starts: bits(name.split('/')[0]).slice(0, Number(name.split('/')[1])),
    }))
    .filter(({ starts }) => bits(address).startsWith(starts))
    .sort((a, b) => b.starts.length - a.starts.length)[0]?.name;
}

test('whatever happens to the networks, every address stays and is in the right one', () => {
  const ranges = [0, 64, 128, 192].flatMap((at) =>
    [23, 24, 25, 26, 30, 31, 32]
      .filter((bits) => at % 2 ** Math.min(8, 32 - bits) === 0)
      .map((bits) => `10.0.0.${at}/${bits}`),
  );
  const hosts = [0, 1, 2, 63, 64, 65, 127, 128, 129, 191, 192, 193, 254, 255].flatMap((at) => [
    `10.0.0.${at}`,
    `10.0.1.${at}`,
  ]);
  const done = { add: 0, range: 0, remove: 0, assign: 0, readdress: 0, refused: 0, left: 0 };
  for (let seed = 1; seed <= 60; seed++) {
    let state = seed;
    const pick = (list) => list[(state = (state * 48271) % 2147483647) % list.length];
    const { doc, idx } = addressed(['10.0.0.0/23'], ['10.0.0.64', '10.0.0.127', '10.0.1.1']);
    for (let step = 0; step < 25; step++) {
      const now = idx();
      const prefix = pick(now.ofType('prefix'));
      const ip = pick(now.ofType('ip_address'));
      const [device] = now.ofType('device');
      const act = pick(['add', 'range', 'range', 'remove', 'assign', 'assign', 'readdress']);
      const plan = {
        add: () => plans.createRecord(now, { type: 'prefix', name: pick(ranges), attrs: {} }),
        range: () => prefix && plans.updateRecord(now, prefix.id, { name: pick(ranges) }),
        remove: () => prefix && plans.removeRecord(now, prefix.id),
        assign: () => plans.assignIp(now, device.id, pick(hosts)),
        readdress: () => ip && plans.updateRecord(now, ip.id, { name: pick(hosts) }),
      }[act];
      let made;
      try {
        made = plan();
      } catch (error) {
        assert.ok(error instanceof plans.PlanError, error.stack);
        done.refused++;
        continue;
      }
      if (!made) continue;
      done[act]++;
      const before = homes(now);
      roundTrip(doc, made);
      const next = idx();
      const after = homes(next);

      const networks = next.ofType('prefix').map(({ name }) => name);
      for (const [address, home] of Object.entries(after))
        assert.equal(home, narrowest(networks, address), `${address}: ${made.summary}`);
      for (const { id, name } of next.ofType('prefix'))
        assert.ok(next.membersOf(id).every((member) => after[member.name] === name));
      if (act === 'assign' || act === 'readdress') continue;

      assert.deepEqual(Object.keys(after), Object.keys(before), 'no address comes or goes');
      const left = Object.keys(after).filter((address) => before[address] && !after[address]);
      done.left += left.length;
      if (act === 'remove')
        assert.deepEqual(
          leftBy(made)
            .map(([name]) => name)
            .sort(),
          left.sort(),
        );
      else {
        const said = / and left (\d+) address(es)? without a network$/.exec(made.summary)?.[1] ?? 0;
        assert.equal(Number(said), left.length, made.summary);
      }
    }
  }
  for (const [what, times] of Object.entries(done)) assert.ok(times > 50, `${what}: ${times}`);
});

test('an operation that fails changes nothing', () => {
  const doc = sample();
  const before = writeDocument(doc);
  assert.throws(() =>
    applyAll(doc, [
      { op: 'removeNode', id: doc.nodes[0].id },
      { op: 'removeNode', id: 'not-there' },
    ]),
  );
  assert.equal(writeDocument(doc), before);
});

test('each operation returns the operation that reverses it', () => {
  const doc = blankDocument('Ops');
  const node = {
    id: 'loc-a',
    type: 'location',
    name: 'A',
    attrs: { locationType: 'room' },
    updatedAt: '2026-01-01T00:00:00.000Z',
    history: [],
  };
  const undoAdd = apply(doc, { op: 'addNode', node });
  const undoSet = apply(doc, { op: 'setNode', id: 'loc-a', name: 'B', attrs: { notes: 'hi' } });
  assert.equal(doc.nodes[0].name, 'B');
  apply(doc, undoSet);
  assert.deepEqual(doc.nodes[0], node);
  apply(doc, undoAdd);
  assert.equal(doc.nodes.length, 0);
});

test('graph questions: path to the internet and what a failure takes down', () => {
  const idx = index(sample());
  const pc = named(idx, 'Service PC 01');
  const path = idx.pathToGateway(pc.id).map((hop) => hop.device.name);
  assert.deepEqual(path, ['Service PC 01', 'Main PoE Switch', 'Core Switch', 'PMM Edge Firewall']);
  // 30 that are cabled to it, and 5 laptops: the only access point is on it as well.
  assert.equal(idx.dependentsOf(named(idx, 'Main PoE Switch').id).length, 35);
  assert.equal(idx.dependentsOf(pc.id).length, 0);
});

test('a new device can have its address, and a circuit can land on a port that is not there yet', () => {
  const doc = network({ devices: { Router: 'router' }, networks: { '10.0.0.0/24': {} } });
  const idx = () => index(doc);
  const device = (name, more) =>
    plans.createRecord(idx(), {
      ...{ type: 'device', name, attrs: { role: 'printer', ipAssignment: 'static' } },
      ...more,
    });
  roundTrip(doc, device('Printer', { address: '10.0.0.20' }));
  assert.equal(idx().ipsOf(named(idx(), 'Printer').id)[0].name, '10.0.0.20');
  const leasing = { attrs: { role: 'printer', ipAssignment: 'dhcp' }, address: '10.0.0.21' };
  roundTrip(doc, device('Label Printer', leasing));
  assert.deepEqual(idx().ipsOf(named(idx(), 'Label Printer').id), [], 'it has none of its own');
  for (const [address, why] of [
    ['10.0.0.20', '10.0.0.20 is already assigned to Printer.'],
    ['10.0.0.255', '10.0.0.255 is the network or broadcast address of 10.0.0.0/24.'],
    ['10.0.0', '10.0.0 is not an IPv4 address.'],
  ])
    assert.throws(() => device('Twin', { address }), { name: 'Error', message: why });

  const router = named(idx(), 'Router').id;
  const line = { type: 'circuit', name: 'Cable', attrs: { circuitType: 'internet' } };
  const wan = (name) => ({ deviceId: router, name });
  roundTrip(doc, plans.createRecord(idx(), { ...line, termination: wan('WAN') }));
  const cable = named(idx(), 'Cable').id;
  const landsOn = () => idx().target(cable, 'terminated_at')?.name;
  assert.equal(landsOn(), 'WAN');
  const moved = plans.terminateCircuit(idx(), cable, wan('WAN 2'));
  assert.equal(moved.summary, 'Terminated Cable at Router WAN 2');
  roundTrip(doc, plans.updateRecord(idx(), cable, { termination: wan('WAN 2') }));
  assert.equal(landsOn(), 'WAN 2');
  assert.throws(() => plans.terminateCircuit(idx(), cable, wan('wan')), /already has a port named/);
  roundTrip(doc, plans.updateRecord(idx(), cable, { termination: '' }));
  assert.equal(landsOn(), undefined);
});

test('a device that turns out to be on Wi-Fi loses its ports, and none of its addresses', () => {
  const doc = network({
    devices: { TV: 'tv', PC: 'desktop', Switch: 'switch' },
    cables: [['PC', 'Switch']],
    networks: { '10.0.0.0/24': {} },
    addresses: { '10.0.0.9': 'TV' },
  });
  const idx = () => index(doc);
  const tv = named(idx(), 'TV');
  roundTrip(doc, plans.addPorts(idx(), tv.id, { count: 2 }));
  roundTrip(doc, plans.assignIp(idx(), idx().portsOf(tv.id)[1].id, '10.0.0.10'));
  assert.equal(idx().connectionOf(tv), 'unplugged');
  const plan = plans.goWireless(idx(), tv.id);
  assert.equal(plan.summary, 'TV is on Wi-Fi');
  roundTrip(doc, plan);
  assert.equal(idx().connectionOf(tv), 'wireless');
  assert.deepEqual(idx().portsOf(tv.id), []);
  assert.deepEqual(
    idx()
      .ipsOf(tv.id)
      .map(({ name }) => name)
      .sort(),
    ['10.0.0.10', '10.0.0.9'],
  );
  assert.throws(() => plans.goWireless(idx(), named(idx(), 'PC').id), /PC has something plugged/);
  assert.throws(() => plans.goWireless(idx(), 'dev-none'), /no longer exists/);
});

test('a device that has no address yet can be given one together with its other details', () => {
  const doc = network({ devices: { Switch: 'switch', PC: 'desktop' } });
  const idx = () => index(doc);
  const edit = (name, changes) => plans.updateRecord(idx(), named(idx(), name).id, changes);
  const addresses = (name) =>
    idx()
      .ipsOf(named(idx(), name).id)
      .map((ip) => ip.name);
  const attrs = { ipAssignment: 'static', model: 'X' };
  roundTrip(doc, edit('Switch', { attrs, address: '10.0.0.2' }));
  assert.deepEqual(addresses('Switch'), ['10.0.0.2']);
  assert.throws(() => edit('Switch', { address: '10.0.0' }), /is not an IPv4 address/);
  assert.throws(() => edit('Switch', { address: '10.0.0.2' }), /already assigned to Switch/);
  // One that leases its address, or has none, does not get one of its own.
  for (const ipAssignment of ['dhcp', 'none'])
    roundTrip(doc, edit('PC', { attrs: { ipAssignment }, address: '10.0.0.3' }));
  assert.deepEqual(addresses('PC'), []);
});
