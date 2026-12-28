/**
 * Tables: the flat, spreadsheet-shaped projections of a site graph.
 *
 * Every tabular export (CSV, XLSX, print) reads these and nothing else. Field columns are
 * derived from the schema and the document's own custom fields, so a new field appears in
 * the exports without a change here. What this file owns is the relationship columns:
 * where a device is, what a port is cabled to, which network an address belongs to.
 *
 * @typedef {{key: string, label: string}} Column
 * @typedef {Record<string, string|number>} Row  cells by column key
 * @typedef {{name: string, columns: Column[], rows: Row[]}} Table
 */

import { byRange, endsOf } from '../core/graph.js';
import { fieldsFor, valueIn } from '../core/fields.js';
import { cidrHostCount, ipToInt, parseCidr } from '../core/net.js';
import { locationTypeLabel, roleLabel } from '../core/roles.js';
import { NODE_TYPES, PHONE_NUMBERS, valueLabel } from '../core/schema.js';

/** Separator between the steps of a location path, outermost first. */
const PATH_SEPARATOR = ' › ';

/** A fixed locale, so the same document sorts the same way on every machine. */
const compareText = (a, b) =>
  String(a).localeCompare(String(b), 'en', { numeric: true, sensitivity: 'base' });
const byName = (a, b) => compareText(a.name, b.name) || compareText(a.id, b.id);
const byAddress = (a, b) => (ipToInt(a.name) ?? 0) - (ipToInt(b.name) ?? 0) || byName(a, b);

const names = (nodes) => nodes.map((node) => node.name).join(', ');

/** One stored value as a cell. Lists join with "; " and yes/no values are spelled out. */
function cell(value) {
  if (value === undefined || value === null) return '';
  if (Array.isArray(value)) return value.join('; ');
  if (typeof value === 'boolean') return value ? 'yes' : 'no';
  if (typeof value === 'number') return Number.isFinite(value) ? value : '';
  return String(value);
}

/** A location's full path as text, or '' for no location. */
export function locationPathText(idx, location) {
  return location
    ? idx
        .locationPath(location.id)
        .map((step) => step.name)
        .join(PATH_SEPARATOR)
    : '';
}

/**
 * The key of the column a field is in. A custom field may have the id of one of the schema's.
 * @param {import('../core/fields.js').Slot} slot
 */
const columnKey = ({ key, definition }) => (definition ? `custom.${key}` : key);

/** The columns that come straight from the fields of a record or a cable. */
const fieldColumns = (doc, type) =>
  fieldsFor(doc, type).map((slot) => ({ key: columnKey(slot), label: String(slot.label) }));

/** Fields that hold a word of our own for something, and how to look up what people call it. */
const NAMED = {
  role: roleLabel,
  locationType: locationTypeLabel,
  enum: (_, value) => value && valueLabel(value),
};

/** The cells for fieldColumns(), read from a node or an edge. */
const fieldCells = (doc, record) =>
  Object.fromEntries(
    fieldsFor(doc, record.type).map((slot) => {
      const value = valueIn(record, slot);
      const name = NAMED[slot.field?.kind];
      return [columnKey(slot), cell(name ? name(doc, value) : value)];
    }),
  );

/**
 * Build the table for one node type: its name, the relationship columns given, then its fields.
 * @param {(node: object) => Row} relate  the relationship cells for one record
 */
function nodeTable(idx, type, name, nodes, relationColumns, relate) {
  const schema = NODE_TYPES[type];
  return {
    name,
    columns: [
      { key: 'name', label: schema.nameLabel },
      ...relationColumns,
      ...fieldColumns(idx.doc, type),
    ],
    rows: nodes.map((node) => ({
      name: node.name,
      ...fieldCells(idx.doc, node),
      ...relate(node),
    })),
  };
}

const column = (key, label) => ({ key, label });

