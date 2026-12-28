/** The list pages: devices, networks, cabling and people. Each is a filter bar and a table. */

import { html } from '../html.js';
import {
  addressCell,
  asTyped,
  cut,
  empty,
  hostnameOf,
  icon,
  mid,
  pageHead,
  placeText,
  plural,
  recordHref,
  roleTag,
} from '../parts.js';
import { titleOf } from '../sections.js';
import { fieldColumns, listOf, updatedColumn } from '../table.js';
import { byName, byRange, inOrder } from '../../core/graph.js';
import { cidrHostCount, ipToInt, parseCidr } from '../../core/net.js';
import { roleOptions } from '../../core/roles.js';
import { PHONE_NUMBERS, valueLabel } from '../../core/schema.js';

/** Only where there is nothing yet. Otherwise things are added with the button at the top. */
const addButton = (type, label) =>
  html`<button type="button" class="btn btn-primary" data-action="add" data-type="${type}">
    ${label}
  </button>`;

/**
 * The filter for one list, bound to ui.filters[key]; the app re-renders as the person
 * types. It narrows the rows below and nothing else, so it carries a funnel and a short
 * label, which keeps it from being mistaken for the search box at the top of the page.
 * What it matches on is in the tooltip and the accessible description, not the placeholder.
 */
const search = (ui, key, label, matchesOn) =>
  html`<label class="filter-box" title="Matches ${matchesOn}">
    ${icon('filter')}
    <span class="sr-only">${label}. Matches ${matchesOn}.</span>
    <input
      id="filter-${key}"
      type="search"
      placeholder="${label}"
      value="${ui.filters[key] || ''}"
      data-filter="${key}"
      ${asTyped}
    />
  </label>`;

/** Whether what was typed is in one of these. They are only worked out when something was. */
const matches = (query, values) => {
  const needle = (query || '').trim().toLowerCase();
  return (
    !needle ||
    values().some((value) =>
      String(value ?? '')
        .toLowerCase()
        .includes(needle),
    )
  );
};

/**
 * How many rows are left. The search of the site is not on paper, so there it says as well
 * what they were found with.
 */
const countShown = (rows, all, { ui, found }) =>
  html`<span class="muted shown"
    >${rows.length === all.length ? '' : `${rows.length} shown`}${
      found && rows.length < all.length
        ? html`<span class="print-only"> for “${ui.search.query.trim()}”</span>`
        : ''
    }</span
  >`;

/** The rows that are left of a list, or what to do when there are none. */
const rowsOf = (list, rows, what, options) =>
  rows.length
    ? list.table(rows, options)
    : empty(
        `No ${what} match`,
        'Look for something else, or show them all again.',
        html`<button type="button" class="btn" data-action="show-all">Show all ${what}</button>`,
      );

/** What to do in a site without devices. Overview says it too. */
export const firstDevice = () =>
  empty(
    'Add the first device',
    'Start with the router or the firewall. Everything else connects back to it.',
    addButton('device', 'Add device'),
  );

/**
 * Where something is, in a few words: "IDF 2 › Bench". A site that is one building does not
 * have to say so on every line.
 */
function whereOn(idx) {
  const tops = idx.ofType('location').filter(({ id }) => idx.locationPath(id).length === 1);
  return (id) => {
    const { location, rack } = idx.placeOf(id);
    const path = location ? idx.locationPath(location.id).map(({ name }) => name) : [];
    if (path.length > 1 && tops.length === 1) path.shift();
    return path.join(' › ') || rack?.name || '';
  };
}

/** What can be read in a row. Whoever sees it there can type it in the filter. */
const shownIn = (columns, row) => columns.map(({ text, value }) => (text ?? value)(row));

