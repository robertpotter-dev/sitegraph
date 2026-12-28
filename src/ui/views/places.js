/** Places: the location tree, rack elevations, and whatever has not been placed yet. */

import { html } from '../html.js';
import { empty, midLink, pageHead, plural, recordHref, recordLink } from '../parts.js';
import { titleOf } from '../sections.js';
import { byName } from '../../core/graph.js';
import { locationTypeLabel } from '../../core/roles.js';

/**
 * A rack drawn from the top unit down. Runs of empty units collapse into one row, so a
 * 42U rack with three devices stays readable.
 * @param {boolean} [isOwn]  it is on the page of the rack, which has said its name already
 */
export function rackElevation(idx, rack, isOwn = false) {
  const height = rack.attrs.heightU;
  const slots = new Map();
  const loose = [];
  for (const slot of idx.mountedIn(rack.id)) {
    if (Number.isInteger(slot.rackU)) slots.set(slot.rackU, slot.node);
    else loose.push(slot.node);
  }
  const rows = [];
  let emptyFrom = null;
  const flush = (to) => {
    if (emptyFrom === null) return;
    const label = emptyFrom === to ? `U${to}` : `U${emptyFrom}–U${to}`;
    rows.push(
      html`<li class="unit unit-empty"><span class="mono">${label}</span><span>empty</span></li>`,
    );
    emptyFrom = null;
  };
  for (let unit = height; unit >= 1; unit--) {
    const node = slots.get(unit);
    if (!node) {
      emptyFrom ??= unit;
      if (unit === 1) flush(1);
      continue;
    }
    flush(unit + 1);
    rows.push(html`<li class="unit"><span class="mono">U${unit}</span>${midLink(node)}</li>`);
  }
  return html`<figure class="rack">
    ${
      !isOwn &&
      html`<figcaption>${recordLink(rack)} <span class="muted mono">${height}U</span></figcaption>`
    }
    <ol>
      ${rows}
    </ol>
    ${
      loose.length
        ? html`<p class="muted">
            No unit recorded: ${loose.map((node, i) => html`${i ? ', ' : ''}${recordLink(node)}`)}
          </p>`
        : ''
    }
  </figure>`;
}

function tree(idx, location) {
  const inside = idx.childrenOf(location.id);
  const children = inside.filter((node) => node.type === 'location').sort(byName);
  const racks = inside.filter((node) => node.type === 'rack');
  const devices =
    inside.filter((node) => node.type === 'device').length +
    racks.reduce((sum, rack) => sum + idx.mountedIn(rack.id).length, 0);
  const people = inside.filter((node) => node.type === 'person').length;
  const counts = [
    devices && plural(devices, 'device'),
    racks.length && plural(racks.length, 'rack'),
    people && plural(people, 'person', 'people'),
  ].filter(Boolean);
  return html`<li>
    <a class="tree-row" href="${recordHref(location.id)}">
      <span class="tree-name">${location.name}</span>
      <span class="tag">${locationTypeLabel(idx.doc, location.attrs.locationType)}</span>
      <span class="muted">${counts.join(' · ')}</span>
    </a>
    ${
      children.length
        ? html`<ul>
            ${children.map((child) => tree(idx, child))}
          </ul>`
        : ''
    }
  </li>`;
}

export function placesPage({ idx }) {
  const locations = idx.ofType('location');
  const roots = locations.filter((location) => !idx.target(location.id, 'located_in')).sort(byName);
  const racks = idx.ofType('rack').sort(byName);
  const unplaced = [...idx.ofType('device'), ...racks, ...idx.ofType('patch_panel')].filter(
    (node) => {
      const place = idx.placeOf(node.id);
      return !place.location && !place.rack;
    },
  );
  return html`<div class="page">
    ${pageHead(titleOf('places'))}
    ${
      locations.length
        ? html`<section class="sheet">
            <ul class="tree">
              ${roots.map((root) => tree(idx, root))}
            </ul>
          </section>`
        : empty(
            'Start with the building',
            'Locations nest: a building holds rooms, a room holds racks. Devices are placed in either.',
            html`<button
              type="button"
              class="btn btn-primary"
              data-action="add"
              data-type="location"
            >
              Add location
            </button>`,
          )
    }
    ${
      racks.length
        ? html`<section class="sheet">
            <header class="sheet-head"><h2 class="eyebrow">Racks</h2></header>
            <div class="racks">${racks.map((rack) => rackElevation(idx, rack))}</div>
          </section>`
        : ''
    }
    ${
      unplaced.length
        ? html`<section class="sheet">
            <header class="sheet-head"><h2 class="eyebrow">Not placed yet</h2></header>
            <ul class="chips">
              ${unplaced.map((node) => html`<li>${recordLink(node)}</li>`)}
            </ul>
          </section>`
        : ''
    }
  </div>`;
}
