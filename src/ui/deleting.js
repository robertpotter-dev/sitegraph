/** What to say before a record is deleted. */

import { customFieldsFor, customValue } from '../core/roles.js';
import { countEach, listed, plural } from '../core/words.js';

/** The first few names, and how many there are besides. */
const some = (nodes, most = 6) =>
  listed([
    ...nodes.slice(0, most).map((node) => node.name),
    ...(nodes.length > most ? [`${nodes.length - most} more`] : []),
  ]);

const groupBy = (items, keyOf) => {
  const groups = new Map();
  for (const item of items) groups.set(keyOf(item), [...(groups.get(keyOf(item)) ?? []), item]);
  return [...groups];
};

/** What people have written on a record that is nowhere else. */
const written = (doc, node) => [
  ...(node.attrs.notes ? ['notes'] : []),
  ...(customFieldsFor(doc, node.type).some(({ id }) => customValue(node, id) !== undefined)
    ? ['custom fields']
    : []),
];

/**
 * Everything that deleting a record does besides taking away the record itself, a sentence
 * each. When there is nothing to say, there is nothing to ask either.
 * @param {object} doc
 * @param {ReturnType<typeof import('../core/plans.js').removeRecord>['impact']} impact
 * @returns {string[]}
 */
export function consequences(doc, { removed, released, cables }) {
  const [root, ...others] = removed;
  const lost = written(doc, root);
  const also = others.filter((node) => written(doc, node).length);
  const said = [];
  if (lost.length) said.push(`Deletes its ${listed(lost)}.`);
  if (others.length)
    said.push(
      `Also deletes ${countEach(others)}${also.length ? `, with the notes or custom fields of ${some(also)}` : ''}.`,
    );
  if (cables) said.push(`Unplugs ${plural(cables, 'cable')}.`);
  for (const [without, group] of groupBy(released, (item) => item.without))
    said.push(`Leaves ${some(group.map(({ node }) => node))} without ${without}.`);
  return said;
}
