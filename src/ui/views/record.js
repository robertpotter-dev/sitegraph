/**
 * The page for one record. Every type shares the header, details and history; each type
 * adds the sections that make sense for it (a device's ports, a network's addresses).
 */

import { html } from '../html.js';
import {
  addressCell,
  ago,
  asTyped,
  breakable,
  button,
  copyable,
  counted,
  cut,
  dotted,
  hostnameOf,
  legend,
  mid,
  midLink,
  pageHead,
  plural,
  placeLinks,
  placeText,
  providerOf,
  recordHref,
  recordLink,
  roleTag,
  typeLabel,
  icon,
} from '../parts.js';
import { listOf } from '../table.js';
import { filledIn } from '../../core/fields.js';
import { byName } from '../../core/graph.js';
import { slug } from '../../core/ids.js';
import { cidrHostCount, ipToInt, parseCidr, parseRange } from '../../core/net.js';
import { locationTypeLabel } from '../../core/roles.js';
import { nodeType, PHONE_NUMBERS, valueLabel } from '../../core/schema.js';
import { checksOf } from './checks.js';
import { rackElevation } from './places.js';
import { sectionOf } from '../sections.js';
import { portShown } from '../state.js';

/** A section. It can take the keyboard when the button that was used in it has gone. */
const section = (title, body, aside) =>
  html`<section class="sheet" id="part-${slug(title)}" tabindex="-1" aria-label="${title}">
    <header class="sheet-head">
      <h2 class="eyebrow">${title}</h2>
      ${aside}
    </header>
    ${body}
  </section>`;

/**
 * Labels and values, one pair under another.
 * @param {ReturnType<typeof filledIn>} rows
 * @param {(row: {text: string, copied: boolean}) => any} [show]
 */
const pairs = (rows, show = ({ text }) => breakable(text)) =>
  rows.map(
    (row) =>
      html`<div>
        <dt>${row.label}</dt>
        <dd class="${row.mono ? 'mono' : ''}">${show(row)}</dd>
      </div>`,
  );

/** The numbers of the phones someone uses. Each leads to its phone, where it can be changed. */
function numbers(idx, person) {
  const phones = idx.phonesOf(person.id);
  return PHONE_NUMBERS.map(({ key, label }) => ({
    label,
    on: phones.filter(({ attrs }) => attrs[key]),
    key,
  }))
    .filter(({ on }) => on.length)
    .map(
      ({ label, on, key }) =>
        html`<div>
          <dt>${label}</dt>
          ${on.map(
            (phone) =>
              html`<dd>
                ${copyable(
                  phone.attrs[key],
                  html`<a class="link mono" href="${recordHref(phone.id)}" title="${phone.name}"
                    >${breakable(phone.attrs[key])}</a
                  >`,
                )}
                ${phones.length > 1 ? html`<span class="muted">${phone.name}</span>` : ''}
              </dd>`,
          )}
        </div>`,
    );
}

/** The filled-in fields of a record. A device's role is under its name already. */
function details(idx, node) {
  const rows = [
    ...(node.type === 'person' ? numbers(idx, node) : []),
    ...pairs(
      filledIn(idx.doc, node).filter(({ key }) => key !== 'role'),
      ({ text, copied }) => (copied ? copyable(text) : breakable(text)),
    ),
  ];
  return rows.length
    ? html`<dl class="facts">${rows}</dl>`
    : html`<p class="muted">Nothing recorded yet.</p>`;
}

function history(node) {
  const entries = [...node.history].reverse();
  return html`<ol class="timeline">
    ${entries.map(
      (entry) =>
        html`<li>
          <span>${entry.summary}</span
          ><time datetime="${entry.ts}" title="${entry.ts}">${ago(entry.ts)}</time>
        </li>`,
    )}
  </ol>`;
}

/* ---------- device ---------- */

function portState(idx, port) {
  if (idx.sources(port.id, 'terminated_at').length) return 'circuit';
  if (!idx.linkOf(port.id)) return 'free';
  return port.attrs.portMode === 'trunk' ? 'trunk' : 'cabled';
}

