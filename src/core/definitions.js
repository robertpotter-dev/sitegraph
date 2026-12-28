/**
 * What a site defines for itself: custom fields, roles and kinds of location.
 *
 * Adding, changing and deleting one is a plan, like any other change to the site. What was
 * filled in already goes along with a change when it can. When it cannot, the change is
 * refused and says what stands in the way, so that nothing is lost without being asked.
 */

import { customValueFrom, fieldsFor, textIn } from './fields.js';
import { edgeKey } from './graph.js';
import { definitionId } from './ids.js';
import { patchAttrs } from './ops.js';
import { PlanError, called } from './plans.js';
import { customValue, documentRoles, locationTypeOptions, roleExtends } from './roles.js';
import { BUILTIN_ROLES, CUSTOM_FIELD_TARGETS, ENUMS, nodeType, own } from './schema.js';
import { checkCustomValue } from './validate.js';
import { countEach, namesOf } from './words.js';

/** @typedef {import('./ops.js').Op} Op */
/** @typedef {'fields'|'roles'|'locationTypes'} Kind */

/**
 * What one of each kind is called. A role and a kind of location are chosen in a field of a
 * record: `type` and `key` say which.
 * @type {Readonly<Record<Kind, {label: string, type?: string, key?: string}>>}
 */
export const KINDS = Object.freeze({
  fields: { label: 'field' },
  roles: { label: 'role', type: 'device', key: 'role' },
  locationTypes: { label: 'kind of location', type: 'location', key: 'locationType' },
});

/** What a site has of one kind, by id. An older file need not have a table for each. */
export const definedIn = (doc, kind) => doc.definitions[kind] ?? {};

/** The records that use a definition. For a field that is every one that has it filled in. */
export function recordsWith(doc, kind, id) {
  if (kind === 'fields')
    return [...doc.nodes, ...doc.edges].filter((record) => customValue(record, id) !== undefined);
  const { type, key } = KINDS[kind];
  return doc.nodes.filter((node) => node.type === type && node.attrs[key] === id);
}

/** The site's own roles that are based on another one. */
export const rolesBasedOn = (doc, id) =>
  Object.entries(documentRoles(doc))
    .filter(([, role]) => role.extends === id)
    .map(([other]) => other);

const same = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Every name that is in use for one kind, with the id that has it; built-in ones as well. */
const namesIn = {
  fields: () => [],
  roles: (doc) =>
    Object.entries({ ...BUILTIN_ROLES, ...documentRoles(doc) }).map(([id, { label }]) => ({
      id,
      label,
    })),
  locationTypes: locationTypeOptions,
};

const isBuiltIn = {
  fields: () => false,
  roles: (id) => Object.hasOwn(BUILTIN_ROLES, id),
  locationTypes: (id) => ENUMS.locationType.includes(id),
};

/** Two with the same name cannot be told apart in a list or in a spreadsheet. */
function refuseTwin(doc, kind, id, { label, appliesTo }) {
  const before = own(definedIn(doc, kind), id);
  const isRenamed = !before || !same(before.label, label);
  const twin = isRenamed && namesIn[kind](doc).find((it) => it.id !== id && same(it.label, label));
  if (twin) throw new PlanError(`There is a ${KINDS[kind].label} named ${twin.label} already.`);
  for (const type of appliesTo ?? []) {
    if (!isRenamed && before.appliesTo.includes(type)) continue;
    const labels = fieldsFor(doc, type)
      .filter(({ definition }) => definition?.id !== id)
      .map((slot) => slot.label);
    const taken = [nodeType(type)?.nameLabel, ...labels].find((it) => it && same(it, label));
    if (taken) throw new PlanError(`${namesOf(type).many} have a field named ${taken} already.`);
  }
}

/** Put a value in a custom field of a record or a cable; undefined empties the field. */
function setCustom(record, id, value) {
  const custom = { ...record.attrs.custom };
  if (value === undefined) delete custom[id];
  else custom[id] = value;
  const attrs = { custom: Object.keys(custom).length ? custom : '' };
  return /** @type {Op} */ (
    record.id
      ? { op: 'setNode', id: record.id, attrs }
      : { op: 'setEdge', key: edgeKey(record), attrs, updatedAt: new Date().toISOString() }
  );
}

/** What a record is called in a sentence; a cable goes by one of its ends. */
const nameOf = (idx, record) =>
  record.id ? called(idx, record) : `the cable on ${called(idx, idx.byId.get(record.from))}`;

/**
 * What each choice of a list is called from now on: a line that was written differently, in
 * the same place, is the same choice under another name.
 */
function renamedChoices(before = [], after = []) {
  /** @type {Map<string, string>} */
  const names = new Map();
  if (before.length === after.length)
    before.forEach((choice, i) => {
      if (!after.includes(choice) && !before.includes(after[i])) names.set(choice, after[i]);
    });
  return names;
}

