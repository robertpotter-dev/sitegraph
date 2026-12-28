/**
 * The map: the site drawn as it is cabled, from the internet edge inward.
 *
 * The layout is a plain tree, computed here with no library. The devices the internet comes
 * in on are the top row; every other device hangs from the next stop on its way out.
 * Devices with nothing beneath them (most endpoints) are packed into a compact block under
 * their switch, so a 48-port switch does not become a 48-column drawing. The same site
 * always produces the same picture.
 */

import { html } from '../html.js';
import { empty, endingOf, icon, pageHead, recordHref } from '../parts.js';
import { titleOf } from '../sections.js';
import { pressed } from '../shortcuts.js';
import { byName, byRange } from '../../core/graph.js';

const NODE = { w: 176, h: 48 };
const CHIP = { w: 150, h: 26, gap: 5 };
const GAP = { x: 28, y: 44 };
const CHAIN_INSET = 14;
/** The width of a letter in the name of a circuit. */
const LETTER = 7.35;
/** How near to the edge of the map a name can come. */
const EDGE = 8;
/** So many devices go under each other before a second column is worth it. */
const COLUMN = 6;
/** The map is made to fit a window that is half as wide again as it is high. */
const WINDOW = 1.5;
/** As a part of its own size, the smallest that the map can be read at. */
export const LEGIBLE = 0.85;

/**
 * Spanning tree of the cabled devices: Maps of device id → child ids and → parent id, plus
 * the roots, in the order they are drawn. A tree has one way to each device, so where the
 * internet comes in on several, `joins` lists the cables it leaves out: from a root, to an
 * earlier root or to a device right beneath one. The `backbone` is what the site hangs from:
 * the ways in, the first firewall or router behind them, network gear with something behind it,
 * and all that leads there, whatever kind of device that is.
 */
export function spanningTree(idx) {
  const { ends, lines, outermost, isNext, partOf } = idx.wayOut();
  const devices = idx.ofType('device');
  const tier = (device) => idx.role(device).behavior.tier ?? 4;
  const byRank = (a, b) => tier(a) - tier(b) || byName(a, b);
  const ranked = [...devices].sort(byRank);
  const isCabled = (id) => idx.neighbors(id).length > 0;
  const isOn = (id) => isCabled(id) || lines.has(id); // a router can have all the rest on Wi-Fi

  /**
   * Device id → the one it hangs from, for all that is cabled to a top row. What goes out by
   * that row hangs from the next stop on its way; the rest from whatever it is cabled to.
   */
  const hang = (top) => {
    const parent = new Map(top.map((id) => [id, undefined]));
    for (const isBeneath of [isNext, () => true])
      // What is added on the way gets its turn as well.
      for (const id of parent.keys()) {
        const kids = idx
          .neighbors(id)
          .map(({ device }) => device)
          .filter((device) => !parent.has(device.id) && isBeneath(device.id, id));
        for (const kid of kids.sort(byRank)) parent.set(kid.id, id);
      }
    return parent;
  };
  const joinsIn = (top, parent) =>
    top.flatMap((from, i) => {
      const near = new Set(idx.neighbors(from).map(({ device }) => device.id));
      const isClose = (to) => (parent.get(to) ? top.includes(parent.get(to)) : top.indexOf(to) < i);
      return [...near]
        .filter((to) => parent.get(to) !== from && isClose(to))
        .map((to) => ({ from, to }));
    });
  /**
   * The ways into a part that go in the top row: the one that most devices go out by, and any
   * that a line can be drawn from to what is there. Another, such as a backup modem on a
   * switch behind the firewall, hangs from what it is plugged into.
   */
  const topRow = (ways) => {
    if (ways.length < 2) return ways;
    const parent = hang(ways);
    const root = new Map();
    for (const [id, above] of parent) root.set(id, above ? root.get(above) : id);
    const count = (way) => [...root.values()].filter((id) => id === way).length;
    const [main] = [...ways].sort((a, b) => count(b) - count(a));
    const joined = joinsIn(ways, parent).map(({ from, to }) => [from, root.get(to)]);
    const row = new Set([main]);
    for (const id of row)
      for (const pair of joined) if (pair.includes(id)) for (const way of pair) row.add(way);
    return ways.filter((id) => row.has(id));
  };

  const children = new Map(devices.map(({ id }) => [id, []]));
  const parent = new Map();
  const roots = [];
  const joins = [];
  const grow = (top) => {
    const tree = hang(top);
    for (const [id, above] of tree) {
      parent.set(id, above);
      if (above) children.get(above).push(id);
    }
    const hasKids = (id) => children.get(id).length > 0;
    const row = [...top.filter(hasKids), ...top.filter((id) => !hasKids(id))];
    roots.push(...row);
    joins.push(...joinsIn(row, tree));
  };
  // A modem with no circuit and no cable is only a guess at a way in, so it goes to the tray.
  const isWay = (device) => ends.has(device.id) && (isOn(device.id) || idx.isGateway(device));
  const ways = ranked.filter(isWay).map(({ id }) => id);
  for (const id of ways)
    if (!parent.has(id)) grow(topRow(ways.filter((other) => partOf(other) === partOf(id))));
  // Islands with no way in still deserve a drawing; isolated devices go to the tray.
  const loose = [];
  for (const device of ranked) {
    if (parent.has(device.id)) continue;
    if (isCabled(device.id)) grow([device.id]);
    else loose.push(device);
  }
  const backbone = new Set();
  const carriers = [...children.keys()].filter((id) => isGear(idx, id) && children.get(id).length);
  for (const id of [...ends, ...outermost, ...carriers])
    for (let at = isOn(id) ? id : undefined; at; at = parent.get(at)) backbone.add(at);
  return { children, parent, roots, loose, joins, backbone };
}