/** What a name can start with that only says it is a port, or how fast it is. */
const PORT_WORDS =
  /^(p|port|eth|ether|ethernet|gi|ge|gigabitethernet|te|tengigabitethernet|fa|fastethernet|xe)[\s\-/]*(?=\d)/i;

/**
 * What to write on each port of a device. In a row of them "12" says as much as "p12" does,
 * so such a word is left out, unless another port would then read the same.
 * @param {string[]} names
 * @returns {string[]}
 */
export function portLabels(names) {
  const words = names.map((name) => PORT_WORDS.exec(name)?.[0].toLowerCase() ?? '');
  const short = names.map((name, i) => name.slice(words[i].length));
  const once = (list, item) => list.indexOf(item) === list.lastIndexOf(item);
  return names.map((name, i) =>
    once(words, words[i]) || !once(short, short[i]) ? name : short[i],
  );
}

/** The most characters that a port on the faceplate makes room for. */
const LABEL_ROOM = 9;
const labelsOf = (ports) => portLabels(ports.map((port) => port.name));
const roomFor = (ports) =>
  Math.min(LABEL_ROOM, Math.max(0, ...labelsOf(ports).map((label) => label.length)));

/** With more ports than this, they and the details of one lie side by side across the page. */
const FEW_PORTS = 8;

/** How many colors there are to tell VLANs apart by. After that they come round again. */
const VLAN_TONES = 8;

/** The VLAN a port puts a device on. A trunk carries several, and is drawn as a trunk. */
const vlanOn = ({ attrs }) => (attrs.portMode === 'trunk' ? undefined : attrs.accessVlan);

/** Which color each VLAN of a site has: the same one on every device. */
export function vlanTones(idx) {
  const ids = new Set(idx.ofType('interface').map(vlanOn));
  for (const { attrs } of idx.ofType('prefix')) ids.add(attrs.vlanId);
  const inOrder = [...ids].filter(Boolean).sort((a, b) => a - b);
  return new Map(inOrder.map((id, at) => [id, (at % VLAN_TONES) + 1]));
}

/** What a VLAN is called under the ports: its number, and the network that is on it. */
function vlanName(idx, id) {
  const network = idx.ofType('prefix').find(({ attrs }) => attrs.vlanId === id);
  return network ? `VLAN ${id} ${network.attrs.description || network.name}` : `VLAN ${id}`;
}

function faceplate(idx, device, selectedId) {
  const ports = idx.portsOf(device.id);
  if (!ports.length)
    return html`<p class="muted">
      ${
        idx.connectionOf(device) === 'wireless'
          ? 'No ports, so this device counts as wireless. Add one if it is on a cable.'
          : 'This device has no ports yet. Add one to cable it to something.'
      }
    </p>`;
  const labels = labelsOf(ports);
  const tones = vlanTones(idx);
  const vlans = [...new Set(ports.map(vlanOn))].filter(Boolean).sort((a, b) => a - b);
  return html`<div class="faceplate" role="listbox" aria-label="Ports of ${device.name}">
      ${ports.map((port, i) => {
        const isStop = selectedId ? port.id === selectedId : i === 0;
        const state = portState(idx, port);
        const link = idx.linkOf(port.id);
        const goesTo = [
          link && `${link.device?.name ?? '?'} ${link.port.name}`,
          ...idx.sources(port.id, 'terminated_at').map((circuit) => circuit.name),
        ].filter(Boolean);
        const vlan = vlanOn(port);
        const on = vlan ? `, VLAN ${vlan}` : '';
        const title = goesTo.length
          ? `${port.name} → ${goesTo.join(', ')}${on}`
          : `${port.name}, free${on}`;
        return html`<button
          type="button"
          role="option"
          class="port port-${state} ${vlan ? `vlan-${tones.get(vlan)}` : ''}"
          aria-selected="${port.id === selectedId ? 'true' : 'false'}"
          tabindex="${isStop ? '0' : '-1'}"
          title="${title}"
          aria-label="${title}"
          data-action="select-port"
          data-id="${port.id}"
        >
          <span class="mid">${cut(labels[i], 4)}</span>
        </button>`;
      })}
    </div>
    ${legend([
      ['port-cabled', 'access'],
      ['port-trunk', 'trunk'],
      ['port-circuit', 'circuit'],
      ['port-free', 'free'],
    ])}
    ${vlans.length ? legend(vlans.map((id) => [`vlan-key vlan-${tones.get(id)}`, vlanName(idx, id)])) : ''}`;
}

