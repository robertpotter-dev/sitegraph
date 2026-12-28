/**
 * Checks and history: what looks wrong in a site and what is still missing from it, what the app
 * makes sure of by itself, and what changed.
 */

import { html } from '../html.js';
import { ago, button, pageHead, plural, recordHref, recordLink } from '../parts.js';
import { freePorts } from '../forms.js';
import { titleOf } from '../sections.js';
import { advisories } from '../../core/advisories.js';
import { byName } from '../../core/graph.js';
import { HISTORY_CAP, LOG_CAP } from '../../core/schema.js';
import { listed } from '../../core/words.js';
import { UNDO_LIMIT } from '../../store/store.js';

/** @typedef {import('../../core/advisories.js').Advisory} Advisory */

const ONE_OF_TWO = 'Correct one of the two. If they are the same device, delete one.';

/** What can look wrong, by the code of its advisory: what it is called, and what to do about it. */
export const WRONG = {
  'device.cut-off': {
    title: 'Not cabled to the rest of the site',
    step: 'Connect its uplink: the port that goes to the core switch or the firewall. If that link is wireless, connect it too, and set the media of its port to Wireless.',
  },
  'device.gateway-role': {
    title: 'Gateways that are not a router',
    step: 'Change its role. A router with Wi-Fi built in is a Wi-Fi router.',
  },
  'duplicate.hostname': { title: 'Hostnames used twice', step: ONE_OF_TWO },
  'duplicate.mac': { title: 'MAC addresses used twice', step: ONE_OF_TWO },
  'duplicate.serial': { title: 'Serial numbers used twice', step: ONE_OF_TWO },
  'device.bad-mac': {
    title: 'MAC addresses that cannot be right',
    step: 'One has six pairs of digits, such as 00:1A:2B:3C:4D:5E.',
  },
  'device.other-vlan': {
    title: 'Devices and ports on different networks',
    step: 'Look up which of the two is right: the network of the device, or the VLAN of the port.',
  },
  'port.other-mode': {
    title: 'Ports with a VLAN from the other mode',
    step: 'Change the mode if the port is the other kind. If the mode is right, remove what is left over from the other one.',
  },
  'port.vlan-not-allowed': {
    title: 'Trunks that do not allow a VLAN that goes through them',
    step: 'Add the VLAN to what the trunk allows, or correct the VLAN of the port that the device is plugged into.',
  },
  'port.vlans-unreadable': {
    title: 'Allowed VLANs that cannot be read',
    step: 'Write numbers and ranges with commas between them, such as 10,20,30-40, or write all.',
  },
  'ip.in-range': {
    title: 'Fixed addresses that DHCP can give away',
    step: 'Reserve the address in DHCP and set IP assignment to DHCP reservation, or give the device an address outside of the DHCP range.',
  },
  'ip.no-network': {
    title: 'Addresses that fit no network',
    step: 'Add the network that the address is in, or correct the address.',
  },
  'ip.unusable': {
    title: 'Addresses that no device can have',
    step: 'Look the address up again. The first and the last one of a network are not for a device.',
  },
};

/** What a part of the page is called where nothing is wrong or missing in it any more. */
const SITE = { id: 'site', name: 'The site' };
const NOWHERE = { id: 'nowhere', name: 'No location yet' };

/**
 * What Checks lists.
 * @param {import('../../core/graph.js').Index} idx
 * @returns {{wrong: {code: string, title: string, step: string, list: Advisory[]}[],
 *   missing: {node?: object, gaps: Advisory[]}[], devices: number, complete: number}}
 *   what looks wrong by kind, and what is missing by record, which is none for the site itself
 */
export function findings(idx) {
  const all = advisories(idx);
  const wrong = Object.entries(WRONG)
    .map(([code, words]) => ({ code, ...words, list: all.filter((one) => one.code === code) }))
    .filter(({ list }) => list.length);
  const missing = new Map();
  for (const gap of all.filter(({ needs }) => needs)) {
    const { code, nodeId } = gap;
    const key = nodeId ?? code; // what the site as a whole needs is settled one by one
    if (!missing.has(key)) missing.set(key, { node: idx.byId.get(nodeId), gaps: [] });
    missing.get(key).gaps.push(gap);
  }
  const open = new Set(all.map(({ nodeId }) => nodeId));
  const devices = idx.ofType('device');
  const complete = devices.filter(({ id }) => !open.has(id)).length;
  return { wrong, missing: [...missing.values()], devices: devices.length, complete };
}

