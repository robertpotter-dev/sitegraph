/** Creating, reading and writing whole site documents. */

import { DEFINITION_KEYS, FORMAT_VERSION, SITE_FIELDS, own } from './schema.js';
import { endsOf } from './graph.js';
import { validate } from './validate.js';

export function blankDocument(siteName) {
  return {
    meta: {
      schemaVersion: FORMAT_VERSION,
      site: { name: siteName },
      log: [{ ts: new Date().toISOString(), summary: 'Site created' }],
    },
    definitions: { roles: {}, fields: {} },
    nodes: [],
    edges: [],
  };
}

/**
 * How far down a site file goes at most. The format itself needs seven levels; the rest is
 * for what other programs add. Copying and writing go down level by level, so a file nested
 * thousands deep could be opened but never be saved.
 */
const MAX_DEPTH = 100;

function nestedTooDeep(value) {
  let level = [value];
  for (let depth = 0; level.length; depth++) {
    if (depth > MAX_DEPTH) return true;
    level = level.flatMap((item) =>
      item !== null && typeof item === 'object' ? Object.values(item) : [],
    );
  }
  return false;
}

/**
 * Parse the text of a site file. Whatever the text holds, the answer is a site or a list of
 * what is wrong with it.
 * @returns {{doc: object} | {issues: import('./validate.js').Issue[]}}
 */
export function readDocument(text) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    // Every browser words this in its own way, and most of them say which line it is about.
    const [, line] = /\bline (\d+)/.exec(error.message) ?? [];
    const message = !text.trim()
      ? 'The file is empty.'
      : line
        ? `The file is damaged: line ${line} cannot be read.`
        : 'This is some other kind of file, or it is damaged. A site file holds JSON.';
    return { issues: [{ code: 'shape.json', message }] };
  }
  if (nestedTooDeep(parsed))
    return { issues: [{ code: 'shape.depth', message: 'This file is nested too deeply.' }] };
  const issues = validate(parsed);
  return issues.length ? { issues } : { doc: parsed };
}

/** The entries of a log or a history. */
const ENTRIES = { each: { keys: ['ts', 'summary'] } };

/**
 * The order the keys of a file are written in, level by level: `inside` a key, or for `each`
 * item of a list or table. Keys that are not named here follow the others, by name.
 */
const LAYOUT = {
  keys: ['meta', 'definitions', 'nodes', 'edges'],
  inside: {
    meta: {
      keys: ['schemaVersion', 'site', 'log'],
      inside: { site: { keys: Object.keys(SITE_FIELDS) }, log: ENTRIES },
    },
    definitions: {
      keys: Object.keys(DEFINITION_KEYS),
      inside: Object.fromEntries(
        Object.entries(DEFINITION_KEYS).map(([kind, keys]) => [kind, { each: { keys } }]),
      ),
    },
    nodes: {
      each: {
        keys: ['id', 'type', 'name', 'updatedAt', 'attrs', 'history'],
        inside: { history: ENTRIES },
      },
    },
    edges: { each: { keys: ['from', 'type', 'to', 'updatedAt', 'attrs'] } },
  },
};

/** Order by code unit, not by locale, so every machine writes the same bytes. */
const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** A copy with every object's keys in order. Lists stay as they are: theirs means something. */
function ordered(value, { keys = [], inside = {}, each } = /** @type {any} */ ({})) {
  if (Array.isArray(value)) return value.map((item) => ordered(item, each));
  if (value === null || typeof value !== 'object') return value;
  const rank = (key) => (keys.includes(key) ? keys.indexOf(key) : keys.length);
  return Object.fromEntries(
    Object.entries(value)
      .sort(([a], [b]) => rank(a) - rank(b) || byText(a, b))
      .map(([key, item]) => [key, ordered(item, each ?? own(inside, key))]),
  );
}

/**
 * The canonical text of a document: keys in a fixed order at every level, records sorted by
 * id, relationships by type and ends, and the ends of a cable always the same way round. The
 * same site always serializes to the same bytes, so two saves of an unchanged site are
 * identical and version-control diffs show only real edits.
 *
 * Keys this version does not know are carried through wherever they are, not dropped.
 */
export function writeDocument(doc) {
  const edge = (record) => {
    const [from, to] = endsOf(record);
    const { attrs, ...rest } = record;
    // A relationship with nothing to say about it may have an empty attrs, or none.
    return { ...rest, from, to, ...(attrs && Object.keys(attrs).length ? { attrs } : {}) };
  };
  const edgeOrder = (record) => `${record.type}|${record.from}|${record.to}`;
  const out = {
    ...doc,
    nodes: [...doc.nodes].sort((a, b) => byText(a.id, b.id)),
    edges: doc.edges.map(edge).sort((a, b) => byText(edgeOrder(a), edgeOrder(b))),
  };
  return `${JSON.stringify(ordered(out, LAYOUT), null, 2)}\n`;
}