function portPanel(idx, port) {
  if (!port)
    return html`<p class="muted screen-only">Select a port to see what it is cabled to.</p>`;
  const link = idx.linkOf(port.id);
  const circuits = idx.sources(port.id, 'terminated_at');
  const ips = idx.sources(port.id, 'assigned_to');
  const a = port.attrs;
  const trunk = a.portMode === 'trunk';
  const mode = trunk
    ? [
        'Trunk',
        a.nativeVlan && `native ${a.nativeVlan}`,
        a.allowedVlans && `allows ${a.allowedVlans}`,
      ]
    : ['Access', a.accessVlan && `VLAN ${a.accessVlan}`];
  // The heading and the first line say these already. Whatever else is filled in follows.
  const said = trunk ? ['nativeVlan', 'allowedVlans'] : ['accessVlan'];
  const rest = filledIn(idx.doc, port).filter(
    ({ key }) => !['stdName', 'portMode', ...said].includes(key),
  );
  const cable = link ? filledIn(idx.doc, link.edge) : [];
  return html`<div
    class="port-panel"
    id="part-port"
    tabindex="-1"
    role="group"
    aria-label="Port ${port.name}"
  >
    <header>
      <button
        type="button"
        class="btn btn-quiet icon-btn"
        data-action="select-port"
        data-id="${port.id}"
        aria-label="Close port details"
      >
        ${icon('close')}
      </button>
      <h3>
        ${port.name}
        ${a.stdName && a.stdName !== port.name ? html`<span class="mono muted">${a.stdName}</span>` : ''}
      </h3>
      ${button('Delete', 'delete', { id: port.id }, 'btn-quiet-danger', 'Delete port')}
      ${button('Edit', 'edit', { id: port.id }, '', 'Edit port')}
    </header>
    <header>
      <h4 class="eyebrow">Cabled to</h4>
      ${
        link
          ? html`${button('Unplug', 'unplug', { id: port.id }, 'btn-quiet')}
            ${button('Edit', 'edit-cable', { id: port.id }, '', 'Edit cable')}`
          : button('Connect', 'connect', { id: port.id })
      }
    </header>
    <div class="port-facts">
      ${
        link
          ? html`<p>
              ${recordLink(link.device)}
              <a class="link mono" href="${recordHref(link.port.id)}">${link.port.name}</a>
            </p>`
          : html`<p class="muted">Nothing</p>`
      }
      ${cable.length ? html`<dl class="facts facts-tight">${pairs(cable)}</dl>` : ''}
      <dl class="facts facts-tight port-own">
        ${circuits.map(
          (circuit) =>
            html`<div>
              <dt>Circuit</dt>
              <dd>${recordLink(circuit)}</dd>
            </div>`,
        )}
        <div>
          <dt>Mode</dt>
          <dd class="mono">${dotted(mode)}</dd>
        </div>
        ${
          ips.length
            ? html`<div>
                <dt>Address</dt>
                <dd class="mono">${listed(ips.map((ip) => recordLink(ip)))}</dd>
              </div>`
            : ''
        }
        ${pairs(rest)}
      </dl>
    </div>
  </div>`;
}

