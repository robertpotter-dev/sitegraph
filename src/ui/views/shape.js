/**
 * The drawing on Overview: the site as it hangs together, from the internet inward.
 *
 * A small site is drawn whole, a column for each step on the way in. A bigger one would end in
 * a column of a dozen switches, so there the drawing stops at what they all hang from. The
 * rest is listed by where it is: a card for each closet, a line for each switch in it.
 */

import { html } from '../html.js';
import { plural, providerOf, recordHref } from '../parts.js';
import { circuitsShown, spanningTree } from './map.js';
import { byName } from '../../core/graph.js';

/** The most that can be taken in at a glance: steps behind the internet, and boxes in each. */
const WHOLE = { steps: 6, boxes: 4 };

/** How far a line in a card can move in, for a switch that hangs from the one above it. */
const DEEPEST = 3;

/** Layer by layer, from the top down. */
function layersFrom(top, below) {
  const layers = [];
  for (let layer = top; layer.length; layer = layer.flatMap(below)) layers.push(layer);
  return layers;
}

/**
 * What a big site hangs from: where the internet comes in, the first firewall or router and the
 * first core switch behind it, and all that is on the way there. When those lead to a single
 * switch, that one is the core, whatever it is called.
 */
function spineOf(idx, { parent, backbone }, roots, kidsOf) {
  const { ends } = idx.wayOut();
  const is = (role) => (id) => idx.role(idx.byId.get(id)).chain.includes(role);
  const [isFirewall, isRouter, isCore] = ['firewall', 'router', 'core-switch'].map(is);
  const above = (id) => {
    const list = [];
    for (let at = parent.get(id); at; at = parent.get(at)) list.push(at);
    return list;
  };
  const leads = (id) =>
    (roots.includes(id) && ends.has(id)) ||
    (isFirewall(id) && !above(id).some(isFirewall)) ||
    (isRouter(id) && !above(id).some((other) => isFirewall(other) || isRouter(other))) ||
    (isCore(id) && !above(id).some(isCore));
  const spine = new Set([...backbone].filter(leads).flatMap((id) => [id, ...above(id)]));
  const next = spine.size ? [...spine].flatMap(kidsOf).filter((id) => !spine.has(id)) : roots;
  const only = [];
  for (let at = next; at.length === 1; at = kidsOf(at[0])) only.push(at[0]);
  if (only.length && kidsOf(only.at(-1)).length > 1) only.forEach((id) => spine.add(id));
  return spine;
}

/**
 * What goes where in the drawing.
 * @param {import('../../core/graph.js').Index} idx
 * @returns {{layers: string[][], closets: {place: any, within: string, rows: {id: string,
 *   depth: number, from: any}[]}[]}}
 *   `layers` are drawn as boxes, `closets` listed. `from` is what the line of a switch has to
 *   say about its uplink: the device at the other end, null when none is recorded, or
 *   undefined when the drawing shows it already
 */
export function shapeOf(idx) {
  const tree = spanningTree(idx);
  const kidsOf = (id) => tree.children.get(id).filter((kid) => tree.backbone.has(kid));
  const roots = tree.roots.filter((id) => tree.backbone.has(id));
  const layers = layersFrom(roots, kidsOf);
  // The drawing has one rule from each layer to the next. It is only true when all in a layer
  // hang from the same device, and all at the top from the internet.
  const { ends } = idx.wayOut();
  const isTrue = (layer) =>
    new Set(layer.map((id) => tree.parent.get(id))).size === 1 &&
    (layer !== roots || roots.length === 1 || roots.every((id) => ends.has(id)));
  if (
    layers.length <= WHOLE.steps &&
    layers.every((layer) => layer.length <= WHOLE.boxes && isTrue(layer))
  )
    return { layers, closets: [] };

  const spine = spineOf(idx, tree, roots, kidsOf);
  const rest = layers.flat().filter((id) => !spine.has(id));
  const placeOf = (id) => {
    const { location, rack } = idx.placeOf(id);
    return location ?? rack;
  };
  const home = new Map(rest.map((id) => [id, placeOf(id)]));

  // When nearly all of them hang from one device, that goes without saying.
  const uplinks = rest.map((id) => tree.parent.get(id)).filter((id) => spine.has(id));
  const usual = uplinks.find(
    (id) => uplinks.filter((other) => other === id).length > uplinks.length * 0.75,
  );

  const groups = new Map();
  for (const id of rest) groups.set(home.get(id), [...(groups.get(home.get(id)) ?? []), id]);
  const spinePlaces = new Set([...spine].map(placeOf));
  const closets = [...groups].map(([place, ids]) => {
    const isHere = (id) => ids.includes(id);
    const named = (list) => list.sort((a, b) => byName(idx.byId.get(a), idx.byId.get(b)));
    const lines = (list, depth) =>
      named(list).flatMap((id) => {
        const up = tree.parent.get(id);
        const isShown = depth ? depth <= DEEPEST : up && up === usual;
        const from = isShown ? undefined : up ? idx.byId.get(up) : null;
        const line = { id, depth: Math.min(depth, DEEPEST), from };
        return [line, ...lines(kidsOf(id).filter(isHere), depth + 1)];
      });
    const path = place?.type === 'location' ? idx.locationPath(place.id).slice(0, -1) : [];
    return {
      place,
      within: path.map(({ name }) => name).join(' › '),
      rows: lines(
        ids.filter((id) => !isHere(tree.parent.get(id))),
        0,
      ),
    };
  });
  // The closet that the spine is in comes first, and what has no place last.
  const rank = ({ place }) => (!place ? 2 : spinePlaces.has(place) ? 0 : 1);
  closets.sort((a, b) => rank(a) - rank(b) || byName(a.place, b.place));
  return {
    layers: layersFrom(
      roots.filter((id) => spine.has(id)),
      (id) => kidsOf(id).filter((kid) => spine.has(kid)),
    ),
    closets,
  };
}