const isGear = (idx, id) => idx.role(idx.byId.get(id)).class === 'infrastructure';

/** Measure a subtree, then place it. Returns the drawn size. */
function layout(tree, id, x, y, out) {
  const kids = tree.children.get(id);
  // The backbone gets a box for each device, and so does what a join or the name of a circuit is
  // drawn to. Everything else is packed into the block under this device: an endpoint, plus
  // whatever is daisy-chained behind it (a PC plugged into a desk phone), drawn as an indented
  // stack.
  const isBranch = (kid) => tree.boxed.has(kid);
  const branches = kids.filter(isBranch);
  const chain = (kid, depth) => [
    { id: kid, depth },
    ...tree.children.get(kid).flatMap((child) => chain(child, depth + 1)),
  ];
  const stacks = kids.filter((kid) => !isBranch(kid)).map((kid) => chain(kid, 0));
  const total = stacks.reduce((sum, stack) => sum + stack.length, 0);
  const columns = Math.min(out.mostColumns, Math.ceil(total / COLUMN));
  // Fill column by column, never splitting a stack, keeping the columns about level.
  const target = columns ? Math.ceil(total / columns) : 0;
  const chips = [];
  let column = 0;
  let row = 0;
  let rows = 0;
  for (const stack of stacks) {
    if (row > 0 && row + stack.length > target && column < columns - 1) {
      column += 1;
      row = 0;
    }
    for (const entry of stack) chips.push({ ...entry, column, row: row++ });
    rows = Math.max(rows, row);
  }
  const used = chips.length ? column + 1 : 0;
  const block = {
    w: used ? used * CHIP.w + (used - 1) * CHIP.gap + 16 : 0,
    h: rows ? rows * CHIP.h + (rows - 1) * CHIP.gap + 16 : 0,
  };
  const rowY = y + NODE.h + GAP.y;
  // On its own, a block that is narrower than the box above it goes under the middle of that.
  let cursor = x + (branches.length ? 0 : Math.max(0, (NODE.w - block.w) / 2));
  let tallest = block.h;
  const anchors = [];
  if (used) {
    out.blocks.push({ x: cursor, y: rowY, ...block, chips });
    anchors.push(cursor + block.w / 2);
    cursor += block.w + GAP.x;
  }
  for (const branch of branches) {
    const size = layout(tree, branch, cursor, rowY, out);
    anchors.push(size.center);
    tallest = Math.max(tallest, size.h);
    cursor += size.w + GAP.x;
  }
  const width = Math.max(NODE.w, cursor - x - (kids.length ? GAP.x : 0));
  const center = anchors.length ? (Math.min(...anchors) + Math.max(...anchors)) / 2 : x + width / 2;
  const nodeX = Math.min(Math.max(center, x + NODE.w / 2), x + width - NODE.w / 2);
  out.nodes.push({ id, x: nodeX - NODE.w / 2, y });
  for (const anchor of anchors) out.links.push({ x1: nodeX, y1: y + NODE.h, x2: anchor, y2: rowY });
  return { w: width, h: NODE.h + (kids.length ? GAP.y + tallest : 0), center: nodeX };
}

