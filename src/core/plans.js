/**
 * Plans: turn an intent ("delete this switch", "cable these two ports") into the list
 * of operations that carries it out. A plan reads the document through an index and
 * changes nothing; the store applies the result as one transaction.
 *
 * @typedef {import('./ops.js').Op} Op
 * @typedef {object} Plan
 * @property {string} summary   past-tense sentence for history and the undo menu
 * @property {Op[]} ops
 * @property {boolean} [log]    also record the summary in the site log
 */

import { fieldsFor, isItsOwn } from './fields.js';
import { edgeKey } from './graph.js';
import { idAllocator } from './ids.js';
import { cidrHas, cidrHasHost, ipToInt, isIp, parseCidr } from './net.js';
import { patchAttrs } from './ops.js';
import { nodeType } from './schema.js';
import { plural } from './words.js';

export class PlanError extends Error {}

const now = () => new Date().toISOString();

/** A new record. An empty value is none, as it is when a field is cleared. */
function makeNode(id, type, name, attrs) {
  const ts = now();
  const history = [{ ts, summary: 'Created' }];
  return { id, type, name, updatedAt: ts, history, attrs: patchAttrs({}, attrs) };
}

const removeEdges = (edges) =>
  edges.map((edge) => /** @type {Op} */ ({ op: 'removeEdge', key: edgeKey(edge) }));

/**
 * What puts a record in a rack or a location, and takes it out of where it is now. The record
 * itself may be one that is not in the site yet.
 * @returns {Op[]}
 */
function placementOps(idx, id, place) {
  const ops = removeEdges([...idx.outOf(id, 'located_in'), ...idx.outOf(id, 'mounted_in')]);
  if (place?.rackId) {
    const attrs = Number.isInteger(place.rackU) ? { rackU: place.rackU } : undefined;
    ops.push({
      op: 'addEdge',
      edge: { from: id, type: 'mounted_in', to: place.rackId, ...(attrs ? { attrs } : {}) },
    });
  } else if (place?.locationId) {
    ops.push({ op: 'addEdge', edge: { from: id, type: 'located_in', to: place.locationId } });
  }
  return ops;
}

/** @param {{name: string, attrs?: Record<string, any>}[]} ports */
function portNodes(idx, allocate, device, ports) {
  const existing = new Set(idx.portsOf(device.id).map((port) => port.name.trim().toLowerCase()));
  /** @type {any[]} */
  const ops = [];
  for (const { name, attrs } of ports) {
    if (existing.has(name.trim().toLowerCase()))
      throw new PlanError(`${device.name} already has a port named ${name}.`);
    existing.add(name.trim().toLowerCase());
    const id = allocate('interface', `${device.name}-${name}`);
    const port = makeNode(id, 'interface', name, { portMode: 'access', ...attrs });
    ops.push({ op: 'addNode', node: port });
    ops.push({ op: 'addEdge', edge: { from: device.id, type: 'has_interface', to: id } });
  }
  return ops;
}

/** There is one record of a network or an address. Refuse a second. */
function refuseTwin(idx, type, name, id) {
  if (idx.ofType(type).some((node) => node.id !== id && node.name === name))
    throw new PlanError(`${name} is already in this site.`);
}

/** Refuse what no device can have: the first and the last address of a network are not for one. */
function refuseUnusable(idx, address) {
  if (!isIp(address)) throw new PlanError(`${address || 'That'} is not an IPv4 address.`);
  const prefix = idx.prefixFor(address);
  if (prefix && !cidrHasHost(parseCidr(prefix.name), ipToInt(address)))
    throw new PlanError(`${address} is the network or broadcast address of ${prefix.name}.`);
}

/**
 * The addresses of a network that are in none any more once it covers another range.
 * @param {import('./graph.js').Index} idx
 * @param {object} prefix
 * @param {string|null} range  null when the network goes
 */
function leftOut(idx, prefix, range) {
  const others = idx.ofType('prefix').filter((other) => other !== prefix);
  const ranges = [...others.map(({ name }) => name), range].map(parseCidr).filter(Boolean);
  return idx
    .membersOf(prefix.id)
    .filter(({ name }) => !ranges.some((cidr) => cidrHas(cidr, ipToInt(name))));
}

