import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { crc32 } from 'node:zlib';

import { writeDocument } from '../src/core/document.js';
import { applyAll } from '../src/core/ops.js';
import {
  CUSTOM_FIELD_TARGETS,
  CUSTOM_VALUE_TYPES,
  EDGE_TYPES,
  ENUMS,
  FORMAT_VERSION,
  NODE_TYPES,
} from '../src/core/schema.js';
import { validate } from '../src/core/validate.js';

/** A fresh copy of a small fictional site. Tests use this fixture, not the app's sample, so
 * that improving the sample never changes what the tests mean. */
export const sample = () =>
  JSON.parse(readFileSync(new URL('./fixtures/small-dealership.json', import.meta.url), 'utf8'));

export const codes = (issues) => issues.map((issue) => issue.code);

/**
 * A made-up site with nothing but the network: devices with their roles, the cables between
 * them, and the circuits that land on them. Ports are added as they are used: p1, p2, and
 * so on in the order of the cables, then one per circuit.
 * @param {object} site
 * @param {Record<string, string>} site.devices     name → role
 * @param {[string, string][]} [site.cables]        device names
 * @param {[string, string | null, string?][]} [site.circuits]
 *   name, the device it lands on (null when no port is recorded), type (internet if left out)
 * @param {Record<string, string | null>} [site.places]  name → the place it is in
 * @param {Record<string, string>} [site.at]             device → the place it is in
 * @param {Record<string, object>} [site.networks]       range → what is filled in for it
 * @param {Record<string, string>} [site.leases]         device → the network it leases from
 * @param {Record<string, string>} [site.addresses]      address → the device that has it
 */
export function network({
  devices,
  cables = [],
  circuits = [],
  places = {},
  at = {},
  networks = {},
  leases = {},
  addresses = {},
}) {
  const doc = {
    meta: { schemaVersion: FORMAT_VERSION, site: { name: 'Made-up site' }, log: [] },
    definitions: { roles: {}, fields: {} },
    nodes: [],
    edges: [],
  };
  const slug = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const add = (id, type, name, attrs) => {
    doc.nodes.push({ id, type, name, updatedAt: '2026-01-01T00:00:00.000Z', history: [], attrs });
    return id;
  };
  const used = {};
  const port = (device, name) => {
    used[device] = (used[device] ?? 0) + 1;
    const id = `if-${slug(device)}-${used[device]}`;
    add(id, 'interface', name ?? `p${used[device]}`, { portMode: 'access' });
    doc.edges.push({ from: `dev-${slug(device)}`, type: 'has_interface', to: id });
    return id;
  };
  for (const [name, role] of Object.entries(devices))
    add(`dev-${slug(name)}`, 'device', name, { role, ipAssignment: 'none' });
  for (const [a, b] of cables) doc.edges.push({ from: port(a), type: 'connected_to', to: port(b) });
  for (const [name, device, circuitType = 'internet'] of circuits) {
    const id = add(`ckt-${slug(name)}`, 'circuit', name, {
      circuitType,
      provider: 'Example Telecom',
    });
    if (device)
      doc.edges.push({ from: id, type: 'terminated_at', to: port(device, `wan ${slug(name)}`) });
  }
  for (const name of Object.keys(places))
    add(`loc-${slug(name)}`, 'location', name, { locationType: 'room' });
  const put = (from, place) =>
    doc.edges.push({ from, type: 'located_in', to: `loc-${slug(place)}` });
  for (const [name, place] of Object.entries(places)) if (place) put(`loc-${slug(name)}`, place);
  for (const [name, place] of Object.entries(at)) put(`dev-${slug(name)}`, place);
  const assign = (name, ipAssignment) =>
    Object.assign(doc.nodes.find(({ id }) => id === `dev-${slug(name)}`).attrs, { ipAssignment });
  for (const [range, attrs] of Object.entries(networks))
    add(`pfx-${slug(range)}`, 'prefix', range, attrs);
  for (const [name, range] of Object.entries(leases)) {
    assign(name, 'dhcp');
    doc.edges.push({ from: `dev-${slug(name)}`, type: 'leases_from', to: `pfx-${slug(range)}` });
  }
  for (const [address, name] of Object.entries(addresses)) {
    assign(name, 'static');
    const id = add(`ip-${slug(address)}`, 'ip_address', address, {});
    doc.edges.push({ from: id, type: 'assigned_to', to: `dev-${slug(name)}` });
  }
  return doc;
}

