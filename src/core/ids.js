/** Record ids: lowercase slugs, prefixed by type, unique within a document. */

import { nodeType } from './schema.js';

export function slug(value) {
  return String(value ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** The first of base, base-2, base-3 and so on that is free. */
function numbered(taken, base) {
  let id = base;
  for (let n = 2; taken(id); n++) id = `${base}-${n}`;
  return id;
}

/**
 * A fresh id for a new record.
 * @param {(id: string) => boolean} taken  true when an id is already in use
 * @param {string} type   node type
 * @param {string} name   the record's name; identity types (networks, addresses) keep it verbatim
 */
export const newId = (taken, type, name) =>
  numbered(taken, `${nodeType(type).idPrefix}-${slug(name) || 'record'}`);

/**
 * A fresh id for something a site defines for itself, such as a custom field.
 * @param {(id: string) => boolean} taken
 * @param {string} label
 * @param {string} otherwise  for a label without a letter or digit that an id can have
 */
export const definitionId = (taken, label, otherwise) => numbered(taken, slug(label) || otherwise);

/** A taken() that also remembers ids handed out during one plan. */
export function idAllocator(idx) {
  const issued = new Set();
  return (type, name) => {
    const id = newId((candidate) => idx.byId.has(candidate) || issued.has(candidate), type, name);
    issued.add(id);
    return id;
  };
}