/**
 * Whether a device gets its address by DHCP, a reserved one included. Only then does it lease
 * it from a network.
 * @param {Record<string, any>} attrs
 */
export const onDhcp = ({ ipAssignment }) => ['dhcp', 'dhcp-reservation'].includes(ipAssignment);

/** Whether a device always has the same address, so that it can be recorded. */
export const hasOwnAddress = ({ ipAssignment }) =>
  ['static', 'dhcp-reservation'].includes(ipAssignment);

/** What to call a record in a sentence. Every switch has a p1, so a port goes by its device too. */
export const called = (idx, node) =>
  node.type === 'interface' ? `${idx.ownerOf(node.id).name} ${node.name}` : node.name;

/**
 * Create a record, with its placement and, for a device, its ports.
 * @param {object} input
 * @param {string} input.type
 * @param {string} input.name
 * @param {Record<string, any>} input.attrs
 * @param {{locationId?: string, rackId?: string, rackU?: number}} [input.place]
 * @param {string} [input.userId]       person who uses a device
 * @param {string} [input.networkId]    network that a device on DHCP leases from
 * @param {string} [input.address]      address of a device that always has the same one
 * @param {string | NewPort} [input.termination]  port that a circuit lands on
 * @param {number} [input.portCount]    ports to generate on a device, named p1…pN
 * @param {{name: string, attrs: Record<string, any>}[]} [input.ports]  ports to make as they are
 * @param {string} [input.deviceId]     owner, when creating a single port
 * @returns {Plan & {id: string}}
 */
export function createRecord(idx, input) {
  const type = nodeType(input.type);
  if (!type) throw new PlanError(`Unknown record type ${input.type}.`);
  const allocate = idAllocator(idx);
  const name = String(input.name ?? '').trim();
  /** @type {Op[]} */
  const ops = [];
  let summary = `Added ${type.label.toLowerCase()} ${name}`;
  let id;

  if (input.type === 'interface') {
    const device = idx.byId.get(input.deviceId);
    if (!device) throw new PlanError('A port needs a device.');
    const made = portNodes(idx, allocate, device, [{ name, attrs: input.attrs }]);
    ops.push(...made);
    id = made[0].node.id;
    summary += ` to ${device.name}`;
  } else if (input.type === 'ip_address') {
    throw new PlanError('Addresses are created by assigning them to a device.');
  } else {
    id = allocate(input.type, name);
    const node = makeNode(id, input.type, name, input.attrs);
    ops.push({ op: 'addNode', node });
    ops.push(...placementOps(idx, id, input.place).filter((op) => op.op === 'addEdge'));
    if (input.userId)
      ops.push({ op: 'addEdge', edge: { from: id, type: 'used_by', to: input.userId } });
    if (input.networkId && onDhcp(node.attrs))
      ops.push({ op: 'addEdge', edge: { from: id, type: 'leases_from', to: input.networkId } });
    if (input.address && hasOwnAddress(node.attrs)) ops.push(...addressOps(idx, id, input.address));
    if (input.termination) ops.push(...landingOps(idx, id, input.termination).ops);
    if (input.type === 'device') {
      const { ports = [], portCount = 0 } = input;
      const numbered = Array.from({ length: portCount }, (_, i) => ({ name: `p${i + 1}` }));
      ops.push(...portNodes(idx, allocate, node, [...ports, ...numbered]));
    }
    if (input.type === 'prefix') refuseTwin(idx, 'prefix', name, id);
  }
  return { summary, ops, id };
}

/** The next name in a row that is still free: PC 07 is followed by PC 08, Firewall by Firewall 2. */
function nextName(idx, type, name) {
  const taken = new Set(idx.ofType(type).map((node) => node.name.trim().toLowerCase()));
  const [, stem, digits] = /^(.*?)(\d{1,9})$/.exec(name) ?? [null, `${name} `, '1'];
  let next;
  let n = Number(digits);
  do next = `${stem}${String(++n).padStart(digits.length, '0')}`;
  while (taken.has(next.toLowerCase()));
  return next;
}