/** @param {boolean} isChosen  someone chose the columns, so the first one is only the name */
function deviceColumns(idx, isChosen) {
  const where = whereOn(idx);
  const portsIn = (device) => idx.portsOf(device.id);
  const portsUsed = (device) => {
    const ports = portsIn(device);
    return ports.length
      ? `${ports.filter((port) => idx.inUse(port.id)).length}/${ports.length}`
      : '';
  };
  const addresses = (device) => idx.ipsOf(device.id).map((ip) => ip.name);
  const leased = (device) => (device.attrs.ipAssignment === 'dhcp' ? 'DHCP' : '');
  const leasesFrom = (device) => idx.target(device.id, 'leases_from')?.name;
  const inRack = (device) => {
    const { rack, rackU } = idx.placeOf(device.id);
    return rack ? [rack.name, rackU && `U${rackU}`].filter(Boolean).join(' ') : '';
  };
  /** The wall jack an outlet of a room is plugged into. A switch has one on every port. */
  const jack = (device) =>
    idx.role(device).behavior.generatesPorts
      ? ''
      : [...new Set(portsIn(device).map((port) => idx.linkOf(port.id)?.edge.attrs?.jack))]
          .filter(Boolean)
          .join(', ');
  const own = [
    {
      key: 'name',
      label: 'Device',
      fixed: true,
      value: (device) => device.name,
      cell: (device) =>
        html`<strong class="mid" title="${device.name}">${cut(device.name)}</strong>${
            isChosen ? '' : html` <span class="mono muted shy">${hostnameOf(device)}</span>`
          }`,
    },
    {
      key: 'role',
      label: 'Role',
      w: 'tag',
      min: 28,
      value: (device) => idx.role(device).label,
      cell: (device) => roleTag(idx, device),
    },
    {
      key: 'address',
      label: 'Address',
      class: 'mono',
      w: 'addr',
      value: (device) => ipToInt(addresses(device)[0] ?? '') ?? undefined,
      text: (device) => addresses(device).join(' ') || leased(device),
      cell: (device) => addressCell(addresses(device), leased(device)),
    },
    {
      key: 'dhcpNetwork',
      label: 'DHCP network',
      extra: true,
      class: 'mono',
      w: 'id',
      value: leasesFrom,
      cell: (device) => mid(leasesFrom(device)),
    },
    {
      key: 'place',
      label: 'Place',
      min: 40,
      value: (device) => where(device.id),
      cell: (device) => mid(where(device.id), 14),
    },
    {
      key: 'rack',
      label: 'Rack',
      extra: true,
      w: 'name',
      value: inRack,
      cell: (device) => mid(inRack(device), 10),
    },
    {
      key: 'jack',
      label: 'Wall jack',
      extra: true,
      class: 'mono',
      w: 'jack',
      value: jack,
      cell: (device) => mid(jack(device)),
    },
    {
      key: 'user',
      label: 'Used by',
      w: 'name',
      min: 52,
      value: (device) => idx.userOf(device.id)?.name,
      cell: (device) => mid(idx.userOf(device.id)?.name),
    },
    {
      key: 'ports',
      label: 'Ports',
      extra: true,
      down: true,
      class: 'num',
      w: 'num',
      value: (device) => portsIn(device).length || undefined,
      text: portsUsed,
      cell: portsUsed,
    },
  ];
  return [...own, ...fieldColumns(idx.doc, 'device', own), updatedColumn()];
}

