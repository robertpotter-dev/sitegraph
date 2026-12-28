/**
 * Advisories: what does not add up in a site, and what is still missing from it. They point
 * things out and never block, because a site is filled in bit by bit.
 *
 * Something is missing only when all of this is so:
 * 1. Someone will need it: to find a device, to reach it, to see what relies on it, or to get
 *    help with it.
 * 2. It applies to that record. The role says what a kind of device has (asksFor in schema.js),
 *    IP assignment whether it is on a network at all, and its ports whether it is on a cable.
 * 3. Someone on site can settle it. What a device does not have is settled too: "none" in a
 *    field is an answer, and so is None as its IP assignment. That is a device on no network,
 *    such as a spare on a shelf, so nothing about a network is asked of it, nor a cable.
 *
 * @typedef {object} Advisory
 * @property {string} code
 * @property {string} message    a sentence
 * @property {string} [nodeId]   the record it is about, unless that is the site as a whole
 * @property {string} [needs]    what is missing, such as "a location". Without this, something
 *   is there that does not add up
 * @property {string} [field]    where that is in the form of the record: one of its fields, or
 *   its place, network, address or termination
 */

import {
  cidrHasHost,
  ipToInt,
  parseCidr,
  parseRange,
  parseVlans,
  splitMacs,
  vlansHave,
} from './net.js';
import { hasOwnAddress, onDhcp } from './plans.js';
import { NODE_TYPES } from './schema.js';
import { plural } from './words.js';

/** What is asked of a device in its own form, in words that go on from "needs". */
export const ASKED = Object.freeze({
  hostname: 'a hostname',
  mac: 'a MAC address',
  serial: 'a serial number',
  model: 'a model',
  extension: 'an extension',
});

/** What says which device it is, so that it is asked of one on no network as well. */
const HARDWARE = ['serial', 'model'];

/**
 * The fields that a device is asked for as long as they are blank, in the order of its form.
 * @param {Record<string, any>} behavior  of its role
 * @param {{ipAssignment?: string}} attrs
 */
export function askedOf({ asksFor = [] }, { ipAssignment }) {
  const asked = asksFor.filter((field) => ipAssignment !== 'none' || HARDWARE.includes(field));
  // DHCP knows a device by its MAC address, so there is no reserving an address without it.
  if (ipAssignment === 'dhcp-reservation') asked.push('mac');
  return Object.keys(NODE_TYPES.device.fields).filter((field) => asked.includes(field));
}

/** Whether nothing is filled in. A file can have more than text for the address of a site. */
const isBlank = (value) => !String(value ?? '').trim();

/** What people write in a field when there is nothing to fill in. */
export const isNone = (value) => /^(none|no|n\/?a|unknown|[-–—?]+)$/i.test(value.trim());

/** What in a MAC field was meant as an address and is none, unlike a word such as "random". */
const badMac = (value) =>
  value
    .split(/[;,/]/)
    .map((part) => part.trim())
    .filter((part) => !splitMacs(part).length)
    .find(
      (part) =>
        /([0-9a-z]{2}[:-]){3}/i.test(part) || /^[0-9a-f]{8,}$/i.test(part.replace(/[\s:.-]/g, '')),
    );

/** The VLAN that a port puts a device on. A trunk carries several, so it does not tell. */
const vlanOf = ({ attrs }) => (attrs.portMode === 'trunk' ? undefined : attrs.accessVlan);

/** Circuits that come in on equipment. A SIP trunk comes in over one of these. */
const LINES = ['internet', 'mpls', 'p2p'];

/**
 * @param {import('./graph.js').Index} idx
 * @returns {Advisory[]}  a record's own in the order in which they are best settled
 */