/** What a record has in its fields, but for what is about that one alone. */
function alike(doc, record) {
  const attrs = structuredClone(record.attrs);
  for (const slot of fieldsFor(doc, record.type))
    if (isItsOwn(slot)) delete (slot.definition ? attrs.custom : attrs)?.[slot.key];
  if (attrs.custom && !Object.keys(attrs.custom).length) delete attrs.custom;
  return attrs;
}

/**
 * What a copy of a device starts from, as input for createRecord(): the next name that is
 * free, and the same details, place and ports. What there is only one of stays with the
 * device itself: its identity and notes, its addresses, its cables, its user, its rack unit.
 */
export function copyOf(idx, id) {
  const device = idx.byId.get(id);
  if (!device) throw new PlanError('That device no longer exists.');
  const { rackId, locationId } = placeNow(idx, id);
  return {
    type: 'device',
    name: nextName(idx, 'device', device.name),
    attrs: alike(idx.doc, device),
    place: { rackId, locationId },
    networkId: idx.target(id, 'leases_from')?.id,
    ports: idx.portsOf(id).map((port) => ({ name: port.name, attrs: alike(idx.doc, port) })),
  };
}

/** The part of a patch that would change something. A field that is absent is an empty one. */
const changedOnly = (attrs, patch) =>
  Object.fromEntries(
    Object.entries(patch).filter(
      ([key, value]) => JSON.stringify(value ?? '') !== JSON.stringify(attrs?.[key] ?? ''),
    ),
  );

/** Where a record is, in the words that placementOps() takes. */
function placeNow(idx, id) {
  const { rack, rackU, location } = idx.placeOf(id);
  if (rack) return { rackId: rack.id, rackU };
  return location ? { locationId: location.id } : {};
}

/** Take away what a port has from the mode it is not in, such as an access VLAN on a trunk. */
export function clearOtherMode(idx, id) {
  const port = idx.byId.get(id);
  if (port?.type !== 'interface') throw new PlanError('That port no longer exists.');
  const fields = nodeType('interface').fields;
  const left = Object.keys(fields).filter(
    (key) => fields[key].mode && fields[key].mode !== port.attrs.portMode && key in port.attrs,
  );
  if (!left.length) throw new PlanError('Nothing is left over on that port.');
  const labels = left.map((key) => fields[key].label).join(' and ');
  return {
    ops: [{ op: 'setNode', id, attrs: Object.fromEntries(left.map((key) => [key, ''])) }],
    summary: `Removed ${labels} from ${called(idx, port)}`,
  };
}

/**
 * Change a record: its name, its fields, and what it belongs to. What is left out stays as
 * it is, and what is given but already so is left alone, so a plan that would change
 * nothing has no operations.
 * @param {import('./graph.js').Index} idx
 * @param {string} id
 * @param {object} changes
 * @param {string} [changes.name]
 * @param {Record<string, any>} [changes.attrs]  a patch: an empty value clears the field
 * @param {{locationId?: string, rackId?: string, rackU?: number}} [changes.place]
 * @param {string} [changes.userId]              who uses a device; empty for nobody
 * @param {string} [changes.networkId]           the network it leases from; empty for none
 * @param {string} [changes.address]             the first address of a device
 * @param {string | NewPort} [changes.termination]  the port a circuit lands on; empty for none
 * @returns {Plan}
 */