/** What else changes with a field: the values that are filled in in it. */
function refill(idx, id, before, after) {
  const { doc } = idx;
  const records = recordsWith(doc, 'fields', id);
  const outside = records.filter(({ type }) => !after.appliesTo.includes(type));
  if (outside.length)
    throw new PlanError(
      `It is filled in on ${countEach(outside)}. Empty it there first, or leave that ticked.`,
    );
  const names = renamedChoices(before.choices, after.choices);
  const slot = { key: id, label: before.label, definition: { id, ...before } };
  const ops = [];
  const misfits = [];
  for (const record of records) {
    const was = customValue(record, id);
    const value = names.get(was) ?? was;
    const read =
      after.valueType === before.valueType
        ? { value, problem: checkCustomValue(after, value) }
        : customValueFrom(after, textIn(doc, record, slot));
    if (read.problem) misfits.push({ record, text: textIn(doc, record, slot), ...read });
    else if (read.value !== was) ops.push(setCustom(record, id, read.value));
  }
  if (misfits.length) {
    const [{ record, text, problem }] = misfits;
    const [start, them] =
      misfits.length > 1
        ? [`${misfits.length} values do not fit. The first is`, 'them']
        : ['One value does not fit:', 'it'];
    throw new PlanError(
      `${start} “${text}” on ${nameOf(idx, record)}, which ${problem}. Change ${them} first.`,
    );
  }
  return ops;
}

/**
 * Add a definition, or change one.
 * @param {import('./graph.js').Index} idx
 * @param {Kind} kind
 * @param {string|null} id  null for a new one
 * @param {Record<string, any>} input  as in DEFINITION_KEYS; an empty value clears one, and
 *   what is left out stays as it is
 * @returns {import('./plans.js').Plan & {id: string}}
 */
export function define(idx, kind, id, input) {
  const { doc } = idx;
  const before = own(definedIn(doc, kind), id);
  if (id !== null && !before) throw new PlanError(`That ${KINDS[kind].label} no longer exists.`);
  const label = (input.label ?? before?.label ?? '').trim();
  const value = patchAttrs({ ...before }, { ...input, label });
  if (!value.label) throw new PlanError('Give it a name.');
  if (kind === 'fields') {
    if (!value.appliesTo?.length) throw new PlanError('Tick at least one place to fill it in.');
    if (value.valueType !== 'choice') delete value.choices;
    else if (!(value.choices?.length > 1))
      throw new PlanError('A list needs at least two choices, each on a line of its own.');
  }
  refuseTwin(doc, kind, id, value);
  const taken = (it) => isBuiltIn[kind](it) || Object.hasOwn(definedIn(doc, kind), it);
  const isRenamed = before && before.label !== value.label;
  const what = KINDS[kind].label;
  /** @type {Op[]} */
  const ops = [];
  const newId = id ?? definitionId(taken, value.label, kind === 'fields' ? 'field' : 'kind');
  if (JSON.stringify(before) !== JSON.stringify(value))
    ops.push(
      { op: 'setDefinition', kind, id: newId, value },
      ...(before && kind === 'fields' ? refill(idx, id, before, value) : []),
    );
  const summary = !before
    ? `Added ${what} ${value.label}`
    : isRenamed
      ? `Renamed ${what} ${before.label} to ${value.label}`
      : `Edited ${what} ${value.label}`;
  return { summary, ops, log: true, id: newId };
}

/** What the records of a role or a kind get when it is deleted, unless someone says otherwise. */
export function insteadOf(doc, kind, id) {
  const base = kind === 'roles' ? own(documentRoles(doc), id)?.extends : undefined;
  return base && !own(BUILTIN_ROLES, base)?.abstract ? base : 'other';
}

/**
 * Delete a definition. What was filled in in a field goes with it. The records of a role or
 * a kind of location get another one, and roles that were based on it go by its own base.
 * @param {import('./graph.js').Index} idx
 * @param {Kind} kind
 * @param {string} id
 * @param {string} [instead]  the role or kind that its records get
 * @returns {import('./plans.js').Plan}
 */
export function undefine(idx, kind, id, instead = insteadOf(idx.doc, kind, id)) {
  const { doc } = idx;
  const definition = own(definedIn(doc, kind), id);
  if (!definition) throw new PlanError(`That ${KINDS[kind].label} no longer exists.`);
  const records = recordsWith(doc, kind, id);
  const { key } = KINDS[kind];
  /** @type {Op[]} */
  const ops =
    kind === 'fields'
      ? records.map((record) => setCustom(record, id, undefined))
      : records.map((node) => ({ op: 'setNode', id: node.id, attrs: { [key]: instead } }));
  for (const other of kind === 'roles' ? rolesBasedOn(doc, id) : [])
    ops.push({
      op: 'setDefinition',
      kind,
      id: other,
      value: { ...definedIn(doc, kind)[other], extends: definition.extends },
    });
  ops.push({ op: 'setDefinition', kind, id, value: null });
  return { summary: `Deleted ${KINDS[kind].label} ${definition.label}`, ops, log: true };
}

/** Roles that one can be based on: every one but itself and those that are based on it. */
export const basesFor = (doc, id) =>
  namesIn
    .roles(doc)
    .filter((role) => id === null || !roleExtends(doc, role.id, id))
    .sort((a, b) => a.label.localeCompare(b.label));

/** The record types a field can be for, each with its name. */
export const FIELD_TYPES = CUSTOM_FIELD_TARGETS.map((type) => ({
  type,
  label: namesOf(type).many,
}));