export function advisories(idx) {
  /** @type {Advisory[]} */
  const found = [];
  const wrong = (code, node, message, field) =>
    found.push({ code, message, nodeId: node.id, field });
  const gap = (code, node, needs, field) => {
    const message = `${node?.name ?? 'The site'} needs ${needs}`;
    found.push({ code, message, nodeId: node?.id, needs, field });
  };
  const devices = idx.ofType('device');
  const prefixes = idx.ofType('prefix');
  const addresses = idx.ofType('ip_address');
  const circuits = idx.ofType('circuit');

  /* ---------- the site ---------- */

  if (isBlank(idx.doc.meta.site.address)) gap('site.address', null, 'an address', 'address');
  if (!prefixes.length) gap('site.network', null, 'a network');
  if (!circuits.length) gap('site.circuit', null, 'an internet circuit');

  for (const prefix of prefixes) {
    const { gatewayIp: gateway, dhcpRanges } = prefix.attrs;
    // One that nothing leases from may well have neither of these: a storage network, for one.
    const isLeasedFrom = idx.sources(prefix.id, 'leases_from').length > 0;
    if (gateway && !idx.gatewayOf(prefix))
      gap('prefix.gateway-unassigned', prefix, `a device for its gateway ${gateway}`);
    if (isLeasedFrom && !gateway) gap('prefix.gateway', prefix, 'a gateway', 'gatewayIp');
    if (isLeasedFrom && !dhcpRanges?.length)
      gap('prefix.range', prefix, 'a DHCP range', 'dhcpRanges');
  }
  for (const circuit of circuits) {
    if (LINES.includes(circuit.attrs.circuitType) && !idx.target(circuit.id, 'terminated_at'))
      gap('circuit.unterminated', circuit, 'the port it is plugged into', 'termination');
    if (isBlank(circuit.attrs.circuitId)) gap('circuit.id', circuit, 'a circuit ID', 'circuitId');
  }
  for (const rack of idx.ofType('rack'))
    if (!idx.placeOf(rack.id).location) gap('rack.unplaced', rack, 'a location', 'place');
  for (const ip of addresses) if (!idx.holderOf(ip.id)) gap('ip.unassigned', ip, 'a device');

  /* ---------- what a device still needs ---------- */

  for (const device of devices) {
    const { behavior } = idx.role(device);
    const { attrs, id } = device;
    const isOnNetwork = attrs.ipAssignment !== 'none';
    // A modem has no address of its own to go by. It is no spare either, once a circuit is on it.
    const isInUse = isOnNetwork || idx.circuitsAt(id).length > 0;
    const place = idx.placeOf(id);
    if (!place.location && !place.rack && !(behavior.isCarried && idx.userOf(id)))
      gap(
        'device.unplaced',
        device,
        behavior.isCarried ? 'a location or a user' : 'a location',
        'place',
      );
    if (idx.connectionOf(device) === 'unplugged') {
      if (!idx.portsOf(id).length) gap('device.no-ports', device, 'ports');
      else if (isInUse) gap('device.unconnected', device, 'a cable');
    }
    if (isOnNetwork && !idx.ipsOf(id).length) {
      if (hasOwnAddress(attrs))
        gap(
          'device.no-ip',
          device,
          behavior.expectsManagementIp ? 'a management address' : 'an IP address',
          'address',
        );
      else if (!isOnKnownNetwork(idx, id)) gap('device.no-network', device, 'a network', 'network');
    }
    for (const field of askedOf(behavior, attrs))
      if (isBlank(attrs[field])) gap(`device.no-${field}`, device, ASKED[field], field);
  }

  /* ---------- what does not add up ---------- */

  const duplicates = (field, label, keysOf) => {
    const seen = new Map();
    for (const device of devices)
      for (const key of keysOf(device.attrs[field] ?? '')) {
        const first = seen.get(key);
        if (first)
          wrong(
            `duplicate.${field}`,
            device,
            `${device.name} has the same ${label} as ${first.name}: ${key}`,
            field,
          );
        else seen.set(key, device);
      }
  };
  const once = (value) => (isBlank(value) || isNone(value) ? [] : [value.trim().toLowerCase()]);
  duplicates('hostname', 'hostname', once);
  duplicates('mac', 'MAC address', splitMacs);
  duplicates('serial', 'serial number', once);

  for (const { gear, count } of cutOff(idx))
    wrong(
      'device.cut-off',
      gear,
      `${gear.name}, with ${plural(count, 'device')} on it, is not cabled to the rest of the site`,
    );

  for (const device of devices) {
    const { attrs, id, name } = device;
    const typo = badMac(attrs.mac ?? '');
    if (typo) wrong('device.bad-mac', device, `${name} has “${typo}” as a MAC address`, 'mac');
    // Network gear is on many networks at once, and a desk phone on the voice network, where the
    // port says which network the PC behind it is on.
    const { class: kind, chain } = idx.role(device);
    const own = idx.networksOf(id);
    if (kind !== 'endpoint' || chain.includes('phone') || !own.length) continue;
    for (const { farPort, device: far } of idx.neighbors(id)) {
      const vlan = vlanOf(farPort);
      const said = vlan && prefixes.find((prefix) => prefix.attrs.vlanId === vlan);
      if (said && !own.includes(said))
        wrong(
          'device.other-vlan',
          device,
          `${name} is on ${own[0].name}, but ${far.name} ${farPort.name} is on VLAN ${vlan}, which is ${said.name}`,
          onDhcp(attrs) ? 'network' : undefined,
        );
    }
  }

  /* ---------- trunks ---------- */

  /** What a trunk allows, or null when it does not say or cannot be read: then it may be all. */
  const allowedOn = ({ attrs }) =>
    attrs.portMode === 'trunk' && !isBlank(attrs.allowedVlans)
      ? parseVlans(attrs.allowedVlans)
      : null;
  for (const device of devices)
    for (const port of idx.portsOf(device.id)) {
      const { portMode, allowedVlans } = port.attrs;
      if (portMode === 'trunk' && !isBlank(allowedVlans) && !parseVlans(allowedVlans))
        wrong(
          'port.vlans-unreadable',
          port,
          `${device.name} ${port.name} allows “${allowedVlans}”, which is not a list of VLANs`,
          'allowedVlans',
        );
    }
  // What a port has from the mode it is not in says nothing, and may be what was meant.
  const portFields = NODE_TYPES.interface.fields;
  for (const device of devices)
    for (const port of idx.portsOf(device.id)) {
      const { portMode } = port.attrs;
      const left = Object.keys(portFields).filter(
        (key) => portFields[key].mode && portFields[key].mode !== portMode && key in port.attrs,
      );
      if (!left.length) continue;
      const labels = left.map((key) => portFields[key].label).join(' and ');
      wrong(
        'port.other-mode',
        port,
        `${device.name} ${port.name} is ${portMode === 'trunk' ? 'a trunk' : 'an access port'}, but has ${labels} filled in`,
        'portMode',
      );
    }
  // A device is on the VLAN of the port it is plugged into. Every trunk between that port and
  // the gateway of that network has to allow it, or the device does not get there.
  /** @type {Map<string, {owner: any, port: any, vlan: number, names: string[]}>} */
  const shut = new Map();
  for (const device of devices) {
    if (!idx.neighbors(device.id).length) continue;
    const hops = idx.pathToGateway(device.id);
    const vlan = hops?.[1]?.inPort && vlanOf(hops[1].inPort);
    if (!vlan) continue;
    const network = prefixes.find((prefix) => prefix.attrs.vlanId === vlan);
    const gateway = network && idx.gatewayOf(network);
    for (let at = 1; at < hops.length - 1 && hops[at].device !== gateway; at++) {
      const sides = [
        { owner: hops[at].device, port: hops[at].outPort },
        { owner: hops[at + 1].device, port: hops[at + 1].inPort },
      ];
      // An access port on the way hands over to another VLAN, and this one ends there.
      if (sides.some(({ port }) => port?.attrs.portMode !== 'trunk')) break;
      for (const { owner, port } of sides) {
        const allowed = allowedOn(port);
        if (!allowed || port.attrs.nativeVlan === vlan || vlansHave(allowed, vlan)) continue;
        const key = `${port.id}|${vlan}`;
        if (!shut.has(key)) shut.set(key, { owner, port, vlan, names: [] });
        shut.get(key).names.push(device.name);
      }
    }
  }
  for (const { owner, port, vlan, names } of shut.values()) {
    const rest = names.length - 1;
    const who = rest ? `${names[0]} and ${rest} more are` : `${names[0]} is`;
    wrong(
      'port.vlan-not-allowed',
      port,
      `${owner.name} ${port.name} does not allow VLAN ${vlan}, which ${who} on`,
      'allowedVlans',
    );
  }

  // A router with Wi-Fi is easily taken for an access point. As one, nothing goes out by it.
  const gateways = new Set();
  for (const prefix of prefixes) {
    const device = idx.gatewayOf(prefix);
    if (!device || gateways.has(device) || idx.role(device).class !== 'endpoint') continue;
    gateways.add(device);
    wrong(
      'device.gateway-role',
      device,
      `${device.name} is the gateway of ${prefix.name}, but its role is ${idx.role(device).label}`,
      'role',
    );
  }

  for (const ip of addresses) {
    const holder = idx.holderOf(ip.id);
    const network = idx.prefixFor(ip.name);
    const at = ipToInt(ip.name);
    const inRange = (range) => at >= range[0] && at <= range[1];
    if (!network) wrong('ip.no-network', ip, `${ip.name} is in none of the networks`);
    else if (!cidrHasHost(parseCidr(network.name), at))
      wrong(
        'ip.unusable',
        ip,
        `${ip.name} is the network or broadcast address of ${network.name}, so no device can use it`,
        'name',
      );
    else if (
      holder?.attrs.ipAssignment === 'static' &&
      network.attrs.dhcpRanges?.map(parseRange).some(inRange)
    )
      wrong(
        'ip.in-range',
        holder,
        `${holder.name} is set to ${ip.name}, which DHCP can give to another device`,
        'ipAssignment',
      );
  }

  return found;
}

