/**
 * Cypher export: a site as a script that loads it into Neo4j.
 *
 * Every record becomes a node labelled with its type (and the shared label SiteGraph, which
 * carries the uniqueness constraint), every relationship becomes an edge. So does the network
 * that each address is in: a file leaves that to be worked out, but a query should not have to.
 * The script uses MERGE throughout, so running it twice changes nothing.
 */

import { endsOf } from '../core/graph.js';
import { edgeType } from '../core/schema.js';

const LABEL = 'SiteGraph';

/** A Cypher string literal. Everything that could end the string or the line is escaped. */
function string(value) {
  const escaped = String(value).replace(/[\\'"\u0000-\u001F\u007F\u2028\u2029]/g, (ch) => {
    if (ch === '\\') return '\\\\';
    if (ch === "'") return "\\'";
    if (ch === '"') return '\\"';
    if (ch === '\n') return '\\n';
    if (ch === '\r') return '\\r';
    if (ch === '\t') return '\\t';
    return `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`;
  });
  return `'${escaped}'`;
}

/** A Cypher literal for a stored value, or null when the value has no Cypher form. */
function literal(value) {
  if (typeof value === 'string') return string(value);
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : null;
  if (typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) {
    const items = value.map(literal);
    return items.includes(null) ? null : `[${items.join(', ')}]`;
  }
  return null;
}

/** A property key or label: bare when it is a plain identifier, otherwise in backticks. */
const identifier = (name) =>
  /^[A-Za-z_][A-Za-z0-9_]*$/.test(name) ? name : `\`${String(name).replaceAll('`', '``')}\``;

/** patch_panel → PatchPanel */
const pascalCase = (type) =>
  String(type)
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((word) => word[0].toUpperCase() + word.slice(1))
    .join('');

/** connected_to → CONNECTED_TO */
const upperSnake = (type) =>
  String(type)
    .replace(/[^A-Za-z0-9]+/g, '_')
    .toUpperCase();

/**
 * Flatten attrs into Cypher properties. Custom fields move up a level with a custom_
 * prefix, since a Neo4j property cannot hold a nested object.
 * @returns {[string, string][]} key and literal pairs, sorted by key
 */
function properties(attrs = {}) {
  /** @type {[string, string][]} */
  const pairs = [];
  for (const [key, value] of Object.entries(attrs)) {
    if (key === 'custom' && value && typeof value === 'object' && !Array.isArray(value)) {
      for (const [fieldId, fieldValue] of Object.entries(value))
        pairs.push([`custom_${fieldId.replace(/[^A-Za-z0-9_]/g, '_')}`, literal(fieldValue)]);
    } else pairs.push([key, literal(value)]);
  }
  return pairs.filter(([, text]) => text !== null).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
}

const map = (pairs) => `{${pairs.map(([key, text]) => `${identifier(key)}: ${text}`).join(', ')}}`;

const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * A Neo4j script that recreates the site: one uniqueness constraint, one MERGE per record
 * and one MERGE per relationship. Records are written in id order and relationships in
 * type-then-ends order, so the same document always gives the same script.
 * @param {import('../core/graph.js').Index} idx
 * @returns {string}
 */
export function toCypher(idx) {
  const { doc } = idx;
  const siteName = String(doc.meta?.site?.name ?? '').replace(/\s+/g, ' ');
  const lines = [
    `// SiteGraph export: ${siteName}`,
    `CREATE CONSTRAINT sitegraph_id IF NOT EXISTS FOR (n:${LABEL}) REQUIRE n.id IS UNIQUE;`,
    '',
  ];

  const nodes = [...doc.nodes].sort((a, b) => compare(a.id, b.id));
  for (const node of nodes) {
    const label = identifier(pascalCase(node.type) || 'Record');
    const props = [['name', literal(String(node.name ?? ''))], ...properties(node.attrs)];
    lines.push(`MERGE (n:${LABEL} {id: ${string(node.id)}}) SET n:${label}, n += ${map(props)};`);
  }
  lines.push('');

  const order = (edge) => [edge.type, ...endsOf(edge)].join('|');
  const memberships = idx
    .ofType('prefix')
    .flatMap((prefix) =>
      idx.membersOf(prefix.id).map((ip) => ({ from: ip.id, type: 'member_of', to: prefix.id })),
    );
  const edges = [...doc.edges, ...memberships].sort((a, b) => compare(order(a), order(b)));
  for (const edge of edges) {
    const [from, to] = endsOf(edge);
    // Without an arrow a cable is found whichever way round an earlier script stored it.
    const arrow = edgeType(edge.type)?.undirected ? '-' : '->';
    const type = identifier(upperSnake(edge.type) || 'RELATED_TO');
    const props = properties(edge.attrs);
    const set = props.length ? ` SET r += ${map(props)}` : '';
    lines.push(
      `MATCH (a:${LABEL} {id: ${string(from)}}), (b:${LABEL} {id: ${string(to)}}) ` +
        `MERGE (a)-[r:${type}]${arrow}(b)${set};`,
    );
  }
  return `${lines.join('\n')}\n`;
}