/** What the switches of a closet are plugged into: `Core Switch`, or one of their own. */
const FEEDS = {
  star: () => 'Core Switch',
  lead: (closet, n) => (n === 1 ? 'Core Switch' : `${closet} Switch 1`),
  chain: (closet, n) => (n === 1 ? 'Core Switch' : `${closet} Switch ${n - 1}`),
};

/**
 * A site of a main room and four more closets, with three switches in each and a PC on each of
 * those: too much for one drawing.
 * @param {'star'|'lead'|'chain'} [wiring]
 * @param {(site: any) => void} [change]  something to be different, before it is made
 */
export function campus(wiring = 'star', change = () => {}) {
  const closets = ['MDF', 'IDF 1', 'IDF 2', 'IDF 3', 'IDF 4'];
  const site = {
    devices: { Firewall: 'firewall', 'Core Switch': 'core-switch' },
    cables: [['Firewall', 'Core Switch']],
    circuits: [['Fiber', 'Firewall']],
    places: { Building: null },
    at: { Firewall: 'MDF', 'Core Switch': 'MDF' },
  };
  for (const closet of closets) {
    site.places[closet] = 'Building';
    for (const n of [1, 2, 3]) {
      const name = `${closet} Switch ${n}`;
      Object.assign(site.devices, { [name]: 'switch', [`${name} PC`]: 'desktop' });
      site.cables.push([FEEDS[wiring](closet, n), name], [name, `${name} PC`]);
      site.at[name] = closet;
    }
  }
  change(site);
  return network(site);
}

/** An office of five devices, behind whatever connects it to the internet. */
export const office = ({ devices = {}, cables = [], circuits = [], ...more } = {}) =>
  network({
    ...more,
    devices: {
      ...devices,
      'Core Switch': 'core-switch',
      'Front Switch': 'switch',
      'PC 1': 'desktop',
      'PC 2': 'desktop',
      'PC 3': 'desktop',
    },
    cables: [
      ...cables,
      ['Core Switch', 'Front Switch'],
      ['Front Switch', 'PC 1'],
      ['Front Switch', 'PC 2'],
      ['Core Switch', 'PC 3'],
    ],
    circuits,
  });

/** A value of its own for each kind of custom field, as it is stored. */
const CUSTOM_VALUES = {
  text: 'Text on record',
  identifier: 'ID-7',
  date: '2026-02-28',
  choice: 'Second choice',
  integer: 7,
  number: 2.5,
  boolean: true,
};

/**
 * One of everything: every type of record with every field it can have filled in, every type
 * of relationship, and a custom field of every kind on every one of them that takes any. It
 * is made from the schema, so that a field which is added there is in here at once.
 */