/** The stops on a way out, then the circuit it leaves by. With more than one, it is any of them. */
function pathList(idx, hops, lines) {
  const line = ({ circuit, port, device }, i) => {
    // The port recorded for a line can be the one its modem is plugged into.
    const owner = idx.ownerOf(port.id);
    const on = `on ${owner === device ? '' : `${owner.name} `}${port.name}`;
    const { bandwidth } = circuit.attrs;
    return html`${i > 0 && html`<div class="or">or</div>`}
      <div class="hop">
        <strong>${recordLink(circuit)}</strong>
        <span class="mono muted">${dotted([providerOf(circuit), bandwidth, on])}</span>
      </div>`;
  };
  return html`<ol class="path">
    ${hops.map((hop, i) => {
      const cable = hop.cable?.attrs || {};
      const via = [cable.jack && `jack ${cable.jack}`, cable.category, cable.length]
        .filter(Boolean)
        .join(' · ');
      const air = `wireless${hop.points > 1 ? `, by one of ${hop.points} access points` : ''}`;
      return html`<li>
        <div class="hop">
          <strong>${i === 0 ? hop.device.name : recordLink(hop.device)}</strong>
          <span class="mono muted">
            ${dotted([hop.inPort && `in ${hop.inPort.name}`, hop.outPort && `out ${hop.outPort.name}`])}
          </span>
        </div>
        ${hop.outPort ? html`<div class="cable-note">${via || 'cable'}</div>` : ''}
        ${hop.points ? html`<div class="cable-note">${air}</div>` : ''}
      </li>`;
    })}
    ${lines.length > 0 && html`<li>${lines.map(line)}</li>`}
  </ol>`;
}

const note = (text) => html`<p class="muted">${text}</p>`;

/** Things named in a sentence: "a", "a and b", "a, b and c". */
const listed = (items) =>
  items.map((item, i) => [i > 0 && (i === items.length - 1 ? ' and ' : ', '), item]);

/** "Fiber on Modem": circuits, and the devices they come in on. */
const landing = (lines) =>
  listed(lines.map(({ circuit, device }) => html`${recordLink(circuit)} on ${recordLink(device)}`));

/** "Fiber has no port recorded" */
const unported = (circuits) =>
  html`${listed(circuits.map((circuit) => recordLink(circuit)))}
  ${circuits.length > 1 ? 'have' : 'has'} no port recorded`;

/** Why a way out stops before it gets to a circuit, as part of a sentence. */
function gap({ lines, unplaced }) {
  const elsewhere = [...lines.values()].flat();
  if (!elsewhere.length && !unplaced.length) return 'no internet circuit is recorded';
  return [
    elsewhere.length > 0 && html`no cabling is recorded from here to ${landing(elsewhere)}`,
    elsewhere.length > 0 && unplaced.length > 0 && ', and ',
    unplaced.length > 0 && unported(unplaced),
  ];
}

function pathSection(idx, device) {
  const way = idx.wayOut();
  const { unplaced } = way;
  if (way.spare(device.id))
    return note(
      html`No internet circuit is recorded on this modem. If
      ${unplaced.length === 1 ? recordLink(unplaced[0]) : 'one'} lands here, edit the circuit to
      choose the port.`,
    );
  const hops = idx.pathToGateway(device.id);
  if (!hops)
    return note(
      idx.connectionOf(device) === 'wireless'
        ? 'This device is wireless. Its path shows once the site has a cabled access point or Wi-Fi router, or once the gateway of its network is assigned to a device.'
        : 'No cabled path from here to the internet.',
    );
  const end = hops.at(-1).device;
  const lines = way.lines.get(end.id) ?? [];
  const path = pathList(idx, hops, lines);
  if (!lines.length) {
    const next = unplaced.length
      ? `Edit ${unplaced.length > 1 ? 'each' : 'the'} circuit to choose the port it lands on.`
      : way.lines.size === 0 &&
        html`Add one under <a class="link" href="#/networks">Networks</a>, with the port it lands
          on.`;
    return html`${path} ${note(html`The path stops here because ${gap(way)}. ${next}`)}`;
  }
  const others = way.others(end.id);
  if (!others.length) return path;
  return html`${path}
  ${note(html`${landing(others)} also ${others.length > 1 ? 'connect' : 'connects'} the site.`)}`;
}

/** What to say when nothing depends on a device alone, if there is anything to say. */
function nothingLost(way, device) {
  const { recorded, unsure } = way.partOf(device.id);
  // For a PC, silence is enough. For what the site gets its internet through, it is not.
  if (!way.isEdge(device.id) || way.spare(device.id)) return null;
  if (unsure) return note(html`This cannot be worked out while ${gap(way)}.`);
  if (!recorded) return null;
  const others = way.lines.has(device.id) ? way.others(device.id) : [];
  return note(
    html`No other device loses its path to the internet.
    ${others.length > 0 && html`${landing(others)} still ${others.length > 1 ? 'connect' : 'connects'} the site.`}`,
  );
}