export function updateRecord(idx, id, changes) {
  const { attrs = {}, place, userId, termination } = changes;
  let { name, networkId } = changes;
  const node = idx.byId.get(id);
  if (!node) throw new PlanError('That record no longer exists.');
  const patch = changedOnly(node.attrs, attrs);
  name = name?.trim();
  const renamed = name !== undefined && name !== node.name;
  /** @type {Op[]} */
  const ops = [];
  let summary = renamed ? `Renamed ${called(idx, node)} to ${name}` : `Edited ${called(idx, node)}`;
  if (renamed || Object.keys(patch).length)
    ops.push({ op: 'setNode', id, ...(renamed ? { name } : {}), attrs: patch });
  if (renamed && nodeType(node.type).nameRule) {
    refuseTwin(idx, node.type, name, id);
    summary = `Changed ${node.name} to ${name}`;
    if (node.type === 'ip_address') refuseUnusable(idx, name);
    else {
      const { length } = leftOut(idx, node, name);
      if (length)
        summary += ` and left ${plural(length, 'address', 'addresses')} without a network`;
    }
  }
  if (place && JSON.stringify(place) !== JSON.stringify(placeNow(idx, id)))
    ops.push(...placeRecord(idx, id, place).ops);
  if (userId !== undefined && userId !== (idx.userOf(id)?.id ?? ''))
    ops.push(...relate(idx, id, 'used_by', userId || null).ops);
  const next = { ...node.attrs, ...patch };
  if (changes.address && hasOwnAddress(next)) ops.push(...addressOps(idx, id, changes.address));
  if (!onDhcp(next)) networkId = ''; // it leases nothing
  if (networkId !== undefined && networkId !== (idx.target(id, 'leases_from')?.id ?? ''))
    ops.push(...relate(idx, id, 'leases_from', networkId || null).ops);
  if (termination !== undefined && termination !== (idx.target(id, 'terminated_at')?.id ?? ''))
    ops.push(...terminateCircuit(idx, id, termination || null).ops);
  return { summary, ops };
}

/** Change what the site says about itself. patch works as it does for a record's fields. */
export function updateSite(idx, patch) {
  const { site } = idx.doc.meta;
  const changes = changedOnly(site, patch);
  /** @type {Op[]} */
  const ops = Object.keys(changes).length
    ? [{ op: 'setSite', site: patchAttrs(site, changes) }]
    : [];
  return { summary: 'Edited site details', ops, log: true };
}

/** Move a record to a location or a rack unit, or unplace it. */
export function placeRecord(idx, id, place) {
  const node = idx.byId.get(id);
  const where = idx.byId.get(place?.rackId || place?.locationId);
  return {
    summary: where ? `Moved ${node.name} to ${where.name}` : `Unplaced ${node.name}`,
    ops: placementOps(idx, id, place),
  };
}

/** Set or clear a one-per-record relationship such as a device's user. */
export function relate(idx, fromId, type, toId) {
  const from = idx.byId.get(fromId);
  const to = toId ? idx.byId.get(toId) : null;
  const ops = removeEdges(idx.outOf(fromId, type));
  if (to) ops.push({ op: 'addEdge', edge: { from: fromId, type, to: to.id } });
  return {
    summary: to ? `Linked ${from.name} to ${to.name}` : `Unlinked ${from.name}`,
    ops,
  };
}

/**
 * Add ports to a device: either named ones, or `count` more continuing the p1…pN run.
 * @param {import('./graph.js').Index} idx
 * @param {string} deviceId
 * @param {{names?: string[], count?: number}} ports
 */
export function addPorts(idx, deviceId, { names, count }) {
  const device = idx.byId.get(deviceId);
  if (!device) throw new PlanError('That device no longer exists.');
  let list = names;
  if (!list) {
    const used = idx
      .portsOf(deviceId)
      .map((port) => /^p(\d+)$/i.exec(port.name)?.[1])
      .filter(Boolean)
      .map(Number);
    const start = Math.max(0, ...used) + 1;
    list = Array.from({ length: count }, (_, i) => `p${start + i}`);
  }
  if (!list.length) throw new PlanError('Say how many ports to add.');
  return {
    summary: `Added ${plural(list.length, 'port')} to ${device.name}`,
    ops: portNodes(
      idx,
      idAllocator(idx),
      device,
      list.map((name) => ({ name })),
    ),
  };
}

/**
 * Take the ports away from a device that turns out to be on Wi-Fi: one without any counts as
 * wireless. An address that a port has goes to the device itself.
 * @returns {Plan}
 */