/** Where a record is, as the three cells that some tables share. */
function placeCells(idx, id) {
  const place = idx.placeOf(id);
  return {
    location: locationPathText(idx, place.location),
    rack: place.rack?.name ?? '',
    rackU: cell(place.rackU),
  };
}

const PLACE_COLUMNS = [
  column('location', 'Location'),
  column('rack', 'Rack'),
  column('rackU', 'Rack U'),
];

function devices(idx) {
  const nodes = idx.ofType('device').sort(byName);
  const columns = [
    ...PLACE_COLUMNS,
    column('user', 'User'),
    column('ips', 'IP addresses'),
    column('dhcpNetwork', 'DHCP network'),
    column('portCount', 'Ports'),
  ];
  return nodeTable(idx, 'device', NODE_TYPES.device.plural, nodes, columns, (device) => ({
    ...placeCells(idx, device.id),
    user: idx.userOf(device.id)?.name ?? '',
    // Every address, lowest first. A device has no single "primary" address to pick.
    ips: names(idx.ipsOf(device.id)),
    dhcpNetwork: idx.target(device.id, 'leases_from')?.name ?? '',
    portCount: idx.portsOf(device.id).length,
  }));
}

function ports(idx) {
  const owned = idx
    .ofType('interface')
    .map((port) => ({ port, device: idx.ownerOf(port.id) }))
    .sort(
      (a, b) =>
        compareText(a.device?.name ?? '', b.device?.name ?? '') ||
        compareText(a.device?.id ?? '', b.device?.id ?? '') ||
        byName(a.port, b.port),
    );
  const deviceOf = new Map(owned.map(({ port, device }) => [port.id, device]));
  const columns = [
    column('device', 'Device'),
    column('cabledDevice', 'Cabled to device'),
    column('cabledPort', 'Cabled to port'),
    column('jack', 'Wall jack'),
    column('circuit', 'Circuit'),
    column('ips', 'IP addresses'),
  ];
  const nodes = owned.map(({ port }) => port);
  const table = nodeTable(idx, 'interface', NODE_TYPES.interface.plural, nodes, columns, (port) => {
    const link = idx.linkOf(port.id);
    return {
      device: deviceOf.get(port.id)?.name ?? '',
      cabledDevice: link?.device?.name ?? '',
      cabledPort: link?.port?.name ?? '',
      jack: cell(link?.edge.attrs?.jack),
      circuit: names(idx.sources(port.id, 'terminated_at').sort(byName)),
      ips: names(idx.sources(port.id, 'assigned_to').sort(byAddress)),
    };
  });
  // A port's name only means something next to its device, so the device leads.
  const [nameColumn, deviceColumn, ...rest] = table.columns;
  return { ...table, columns: [deviceColumn, nameColumn, ...rest] };
}

function cables(idx) {
  const end = (portId) => {
    const port = idx.byId.get(portId);
    return { device: idx.ownerOf(portId)?.name ?? '', port: port?.name ?? '' };
  };
  const rows = idx.doc.edges
    .filter((edge) => edge.type === 'connected_to')
    .map((edge) => {
      const [a, b] = endsOf(edge).map(end);
      return {
        deviceA: a.device,
        portA: a.port,
        deviceB: b.device,
        portB: b.port,
        ...fieldCells(idx.doc, edge),
      };
    })
    .sort(
      (a, b) =>
        compareText(a.deviceA, b.deviceA) ||
        compareText(a.portA, b.portA) ||
        compareText(a.deviceB, b.deviceB) ||
        compareText(a.portB, b.portB),
    );
  return {
    name: 'Cables',
    columns: [
      column('deviceA', 'Device A'),
      column('portA', 'Port A'),
      column('deviceB', 'Device B'),
      column('portB', 'Port B'),
      ...fieldColumns(idx.doc, 'connected_to'),
    ],
    rows,
  };
}