/** Whether the file says which network a device is on: by itself, or by the port it is plugged into. */
function isOnKnownNetwork(idx, deviceId) {
  if (idx.networksOf(deviceId).length) return true;
  const vlans = idx.neighbors(deviceId).map(({ farPort }) => vlanOf(farPort));
  return idx.ofType('prefix').some(({ attrs }) => attrs.vlanId && vlans.includes(attrs.vlanId));
}

/**
 * Parts of the site that are cabled together, but not to where the internet comes in: an uplink
 * is missing. A system of its own, such as cameras on their own recorder, has a network of its
 * own, and nobody has forgotten its uplink.
 * @returns {{gear: object, count: number}[]}  what each hangs from, and how many hang from it
 */
function cutOff(idx) {
  const parts = new Map();
  for (const device of idx.ofType('device')) {
    const part = idx.wayOut().partOf(device.id);
    parts.set(part, [...(parts.get(part) ?? []), device]);
  }
  if (![...parts.keys()].some(({ ends }) => ends.length)) return [];
  const networksOn = (devices) => new Set(devices.flatMap(({ id }) => idx.networksOf(id)));
  const tier = (device) => idx.role(device).behavior.tier;
  return [...parts]
    .filter(([{ ends }, devices]) => !ends.length && devices.length > 1)
    .filter(([, devices]) => {
      const others = networksOn(idx.ofType('device').filter((device) => !devices.includes(device)));
      const own = [...networksOn(devices)];
      return !own.length || own.some((network) => others.has(network));
    })
    .map(([, devices]) => ({
      gear: [...devices].sort((a, b) => tier(a) - tier(b))[0],
      count: devices.length - 1,
    }));
}