export function goWireless(idx, deviceId) {
  const device = idx.byId.get(deviceId);
  if (!device) throw new PlanError('That device no longer exists.');
  const ports = idx.portsOf(deviceId);
  if (ports.some(({ id }) => idx.inUse(id)))
    throw new PlanError(`${device.name} has something plugged into it.`);
  const edges = ports.flatMap(({ id }) => idx.edgesOf(id));
  const ips = edges.filter(({ type }) => type === 'assigned_to').map(({ from }) => from);
  return {
    summary: `${device.name} is on Wi-Fi`,
    ops: [
      ...removeEdges(edges),
      ...ports.map(({ id }) => /** @type {Op} */ ({ op: 'removeNode', id })),
      ...ips.map(
        (from) =>
          /** @type {Op} */ ({
            op: 'addEdge',
            edge: { from, type: 'assigned_to', to: deviceId },
          }),
      ),
    ],
  };
}

/**
 * Cable two ports together. Each port takes one cable.
 * @param {import('./graph.js').Index} idx
 * @param {string} portId
 * @param {string | {deviceId: string, name: string}} far  the port at the other end, or what to
 *   make a new one from
 * @param {Record<string, any>} [attrs]  the details of the cable
 * @returns {Plan}
 */
export function connect(idx, portId, far, attrs = {}) {
  /** @type {any[]} */
  let ops = [];
  let owner = idx.ownerOf(far);
  let other = idx.byId.get(far);
  if (typeof far === 'object') {
    ({ ops } = createRecord(idx, { attrs: {}, ...far, type: 'interface' }));
    owner = idx.byId.get(far.deviceId);
    other = ops[0].node;
  }
  const port = idx.byId.get(portId);
  if (!port || !other) throw new PlanError('Pick a port on each end.');
  if (port === other) throw new PlanError('A port cannot be cabled to itself.');
  const ends = [`${idx.ownerOf(portId).name} ${port.name}`, `${owner.name} ${other.name}`];
  [port, other].forEach(({ id }, i) => {
    if (idx.linkOf(id)) throw new PlanError(`${ends[i]} already has a cable.`);
  });
  const edge = { from: portId, type: 'connected_to', to: other.id, updatedAt: now() };
  const kept = patchAttrs({}, attrs);
  if (Object.keys(kept).length) edge.attrs = kept;
  return { summary: `Cabled ${ends.join(' to ')}`, ops: [...ops, { op: 'addEdge', edge }] };
}

export function disconnect(idx, portId) {
  const link = idx.linkOf(portId);
  if (!link) throw new PlanError('That port has no cable.');
  const port = idx.byId.get(portId);
  return {
    summary: `Unplugged ${idx.ownerOf(portId).name} ${port.name}`,
    ops: removeEdges([link.edge]),
  };
}

/**
 * Change a cable's details. attrs is a patch, as it is for a record.
 * @returns {Plan}
 */
export function updateCable(idx, portId, attrs) {
  const link = idx.linkOf(portId);
  if (!link) throw new PlanError('That port has no cable.');
  const patch = changedOnly(link.edge.attrs, attrs);
  return {
    summary: `Edited the cable on ${idx.ownerOf(portId).name} ${idx.byId.get(portId).name}`,
    ops: Object.keys(patch).length
      ? [{ op: 'setEdge', key: edgeKey(link.edge), attrs: patch, updatedAt: now() }]
      : [],
  };
}

/**
 * What gives an address to a device or a port, which may be one that is not in the site yet.
 * @returns {Op[]}
 */
function addressOps(idx, holderId, address) {
  const known = idx.ofType('ip_address').find((node) => node.name === address);
  const current = known && idx.holderOf(known.id);
  if (current) throw new PlanError(`${address} is already assigned to ${current.name}.`);
  refuseUnusable(idx, address);
  const ip = known ?? makeNode(idAllocator(idx)('ip_address', address), 'ip_address', address, {});
  return [
    ...(known ? [] : [/** @type {Op} */ ({ op: 'addNode', node: ip })]),
    { op: 'addEdge', edge: { from: ip.id, type: 'assigned_to', to: holderId } },
  ];
}

/**
 * Give an address to a device or one of its ports. A device on DHCP becomes static, since it
 * now holds an address, and no longer leases one.
 * @param {import('./graph.js').Index} idx
 * @param {string} holderId
 * @param {string} address
 * @returns {Plan}
 */