const clip = (text, max) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

/** About how wide some text is, as so many times its size: near enough to tell what fits. */
const widthOf = (text) =>
  [...text].reduce((sum, letter) => {
    if (/[mwMW@…]/.test(letter)) return sum + 0.9;
    if (/[\sfijlrtI.,:;'|!()-]/.test(letter)) return sum + 0.34;
    return sum + (/[A-Z0-9]/.test(letter) ? 0.67 : 0.58);
  }, 0);

/**
 * A name that is too wide loses its middle: what tells "Switch 1" from "Switch 2" is at the end.
 * @param {string} name
 * @param {number} room  as so many times the size of the text
 */
export function clipName(name, room) {
  if (widthOf(name) <= room) return name;
  const end = `…${name.slice(endingOf(name))}`;
  let start = name.slice(0, endingOf(name));
  while (start && widthOf(start + end) > room) start = start.slice(0, -1).trimEnd();
  return start + end;
}

/**
 * How large the map is drawn. To begin with, it is as wide as the page, within the sizes that
 * can be read well: a bigger site goes on past the edge, a small one is not blown up. 'fit' is
 * all of it at once, however small that makes it.
 * @param {number|'fit'|null} [zoom]
 * @param {number} width  of the drawing
 */
export function mapSize(zoom, width) {
  const most = `max-width:${Math.round(width * 1.25)}px`;
  if (zoom === 'fit') return `width:100%;height:100%;${most}`;
  if (zoom) return `width:${Math.round(width * zoom)}px`;
  return `width:100%;min-width:${Math.round(width * LEGIBLE)}px;${most}`;
}

/** The button between smaller and larger goes to all of the map, and back. */
export const fitLabel = (zoom) => (zoom === 'fit' ? '100%' : 'Fit');

function tone(idx, device) {
  const role = idx.role(device);
  return role.behavior.gateway
    ? 'red'
    : role.behavior.generatesPorts
      ? 'amber'
      : role.class === 'infrastructure'
        ? 'violet'
        : 'blue';
}

/** Device id → the circuits to show on it. A line shows on the device it comes in on. */
export function circuitsShown(idx) {
  const lines = [...idx.wayOut().lines.values()].flat();
  const shown = new Map();
  for (const holder of idx.ofType('device'))
    for (const { circuit } of idx.circuitsAt(holder.id)) {
      const { id } = lines.find((line) => line.circuit === circuit)?.device ?? holder;
      shown.set(id, [...(shown.get(id) ?? []), circuit]);
    }
  return shown;
}

/**
 * The lines to draw for the joins, as one path for each root they start from. To the box
 * beside it, a join goes straight across. To any other it goes down and along, above the
 * links of the tree, and ends to the right of the link that box already has.
 */
function joinPaths({ roots, children, joins }, { nodes, links }) {
  if (!joins.length) return [];
  const boxes = new Map(nodes.map((node) => [node.id, node]));
  const bottom = boxes.get(roots[0]).y + NODE.h; // of the top row
  const isBeside = ({ from, to }) => roots[roots.indexOf(from) - 1] === to;
  const bent = joins.filter((join) => !isBeside(join));
  const starts = roots.filter((root) => bent.some(({ from }) => from === root));
  // So that no two run into one, the joins of each root go along at a height of their own, and
  // each upright under the top row has a place of its own.
  const height = (id) =>
    bottom + Math.round(((GAP.y / 2) * (starts.indexOf(id) + 1)) / (starts.length + 1));
  const start = (id) => boxes.get(id).x + NODE.w / (children.get(id).length ? 4 : 2);
  const taken = [
    ...links.filter(({ y1 }) => y1 === bottom).flatMap(({ x1, x2 }) => [x1, x2]),
    ...starts.map(start),
  ];
  const free = (x) => {
    while (taken.some((other) => Math.abs(other - x) < 8)) x += 8;
    taken.push(x);
    return x;
  };
  const line = (join) => {
    const [a, b] = [boxes.get(join.from), boxes.get(join.to)];
    if (isBeside(join)) return `M${a.x} ${a.y + NODE.h / 2}H${b.x + NODE.w}`;
    const end = free(b.x + NODE.w / 2 + 24);
    return `M${start(join.from)} ${bottom}V${height(join.from)}H${end}V${Math.max(b.y, bottom)}`;
  };
  return roots
    .map((root) =>
      joins
        .filter(({ from }) => from === root)
        .map(line)
        .join(''),
    )
    .filter(Boolean);
}

/**
 * The map, worked out once for each state of the site: how large it is, the devices that have a
 * box of their own, and the shapes to draw, on the page and on paper alike.
 */
const DRAWN = new WeakMap();
export function drawing(idx) {
  if (!DRAWN.has(idx)) {
    const { partOf } = idx.wayOut();
    const circuits = circuitsShown(idx);
    const found = spanningTree(idx);
    const tree = { ...found, boxed: new Set(found.backbone) };
    for (const { to } of tree.joins) tree.boxed.add(to);
    for (const id of circuits.keys()) {
      if (!isGear(idx, id)) continue;
      // A block has no room for a box, so whatever this hangs from needs one as well.
      for (let at = id; at; at = tree.parent.get(at)) tree.boxed.add(at);
    }
    // With few switches, wide blocks beneath them fill the window. With many, tall ones do.
    const ways = [1, 2, 3, 4, 5, 6].map((mostColumns) => arrange(tree, partOf, mostColumns));
    const size = ({ x, height }) => Math.max(x / WINDOW, height);
    const best = ways.reduce((a, b) => (size(b) < size(a) ? b : a));
    DRAWN.set(idx, { tree, boxes: best.out.nodes, ...shapesOf(idx, tree, circuits, best) });
  }
  return DRAWN.get(idx);
}

/** Place every tree, side by side, with no more than so many columns in a block. */
function arrange(tree, partOf, mostColumns) {
  const out = { mostColumns, nodes: [], links: [], blocks: [] };
  let x = 24;
  let height = 0;
  let last; // the root before this one, and the right-hand edge of its box
  for (const root of tree.roots) {
    // With nothing beneath it, a root needs no space of its own: it goes beside the last.
    if (!tree.children.get(root).length && last && partOf(root) === partOf(last.root)) {
      out.nodes.push({ id: root, x: last.right + GAP.x, y: 64 });
      last = { root, right: last.right + GAP.x + NODE.w };
      x = Math.max(x, last.right + GAP.x * 2);
      continue;
    }
    const size = layout(tree, root, x, 64, out);
    last = { root, right: size.center + NODE.w / 2 };
    x += size.w + GAP.x * 2;
    height = Math.max(height, size.h);
  }
  return { out, x, height };
}

/* What the map is made of. Each part says how it looks: `link` is .map-link in app.css, and
   LOOKS.link in the PDF. */
const line = (look, d) => ({ look, d });
const box = (look, x, y, w, h, r) => ({ look, x, y, w, h, r });
const dot = (look, x, y, r) => ({ look, x, y, r });
const words = (look, x, y, text, anchor = 'start') => ({ look, x, y, text, anchor });

/**
 * What has no cable goes under the drawing, each kind by itself: what is wireless, by network,
 * then what should have a cable, then what is on no network either.
 * @returns {{title: string, devices: any[]}[]}
 */
function traysOf(idx, loose) {
  const on = (connection) => loose.filter((device) => idx.connectionOf(device) === connection);
  const wireless = on('wireless');
  const networkOf = new Map(wireless.map((device) => [device, idx.networksOf(device.id)[0]]));
  const networks = [...new Set(networkOf.values())];
  const known = networks.filter(Boolean).sort(byRange);
  return [
    ...[...known, ...networks.filter((network) => !network)].map((network) => ({
      title: ['Wireless', network?.attrs.description, network?.name].filter(Boolean).join(' · '),
      devices: wireless.filter((device) => networkOf.get(device) === network),
    })),
    { title: 'Not cabled', devices: on('unplugged') },
    { title: 'No network', devices: on('none') },
  ].filter(({ devices }) => devices.length);
}

/** All there is to draw, from back to front. What belongs to one device is a group. */
function shapesOf(idx, tree, circuits, { out, x: right, height }) {
  const width = Math.max(right, 640);

  const group = (look, device, parts) => ({
    ...{ look, parts, id: device.id, tone: tone(idx, device) },
    title: `${device.name} (${idx.role(device).label})`,
  });

  /** A small device label. Chained devices are indented under the one they plug into. */
  const chip = (device, left, y, depth = 0) => {
    const inset = depth * CHAIN_INSET;
    const x = left + inset;
    const middle = y + CHIP.h / 2;
    const name = clipName(device.name, (CHIP.w - inset - 26) / 12);
    return [
      depth && line('link', `M${x - CHAIN_INSET / 2} ${y - CHIP.gap}V${middle}H${x}`),
      group('chip', device, [
        box('box', x, y, CHIP.w - inset, CHIP.h, 5),
        dot('mark', x + 11, middle, 3),
        words('label', x + 20, middle + 4, name),
      ]),
    ];
  };

  const node = ({ id, x, y }) => {
    const device = idx.byId.get(id);
    const ports = idx.portsOf(id);
    const used = ports.filter((port) => idx.inUse(port.id)).length;
    const count = ports.length ? ` · ${used}/${ports.length}` : '';
    const role = clip(idx.role(device).label.toUpperCase(), 21 - count.length);
    return group('node', device, [
      box('box', x, y, NODE.w, NODE.h, 8),
      box('mark', x, y, 4, NODE.h, 2),
      words('name', x + 14, y + 20, clipName(device.name, (NODE.w - 22) / 13)),
      words('meta', x + 14, y + 37, `${role}${count}`),
    ]);
  };

  /** The names of the circuits on a box, above it. A name that is cut short is in the title. */
  const circuitLabel = ({ id, x, y }) => {
    if (!circuits.has(id)) return null;
    const names = circuits.get(id).map((circuit) => circuit.name);
    const all = names.join(' · ');
    const middle = x + NODE.w / 2;
    if (tree.roots.includes(id)) {
      const others = out.nodes.filter((other) => other.id !== id && tree.roots.includes(other.id));
      const apart = Math.min(...others.map((other) => Math.abs(other.x - x)));
      // Over the middle of the box, or as near to it as the edge of the map lets it.
      const from = Math.max(EDGE, middle - apart / 2 + LETTER);
      const to = Math.min(width - EDGE, middle + apart / 2 - LETTER);
      const shown = clip(all, Math.min(48, Math.floor((to - from) / LETTER)));
      const half = (shown.length * LETTER) / 2;
      const at = Math.max(from + half, Math.min(to - half, middle));
      const parts = [line('link', `M${middle} 34V64`), words('meta', at, 24, shown, 'middle')];
      return { look: 'wan', title: shown === all ? '' : all, parts };
    }
    // Further down, a link comes in at the middle, so the names go to the left of it.
    const more = names.length > 1 ? ` +${names.length - 1}` : '';
    const shown = `${clip(names[0], 14 - more.length)}${more}`;
    const parts = [
      line('link', `M${middle - 24} ${y - 7}V${y}`),
      words('meta', middle - 10, y - 10, shown, 'end'),
    ];
    return { look: 'wan', title: all, parts };
  };

  const shapes = [
    out.links.map(({ x1, y1, x2, y2 }) =>
      line('link', `M${x1} ${y1}V${y1 + GAP.y / 2}H${x2}V${y2}`),
    ),
    joinPaths(tree, out).map((d) => [line('over', d), line('link', d)]),
    out.nodes.map(circuitLabel),
    out.blocks.map(({ x, y, w, h, chips }) => [
      box('block', x, y, w, h, 8),
      chips.map(({ id, column, row, depth }) =>
        chip(
          idx.byId.get(id),
          x + 8 + column * (CHIP.w + CHIP.gap),
          y + 8 + row * (CHIP.h + CHIP.gap),
          depth,
        ),
      ),
    ]),
    out.nodes.map(node),
  ];
  const columns = Math.floor((width - 48) / (CHIP.w + CHIP.gap));
  let y = tree.roots.length ? 64 + height + 56 : 48;
  for (const { title, devices } of traysOf(idx, tree.loose)) {
    const [left, top] = [24, y];
    const at = (i) => [
      left + (i % columns) * (CHIP.w + CHIP.gap),
      top + Math.floor(i / columns) * (CHIP.h + CHIP.gap),
    ];
    const heading = clip(title.toUpperCase(), Math.floor((width - 48) / LETTER));
    shapes.push(words('meta', left, top - 12, heading));
    shapes.push(devices.map((device, i) => chip(device, ...at(i))));
    y += Math.ceil(devices.length / columns) * (CHIP.h + CHIP.gap) + 40;
  }
  return { width, height: y, shapes: shapes.flat(Infinity).filter(Boolean) };
}

/**
 * A shape as SVG. A group for a device is a link to its record, and the device that the address
 * names is marked.
 */
function draw({ look, parts, title, id, tone, d, x, y, w, h, r, text, anchor }, named = null) {
  if (parts) {
    const inside = html`${title && html`<title>${title}</title>`}${parts.map((part) => draw(part))}`;
    if (!id) return html`<g class="map-${look}">${inside}</g>`;
    const target = look === 'node' && html`id="map-${id}"`;
    const mark = id === named && html`aria-current="true"`;
    return html`<a ${target} ${mark} href="${recordHref(id)}" class="map-${look} tone-${tone}"
      >${inside}</a
    >`;
  }
  if (d) return html`<path class="map-${look}" d="${d}" />`;
  if (w)
    return html`<rect
      class="map-${look}"
      x="${x}"
      y="${y}"
      width="${w}"
      height="${h}"
      rx="${r}"
    />`;
  if (r) return html`<circle class="map-${look}" cx="${x}" cy="${y}" r="${r}" />`;
  return html`<text class="map-${look}" x="${x}" y="${y}" text-anchor="${anchor}">${text}</text>`;
}

/** The map's controls. They float over it, so that it can have the whole screen. */
function mapTools({ idx, ui }) {
  const zoom = (by, label, content) =>
    html`<button
      type="button"
      class="btn ${label ? 'icon-btn' : ''}"
      data-action="map-zoom"
      data-by="${by}"
      ${label ? html`aria-label="${label}" title="${label} (${pressed('').trim()} and scroll)"` : ''}
    >
      ${content}
    </button>`;
  return html`<div class="map-tools">
    <label class="sr-only" for="map-jump">Jump to a device</label>
    <select id="map-jump" data-map-jump>
      <option value="">Jump to…</option>
      ${drawing(idx)
        .boxes.map(({ id }) => idx.byId.get(id))
        .sort(byName)
        .map((device) => html`<option value="${device.id}">${device.name}</option>`)}
    </select>
    <div class="seg" role="group" aria-label="Zoom">
      ${zoom('0.8', 'Zoom out', icon('minus'))} ${zoom('0', '', fitLabel(ui.mapZoom))}
      ${zoom('1.25', 'Zoom in', icon('plus'))}
    </div>
  </div>`;
}

export function mapPage(ctx) {
  const { idx, ui, route } = ctx;
  if (!idx.ofType('device').length)
    return html`<div class="page">
      ${pageHead(titleOf('map'))}
      ${empty('Nothing to draw yet', 'The map is drawn from cabling. Add devices, give them ports and connect them.', html`<a class="btn" href="#/devices">Go to devices</a>`)}
    </div>`;

  const { tree, width, height, shapes } = drawing(idx);
  return html`<div class="page-map">
    <h1 class="sr-only">${titleOf('map')}</h1>
    ${mapTools(ctx)}
    <div class="map-frame" data-root="map-${tree.roots[0] ?? ''}">
      <svg
        class="map"
        viewBox="0 0 ${width} ${height}"
        style="${mapSize(ui.mapZoom, width)}"
        role="group"
        aria-label="Map of ${idx.doc.meta.site.name}"
      >
        <path class="map-dots" />
        ${shapes.map((shape) => draw(shape, route?.id))}
      </svg>
    </div>
  </div>`;
}