/** What the drawing says about one device. */
function factsOn(idx) {
  const { children } = spanningTree(idx);
  const way = idx.wayOut();
  const behind = (id) => children.get(id).reduce((sum, kid) => sum + 1 + behind(kid), 0);
  return (id) => {
    const ports = idx.portsOf(id);
    const used = ports.filter((port) => idx.inUse(port.id)).length;
    const { ends, unsure } = way.partOf(id);
    /** What relies on a device. The number is the one under "If this fails" on its own page. */
    const reliance = () => {
      // With no way out to lose, all there is to go by is what is cabled beneath it.
      if (!ends.length) return `${plural(behind(id), 'device')} behind it`;
      const count = idx.dependentsOf(id).length;
      if (!count) return unsure ? 'Not clear what relies on it' : 'Nothing relies on it alone';
      return `${unsure ? 'At least ' : ''}${plural(count, 'device')} ${count === 1 ? 'relies' : 'rely'} on it`;
    };
    return { device: idx.byId.get(id), total: ports.length, used, reliance: reliance() };
  };
}

const meter = ({ used, total }) =>
  html`<span class="meter" aria-hidden="true"
    ><span style="width:${total ? Math.round((used / total) * 100) : 0}%"></span
  ></span>`;

/** The circuits, in the order of the boxes and the ports they are on, the same as on the map. */
function sources(idx, layers) {
  const on = new Map(); // circuit → the id of the device it is on
  for (const [id, shown] of circuitsShown(idx)) for (const circuit of shown) on.set(circuit, id);
  const drawn = layers.flat();
  const place = (circuit) => {
    const at = drawn.indexOf(on.get(circuit));
    return at < 0 ? drawn.length : at;
  };
  const circuits = [...new Set([...on.keys(), ...idx.ofType('circuit')])];
  circuits.sort((a, b) => place(a) - place(b));
  if (!circuits.length)
    return html`<span class="shape-box shape-source"><strong>Internet</strong></span>`;
  return circuits.map(
    (circuit) =>
      html`<a class="shape-box shape-source" href="${recordHref(circuit.id)}">
        <strong>${circuit.name}</strong>
        <span class="muted">${providerOf(circuit) || 'Circuit'}</span>
        <span class="muted"
          >${on.has(circuit) ? `On ${idx.byId.get(on.get(circuit)).name}` : 'No port recorded'}</span
        >
      </a>`,
  );
}

function closet({ place, within, rows }, facts, showWithin) {
  const lines = rows.map((row) => ({ ...row, ...facts(row.id) }));
  const free = lines.reduce((sum, { used, total }) => sum + total - used, 0);
  return html`<section class="closet">
    <header>
      <h2>
        ${place ? html`<a class="link" href="${recordHref(place.id)}">${place.name}</a>` : 'No place recorded'}
        ${showWithin && within ? html`<span class="muted">in ${within}</span>` : ''}
      </h2>
      <span class="muted">${plural(free, 'port')} free</span>
    </header>
    <ul>
      ${lines.map(({ id, depth, from, device, used, total, reliance }) => {
        const uplink =
          from === undefined ? '' : from ? `Uplink to ${from.name}` : 'No uplink recorded';
        return html`<li style="--depth:${depth}">
          <a class="closet-row" href="${recordHref(id)}">
            <strong>${device.name}</strong>
            <span class="mono" title="${used} of ${plural(total, 'port')} used"
              ><span aria-hidden="true">${used}/${total}</span
              ><span class="sr-only">${used} of ${plural(total, 'port')} used</span></span
            >
            <span class="muted">${[uplink, reliance].filter(Boolean).join(' · ')}</span>
            ${meter({ used, total })}
          </a>
        </li>`;
      })}
    </ul>
  </section>`;
}

export function siteShape(idx) {
  const { layers, closets } = shapeOf(idx);
  if (!layers.length && !closets.length) return '';
  const facts = factsOn(idx);
  const box = (id) => {
    const { device, used, total, reliance } = facts(id);
    return html`<a class="shape-box" href="${recordHref(id)}">
      <strong>${device.name}</strong>
      <span class="muted">${used} of ${plural(total, 'port')} used</span>
      <span class="muted">${reliance}</span>
      ${meter({ used, total })}
    </a>`;
  };
  const showWithin = new Set(closets.map(({ within }) => within)).size > 1;
  return html`<section class="shape-fit" aria-label="How the site is connected">
    <div class="shape">
      <div class="shape-layer">${sources(idx, layers)}</div>
      ${layers.map((layer) => html`<div class="shape-layer">${layer.map(box)}</div>`)}
    </div>
    ${closets.length ? html`<div class="closets">${closets.map((each) => closet(each, facts, showWithin))}</div>` : ''}
  </section>`;
}