/** What could make a list of failures wrong, if anything. */
function caveat(way, device) {
  const { recorded, unsure } = way.partOf(device.id);
  const { unplaced } = way;
  if (unsure) return note(html`There may be more, because ${gap(way)}.`);
  if (!recorded || !unplaced.length || !way.isEdge(device.id)) return null;
  return note(
    html`${unported(unplaced)}, so ${unplaced.length > 1 ? 'they are' : 'it is'} not counted as a
    way out.`,
  );
}

function dependentsSection(idx, device) {
  const way = idx.wayOut();
  const lost = idx.dependentsOf(device.id);
  if (!lost.length) return nothingLost(way, device);
  const people = new Set(lost.map((dependent) => idx.userOf(dependent.id)?.name).filter(Boolean));
  const byRole = new Map();
  for (const dependent of lost) {
    const { label } = idx.role(dependent);
    byRole.set(label, (byRole.get(label) || 0) + 1);
  }
  const most = [...byRole].sort(([, a], [, b]) => b - a);
  return html`<p class="figure">
      ${plural(lost.length, 'device')}
      <span class="muted"
        >${people.size ? `used by ${plural(people.size, 'person', 'people')}` : ''}</span
      >
    </p>
    <p class="muted">${dotted(most.map(([label, count]) => counted(count, label)))}</p>
    <details id="lost">
      <summary class="screen-only">Show them</summary>
      <ul class="plain">
        ${lost.map((dependent) => html`<li>${recordLink(dependent)}</li>`)}
      </ul>
    </details>
    ${caveat(way, device)}`;
}

/** What a device has for an address, or where it gets one. */
function addressList(idx, device) {
  const ips = idx.ipsOf(device.id);
  const network = idx.target(device.id, 'leases_from');
  const isLeased = network || (!ips.length && device.attrs.ipAssignment === 'dhcp');
  return html`${
    ips.length
      ? html`<ul class="rows">
          ${ips.map((ip) => {
            const around = idx.prefixFor(ip.name);
            return html`<li>
              <div class="address">
                ${copyable(ip.name, html`<a class="link mono" href="${recordHref(ip.id)}">${ip.name}</a>`)}
                ${
                  around
                    ? html`<span class="muted mono">${around.name}</span>`
                    : html`<span class="muted">In no network</span>`
                }
              </div>
              ${button('Release', 'delete', { id: ip.id }, 'btn-quiet')}
            </li>`;
          })}
        </ul>`
      : ''
  }
  ${
    isLeased
      ? html`<p class="muted">
          Leases an address by
          DHCP${network ? html` from <a class="link mono" href="${recordHref(network.id)}">${network.name}</a>.` : '. Edit the device to choose its DHCP network.'}
        </p>`
      : ips.length
        ? ''
        : html`<p class="muted">No address recorded.</p>`
  }`;
}

function devicePage(ctx, device, portId) {
  const { idx } = ctx;
  const ports = idx.portsOf(device.id);
  const selected = ports.find((port) => port.id === portId) || null;
  const user = idx.userOf(device.id);
  const place = placeLinks(idx, device.id);
  const dependents = dependentsSection(idx, device);
  const across = ports.length > FEW_PORTS;
  const portsCard = section(
    'Ports',
    html`<div
      class="port-layout ${across ? 'port-layout-across' : ''}"
      style="--room:${roomFor(ports)}"
    >
      <div>${faceplate(idx, device, selected?.id)}</div>
      ${ports.length ? portPanel(idx, selected) : ''}
    </div>`,
    button('Add ports', 'add-ports', { id: device.id }),
  );
  return html`${across ? portsCard : ''}
    <div class="columns">
      <div>
        ${across ? '' : portsCard}
        ${section(
          'Path to the internet',
          pathSection(idx, device),
          html`<a class="link" href="#/map/${device.id}">Show on map</a>`,
        )}
        ${dependents ? section('If this fails', dependents) : ''}
      </div>
      <div>
        ${section(
          'Place',
          html`<dl class="facts facts-tight">
            <div>
              <dt>Location</dt>
              <dd>${place.length ? place : html`<span class="muted">Not placed</span>`}</dd>
            </div>
            <div>
              <dt>Used by</dt>
              <dd>
                ${user ? recordLink(user) : html`<span class="muted">Nobody in particular</span>`}
              </dd>
            </div>
          </dl>`,
        )}
        ${section(
          'Addresses',
          html`${addressList(idx, device)}
            <form class="inline-form" data-form="assign-ip" data-id="${device.id}">
              <label class="sr-only" for="assign-ip">Address</label>
              <input
                id="assign-ip"
                name="address"
                class="mono"
                placeholder="IP address"
                ${asTyped}
                aria-describedby="assign-ip-error"
                required
              />
              <button class="btn">Assign</button>
              <p id="assign-ip-error" class="form-error" role="alert"></p>
            </form>`,
        )}
        ${section('Details', details(idx, device))} ${section('History', history(device))}
      </div>
    </div>`;
}