export function everything() {
  const ts = '2026-01-01T00:00:00.000Z';
  const fields = Object.fromEntries(
    CUSTOM_VALUE_TYPES.map((valueType) => [
      `my-${valueType}`,
      {
        label: `My ${valueType}`,
        valueType,
        appliesTo: [...CUSTOM_FIELD_TARGETS],
        description: `A ${valueType} of our own`,
        ...(valueType === 'choice' ? { choices: ['First choice', 'Second choice'] } : {}),
      },
    ]),
  );
  const custom = Object.fromEntries(
    CUSTOM_VALUE_TYPES.map((valueType) => [`my-${valueType}`, CUSTOM_VALUES[valueType]]),
  );
  /** Something to put in a field. Text says which field it is in, so that it can be found. */
  const fill = (where, key, field) =>
    ({
      text: `${where} ${key}`,
      int: Math.min(field.max ?? 7, Math.max(field.min ?? 1, 7)),
      enum: ENUMS[field.options]?.[1],
      role: 'phone', // the one role that every field of a device applies to
      locationType: 'yard',
      ip: '10.0.0.1',
      list: ['10.0.0.100 - 10.0.0.120', '10.0.0.200 - 10.0.0.210'],
      custom: { ...custom },
    })[field.kind];
  const attrsOf = (where, { fields: list }) =>
    Object.fromEntries(Object.entries(list).map(([key, field]) => [key, fill(where, key, field)]));
  const nodes = [];
  const node = (type, id, name, attrs = {}) =>
    nodes.push({
      id,
      type,
      name,
      updatedAt: ts,
      history: [{ ts, summary: `Added ${name}` }],
      attrs: { ...attrsOf(id, NODE_TYPES[type]), ...attrs },
    });
  node('location', 'loc-yard', 'The Yard');
  node('location', 'loc-shed', 'The Shed');
  node('rack', 'rack-a', 'Rack A', { heightU: 12 });
  node('patch_panel', 'pp-a', 'Panel A');
  const held = { ipAssignment: 'dhcp-reservation' }; // it has an address and leases it as well
  node('device', 'dev-a', 'Phone A', { ...held, role: 'badge-reader' });
  delete nodes.at(-1).attrs.extension;
  delete nodes.at(-1).attrs.did;
  node('device', 'dev-b', 'Phone B', held);
  node('interface', 'if-a', 'left');
  node('interface', 'if-b', 'right');
  node('circuit', 'ckt-a', 'Line A');
  node('prefix', 'pfx-a', '10.0.0.0/24');
  node('ip_address', 'ip-a', '10.0.0.5');
  node('ip_address', 'ip-b', '10.0.0.6');
  node('person', 'per-a', 'Robin Example');
  const joins = [
    ['loc-shed', 'located_in', 'loc-yard'],
    ['rack-a', 'located_in', 'loc-shed'],
    ['dev-b', 'located_in', 'loc-shed'],
    ['dev-a', 'mounted_in', 'rack-a'],
    ['dev-a', 'has_interface', 'if-a'],
    ['dev-b', 'has_interface', 'if-b'],
    ['if-b', 'connected_to', 'if-a'],
    ['ckt-a', 'terminated_at', 'if-a'],
    ['ip-a', 'assigned_to', 'dev-a'],
    ['ip-b', 'assigned_to', 'if-b'],
    ['dev-b', 'leases_from', 'pfx-a'],
    ['dev-b', 'used_by', 'per-a'],
  ];
  const edges = joins.map(([from, type, to]) => {
    const attrs = attrsOf(type, EDGE_TYPES[type]);
    return { from, type, to, ...(Object.keys(attrs).length ? { updatedAt: ts, attrs } : {}) };
  });
  return {
    meta: {
      schemaVersion: FORMAT_VERSION,
      site: { name: 'One of everything', address: '1 Example Road', notes: 'Made up' },
      log: [{ ts, summary: 'Site created' }],
    },
    definitions: {
      roles: {
        'badge-reader': { label: 'Badge reader', extends: 'endpoint', description: 'Door' },
      },
      fields,
      locationTypes: { yard: { label: 'Yard' } },
    },
    nodes,
    edges,
  };
}

/** Apply a plan, check the site is still valid, undo it, check nothing is left behind. */
export function roundTrip(doc, plan) {
  const before = writeDocument(doc);
  const inverses = applyAll(doc, plan.ops);
  assert.deepEqual(validate(doc), [], plan.summary);
  const after = writeDocument(doc);
  applyAll(doc, inverses);
  assert.equal(writeDocument(doc), before, `undo of "${plan.summary}" restores every byte`);
  applyAll(doc, plan.ops);
  assert.equal(writeDocument(doc), after, 'redo gives the same result again');
}

export const named = (doc, name) => doc.nodes.find((node) => node.name === name);