/** How something is settled without leaving the page: a button's label, its action and its data. */
function remedy(idx, { code, nodeId, needs, field }) {
  switch (code) {
    case 'site.address':
      return ['Fill in', 'edit-site', { field }];
    case 'site.network':
    case 'ip.no-network':
      return ['Add network', 'add', { type: 'prefix', stay: 'yes' }];
    case 'site.circuit':
      return ['Add circuit', 'add', { type: 'circuit', stay: 'yes' }];
    case 'prefix.gateway-unassigned':
    case 'ip.unassigned': {
      const { name, attrs } = idx.byId.get(nodeId);
      const address = attrs.gatewayIp ?? name;
      return idx.ofType('device').length
        ? ['Assign', 'assign', { address }]
        : ['Add router', 'add', { type: 'device', role: 'router', address, stay: 'yes' }];
    }
    case 'port.other-mode':
      return ['Remove', 'clear-other-mode', { id: nodeId }];
    case 'device.no-ports':
      return ['Add ports', 'add-ports', { id: nodeId }];
    case 'device.unconnected':
    case 'device.cut-off':
      return freePorts(idx, nodeId).length
        ? ['Connect', 'connect', { id: nodeId }]
        : ['Add ports', 'add-ports', { id: nodeId }];
    default:
      return field && [needs ? 'Fill in' : 'Edit', 'edit', { id: nodeId, field }];
  }
}

/** The button for that. With a keyboard, the one that comes next has the focus afterwards. */
function settle(idx, advisory) {
  const [label, action, data] = remedy(idx, advisory) || [];
  return (
    label &&
    button(label, action, { ...data, next: '' }, 'btn-quiet', `${label}: ${advisory.message}`)
  );
}

const needsOf = (gaps) => listed(gaps.map(({ needs }) => needs));

/** Everything that Checks has to say about a record, for the top of its own page. */
export function checksOf(idx, node) {
  const said = advisories(idx).filter(({ nodeId }) => nodeId === node.id);
  if (!said.length) return '';
  const gaps = said.filter(({ needs }) => needs);
  return html`<section class="sheet" id="part-checks" tabindex="-1" aria-label="Checks">
    <ul class="rows">
      ${said
        .filter(({ needs }) => !needs)
        .map((one) => html`<li><span>${one.message}</span> ${settle(idx, one)}</li>`)}
      ${
        gaps.length > 0 &&
        html`<li><span>Still needs ${needsOf(gaps)}</span> ${settle(idx, gaps[0])}</li>`
      }
    </ul>
  </section>`;
}

/** What is missing, with everything in one room together, in the order in which to go around. */
function byRoom(idx, missing) {
  const roomOf = (node) => {
    if (node?.type === 'rack') return NOWHERE;
    if (node?.type !== 'device') return SITE;
    // What someone carries around is where they are.
    const user = idx.userOf(node.id);
    return idx.placeOf(node.id).location ?? (user && idx.placeOf(user.id).location) ?? NOWHERE;
  };
  const rooms = new Map();
  for (const line of missing) {
    const room = roomOf(line.node);
    if (!rooms.has(room)) rooms.set(room, []);
    rooms.get(room).push(line);
  }
  const pathOf = (room) => idx.locationPath(room.id).map(({ name }) => name);
  const first = (room) => [NOWHERE, SITE].indexOf(room);
  // What the rest hangs from comes first in a room, since that is where their cables go.
  const rank = ({ node }) => (node?.type === 'device' ? idx.role(node).behavior.tier : -1);
  return [...rooms]
    .map(([room, lines]) => ({
      id: room.id,
      title: room.name,
      inside: pathOf(room).slice(0, -1),
      rank: first(room),
      lines:
        room === SITE ? lines : lines.sort((a, b) => rank(a) - rank(b) || byName(a.node, b.node)),
    }))
    .sort((a, b) => b.rank - a.rank || byName({ name: pathText(a) }, { name: pathText(b) }));
}
const pathText = ({ inside, title }) => [...inside, title].join(' › ');

/** With more in a group than this, it opens when someone asks for it. */
const FEW = 12;