/* ---------- network ---------- */

function addressMap(idx, prefix) {
  const cidr = parseCidr(prefix.name);
  if (!cidr || cidr.size > 1024) return '';
  const held = new Map(idx.membersOf(prefix.id).map((ip) => [ipToInt(ip.name), ip]));
  const pools = (prefix.attrs.dhcpRanges || []).map(parseRange).filter(Boolean);
  const gateway = ipToInt(prefix.attrs.gatewayIp);
  const cells = [];
  for (let address = cidr.net; address <= cidr.bcast; address++) {
    const last = address & 255;
    const ip = held.get(address);
    const reserved = cidr.bits < 31 && (address === cidr.net || address === cidr.bcast);
    const state = reserved
      ? 'reserved'
      : address === gateway
        ? 'gateway'
        : ip
          ? 'used'
          : pools.some(([a, b]) => address >= a && address <= b)
            ? 'pool'
            : 'free';
    const holder = ip ? idx.holderOf(ip.id) : null;
    const label = `.${last}${holder ? ` ${holder.name}` : state === 'pool' ? ' DHCP pool' : state === 'reserved' ? ' reserved' : ''}`;
    cells.push(
      ip
        ? html`<a
            class="cell cell-${state}"
            href="${recordHref(holder?.id ?? ip.id)}"
            title="${label}"
            tabindex="-1"
          ></a>`
        : html`<span class="cell cell-${state}" title="${label}"></span>`,
    );
  }
  // The table under it has the same addresses in words, and is easier to get around in.
  return html`<div
      class="address-map"
      style="--per-row:${cidr.size >= 64 ? 32 : 16}"
      aria-hidden="true"
    >
      ${cells}
    </div>
    ${legend([
      ['cell-used', 'assigned'],
      ['cell-gateway', 'gateway'],
      ['cell-pool', 'DHCP pool'],
      ['cell-free', 'free'],
    ])}`;
}

function addressTable({ idx, ui }, members) {
  const holder = (ip) => idx.holderOf(ip.id);
  const list = listOf(
    ui,
    'addresses',
    [
      {
        key: 'name',
        label: 'Address',
        class: 'mono',
        w: 'addr',
        fixed: true,
        value: ({ name }) => ipToInt(name),
        cell: ({ name }) => name,
      },
      {
        key: 'holder',
        label: 'Assigned to',
        fixed: true,
        value: (ip) => holder(ip)?.name,
        cell: (ip) => midLink(holder(ip)) || html`<span class="muted">Unassigned</span>`,
      },
      {
        key: 'role',
        label: 'Role',
        w: 'tag',
        min: 28,
        value: (ip) => holder(ip) && idx.role(holder(ip)).label,
        cell: (ip) => (holder(ip) ? roleTag(idx, holder(ip)) : ''),
      },
      {
        key: 'notes',
        label: 'Notes',
        min: 36,
        value: ({ attrs }) => attrs.notes,
        cell: ({ attrs }) =>
          attrs.notes ? html`<span title="${attrs.notes}">${attrs.notes}</span>` : '',
      },
    ],
    members,
  );
  return list.table(members, { rowHref: ({ id }) => recordHref(id) });
}