const ENTITIES = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" };
const decode = (text) => text.replace(/&(?:amp|lt|gt|quot|#39);/g, (entity) => ENTITIES[entity]);
const attribute = (tag, name) => {
  const found = new RegExp(`\\s${name}="([^"]*)"`).exec(tag);
  return found && decode(found[1]);
};

/** The words a person reads in some markup. A name in two pieces is in there whole as well. */
export const textOf = (markup) =>
  decode(
    String(markup)
      .replace(/<span [^>]*aria-hidden="true"[^>]*>[^<]*<\/span\s*>/g, '')
      .replace(/<\/?(a|b|em|span|strong)\b[^>]*>/g, '')
      .replace(/<[^>]*>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim(),
  );

/** What a browser makes of a value it is given to show, by type of input. */
const SANITIZE = {
  number: (value) => (/^-?(\d+(\.\d+)?|\.\d+)([eE][-+]?\d+)?$/.test(value) ? value : ''),
  date: (value) => (/^\d{4}-\d\d-\d\d$/.test(value) ? value : ''),
  text: (value) => value.replace(/[\r\n]/g, ''),
  checkbox: (value) => value,
};

/**
 * What a browser would submit for a form that nobody touched. It is not always what was
 * drawn: a one-line field drops line breaks, a number field drops what is not a number, a
 * list shows its first entry when none is selected, and a box that is not ticked is left out.
 * @param {{toString(): string}} markup  the inside of the form, as html`…` returns it
 */
export function untouched(markup) {
  const data = new FormData();
  const controls =
    /<input\b([^>]*)>|<select\b([^>]*)>([\s\S]*?)<\/select>|<textarea\b([^>]*)>([\s\S]*?)<\/textarea>/g;
  for (const [, input, select, options, area, text] of String(markup).matchAll(controls)) {
    if (input !== undefined) {
      const isBox = attribute(input, 'type') === 'checkbox';
      if (isBox && !/\schecked\b/.test(input)) continue;
      const sanitize = SANITIZE[attribute(input, 'type') ?? 'text'];
      data.append(attribute(input, 'name'), sanitize(attribute(input, 'value') ?? ''));
    } else if (select !== undefined) {
      const tags = [...options.matchAll(/<option\b([^>]*)>/g)].map(([, tag]) => tag);
      const shown = tags.findLast((tag) => /\sselected\b/.test(tag)) ?? tags[0];
      if (shown) data.append(attribute(select, 'name'), attribute(shown, 'value') ?? '');
    } else data.append(attribute(area, 'name'), decode(text.replace(/^\n/, '')));
  }
  return data;
}

/* ---------- a page without a browser ---------- */

const VOID = new Set(['input', 'br', 'hr', 'path', 'rect', 'circle', 'line']);

/** "data-by-role" → "byRole", as a browser names it in a dataset. */
const inDataset = (name) => name.slice(5).replace(/-(.)/g, (_, letter) => letter.toUpperCase());

/**
 * A selector of tags and attributes, such as 'a[href], button' or '[id][tabindex="-1"]', as
 * the alternatives in it: a tag, and tests for the attributes.
 */
const SELECTORS = new Map();
function alternatives(selector) {
  if (!SELECTORS.has(selector))
    SELECTORS.set(
      selector,
      selector.split(', ').map((one) => {
        const [, tag, rest] = /^([a-z0-9]*)((?:\[[^\]]+\])*)$/.exec(one);
        const wanted = [...rest.matchAll(/\[([a-z-]+)(?:="([^"]*)")?\]/g)];
        return {
          tag,
          tests: wanted.map(([, name, value]) => (element) => {
            const has = element.getAttribute(name);
            return value === undefined ? has !== null : has === value;
          }),
        };
      }),
    );
  return SELECTORS.get(selector);
}

/** An element of a page, with as much of what a browser gives it as the app's code uses. */
class PageElement {
  text = ''; // its own words, without those of the elements in it
  constructor(page, tag, attrs, parent) {
    Object.assign(this, { ownerDocument: page, localName: tag, attrs, parentElement: parent });
    /** The elements it is inside of, the nearest first. */
    this.around = parent ? [parent, ...parent.around] : [];
    this.id = attrs.id ?? '';
    this.value = attrs.value ?? '';
    this.hidden = 'hidden' in attrs;
    this.disabled = 'disabled' in attrs;
    this.dataset = {};
    for (const [name, value] of Object.entries(attrs))
      if (name.startsWith('data-')) this.dataset[inDataset(name)] = value;
  }
  getAttributeNames() {
    return Object.keys(this.attrs);
  }
  getAttribute(name) {
    return (name.startsWith('data-') ? this.dataset[inDataset(name)] : this.attrs[name]) ?? null;
  }
  matches(selector) {
    return alternatives(selector).some(
      ({ tag, tests }) => (!tag || tag === this.localName) && tests.every((holds) => holds(this)),
    );
  }
  closest(selector) {
    return [this, ...this.around].find((element) => element.matches(selector)) ?? null;
  }
  contains(element) {
    return element === this || Boolean(element?.around.includes(this));
  }
  querySelectorAll(selector) {
    return this.ownerDocument
      .querySelectorAll(selector)
      .filter((element) => element.around.includes(this));
  }
  /** It takes the keyboard, unless it is switched off or in something that is not shown. */
  focus() {
    if (!this.disabled && ![this, ...this.around].some(({ hidden }) => hidden))
      this.ownerDocument.activeElement = this;
  }
}

/**
 * The page a browser would make of some markup, for code that finds its way around one.
 * @param {{toString(): string}} markup
 */
export function pageOf(markup) {
  const all = /** @type {PageElement[]} */ ([]);
  const page = {
    activeElement: null,
    querySelectorAll: (selector) => all.filter((element) => element.matches(selector)),
    getElementById: (id) => all.find((element) => element.id === id) ?? null,
  };
  let inside = null;
  const text = String(markup).replace(/<!--[\s\S]*?-->/g, '');
  for (const [, words, end, tag, rest] of text.matchAll(
    /([^<]*)<(\/?)([a-z][a-z0-9]*)([^>]*)>/gi,
  )) {
    if (inside) inside.text += decode(words);
    if (end) {
      inside = inside.parentElement;
      continue;
    }
    const attrs = {};
    for (const [, name, value] of rest.matchAll(/([a-z][a-z0-9-]*)(?:="([^"]*)")?/gi))
      attrs[name] = decode(value ?? '');
    const element = new PageElement(page, tag, attrs, inside);
    all.push(element);
    if (!VOID.has(tag) && !rest.endsWith('/')) inside = element;
  }
  for (const select of page.querySelectorAll('select')) {
    const options = select.querySelectorAll('option');
    select.value = (options.find(({ attrs }) => 'selected' in attrs) ?? options[0])?.value ?? '';
  }
  for (const area of page.querySelectorAll('textarea')) area.value = area.text.replace(/^\n/, '');
  return page;
}

/**
 * The form a browser would make of some markup, for code that switches its parts on and off.
 * @param {{toString(): string}} markup
 */
export function formOf(markup) {
  const { querySelectorAll } = pageOf(markup);
  const controls = querySelectorAll('input, select, textarea');
  return {
    elements: Object.fromEntries(controls.map((control) => [control.attrs.name, control])),
    querySelectorAll,
    /** What the browser would hand in: switched-off controls are left out. */
    data() {
      const data = new FormData();
      for (const { attrs, value, disabled } of controls)
        if (!disabled) data.append(attrs.name, value);
      return data;
    },
  };
}

/**
 * The files in an archive that zipStore() made, by name. They are found the way other programs
 * find them: from the list at its end. What each one's checksum should be, Node works out.
 */
export function filesIn(archive) {
  const view = new DataView(archive.buffer, archive.byteOffset, archive.byteLength);
  const short = (at) => view.getUint16(at, true);
  const long = (at) => view.getUint32(at, true);
  const text = (at, length) => new TextDecoder().decode(archive.subarray(at, at + length));
  const end = archive.byteLength - 22;
  assert.equal(long(end), 0x06054b50, 'the archive ends with where its list is');
  const files = new Map();
  let at = long(end + 16);
  for (let left = short(end + 10); left > 0; left--) {
    assert.equal(long(at), 0x02014b50);
    const [length, nameLength, local] = [long(at + 24), short(at + 28), long(at + 42)];
    const name = text(at + 46, nameLength);
    assert.equal(long(local), 0x04034b50);
    assert.equal(text(local + 30, short(local + 26)), name);
    const from = local + 30 + short(local + 26) + short(local + 28);
    const data = archive.slice(from, from + length);
    assert.deepEqual([long(at + 16), long(local + 14)], [crc32(data), crc32(data)], name);
    files.set(name, data);
    at += 46 + nameLength + short(at + 30) + short(at + 32);
  }
  assert.equal(at, end, 'nothing is left over');
  return files;
}