/** A part of the page that lists what there is to do, in groups. */
const list = (id, title, intro, groups, aside) =>
  groups.length > 0 &&
  html`<section class="sheet" id="group-${id}" tabindex="-1" aria-label="${title}">
    <header class="sheet-head">
      <h2 class="eyebrow">${title}</h2>
      ${aside}
    </header>
    <p class="muted">${intro}</p>
    ${groups}
  </section>`;

const group = (route, id, title, count, body) =>
  html`<details class="group" id="group-${id}" ${count <= FEW || route.id === id ? 'open' : ''}>
    <summary>${title}<span class="count">${count}</span></summary>
    ${body}
  </details>`;

export function checksPage({ idx, route }) {
  const { wrong, missing, devices, complete } = findings(idx);
  return html`<div class="page">
    ${pageHead(titleOf('checks'))}
    ${list(
      'wrong',
      'Looks wrong',
      'Two things here cannot both be right, or the network would not work like this.',
      wrong.map(({ code, title, step, list: found }) =>
        group(
          route,
          code,
          title,
          found.length,
          html`<p class="hint">${step}</p>
            <ul class="rows">
              ${found.map(
                (one) =>
                  html`<li>
                    <a class="link" href="${recordHref(one.nodeId)}">${one.message}</a>
                    ${settle(idx, one)}
                  </li>`,
              )}
            </ul>`,
        ),
      ),
    )}
    ${list(
      'missing',
      'Still missing',
      'What someone will need later to find a device, to reach it or to get help with it. Whatever a device does not have, answer with none.',
      byRoom(idx, missing).map(({ id, title, inside, lines }) =>
        group(
          route,
          id,
          html`<span
            >${inside.map((name) => html`<span class="muted">${name} › </span>`)}${title}</span
          >`,
          lines.length,
          html`<ul class="rows">
            ${lines.map(
              ({ node, gaps }) =>
                html`<li>
                  <span
                    >${node ? recordLink(node) : 'The site'}
                    <span class="muted">needs ${needsOf(gaps)}</span></span
                  >
                  ${settle(idx, gaps[0])}
                </li>`,
            )}
          </ul>`,
        ),
      ),
      devices > 0 &&
        html`<span class="muted">${complete} of ${plural(devices, 'device')} complete</span>`,
    )}
    ${
      !wrong.length &&
      !missing.length &&
      html`<section class="sheet">
        <header class="sheet-head"><h2 class="eyebrow">Worth a look</h2></header>
        <p class="muted">Nothing looks wrong, and nothing is missing.</p>
      </section>`
    }
    <section class="sheet">
      <header class="sheet-head">
        <h2 class="eyebrow">Hard rules</h2>
        <span class="tag tag-green">All hold</span>
      </header>
      <p>
        Every change is checked against the hard rules before it is kept, so an open site always
        satisfies them: one cable per port, every port owned by one device, every address assigned
        once, no location inside itself, no two devices in one rack unit.
      </p>
    </section>
  </div>`;
}

export function historyPage({ idx, store }) {
  const log = [...idx.doc.meta.log].reverse();
  return html`<div class="page">
    ${pageHead(titleOf('history'))}
    <div class="columns">
      <section class="sheet">
        <header class="sheet-head"><h2 class="eyebrow">This session</h2></header>
        ${
          store.session.length
            ? html`<ol class="timeline">
                ${store.session.map((summary) => html`<li><span>${summary}</span></li>`)}
              </ol>`
            : html`<p class="muted">No changes yet.</p>`
        }
        <p class="hint">
          The last ${UNDO_LIMIT} changes can be undone, until the site is closed or this page is
          loaded again.
        </p>
      </section>
      <section class="sheet">
        <header class="sheet-head"><h2 class="eyebrow">Site log</h2></header>
        <ol class="timeline">
          ${log.map((entry) => html`<li><span>${entry.summary}</span><time datetime="${entry.ts}" title="${entry.ts}">${ago(entry.ts)}</time></li>`)}
        </ol>
        <p class="hint">
          The site log is saved in the file and keeps the last ${LOG_CAP} entries. Each record also
          keeps its own history, the last ${HISTORY_CAP} entries of it.
        </p>
      </section>
    </div>
  </div>`;
}