export function devicesPage({ idx, ui, found }) {
  const all = idx.ofType('device');
  if (!all.length)
    return html`<div class="page">${pageHead(titleOf('devices'))} ${firstDevice()}</div>`;
  const role = ui.filters.deviceRole || '';
  const columns = deviceColumns(idx, Boolean(ui.lists?.devices?.columns));
  const list = listOf(ui, 'devices', columns, all);
  const rows = all
    .filter((device) => !found || found.ids.has(device.id))
    .filter((device) => !role || idx.role(device).chain.includes(role))
    .filter((device) =>
      matches(ui.filters.devices, () => [
        device.name,
        device.attrs.hostname,
        device.attrs.mac,
        device.attrs.serial,
        device.attrs.assetTag,
        device.attrs.model,
        ...idx.ipsOf(device.id).map((ip) => ip.name),
        idx.userOf(device.id)?.name,
        placeText(idx, device.id),
        ...shownIn(list.shown, device),
      ]),
    )
    .sort((a, b) => idx.role(a).behavior.tier - idx.role(b).behavior.tier || byName(a, b));
  const usedRoles = new Set(all.map((device) => device.attrs.role));
  return html`<div class="page">
    ${pageHead(plural(all.length, 'device'), {
      tools: html`${search(ui, 'devices', 'Filter devices', 'name, address, MAC, serial, person or place')}
        <label class="sr-only" for="filter-role">Role</label>
        <select id="filter-role" data-filter="deviceRole">
          <option value="">All roles</option>
          ${roleOptions(idx.doc)
            .filter((option) => usedRoles.has(option.id) || option.id === role)
            .map(
              (option) =>
                html`<option value="${option.id}" ${option.id === role ? 'selected' : ''}>
                  ${option.label}
                </option>`,
            )}
        </select>
        ${countShown(rows, all, { ui, found })}`,
      actions: list.menu,
    })}
    ${rowsOf(list, rows, 'devices', { rowHref: (device) => recordHref(device.id) })}
  </div>`;
}

function networkCard(idx, prefix) {
  const cidr = parseCidr(prefix.name);
  const used = idx.membersOf(prefix.id).length;
  const total = cidrHostCount(cidr);
  const percent = Math.min(100, Math.round((used / total) * 100));
  const a = prefix.attrs;
  return html`<a class="card network" href="${recordHref(prefix.id)}">
    <div class="card-top">
      <span class="mono card-title">${prefix.name}</span>
      ${a.vlanId ? html`<span class="tag tag-violet">VLAN ${a.vlanId}</span>` : ''}
    </div>
    <p>${a.description || html`<span class="muted">No description</span>`}</p>
    <div class="meter" role="img" aria-label="${used} of ${total} addresses assigned">
      <span style="width:${Math.max(percent, used ? 2 : 0)}%"></span>
    </div>
    <p class="muted mono">
      ${used} of ${total.toLocaleString()} assigned${a.gatewayIp ? ` · gw ${a.gatewayIp}` : ''}
    </p>
  </a>`;
}

/** The addresses that no card on the page counts. Checks lists them one by one. */
function outsideNote(idx) {
  const { length } = idx.inNoNetwork();
  return length
    ? html`<p>
        ${plural(length, 'address is', 'addresses are')} in no network yet.
        <a class="link" href="#/checks/ip.no-network">Show ${length > 1 ? 'them' : 'it'}</a>
      </p>`
    : '';
}

function circuitColumns(idx) {
  const endOf = (circuit) => {
    const port = idx.target(circuit.id, 'terminated_at');
    return port ? `${idx.ownerOf(port.id)?.name} ${port.name}` : '';
  };
  const own = [
    {
      key: 'name',
      label: 'Circuit',
      fixed: true,
      value: (circuit) => circuit.name,
      cell: (circuit) =>
        html`<strong class="mid" title="${circuit.name}">${cut(circuit.name)}</strong>`,
    },
    {
      key: 'provider',
      label: 'Provider',
      value: (circuit) => circuit.attrs.provider,
      cell: (circuit) => mid(circuit.attrs.provider),
    },
    {
      key: 'circuitType',
      label: 'Type',
      w: 'tag',
      min: 52,
      value: (circuit) => valueLabel(circuit.attrs.circuitType),
      cell: (circuit) => html`<span class="tag">${valueLabel(circuit.attrs.circuitType)}</span>`,
    },
    {
      key: 'bandwidth',
      label: 'Bandwidth',
      w: 'name',
      min: 60,
      value: (circuit) => circuit.attrs.bandwidth,
      cell: (circuit) => mid(circuit.attrs.bandwidth),
    },
    {
      key: 'wanIp',
      label: 'WAN IP',
      class: 'mono',
      w: 'addr',
      min: 44,
      value: (circuit) => circuit.attrs.wanIp,
      cell: (circuit) => circuit.attrs.wanIp,
    },
    {
      key: 'end',
      label: 'Terminates at',
      min: 36,
      value: endOf,
      cell: (circuit) => mid(endOf(circuit)),
    },
  ];
  return [...own, ...fieldColumns(idx.doc, 'circuit', own), updatedColumn()];
}