export function assignIp(idx, holderId, address) {
  const holder = idx.byId.get(holderId);
  if (!holder) throw new PlanError('That record no longer exists.');
  const text = String(address ?? '').trim();
  const device = holder.type === 'device' ? holder : idx.ownerOf(holderId);
  const ops = addressOps(idx, holderId, text);
  if (!hasOwnAddress(device.attrs))
    ops.push(
      { op: 'setNode', id: device.id, attrs: { ipAssignment: 'static' } },
      ...removeEdges(idx.outOf(device.id, 'leases_from')),
    );
  return { summary: `Assigned ${text} to ${device.name}`, ops };
}

/**
 * @typedef {{deviceId: string, name: string}} NewPort  a port that a device does not have yet
 */

/**
 * What lands a circuit, which may be one that is not in the site yet, on a port.
 * @param {string | NewPort} at
 * @returns {{ops: Op[], where: string}}
 */
function landingOps(idx, circuitId, at) {
  const isNew = typeof at === 'object';
  const made = isNew && createRecord(idx, { attrs: {}, ...at, type: 'interface' });
  const port = made ? made.id : at;
  const where = isNew
    ? `${idx.byId.get(at.deviceId).name} ${at.name}`
    : called(idx, idx.byId.get(at));
  const edge = { from: circuitId, type: 'terminated_at', to: port };
  return { ops: [...(made ? made.ops : []), { op: 'addEdge', edge }], where };
}

/**
 * Point a circuit at the port it lands on, or clear it.
 * @param {import('./graph.js').Index} idx
 * @param {string} circuitId
 * @param {string | NewPort | null} at
 * @returns {Plan}
 */
export function terminateCircuit(idx, circuitId, at) {
  const plan = relate(idx, circuitId, 'terminated_at', null);
  if (!at) return plan;
  const { ops, where } = landingOps(idx, circuitId, at);
  return {
    summary: `Terminated ${idx.byId.get(circuitId).name} at ${where}`,
    ops: [...plan.ops, ...ops],
  };
}

/** What a record is left without when the one it points at goes. */
const LOSES = {
  located_in: 'a place',
  mounted_in: 'a place',
  used_by: 'a user',
  leases_from: 'a DHCP network',
  terminated_at: 'a port',
};

/**
 * Everything that must go when a record goes, so the document stays valid:
 * a device takes its ports, their cables and its addresses; a location, a rack or a network
 * releases what it held without deleting it.
 * @returns {Plan & {impact: {removed: object[], released: {node: object, without: string}[],
 *   cables: number}}}
 */
export function removeRecord(idx, id) {
  const root = idx.byId.get(id);
  if (!root) throw new PlanError('That record no longer exists.');
  const doomed = new Map([[id, root]]);
  const add = (node) => node && doomed.set(node.id, node);

  if (root.type === 'device') {
    for (const port of idx.portsOf(id)) add(port);
    for (const ip of idx.ipsOf(id)) add(ip);
  }
  if (root.type === 'interface') for (const ip of idx.sources(id, 'assigned_to')) add(ip);

  const edges = new Map();
  for (const nodeId of doomed.keys())
    for (const edge of idx.edgesOf(nodeId)) edges.set(edgeKey(edge), edge);

  const released =
    root.type === 'prefix'
      ? leftOut(idx, root, null).map((node) => ({ node, without: 'a network' }))
      : [];
  let cables = 0;
  for (const edge of edges.values()) {
    if (edge.type === 'connected_to') cables++;
    // Only the pointing end loses something: deleting a room unplaces its devices,
    // but deleting a device takes nothing from the room it was in.
    if (LOSES[edge.type] && doomed.has(edge.to) && !doomed.has(edge.from))
      released.push({ node: idx.byId.get(edge.from), without: LOSES[edge.type] });
  }

  /** @type {Op[]} */
  const ops = [
    ...removeEdges([...edges.values()]),
    ...[...doomed.keys()].map((nodeId) => /** @type {Op} */ ({ op: 'removeNode', id: nodeId })),
  ];
  const removed = [...doomed.values()];
  return {
    summary: `${root.type === 'ip_address' ? 'Released' : 'Deleted'} ${called(idx, root)}`,
    ops,
    log: true,
    impact: { removed, released, cables },
  };
}