function prefixPage(ctx, prefix) {
  const { idx } = ctx;
  const members = idx.membersOf(prefix.id);
  const cidr = parseCidr(prefix.name);
  const leasing = idx.sources(prefix.id, 'leases_from').sort(byName);
  return html` ${section(
      'Addresses',
      html`<p class="figure">
          ${members.length}
          <span class="muted">of ${cidrHostCount(cidr).toLocaleString()} assigned</span>
        </p>
        ${addressMap(idx, prefix)} ${members.length ? addressTable(ctx, members) : ''}`,
    )}
    <div class="columns">
      <div>${section('Details', details(idx, prefix))}</div>
      <div>
        ${
          leasing.length
            ? section(
                'Leasing by DHCP',
                html`<ul class="plain">
                  ${leasing.map((device) => html`<li>${recordLink(device)}</li>`)}
                </ul>`,
              )
            : ''
        }
        ${section('History', history(prefix))}
      </div>
    </div>`;
}

/* ---------- other types ---------- */

/** @param {Partial<import('../table.js').Column>} last  what the page does not say already */
function deviceTable({ idx, ui }, devices, last) {
  const addresses = (device) => idx.ipsOf(device.id).map(({ name }) => name);
  const hasAddresses = devices.some((device) => addresses(device).length);
  const list = listOf(
    ui,
    'devices-here',
    [
      {
        key: 'name',
        label: 'Device',
        fixed: true,
        value: ({ name }) => name,
        cell: ({ name }) => mid(name),
      },
      {
        key: 'role',
        label: 'Role',
        w: 'tag',
        min: hasAddresses ? 28 : 0, // on a phone there is room for one of the two
        value: (device) => idx.role(device).label,
        cell: (device) => roleTag(idx, device),
      },
      {
        key: 'address',
        label: 'Address',
        class: 'mono',
        w: 'addr',
        value: (device) => ipToInt(addresses(device)[0]) ?? undefined,
        cell: (device) => addressCell(addresses(device)),
      },
      { ...last, min: 36, cell: (device) => mid(last.value(device)) },
    ],
    devices,
  );
  return list.table(devices, { rowHref: ({ id }) => recordHref(id) });
}

function locationPage(ctx, location) {
  const { idx } = ctx;
  const inside = idx.childrenOf(location.id);
  const of = (type) => inside.filter((node) => node.type === type).sort(byName);
  const racks = of('rack');
  const rackDevices = racks
    .flatMap((rack) => idx.mountedIn(rack.id).map((slot) => slot.node))
    .filter((node) => node.type === 'device');
  const devices = [...of('device'), ...rackDevices];
  const user = {
    key: 'user',
    label: 'Used by',
    value: (device) => idx.userOf(device.id)?.name,
  };
  return html` ${
      of('location').length
        ? section(
            'Inside',
            html`<ul class="chips">
              ${of('location').map((child) => html`<li>${recordLink(child)} <span class="muted">${locationTypeLabel(idx.doc, child.attrs.locationType)}</span></li>`)}
            </ul>`,
          )
        : ''
    }
    ${racks.length ? section('Racks', html`<div class="racks">${racks.map((rack) => rackElevation(idx, rack))}</div>`) : ''}
    ${section(
      'Devices here',
      devices.length
        ? deviceTable(ctx, devices, user)
        : html`<p class="muted">No devices are placed here.</p>`,
      button('Add device here', 'add', { type: 'device', place: `loc:${location.id}` }),
    )}
    ${
      of('person').length
        ? section(
            'People here',
            html`<ul class="chips">
              ${of('person').map((person) => html`<li>${recordLink(person)} <span class="muted">${person.attrs.title}</span></li>`)}
            </ul>`,
          )
        : ''
    }
    <div class="columns">
      <div>${section('Details', details(idx, location))}</div>
      <div>${section('History', history(location))}</div>
    </div>`;
}

function genericPage(ctx, node, extra) {
  return html`${extra}
    <div class="columns">
      <div>${section('Details', details(ctx.idx, node))}</div>
      <div>${section('History', history(node))}</div>
    </div>`;
}