export function networksPage({ idx, ui }) {
  const prefixes = idx.ofType('prefix').sort(byRange);
  const circuits = idx.ofType('circuit').sort(byName);
  const list = listOf(ui, 'circuits', circuitColumns(idx), circuits);
  return html`<div class="page">
    ${pageHead(titleOf('networks'))}
    ${
      prefixes.length
        ? html`<div class="cards">${prefixes.map((prefix) => networkCard(idx, prefix))}</div>`
        : empty(
            'Add the first network',
            'A network is a block of addresses in CIDR form, such as 10.50.0.0/24. It then lists every address in that block that a device has.',
            addButton('prefix', 'Add network'),
          )
    }
    ${outsideNote(idx)}
    ${
      circuits.length
        ? html`<section class="sheet">
            <header class="sheet-head">
              <h2 class="eyebrow">Circuits</h2>
              ${list.menu}
            </header>
            ${list.table(circuits, { rowHref: (circuit) => recordHref(circuit.id) })}
          </section>`
        : ''
    }
  </div>`;
}

function cableColumns(idx) {
  const endColumn = (key, label, side) => ({
    key,
    label,
    fixed: true,
    value: (row) => `${row[side].device?.name ?? ''} ${row[side].port.name}`,
    cell: ({ [side]: { device, port } }) =>
      html`<a class="link pair" href="${recordHref(port.id)}"
        >${mid(device?.name)}
        ${
          // One with a long name, such as GigabitEthernet1/0/24, gives way as well.
          port.name.length < 12
            ? html`<span class="mono">${port.name}</span>`
            : html`<span class="mid mono" title="${port.name}">${cut(port.name, 6)}</span>`
        }</a
      >`,
  });
  const short = (key, label, min, more = {}) => ({
    key,
    label,
    w: 'short',
    min,
    value: ({ edge }) => edge.attrs?.[key],
    cell: ({ edge }) => mid(edge.attrs?.[key]),
    ...more,
  });
  const vlan = ({ a, b }) => a.port.attrs.accessVlan ?? b.port.attrs.accessVlan;
  const own = [
    endColumn('from', 'From', 'a'),
    endColumn('to', 'To', 'b'),
    short('jack', 'Wall jack', 28, { class: 'mono', w: 'jack' }),
    short('category', 'Category', 36),
    short('cableColor', 'Color', 44),
    short('length', 'Length', 44),
    { key: 'vlan', label: 'VLAN', extra: true, class: 'mono', w: 'num', value: vlan, cell: vlan },
    {
      key: 'notes',
      label: 'Notes',
      min: 60,
      value: ({ edge }) => edge.attrs?.notes,
      cell: ({ edge }) =>
        edge.attrs?.notes ? html`<span title="${edge.attrs.notes}">${edge.attrs.notes}</span>` : '',
    },
  ];
  const edgeOf = ({ edge }) => edge;
  return [...own, ...fieldColumns(idx.doc, 'connected_to', own, edgeOf), updatedColumn(edgeOf)];
}

