/**
 * Fields: everything that can be filled in on a record or a cable, whether the schema or the
 * document itself defines it, and what has been filled in. The forms, the record pages, the
 * search and the tables all go by this list, so a field is never in one of them only.
 */

import { customFieldsFor, customValue, locationTypeLabel, roleLabel } from './roles.js';
import { edgeType, nodeType, own, valueLabel } from './schema.js';
import { checkCustomValue } from './validate.js';

/**
 * One thing that can be filled in.
 * @typedef {object} Slot
 * @property {string} key       where it is kept: in attrs, or in attrs.custom
 * @property {string} label
 * @property {import('./schema.js').Field} [field]       the rules of the schema for it
 * @property {{id: string, [key: string]: any}} [definition]  or those of the document
 */

/**
 * Everything there is to fill in on one type of record, or on a cable ('connected_to'): the
 * fields of the schema, then the ones the document defines.
 * @returns {Slot[]}
 */
export function fieldsFor(doc, type) {
  const { fields } = nodeType(type) ?? edgeType(type) ?? { fields: {} };
  return [
    ...Object.entries(fields)
      .filter(([, field]) => field.kind !== 'custom')
      .map(([key, field]) => ({ key, label: field.label, field })),
    ...customFieldsFor(doc, type).map((definition) => ({
      key: definition.id,
      label: definition.label,
      definition,
    })),
  ];
}

/**
 * What a record or a cable has in one of its fields; undefined when it was left empty.
 * @param {object} record
 * @param {Slot} slot
 */
export const valueIn = (record, { key, definition }) =>
  definition ? customValue(record, key) : own(record?.attrs ?? {}, key);

/**
 * A stored value the way people read it.
 * @param {object} doc
 * @param {Slot} slot
 * @param {any} value
 */
function inWords(doc, { field }, value) {
  if (field?.kind === 'role') return roleLabel(doc, value);
  if (field?.kind === 'locationType') return locationTypeLabel(doc, value);
  if (field?.kind === 'enum') return valueLabel(value);
  if (Array.isArray(value)) return value.join(', ');
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  return String(value);
}

/** What a record or a cable has in one of its fields, the way people read it, or ''. */
export function textIn(doc, record, slot) {
  const value = valueIn(record, slot);
  return value === undefined ? '' : inWords(doc, slot, value);
}

/**
 * A date as people and other programs write it, the way a file has it: 2029-03-31 for
 * 3/31/2029. The month comes first there, unless it cannot be one.
 */
function asDate(text) {
  const [, year, month, day] =
    /^(\d{4})-(\d\d?)-(\d\d?)(?:[T ].*)?$/.exec(text) ??
    text.replace(/^(\d\d?)\/(\d\d?)\/(\d{4})(?: .*)?$/, '$3-$1-$2').match(/^(\d+)-(\d+)-(\d+)$/) ??
    [];
  if (!year) return text;
  const [first, second] = Number(month) > 12 ? [day, month] : [month, day];
  return [year, first.padStart(2, '0'), second.padStart(2, '0')].join('-');
}

/**
 * Text as a value for a custom field, or what is wrong with it.
 * @returns {{value: any, problem?: undefined} | {problem: string, value?: undefined}}
 */
export function customValueFrom(definition, text) {
  const isIt = (choice) => choice.trim().toLowerCase() === text.trim().toLowerCase();
  const read = {
    integer: () => (/^[+-]?\d+$/.test(text) ? Number(text) : text),
    number: () => (text !== '' && Number.isFinite(Number(text)) ? Number(text) : text),
    boolean: () =>
      /^(yes|y|true|1)$/i.test(text) ? true : /^(no|n|false|0)$/i.test(text) ? false : text,
    choice: () => (definition.choices || []).find(isIt) ?? text,
    date: () => asDate(text),
  }[definition.valueType];
  const value = read ? read() : text;
  const problem = checkCustomValue(definition, value);
  return problem ? { problem } : { value };
}

/**
 * Whether a field is for an identifier or a number rather than for words.
 * @param {Slot} slot
 */
export const isMono = ({ field, definition }) =>
  field
    ? Boolean(field.mono) || ['int', 'ip'].includes(field.kind)
    : definition.valueType === 'identifier';

/**
 * Whether what a field holds is taken over letter by letter into other programs, as an address
 * and a serial number are. A VLAN is typed as quickly, and a list is more than one thing.
 * @param {Slot} slot
 */
export const isCopied = (slot) => isMono(slot) && !['int', 'list'].includes(slot.field?.kind ?? '');

/**
 * Whether what a field holds is about that one record alone, as a serial number or a note is.
 * @param {Slot} slot
 */
export const isItsOwn = ({ field, definition }) =>
  field ? Boolean(field.own) : definition.valueType === 'identifier';

/**
 * What is filled in on a record or a cable, in the order of its fields.
 * @returns {{key: string, label: string, text: string, mono: boolean, copied: boolean}[]}
 *   mono: it is an identifier or a number rather than words. copied: see isCopied()
 */
export function filledIn(doc, record) {
  return fieldsFor(doc, record.type)
    .filter((slot) => valueIn(record, slot) !== undefined)
    .map((slot) => ({
      key: slot.key,
      label: slot.label,
      text: textIn(doc, record, slot),
      mono: isMono(slot),
      copied: isCopied(slot),
    }));
}
