/** How to say how many there are of something, and what they are called. */

import { edgeType, nodeType } from './schema.js';

/** "1 row", "2 rows"; `many` for a word that does not just take an s. */
export function plural(count, one, many = `${one}s`) {
  return `${count} ${count === 1 ? one : many}`;
}

/** "Patch panel" → "patch panel", but "IP address" stays as it is. */
export const lower = (label) =>
  /^[A-Z]{2}/.test(label) ? label : label.charAt(0).toLowerCase() + label.slice(1);

/** "a", "a and b", "a, b and c" */
export const listed = (items) =>
  items.length > 1 ? `${items.slice(0, -1).join(', ')} and ${items.at(-1)}` : items.join('');

/** What one and several of a type of record are called, or cables ('connected_to'). */
export function namesOf(type) {
  const { label, plural: many } = nodeType(type) ?? edgeType(type).names;
  return { one: label, many };
}

/** "1 device", "12 IP addresses", "3 cables" */
export function countOf(count, type) {
  const { one, many } = namesOf(type);
  return plural(count, lower(one), lower(many));
}

/** Records and cables, counted by type: "3 racks and 1 circuit". */
export function countEach(records) {
  const counts = new Map();
  for (const { type } of records) counts.set(type, (counts.get(type) ?? 0) + 1);
  return listed([...counts].map(([type, count]) => countOf(count, type)));
}
