/**
 * Read-only questions about a site document.
 *
 * index(doc) builds lookup tables once; every question after that is a map lookup or a
 * short walk. The index is a snapshot: build a new one after the document changes.
 */

import { edgeType, PHONE_NUMBERS } from './schema.js';
import { cidrHas, ipToInt, parseCidr } from './net.js';
import { resolveRole } from './roles.js';
import { findWayOut } from './way-out.js';

/**
 * The records an edge joins, from and to. A cable reads the same from either end, so its
 * ends always come in the same order, whichever one it was plugged in from.
 */
export function endsOf(edge) {
  const ends = [edge.from, edge.to];
  return edgeType(edge.type)?.undirected ? ends.sort() : ends;
}

/** The identity of an edge. */
export function edgeKey(edge) {
  const [from, to] = endsOf(edge);
  return edgeType(edge.type)?.undirected
    ? `${edge.type}|${from}|${to}`
    : `${from}|${edge.type}|${to}`;
}

/**
 * @typedef {ReturnType<typeof index>} Index
 */
export function index(doc) {
  const byId = new Map(doc.nodes.map((node) => [node.id, node]));
  const out = new Map(); // node id → edges leaving it
  const inn = new Map(); // node id → edges arriving at it
  const cable = new Map(); // port id → its cable edge
  const push = (map, key, edge) => {
    const list = map.get(key);
    if (list) list.push(edge);
    else map.set(key, [edge]);
  };
  for (const edge of doc.edges) {
    push(out, edge.from, edge);
    push(inn, edge.to, edge);
    if (edge.type === 'connected_to') {
      cable.set(edge.from, edge);
      cable.set(edge.to, edge);
    }
  }
  const outOf = (id, type) => (out.get(id) || []).filter((edge) => edge.type === type);
  const inTo = (id, type) => (inn.get(id) || []).filter((edge) => edge.type === type);
  const target = (id, type) => byId.get(outOf(id, type)[0]?.to);
  const sources = (id, type) => inTo(id, type).map((edge) => byId.get(edge.from));
  const ofType = (type) => doc.nodes.filter((node) => node.type === type);

  /** The device a port belongs to. */
  const ownerOf = (portId) => byId.get(inTo(portId, 'has_interface')[0]?.from);
  const portsOf = (deviceId) =>
    outOf(deviceId, 'has_interface')
      .map((edge) => byId.get(edge.to))
      .sort(byName);

  /** What a port is cabled to: the far port, its device and the cable itself. */
  function linkOf(portId) {
    const edge = cable.get(portId);
    if (!edge) return null;
    const port = byId.get(edge.from === portId ? edge.to : edge.from);
    return { edge, port, device: ownerOf(port.id) };
  }

  /** Whether something is plugged in: a cable, or a circuit that lands on the port. */
  const inUse = (portId) => cable.has(portId) || inTo(portId, 'terminated_at').length > 0;

  /** Where a record physically is: its own location, or its rack's. */
  function placeOf(id) {
    const rackEdge = outOf(id, 'mounted_in')[0];
    const rack = rackEdge ? byId.get(rackEdge.to) : undefined;
    const location = target(rack ? rack.id : id, 'located_in');
    return { location, rack, rackU: rackEdge?.attrs?.rackU };
  }

  /** A location's ancestry, outermost first, ending with the location itself. */
  function locationPath(locationId) {
    const path = [];
    const seen = new Set();
    let current = byId.get(locationId);
    while (current && !seen.has(current.id)) {
      seen.add(current.id);
      path.unshift(current);
      current = target(current.id, 'located_in');
    }
    return path;
  }

  /** Addresses held by a device, directly or on its ports, lowest first. */
  function ipsOf(deviceId) {
    const holders = [deviceId, ...portsOf(deviceId).map((port) => port.id)];
    return holders
      .flatMap((id) => sources(id, 'assigned_to'))
      .sort((a, b) => ipToInt(a.name) - ipToInt(b.name));
  }

  /** The device an address is assigned to, whether directly or through a port. */
  function holderOf(ipId) {
    const to = target(ipId, 'assigned_to');
    if (!to) return undefined;
    return to.type === 'device' ? to : ownerOf(to.id);
  }

  /** @type {{prefix: object, cidr: import('./net.js').Cidr}[] | undefined} */
  let ranges;
  /**
   * The network an address is in: the narrowest one around it. A file does not record this,
   * so it cannot be wrong there, and it does not matter which of the two was added first.
   */
  function prefixFor(address) {
    ranges ??= ofType('prefix')
      .map((prefix) => ({ prefix, cidr: parseCidr(prefix.name) }))
      .sort((a, b) => b.cidr.bits - a.cidr.bits);
    const ip = ipToInt(address);
    return ranges.find(({ cidr }) => cidrHas(cidr, ip))?.prefix;
  }

  /** @type {Map<string|undefined, object[]> | undefined} */
  let members;
  /** The addresses in a network, lowest first. */
  function membersOf(prefixId) {
    if (!members) {
      members = new Map();
      for (const ip of ofType('ip_address').sort((a, b) => ipToInt(a.name) - ipToInt(b.name)))
        push(members, prefixFor(ip.name)?.id, ip);
    }
    return members.get(prefixId) ?? [];
  }
  /** The addresses that are in none of the networks. */
  const inNoNetwork = () => membersOf(undefined);

  /** Devices one cable away, with the ports on each end. */
  function neighbors(deviceId) {
    const found = [];
    for (const port of portsOf(deviceId)) {
      const link = linkOf(port.id);
      if (link?.device)
        found.push({ port, farPort: link.port, device: link.device, edge: link.edge });
    }
    return found;
  }

  /** The networks a device is on: those around its addresses, and the one it leases from. */
  const networksOf = (deviceId) =>
    [
      ...new Set([
        ...ipsOf(deviceId).map((ip) => prefixFor(ip.name)),
        target(deviceId, 'leases_from'),
      ]),
    ].filter(Boolean);

  /** The device that a network goes out by: whichever has the address of its gateway. */
  function gatewayOf({ attrs: { gatewayIp } }) {
    const ip = gatewayIp && ofType('ip_address').find(({ name }) => name === gatewayIp);
    return ip ? holderOf(ip.id) : undefined;
  }

  /**
   * How a device is connected. A file has no field for that, and does not need one:
   * - 'cable': something is plugged into it.
   * - 'unplugged': nothing is, but it has a port for it, or is of a kind that always has a cable.
   *   A laptop is not: that is on Wi-Fi when it is not at a desk.
   * - 'wireless': it is on a network without a cable.
   * - 'none': it is on no network either.
   * @returns {'cable'|'unplugged'|'wireless'|'none'}
   */
  function connectionOf(device) {
    const { id } = device;
    const { class: kind, behavior } = role(device);
    // A router can be all there is: the internet comes in on it, and the rest is on its Wi-Fi.
    if (neighbors(id).length || (behavior.gateway && circuitsAt(id).length)) return 'cable';
    const isWired = kind === 'infrastructure' || portsOf(id).length > 0;
    if (isWired && behavior.warnUnconnected) return 'unplugged';
    return ipsOf(id).length || target(id, 'leases_from') ? 'wireless' : 'none';
  }

  const devicesOf = (personId) => sources(personId, 'used_by');

  /** The phones someone uses: whatever of theirs has a number. */
  const phonesOf = (personId) =>
    devicesOf(personId)
      .filter(({ attrs }) => PHONE_NUMBERS.some(({ key }) => attrs[key]))
      .sort(byName);

  /** The numbers of those phones, in one line. */
  const numbersOf = (personId, key) =>
    [...new Set(phonesOf(personId).map(({ attrs }) => attrs[key]))].filter(Boolean).join(', ');

  const role = (device) => resolveRole(doc, device?.attrs?.role);
  const isGateway = (device) => role(device).behavior.gateway === true;

  /** Circuits that terminate on a device's ports. */
  function circuitsAt(deviceId) {
    return portsOf(deviceId).flatMap((port) =>
      sources(port.id, 'terminated_at').map((circuit) => ({ circuit, port })),
    );
  }

  /** @type {ReturnType<typeof findWayOut> | undefined} */
  let way;
  /** How the site reaches the internet. Worked out the first time something asks. */
  const wayOut = () => (way ??= findWayOut(questions));

  const questions = {
    doc,
    byId,
    ofType,
    outOf,
    inTo,
    target,
    sources,
    ownerOf,
    portsOf,
    linkOf,
    inUse,
    placeOf,
    locationPath,
    ipsOf,
    holderOf,
    prefixFor,
    networksOf,
    gatewayOf,
    neighbors,
    connectionOf,
    role,
    isGateway,
    circuitsAt,
    wayOut,
    /** The cabled path from a device to where the internet comes in, or null. */
    pathToGateway: (deviceId) => wayOut().path(deviceId),
    /** The devices that would lose their path to the internet if this one failed. */
    dependentsOf: (deviceId) => wayOut().lost(deviceId),
    edgesOf: (id) => [...(out.get(id) || []), ...(inn.get(id) || [])],
    userOf: (deviceId) => target(deviceId, 'used_by'),
    devicesOf,
    phonesOf,
    numbersOf,
    childrenOf: (locationId) => sources(locationId, 'located_in'),
    mountedIn: (rackId) =>
      inTo(rackId, 'mounted_in')
        .map((edge) => ({ node: byId.get(edge.from), rackU: edge.attrs?.rackU }))
        .sort((a, b) => (b.rackU || 0) - (a.rackU || 0)),
    membersOf,
    inNoNetwork,
  };
  return questions;
}

const natural = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

/** The order that people count in: Camera 2 before Camera 10, Gi1/0/2 before Gi1/0/10. */
export const inOrder = (a, b) => natural.compare(String(a), String(b));
export const byName = (a, b) => inOrder(a.name, b.name);

/** Networks by their first address, a wide one before those inside it. */
export function byRange(a, b) {
  const [one, other] = [a, b].map(({ name }) => parseCidr(name));
  return one.net - other.net || one.bits - other.bits;
}