function body(ctx, node, portId) {
  const { idx } = ctx;
  switch (node.type) {
    case 'device':
      return devicePage(ctx, node, portId);
    case 'prefix':
      return prefixPage(ctx, node);
    case 'location':
      return locationPage(ctx, node);
    case 'rack':
      return genericPage(
        ctx,
        node,
        section('Elevation', html`<div class="racks">${rackElevation(idx, node, true)}</div>`),
      );
    case 'person': {
      const devices = idx.devicesOf(node.id).sort(byName);
      const place = {
        key: 'place',
        label: 'Place',
        value: (device) => placeText(idx, device.id),
      };
      return genericPage(
        ctx,
        node,
        section(
          'Uses',
          devices.length
            ? deviceTable(ctx, devices, place)
            : html`<p class="muted">
                No devices are recorded for this person. Edit a device to choose them under Used by.
                The extension and DID of a phone then show here too.
              </p>`,
        ),
      );
    }
    case 'circuit': {
      const port = idx.target(node.id, 'terminated_at');
      return genericPage(
        ctx,
        node,
        section(
          'Terminates at',
          port
            ? html`<p>
                ${recordLink(idx.ownerOf(port.id))}
                <a class="link mono" href="${recordHref(port.id)}">${port.name}</a>
              </p>`
            : html`<p class="muted">
                Not recorded. Edit the circuit to choose the port it lands on.
              </p>`,
        ),
      );
    }
    case 'ip_address': {
      const holder = idx.holderOf(node.id);
      const network = idx.prefixFor(node.name);
      return genericPage(
        ctx,
        node,
        section(
          'Assignment',
          html`<dl class="facts facts-tight">
            <div>
              <dt>Network</dt>
              <dd>${network ? recordLink(network) : html`<span class="muted">None</span>`}</dd>
            </div>
            <div>
              <dt>Assigned to</dt>
              <dd>${holder ? recordLink(holder) : html`<span class="muted">Nothing</span>`}</dd>
            </div>
          </dl>`,
        ),
      );
    }
    default:
      return genericPage(ctx, node, '');
  }
}

function subtitle(idx, node) {
  if (node.type === 'device')
    return html`${roleTag(idx, node)} <span class="mono">${hostnameOf(node)}</span>`;
  if (node.type === 'location')
    return html`<span class="tag">${locationTypeLabel(idx.doc, node.attrs.locationType)}</span>
      ${placeLinks(idx, node.id)}`;
  if (node.type === 'prefix')
    return html`${node.attrs.vlanId ? html`<span class="tag tag-violet">VLAN ${node.attrs.vlanId}</span>` : ''}
    ${node.attrs.description}`;
  if (node.type === 'person')
    return [node.attrs.title, node.attrs.department].filter(Boolean).join(' · ');
  if (node.type === 'circuit')
    return [providerOf(node), valueLabel(node.attrs.circuitType), node.attrs.bandwidth]
      .filter(Boolean)
      .join(' · ');
  return html`${placeLinks(idx, node.id)}`;
}

export function recordPage(ctx, id) {
  const { idx, ui } = ctx;
  let node = idx.byId.get(id);
  if (!node)
    return html`<div class="page">
      <div class="empty">
        <h1>That record is gone</h1>
        <p>It may have been deleted or undone.</p>
        <a class="btn" href="#/">Back to overview</a>
      </div>
    </div>`;
  // A port has no page of its own: show its device, with the details of the port open.
  if (node.type === 'interface') node = idx.ownerOf(node.id);
  const { href, label } = sectionOf(node.type);
  const isAddress = Boolean(nodeType(node.type).nameRule);
  return html`<div class="page">
    ${pageHead(isAddress ? copyable(node.name) : node.name, {
      up: { href, label },
      mono: isAddress,
      sub: html`${node.type === 'device' ? '' : html`<span class="kind">${typeLabel(node)}</span>`}
      ${subtitle(idx, node)}`,
      actions: html`${node.type === 'device' ? button('Duplicate', 'duplicate', { id: node.id }, 'btn-quiet') : ''}
      ${button(node.type === 'ip_address' ? 'Release' : 'Delete', 'delete', { id: node.id }, 'btn-quiet-danger')}
      ${button(html`${icon('edit')}Edit`, 'edit', { id: node.id })}`,
    })}
    ${checksOf(idx, node)} ${body(ctx, node, portShown(idx, id, ui.port))}
  </div>`;
}
