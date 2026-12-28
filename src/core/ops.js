/**
 * Operations: the only way a document changes.
 *
 * An operation is a small plain object. apply() performs one on a document and returns
 * the operation that undoes it, so undo, redo and the change list are
 * all the same mechanism. apply() refuses what it could not undo exactly: changing
 * something that is not there, or adding something that already is. It checks nothing
 * about meaning; the validator does that after a whole transaction has been applied.
 *
 * @typedef {{op:'addNode', node:object}
 *   | {op:'removeNode', id:string}
 *   | {op:'replaceNode', node:object}
 *   | {op:'setNode', id:string, name?:string, attrs?:Record<string, any>}
 *   | {op:'addEdge', edge:object, at?:number}
 *   | {op:'removeEdge', key:string}
 *   | {op:'setEdge', key:string, attrs:Record<string, any>, updatedAt?:string}
 *   | {op:'replaceEdge', key:string, edge:object}
 *   | {op:'setSite', site:object}
 *   | {op:'setLog', log:object[]}
 *   | {op:'setDefinition', kind:string, id:string, value:object|null, last?:boolean}} Op
 */

import { edgeKey } from './graph.js';
import { edgeType, own } from './schema.js';

const clone = (value) => structuredClone(value);

/**
 * Merge a patch into an attrs object. A key set to undefined, null or '' is removed,
 * so an emptied form field clears the value instead of storing an empty one.
 */
export function patchAttrs(attrs, patch) {
  const next = { ...attrs };
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined || value === null || value === '') delete next[key];
    else next[key] = value;
  }
  return next;
}

function findEdge(doc, key) {
  const at = doc.edges.findIndex((edge) => edgeKey(edge) === key);
  if (at < 0) throw new Error(`No relationship ${key}`);
  return at;
}

function findNode(doc, id) {
  const at = doc.nodes.findIndex((node) => node.id === id);
  if (at < 0) throw new Error(`No record ${id}`);
  return at;
}

/** Whether two edges are the same relationship. A cable is the same from either end. */
const sameEdge = (a, b) =>
  a.type === b.type &&
  ((a.from === b.from && a.to === b.to) ||
    (a.from === b.to && a.to === b.from && edgeType(a.type)?.undirected === true));

/**
 * Apply one operation in place.
 * @param {object} doc
 * @param {Op} op
 * @returns {Op} the inverse operation
 */
export function apply(doc, op) {
  switch (op.op) {
    case 'addNode':
      // Its inverse names the record by id. With two of the same id, undoing would take
      // out whichever came first, which is the one that was there all along.
      if (doc.nodes.some((node) => node.id === op.node.id))
        throw new Error(`This site already has a record with the id "${op.node.id}".`);
      doc.nodes.push(clone(op.node));
      return { op: 'removeNode', id: op.node.id };
    case 'removeNode': {
      const at = findNode(doc, op.id);
      const [node] = doc.nodes.splice(at, 1);
      return { op: 'addNode', node };
    }
    case 'replaceNode': {
      const at = findNode(doc, op.node.id);
      const previous = doc.nodes[at];
      doc.nodes[at] = clone(op.node);
      return { op: 'replaceNode', node: previous };
    }
    case 'setNode': {
      const at = findNode(doc, op.id);
      const previous = doc.nodes[at];
      const next = { ...previous };
      if (op.name !== undefined) next.name = op.name;
      if (op.attrs) next.attrs = patchAttrs(previous.attrs, op.attrs);
      doc.nodes[at] = next;
      return { op: 'replaceNode', node: previous };
    }
    case 'addEdge': {
      const edge = clone(op.edge);
      if (doc.edges.some((other) => sameEdge(other, edge)))
        throw new Error(`This site already records the relationship ${edgeKey(edge)}.`);
      if (op.at === undefined) doc.edges.push(edge);
      else doc.edges.splice(op.at, 0, edge);
      return { op: 'removeEdge', key: edgeKey(edge) };
    }
    case 'removeEdge': {
      const at = findEdge(doc, op.key);
      const [edge] = doc.edges.splice(at, 1);
      return { op: 'addEdge', edge, at };
    }
    case 'setEdge': {
      const at = findEdge(doc, op.key);
      const previous = doc.edges[at];
      const attrs = patchAttrs(previous.attrs || {}, op.attrs);
      const next = { ...previous, attrs };
      if (!Object.keys(attrs).length) delete next.attrs;
      if (op.updatedAt) next.updatedAt = op.updatedAt;
      doc.edges[at] = next;
      return { op: 'replaceEdge', key: op.key, edge: previous };
    }
    case 'replaceEdge': {
      const at = findEdge(doc, op.key);
      const previous = doc.edges[at];
      doc.edges[at] = clone(op.edge);
      return { op: 'replaceEdge', key: edgeKey(op.edge), edge: previous };
    }
    case 'setSite': {
      const previous = doc.meta.site;
      doc.meta.site = clone(op.site);
      return { op: 'setSite', site: previous };
    }
    case 'setLog': {
      const previous = doc.meta.log;
      doc.meta.log = clone(op.log);
      return { op: 'setLog', log: previous };
    }
    case 'setDefinition': {
      const { definitions } = doc;
      const { kind, id } = op;
      // A file need not have a table for every kind. The first one in it brings the table
      // along, and when that is undone the table goes too.
      const first = !Object.hasOwn(definitions, kind);
      const table = (definitions[kind] ??= {});
      const value = own(table, id) ?? null;
      if (op.value === null) delete table[id];
      else table[id] = clone(op.value);
      if (op.last) delete definitions[kind];
      return { op: 'setDefinition', kind, id, value, ...(first ? { last: true } : {}) };
    }
    default:
      throw new Error(`Unknown operation ${/** @type {any} */ (op).op}`);
  }
}

/**
 * Apply operations in order.
 * @returns {Op[]} inverses, already in the order that undoes the whole list
 */
export function applyAll(doc, ops) {
  const inverses = [];
  try {
    for (const op of ops) inverses.unshift(apply(doc, op));
  } catch (error) {
    for (const inverse of inverses) apply(doc, inverse);
    throw error;
  }
  return inverses;
}

/** Ids of the records an operation list touches, for stamping history. */
export function touchedBy(ops) {
  const ids = new Set();
  for (const op of ops) {
    if (op.op === 'addNode' || op.op === 'replaceNode') ids.add(op.node.id);
    else if (op.op === 'setNode') ids.add(op.id);
    else if (op.op === 'addEdge') {
      ids.add(op.edge.from);
      if (op.edge.type === 'connected_to') ids.add(op.edge.to);
    } else if (op.op === 'removeEdge' || op.op === 'setEdge') {
      const parts = op.key.split('|');
      if (parts[0] === 'connected_to') ids.add(parts[1]).add(parts[2]);
      else ids.add(parts[0]);
    }
  }
  return ids;
}
