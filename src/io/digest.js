/**
 * Digest: the whole site as one compact Markdown text.
 *
 * It is written to be read top to bottom by a person, or pasted into a language model as
 * context: what the site is, how it is laid out, which networks exist and who holds which
 * address, how the infrastructure is cabled, and who uses what. The same document always
 * gives the same text; there are no timestamps and nothing depends on the reader's locale.
 */

import { byRange } from '../core/graph.js';
import { cidrHostCount, parseCidr } from '../core/net.js';
import { locationTypeLabel } from '../core/roles.js';
import { locationPathText } from './tables.js';

const compareText = (a, b) =>
  String(a).localeCompare(String(b), 'en', { numeric: true, sensitivity: 'base' });
const byName = (a, b) => compareText(a.name, b.name) || compareText(a.id, b.id);

/** Free text squeezed onto one line, so a stray line break cannot break the Markdown. */
const oneLine = (value) =>
  String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim();

const plural = (count, one, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

/** "label value" for each value that is present, joined with a middle dot. */
function facts(pairs) {
  return pairs
    .filter(([, value]) => value !== undefined && value !== null && value !== '')
    .map(([label, value]) => (label ? `${label} ${oneLine(value)}` : oneLine(value)))
    .join(' · ');
}

const ipList = (idx, deviceId) =>
  idx
    .ipsOf(deviceId)
    .map((ip) => ip.name)
    .join(', ');

/** "Device port", the way a cable end is written everywhere in the digest. */
const portLabel = (device, port) =>
  `${oneLine(device?.name ?? 'unknown device')} ${oneLine(port.name)}`;

function summary(idx) {
  const count = (type) => idx.ofType(type).length;
  const cables = idx.doc.edges.filter((edge) => edge.type === 'connected_to').length;
  return [
    '## Summary',
    '',
    `- ${plural(count('device'), 'device')}, ${plural(count('interface'), 'port')}, ${plural(cables, 'cable')}`,
    `- ${plural(count('prefix'), 'network')}, ${plural(count('ip_address'), 'recorded address', 'recorded addresses')}`,
    `- ${plural(count('location'), 'location')}, ${plural(count('rack'), 'rack')}, ${plural(count('patch_panel'), 'patch panel')}`,
    `- ${plural(count('circuit'), 'circuit')}, ${plural(count('person'), 'person', 'people')}`,
  ];
}

function locationTree(idx) {
  const lines = ['## Locations', ''];
  const kind = (location) => oneLine(locationTypeLabel(idx.doc, location.attrs.locationType));
  const children = (location) =>
    idx
      .childrenOf(location.id)
      .filter((node) => node.type === 'location')
      .sort(byName);
  const walk = (location, depth) => {
    const racks = idx
      .childrenOf(location.id)
      .filter((node) => node.type === 'rack')
      .sort(byName)
      .map((rack) => `rack ${oneLine(rack.name)} (${rack.attrs.heightU}U)`);
    const tail = racks.length ? ` — ${racks.join(', ')}` : '';
    lines.push(`${'  '.repeat(depth)}- ${oneLine(location.name)} (${kind(location)})${tail}`);
    for (const child of children(location)) walk(child, depth + 1);
  };
  const roots = idx
    .ofType('location')
    .filter((location) => !idx.target(location.id, 'located_in'))
    .sort(byName);
  for (const root of roots) walk(root, 0);
  if (!roots.length) lines.push('No locations recorded.');
  return lines;
}

/** Each address on a line of its own, with what has it. */
const addressLines = (idx, ips) =>
  ips.map((ip) => {
    const holder = idx.target(ip.id, 'assigned_to');
    const where = !holder
      ? 'unassigned'
      : holder.type === 'interface'
        ? portLabel(idx.holderOf(ip.id), holder)
        : oneLine(holder.name);
    return `- ${ip.name} → ${where}`;
  });

function networks(idx) {
  const lines = ['## Networks', ''];
  const prefixes = idx.ofType('prefix').sort(byRange);
  const others = idx.inNoNetwork();
  if (!prefixes.length && !others.length) lines.push('No networks recorded.');
  for (const prefix of prefixes) {
    const members = idx.membersOf(prefix.id);
    const attrs = prefix.attrs;
    const title = attrs.description ? ` — ${oneLine(attrs.description)}` : '';
    lines.push(`### ${prefix.name}${title}`, '');
    const line = facts([
      ['VLAN', attrs.vlanId],
      ['gateway', attrs.gatewayIp],
      ['DHCP', (attrs.dhcpRanges || []).join('; ')],
      ['', `${members.length} of ${cidrHostCount(parseCidr(prefix.name))} addresses recorded`],
    ]);
    lines.push(`- ${line}`);
    if (attrs.notes) lines.push(`- Notes: ${oneLine(attrs.notes)}`);
    lines.push(...addressLines(idx, members), '');
  }
  if (others.length) lines.push('### In no network', '', ...addressLines(idx, others));
  if (lines.at(-1) === '') lines.pop();
  return lines;
}

/** Where a device is, in words: "Building › Room, rack Main Rack U40". */
function whereText(idx, deviceId) {
  const place = idx.placeOf(deviceId);
  const rack = place.rack
    ? `rack ${oneLine(place.rack.name)}${place.rackU ? ` U${place.rackU}` : ''}`
    : '';
  return [oneLine(locationPathText(idx, place.location)), rack].filter(Boolean).join(', ');
}

function deviceFacts(idx, device) {
  const attrs = device.attrs;
  return facts([
    ['', idx.role(device).label],
    ['hostname', attrs.hostname],
    ['', [attrs.manufacturer, attrs.model].filter(Boolean).join(' ')],
    ['IP', ipList(idx, device.id)],
    ['MAC', attrs.mac],
    ['ext', attrs.extension],
    ['DID', attrs.did],
  ]);
}

function splitDevices(idx) {
  const infrastructure = [];
  const endpoints = [];
  for (const device of idx.ofType('device').sort(byName))
    (idx.role(device).class === 'infrastructure' ? infrastructure : endpoints).push(device);
  return { infrastructure, endpoints };
}

function infrastructureSection(idx, devices) {
  const lines = ['## Infrastructure', ''];
  if (!devices.length) lines.push('No infrastructure devices recorded.');
  for (const device of devices) {
    lines.push(`### ${oneLine(device.name)}`, '');
    lines.push(`- ${deviceFacts(idx, device)}`);
    const where = whereText(idx, device.id);
    if (where) lines.push(`- Location: ${where}`);
    if (device.attrs.notes) lines.push(`- Notes: ${oneLine(device.attrs.notes)}`);

    const ports = idx.portsOf(device.id);
    let free = 0;
    const portLines = [];
    for (const port of ports) {
      const link = idx.linkOf(port.id);
      const circuits = idx.sources(port.id, 'terminated_at').sort(byName);
      if (!link && !circuits.length) {
        free++;
        continue;
      }
      const ends = [];
      if (link) {
        const jack = link.edge.attrs?.jack ? ` (jack ${oneLine(link.edge.attrs.jack)})` : '';
        ends.push(`${portLabel(link.device, link.port)}${jack}`);
      }
      for (const circuit of circuits) ends.push(`circuit ${oneLine(circuit.name)}`);
      const vlan = port.attrs.accessVlan ? ` [VLAN ${port.attrs.accessVlan}]` : '';
      const mode = port.attrs.portMode === 'trunk' ? ' [trunk]' : vlan;
      portLines.push(`  - ${oneLine(port.name)}${mode} → ${ends.join(', ')}`);
    }
    if (ports.length) {
      lines.push(`- Ports: ${ports.length} (${free} free)`);
      lines.push(...portLines);
    }
    lines.push('');
  }
  if (lines.at(-1) === '') lines.pop();
  return lines;
}

function endpointSection(idx, devices) {
  const lines = ['## Endpoints by location', ''];
  if (!devices.length) lines.push('No endpoint devices recorded.');
  const groups = new Map();
  for (const device of devices) {
    const key = oneLine(locationPathText(idx, idx.placeOf(device.id).location));
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(device);
  }
  // Unplaced devices come last, under their own heading.
  const keys = [...groups.keys()].sort(
    (a, b) => Number(a === '') - Number(b === '') || compareText(a, b),
  );
  for (const key of keys) {
    lines.push(`### ${key || 'No location'}`, '');
    for (const device of groups.get(key)) {
      const uplinks = idx.neighbors(device.id).map((next) => portLabel(next.device, next.farPort));
      const line = facts([
        ['', deviceFacts(idx, device)],
        ['used by', idx.userOf(device.id)?.name],
        ['cabled to', uplinks.join(', ')],
        ['', idx.connectionOf(device) === 'wireless' ? 'wireless' : ''],
      ]);
      lines.push(`- ${oneLine(device.name)}: ${line}`);
    }
    lines.push('');
  }
  if (lines.at(-1) === '') lines.pop();
  return lines;
}

function circuitSection(idx) {
  const lines = ['## Circuits', ''];
  const circuits = idx.ofType('circuit').sort(byName);
  if (!circuits.length) lines.push('No circuits recorded.');
  for (const circuit of circuits) {
    const attrs = circuit.attrs;
    const port = idx.target(circuit.id, 'terminated_at');
    const line = facts([
      ['', attrs.circuitType],
      ['', attrs.provider],
      ['', attrs.bandwidth],
      ['circuit ID', attrs.circuitId],
      ['WAN IP', attrs.wanIp],
      ['static block', attrs.staticBlock],
      ['ISP gateway', attrs.ispGateway],
      ['terminates at', port ? portLabel(idx.ownerOf(port.id), port) : ''],
    ]);
    lines.push(`- ${oneLine(circuit.name)}: ${line}`);
  }
  return lines;
}

function peopleSection(idx) {
  const lines = ['## People', ''];
  const people = idx.ofType('person').sort(byName);
  if (!people.length) lines.push('No people recorded.');
  for (const person of people) {
    const about = [person.attrs.title, person.attrs.department].filter(Boolean).map(oneLine);
    const devices = idx
      .devicesOf(person.id)
      .sort(byName)
      .map((device) => oneLine(device.name));
    const head = `${oneLine(person.name)}${about.length ? ` (${about.join(', ')})` : ''}`;
    lines.push(`- ${head}: ${devices.length ? devices.join(', ') : 'no devices'}`);
  }
  return lines;
}

/**
 * Describe a site in Markdown.
 * @param {import('../core/graph.js').Index} idx
 * @returns {string} deterministic text ending in a newline
 */
export function toDigest(idx) {
  const site = idx.doc.meta?.site || {};
  const { infrastructure, endpoints } = splitDevices(idx);
  // Site details beyond the name vary by document, so every text one is shown.
  const details = Object.entries(site)
    .filter(([key, value]) => key !== 'name' && typeof value === 'string' && value.trim())
    .sort(([a], [b]) => compareText(a, b))
    .map(([key, value]) => `- ${key[0].toUpperCase()}${key.slice(1)}: ${oneLine(value)}`);

  const sections = [
    [`# ${oneLine(site.name) || 'Unnamed site'}`, ...(details.length ? ['', ...details] : [])],
    summary(idx),
    locationTree(idx),
    networks(idx),
    infrastructureSection(idx, infrastructure),
    endpointSection(idx, endpoints),
    circuitSection(idx),
    peopleSection(idx),
  ];
  return `${sections.map((lines) => lines.join('\n')).join('\n\n')}\n`;
}