export function cablingPage({ idx, ui, found }) {
  const tier = ({ device }) => idx.role(device).behavior.tier;
  const all = idx.doc.edges
    .filter((edge) => edge.type === 'connected_to')
    .map((edge) => {
      // The end that is nearer to the internet comes first, so that the table reads switch →
      // endpoint. Of two endpoints that is the one that passes the network on to the other.
      const ends = [edge.from, edge.to].map((id) => ({
        port: idx.byId.get(id),
        device: idx.ownerOf(id),
      }));
      const ports = ({ device }) => idx.portsOf(device?.id).length;
      ends.sort((a, b) => tier(a) - tier(b) || ports(b) - ports(a));
      return { edge, a: ends[0], b: ends[1] };
    });
  const list = listOf(ui, 'cabling', cableColumns(idx), all);
  const cables = all
    .filter(({ edge }) => !found || found.cables.has(edge))
    .filter((cable) =>
      matches(ui.filters.cabling, () => [
        cable.a.device?.name,
        cable.a.port.name,
        cable.b.device?.name,
        cable.b.port.name,
        cable.edge.attrs?.jack,
        cable.edge.attrs?.category,
        ...shownIn(list.shown, cable),
      ]),
    )
    .sort(
      (x, y) =>
        tier(x.a) - tier(y.a) ||
        inOrder(x.a.device?.name ?? '', y.a.device?.name ?? '') ||
        byName(x.a.port, y.a.port),
    );
  return html`<div class="page">
    ${pageHead(
      plural(all.length, 'cable'),
      all.length && {
        tools: html`${search(ui, 'cabling', 'Filter cables', 'device, port or wall jack')}
        ${countShown(cables, all, { ui, found })}`,
        actions: list.menu,
      },
    )}
    ${
      all.length
        ? rowsOf(list, cables, 'cables')
        : empty(
            'No cables yet',
            'Open a device, select a port and choose Connect. Each port takes one cable.',
            html`<a class="btn" href="#/devices">Go to devices</a>`,
          )
    }
  </div>`;
}

function personColumns(idx) {
  const where = whereOn(idx);
  const text = (key, label, more) => ({
    key,
    label,
    value: (person) => person.attrs[key],
    cell: (person) => mid(person.attrs[key], more.keep),
    ...more,
  });
  const number = (key, more) => ({
    key,
    label: PHONE_NUMBERS.find((number) => number.key === key).label,
    class: 'mono',
    value: (person) => idx.numbersOf(person.id, key),
    cell: (person) => mid(idx.numbersOf(person.id, key)),
    ...more,
  });
  const own = [
    {
      key: 'name',
      label: 'Name',
      fixed: true,
      value: (person) => person.name,
      cell: (person) =>
        html`<strong class="mid" title="${person.name}">${cut(person.name)}</strong>`,
    },
    text('title', 'Title', {}),
    number('extension', { w: 'jack', min: 28 }),
    number('did', { w: 'name', extra: true }),
    text('department', 'Department', { w: 'name', min: 40 }),
    {
      key: 'place',
      label: 'Place',
      min: 52,
      value: (person) => where(person.id),
      cell: (person) => mid(where(person.id), 14),
    },
    text('email', 'Email', { class: 'mono', min: 64, keep: 12 }),
    {
      key: 'devices',
      label: 'Devices',
      class: 'num',
      w: 'num',
      down: true,
      min: 60,
      value: (person) => idx.devicesOf(person.id).length || undefined,
      cell: (person) => idx.devicesOf(person.id).length || '',
    },
  ];
  return [...own, ...fieldColumns(idx.doc, 'person', own), updatedColumn()];
}

export function peoplePage({ idx, ui, found }) {
  const all = idx.ofType('person');
  const list = listOf(ui, 'people', personColumns(idx), all);
  const rows = all
    .filter((person) => !found || found.ids.has(person.id))
    .filter((person) =>
      matches(ui.filters.people, () => [
        person.name,
        person.attrs.title,
        person.attrs.department,
        person.attrs.email,
        idx.numbersOf(person.id, 'extension'),
        ...shownIn(list.shown, person),
      ]),
    )
    .sort(byName);
  return html`<div class="page">
    ${pageHead(
      plural(all.length, 'person', 'people'),
      all.length && {
        tools: html`${search(ui, 'people', 'Filter people', 'name, title, department or extension')}
        ${countShown(rows, all, { ui, found })}`,
        actions: list.menu,
      },
    )}
    ${
      all.length
        ? rowsOf(list, rows, 'people', { rowHref: (person) => recordHref(person.id) })
        : empty(
            'Record who uses what',
            'People are optional. Add them when it helps to know whose desk a device is on.',
            addButton('person', 'Add person'),
          )
    }
  </div>`;
}