function networks(idx) {
  const nodes = idx.ofType('prefix').sort(byRange);
  const columns = [column('used', 'Addresses used'), column('usable', 'Addresses usable')];
  return nodeTable(idx, 'prefix', NODE_TYPES.prefix.plural, nodes, columns, (prefix) => ({
    used: idx.membersOf(prefix.id).length,
    usable: cidrHostCount(parseCidr(prefix.name)),
  }));
}

function addresses(idx) {
  const nodes = idx.ofType('ip_address').sort(byAddress);
  const columns = [
    column('network', 'Network'),
    column('device', 'Assigned to'),
    column('port', 'On port'),
  ];
  return nodeTable(idx, 'ip_address', 'Addresses', nodes, columns, (ip) => {
    const holder = idx.target(ip.id, 'assigned_to');
    return {
      network: idx.prefixFor(ip.name)?.name ?? '',
      device: idx.holderOf(ip.id)?.name ?? '',
      port: holder?.type === 'interface' ? holder.name : '',
    };
  });
}

function locations(idx) {
  const withPath = idx
    .ofType('location')
    .map((location) => ({ location, path: locationPathText(idx, location) }))
    .sort((a, b) => compareText(a.path, b.path) || byName(a.location, b.location));
  const pathOf = new Map(withPath.map(({ location, path }) => [location.id, path]));
  const nodes = withPath.map(({ location }) => location);
  const columns = [column('path', 'Path'), column('contains', 'Records inside')];
  return nodeTable(idx, 'location', NODE_TYPES.location.plural, nodes, columns, (location) => ({
    path: pathOf.get(location.id),
    contains: idx.childrenOf(location.id).length,
  }));
}

function racks(idx) {
  const nodes = idx.ofType('rack').sort(byName);
  const columns = [column('location', 'Location'), column('mounted', 'Mounted')];
  return nodeTable(idx, 'rack', NODE_TYPES.rack.plural, nodes, columns, (rack) => ({
    location: placeCells(idx, rack.id).location,
    mounted: idx.mountedIn(rack.id).length,
  }));
}

function patchPanels(idx) {
  const nodes = idx.ofType('patch_panel').sort(byName);
  const plural = NODE_TYPES.patch_panel.plural;
  return nodeTable(idx, 'patch_panel', plural, nodes, PLACE_COLUMNS, (panel) =>
    placeCells(idx, panel.id),
  );
}

function circuits(idx) {
  const nodes = idx.ofType('circuit').sort(byName);
  const columns = [column('device', 'Terminates at device'), column('port', 'Terminates at port')];
  return nodeTable(idx, 'circuit', NODE_TYPES.circuit.plural, nodes, columns, (circuit) => {
    const port = idx.target(circuit.id, 'terminated_at');
    return { device: port ? (idx.ownerOf(port.id)?.name ?? '') : '', port: port?.name ?? '' };
  });
}

function people(idx) {
  const nodes = idx.ofType('person').sort(byName);
  const columns = [
    column('location', 'Location'),
    column('devices', 'Devices'),
    ...PHONE_NUMBERS.map(({ key, label }) => column(key, label)),
  ];
  return nodeTable(idx, 'person', NODE_TYPES.person.plural, nodes, columns, (person) => ({
    location: placeCells(idx, person.id).location,
    devices: names(idx.devicesOf(person.id).sort(byName)),
    ...Object.fromEntries(PHONE_NUMBERS.map(({ key }) => [key, idx.numbersOf(person.id, key)])),
  }));
}

/**
 * Every table of a site, in the order a reader wants them.
 * Cells are text or numbers; a missing value is the empty string, never undefined.
 * @param {import('../core/graph.js').Index} idx
 * @returns {Table[]}
 */
export function tables(idx) {
  return [
    devices(idx),
    ports(idx),
    cables(idx),
    networks(idx),
    addresses(idx),
    locations(idx),
    racks(idx),
    patchPanels(idx),
    circuits(idx),
    people(idx),
  ];
}
