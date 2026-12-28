/** Device roles: built-ins from the schema plus the roles a document defines for itself. */

import { BUILTIN_ROLES, ENUMS, own, valueLabel } from './schema.js';

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

export function documentRoles(doc) {
  return isObject(doc?.definitions?.roles) ? doc.definitions.roles : {};
}

export function documentFields(doc) {
  return isObject(doc?.definitions?.fields) ? doc.definitions.fields : {};
}

export function documentLocationTypes(doc) {
  return isObject(doc?.definitions?.locationTypes) ? doc.definitions.locationTypes : {};
}

/** A role by its own id, when a file names one that is not defined or not even text. */
const roleName = (roleId) => (typeof roleId === 'string' ? roleId : '');

function definitionOf(doc, roleId) {
  const local = own(documentRoles(doc), roleId);
  return isObject(local) ? local : own(BUILTIN_ROLES, roleId);
}

/**
 * Walk a role's ancestry and merge behaviour from the nearest ancestor outward.
 * @returns {{id: string, valid: boolean, error: string|null, chain: string[],
 *   class: string|null, label: string, behavior: Record<string, any>}}
 */
export function resolveRole(doc, roleId) {
  const chain = [];
  let behavior = {};
  let roleClass = null;
  let current = roleId;
  const fail = (error) => ({
    id: roleId,
    valid: false,
    error,
    chain,
    class: null,
    label: roleName(roleId),
    behavior: {},
  });
  while (current) {
    if (chain.includes(current)) return fail('cycle');
    const definition = definitionOf(doc, current);
    if (!definition) return fail('missing');
    chain.push(current);
    behavior = { ...(definition.behavior || {}), ...behavior };
    roleClass = roleClass || definition.class || null;
    current = definition.extends || null;
  }
  if (!roleClass) return fail('unclassified');
  return {
    id: roleId,
    valid: true,
    error: null,
    chain,
    class: roleClass,
    label: definitionOf(doc, roleId).label || roleId,
    behavior,
  };
}

export const roleLabel = (doc, roleId) => definitionOf(doc, roleId)?.label || roleName(roleId);
export const roleExtends = (doc, roleId, ancestor) =>
  resolveRole(doc, roleId).chain.includes(ancestor);
export const roleBehavior = (doc, roleId) => resolveRole(doc, roleId).behavior;

/** Roles a device may be given, sorted by label. */
export function roleOptions(doc) {
  const all = { ...BUILTIN_ROLES, ...documentRoles(doc) };
  return Object.entries(all)
    .filter(([, definition]) => isObject(definition) && !definition.abstract)
    .map(([id, definition]) => ({ id, label: definition.label || id }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

/** What the kind of a location is called, built in or the document's own. */
export const locationTypeLabel = (doc, id) =>
  own(documentLocationTypes(doc), id)?.label || valueLabel(id);

export function locationTypeOptions(doc) {
  return [
    ...ENUMS.locationType.map((id) => ({ id, label: valueLabel(id) })),
    ...Object.entries(documentLocationTypes(doc)).map(([id, definition]) => ({
      id,
      label: definition?.label || id,
    })),
  ];
}

/** What a record or a cable holds in one custom field. The field's id may be any word at all. */
export const customValue = (record, fieldId) => own(record?.attrs?.custom ?? {}, fieldId);

/** Custom field definitions that apply to one record type, sorted by label. */
export function customFieldsFor(doc, recordType) {
  return Object.entries(documentFields(doc))
    .filter(
      ([, definition]) =>
        isObject(definition) &&
        Array.isArray(definition.appliesTo) &&
        definition.appliesTo.includes(recordType),
    )
    .map(([id, definition]) => ({ id, ...definition }))
    .sort((a, b) => String(a.label).localeCompare(String(b.label)));
}
