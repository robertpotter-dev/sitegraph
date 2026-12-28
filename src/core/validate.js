/**
 * The hard rules. A document that breaks any of them is not a SiteGraph document:
 * the app refuses to load it and refuses any change that would produce it.
 *
 * validate() never throws, whatever it is given, and returns structured issues so
 * callers can point at the record and field instead of parsing a sentence. What a file holds
 * may be of any kind in any place, so a value goes into a message only through inWords().
 */

import {
  CUSTOM_FIELD_TARGETS,
  CUSTOM_VALUE_TYPES,
  DEFINITION_KEYS,
  ENUMS,
  FORMAT_VERSION,
  HISTORY_CAP,
  ISO_RE,
  LOG_CAP,
  SLUG_RE,
  BUILTIN_ROLES,
  edgeType,
  nodeType,
  own,
} from './schema.js';
import { edgeKey } from './graph.js';
import { cidrHasHost, intToIp, ipToInt, isIp, parseCidr, parseRange } from './net.js';
import { documentFields, documentLocationTypes, documentRoles, resolveRole } from './roles.js';

/**
 * @typedef {object} Issue
 * @property {string} code      stable identifier, e.g. "port.two-cables"
 * @property {string} message   one sentence a person can act on
 * @property {string} [nodeId]  the record at fault, when there is one
 * @property {string} [field]   the field at fault, when there is one
 * @property {number} [edge]    index into doc.edges, when the fault is a relationship
 */

/** A timestamp has the ISO shape and names a moment that exists (no month 99). */
const isTimestamp = (value) =>
  typeof value === 'string' && ISO_RE.test(value) && !Number.isNaN(Date.parse(value));

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const isScalar = (value) => ['string', 'number', 'boolean'].includes(typeof value);

/** A value as a message can show it, whatever kind of thing it is. */
function inWords(value) {
  if (typeof value === 'string') return `"${value.length > 80 ? `${value.slice(0, 80)}…` : value}"`;
  if (isScalar(value) || value === null) return String(value);
  if (value === undefined) return 'nothing';
  return Array.isArray(value) ? 'a list' : 'something that is not text';
}

/** What to call a record in a message. One without a usable name goes by its id. */
const nameOf = (node) =>
  typeof node.name === 'string' && node.name.trim() ? node.name : `Record ${node.id}`;

const kindOf = (node) => (nodeType(node.type) ? node.type : 'record of an unknown type');

/** Check one schema field value. @returns {string|null} what is wrong, or null */
export function checkField(field, value) {
  switch (field.kind) {
    case 'text':
      return typeof value === 'string' ? null : 'must be text';
    case 'int':
      if (!Number.isInteger(value)) return 'must be a whole number';
      if (field.min !== undefined && value < field.min) return `must be at least ${field.min}`;
      if (field.max !== undefined && value > field.max) return `must be at most ${field.max}`;
      return null;
    case 'enum':
      return ENUMS[field.options].includes(value)
        ? null
        : `must be one of: ${ENUMS[field.options].join(', ')}`;
    case 'role':
    case 'locationType':
      return typeof value === 'string' && value ? null : 'is required';
    case 'ip':
      return isIp(value) ? null : 'must be an IPv4 address';
    case 'list':
      return Array.isArray(value) && value.every((item) => typeof item === 'string')
        ? null
        : 'must be a list of text values';
    case 'custom':
      if (!isObject(value)) return 'must be an object';
      return Object.values(value).every(isScalar) ? null : 'values must be text, numbers or yes/no';
    default:
      return 'has an unknown kind';
  }
}

/** Check one custom field value against its document definition. */
export function checkCustomValue(definition, value) {
  switch (definition.valueType) {
    case 'text':
    case 'identifier':
      return typeof value === 'string' ? null : 'must be text';
    case 'date': {
      const ok =
        typeof value === 'string' &&
        /^\d{4}-\d{2}-\d{2}$/.test(value) &&
        !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) &&
        new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
      return ok ? null : 'must be a date written YYYY-MM-DD';
    }
    case 'choice':
      return typeof value === 'string' && definition.choices?.includes(value)
        ? null
        : `must be one of: ${(definition.choices || []).join(', ')}`;
    case 'integer':
      return Number.isInteger(value) ? null : 'must be a whole number';
    case 'number':
      return typeof value === 'number' && Number.isFinite(value) ? null : 'must be a number';
    case 'boolean':
      return typeof value === 'boolean' ? null : 'must be yes or no';
    default:
      return 'has an unknown value type';
  }
}

function checkLog(push, where, entries, cap, nodeId) {
  if (!Array.isArray(entries)) return push('shape.log', `${where} must be a list`, { nodeId });
  if (entries.length > cap)
    push('shape.log-cap', `${where} has ${entries.length} entries; the cap is ${cap}`, { nodeId });
  entries.forEach((entry, i) => {
    if (!isObject(entry) || typeof entry.ts !== 'string' || typeof entry.summary !== 'string')
      push('shape.log-entry', `${where}[${i}] must be {ts, summary}`, { nodeId });
    else if (!isTimestamp(entry.ts))
      push('shape.timestamp', `${where}[${i}].ts is not an ISO-8601 timestamp`, { nodeId });
  });
}

function checkDefinitions(push, doc) {
  const definitions = doc.definitions;
  if (!isObject(definitions)) return push('shape.definitions', 'The file has no "definitions".');
  let ok = true;
  for (const key of ['roles', 'fields'])
    if (!isObject(definitions[key])) {
      push('shape.definitions', `definitions.${key} must be an object`);
      ok = false;
    }
  if (definitions.locationTypes !== undefined && !isObject(definitions.locationTypes)) {
    push('shape.definitions', 'definitions.locationTypes must be an object');
    ok = false;
  }
  if (!ok) return;

  const unknownKeys = (where, definition, allowed) => {
    for (const key of Object.keys(definition))
      if (!allowed.includes(key)) push('definition.unknown-key', `${where} has unknown "${key}"`);
  };
  const label = (where, definition) => {
    if (typeof definition.label !== 'string' || !definition.label.trim())
      push('definition.label', `${where} needs a label`);
  };

  for (const [id, definition] of Object.entries(documentLocationTypes(doc))) {
    const where = `Location kind "${id}"`;
    if (!SLUG_RE.test(id)) push('definition.id', `${where} must be a lowercase slug`);
    if (ENUMS.locationType.includes(id))
      push('definition.builtin', `${where} would replace a built-in`);
    if (!isObject(definition)) {
      push('definition.shape', `${where} must be an object`);
      continue;
    }
    unknownKeys(where, definition, DEFINITION_KEYS.locationTypes);
    label(where, definition);
  }

  for (const [id, definition] of Object.entries(documentRoles(doc))) {
    const where = `Role "${id}"`;
    if (!SLUG_RE.test(id)) push('definition.id', `${where} must be a lowercase slug`);
    if (Object.hasOwn(BUILTIN_ROLES, id))
      push('definition.builtin', `${where} would replace a built-in`);
    if (!isObject(definition)) {
      push('definition.shape', `${where} must be an object`);
      continue;
    }
    unknownKeys(where, definition, DEFINITION_KEYS.roles);
    label(where, definition);
    if (typeof definition.extends !== 'string' || !definition.extends)
      push('role.extends', `${where} must extend another role`);
    if ('description' in definition && typeof definition.description !== 'string')
      push('definition.shape', `${where} description must be text`);
    const resolved = resolveRole(doc, id);
    if (!resolved.valid)
      push(
        'role.inheritance',
        `${where} does not lead back to a built-in role (${resolved.error})`,
      );
  }

  for (const [id, definition] of Object.entries(documentFields(doc))) {
    const where = `Custom field "${id}"`;
    if (!SLUG_RE.test(id)) push('definition.id', `${where} must be a lowercase slug`);
    if (!isObject(definition)) {
      push('definition.shape', `${where} must be an object`);
      continue;
    }
    unknownKeys(where, definition, DEFINITION_KEYS.fields);
    label(where, definition);
    const applies = definition.appliesTo;
    if (
      !Array.isArray(applies) ||
      !applies.length ||
      applies.some((type) => !CUSTOM_FIELD_TARGETS.includes(type)) ||
      new Set(applies).size !== applies.length
    )
      push('field.applies-to', `${where} must list the record types it applies to`);
    if (!CUSTOM_VALUE_TYPES.includes(definition.valueType))
      push('field.value-type', `${where} has an unknown value type`);
    if ('description' in definition && typeof definition.description !== 'string')
      push('definition.shape', `${where} description must be text`);
    if (definition.valueType === 'choice') {
      const choices = definition.choices;
      if (
        !Array.isArray(choices) ||
        choices.length < 2 ||
        choices.some((choice) => typeof choice !== 'string' || !choice.trim()) ||
        new Set(choices).size !== choices.length
      )
        push('field.choices', `${where} needs at least two distinct choices`);
    } else if ('choices' in definition) {
      push('field.choices', `${where} may list choices only when it is a choice field`);
    }
  }
}

/** Check a record's attrs against its schema fields. Shared by nodes and edges. */
function checkAttrs(push, where, attrs, fields, at) {
  if (!isObject(attrs)) return push('shape.attrs', `${where}: attrs must be an object`, at);
  for (const [key, field] of Object.entries(fields))
    if (field.required && !Object.hasOwn(attrs, key))
      push('attr.missing', `${where}: ${field.label} is required`, { ...at, field: key });
  for (const [key, value] of Object.entries(attrs)) {
    const field = own(fields, key);
    if (!field) {
      push('attr.unknown', `${where}: unknown field "${key}"`, { ...at, field: key });
      continue;
    }
    const problem = checkField(field, value);
    if (problem) push('attr.invalid', `${where}: ${field.label} ${problem}`, { ...at, field: key });
  }
}

function checkCustom(push, where, record, doc, at) {
  const definitions = documentFields(doc);
  const custom = isObject(record.attrs?.custom) ? record.attrs.custom : {};
  for (const [fieldId, value] of Object.entries(custom)) {
    const definition = own(definitions, fieldId);
    if (!isObject(definition)) {
      push(
        'custom.undefined',
        `${where}: custom field "${fieldId}" is not defined in this file`,
        at,
      );
      continue;
    }
    if (!Array.isArray(definition.appliesTo) || !definition.appliesTo.includes(record.type)) {
      push('custom.wrong-type', `${where}: "${definition.label}" does not apply here`, at);
      continue;
    }
    const problem = checkCustomValue(definition, value);
    if (problem) push('custom.invalid', `${where}: ${definition.label} ${problem}`, at);
  }
}

/**
 * @param {unknown} input  anything at all; it is not trusted to have any shape
 * @returns {Issue[]} empty when the document is valid
 */
export function validate(input) {
  try {
    return check(input);
  } catch (error) {
    // Nothing a file can hold leads here, and a test tries to. Should something do so after
    // all, a file that could not be checked is one not to open.
    return [{ code: 'shape.unchecked', message: `This could not be checked: ${error?.message}` }];
  }
}

/**
 * What to say of a file in another format. Whatever else such a file holds follows other
 * rules, so there is no more to say about it.
 */
function otherFormat(version) {
  if (!Number.isInteger(version))
    return `This file does not say which format it is in. SiteGraph opens files in format ${FORMAT_VERSION}.`;
  return version < FORMAT_VERSION
    ? `This file is in format ${version}, from an older SiteGraph. This one opens only files in format ${FORMAT_VERSION}.`
    : `This file is in format ${version}, from a newer SiteGraph. Open it with that one.`;
}

/** @returns {Issue[]} */
function check(input) {
  /** @type {Issue[]} */
  const issues = [];
  /** @type {any} */
  const doc = input;
  const push = (code, message, at = {}) => {
    issues.push({ code, message, ...at });
  };

  if (!isObject(doc)) return [{ code: 'shape.root', message: 'The file is not a JSON object.' }];

  if (!isObject(doc.meta)) push('shape.meta', 'The file has no "meta".');
  else {
    const version = doc.meta.schemaVersion;
    if (version !== FORMAT_VERSION)
      return [{ code: 'shape.version', message: otherFormat(version) }];
    if (
      !isObject(doc.meta.site) ||
      typeof doc.meta.site.name !== 'string' ||
      !doc.meta.site.name.trim()
    )
      push('site.name', 'The site needs a name.');
    checkLog(push, 'meta.log', doc.meta.log, LOG_CAP);
  }
  if (!Array.isArray(doc.nodes)) push('shape.nodes', '"nodes" must be a list.');
  if (!Array.isArray(doc.edges)) push('shape.edges', '"edges" must be a list.');
  checkDefinitions(push, doc);
  if (issues.length) return issues; // too broken to look inside

  /** The last device that a file gives each port to, for what to call the port. */
  const ownerOf = new Map();
  for (const edge of doc.edges)
    if (isObject(edge) && edge.type === 'has_interface') ownerOf.set(edge.to, edge.from);
  const every = new Map(doc.nodes.filter(isObject).map((node) => [node.id, node]));
  /** The name of a record. Many devices have a "p1", so a port goes by its device as well. */
  const called = (node) => {
    const owner = node.type === 'interface' && every.get(ownerOf.get(node.id));
    return owner ? `${nameOf(owner)} ${nameOf(node)}` : nameOf(node);
  };

  /* ---- records ---- */
  const byId = new Map();
  const identityNames = new Set();
  doc.nodes.forEach((node, i) => {
    if (!isObject(node)) return push('shape.node', `Record ${i + 1} is not an object.`);
    const at = { nodeId: typeof node.id === 'string' ? node.id : undefined };
    const where =
      typeof node.name === 'string' && node.name ? `"${called(node)}"` : `Record ${i + 1}`;
    if (typeof node.id !== 'string' || !SLUG_RE.test(node.id))
      push('node.id', `${where}: id must be a lowercase slug`, at);
    else if (byId.has(node.id))
      push('node.duplicate-id', `${where}: id "${node.id}" is used twice`, at);
    else byId.set(node.id, node);

    const type = nodeType(node.type);
    if (!type) return push('node.type', `${where}: unknown record type ${inWords(node.type)}`, at);
    const isNamed = typeof node.name === 'string' && node.name.trim() !== '';
    if (!isNamed)
      push('node.name', `${type.label} ${at.nodeId || i + 1} needs a name`, {
        ...at,
        field: 'name',
      });
    if (!isTimestamp(node.updatedAt))
      push('shape.timestamp', `${where}: updatedAt must be an ISO-8601 timestamp`, at);
    checkLog(push, `${where} history`, node.history, HISTORY_CAP, at.nodeId);
    checkAttrs(push, where, node.attrs, type.fields, at);
    checkCustom(push, where, node, doc, at);
    const attrs = isObject(node.attrs) ? node.attrs : {};

    if (node.type === 'device') {
      const role = resolveRole(doc, attrs.role);
      if (typeof attrs.role === 'string' && !role.valid)
        push('device.role', `${where}: role "${attrs.role}" is not defined`, {
          ...at,
          field: 'role',
        });
      if (
        (typeof attrs.extension === 'string' || typeof attrs.did === 'string') &&
        !role.chain.includes('phone')
      )
        push('device.phone-fields', `${where}: extension and DID belong only on phones`, at);
    }
    if (node.type === 'location' && typeof attrs.locationType === 'string') {
      const kind = attrs.locationType;
      if (!ENUMS.locationType.includes(kind) && !own(documentLocationTypes(doc), kind))
        push('location.kind', `${where}: location kind "${kind}" is not defined`, {
          ...at,
          field: 'locationType',
        });
    }
    if (type.nameRule === 'cidr' && isNamed) {
      const cidr = parseCidr(node.name);
      if (!cidr) push('prefix.cidr', `${where} is not CIDR notation`, { ...at, field: 'name' });
      else if (!cidr.isNetworkAddr)
        push(
          'prefix.host-bits',
          `${where} has host bits set; the network is ${intToIp(cidr.net)}/${cidr.bits}`,
          { ...at, field: 'name' },
        );
      else {
        if (isIp(attrs.gatewayIp) && !cidrHasHost(cidr, ipToInt(attrs.gatewayIp)))
          push('prefix.gateway', `${where}: gateway ${attrs.gatewayIp} is outside the network`, {
            ...at,
            field: 'gatewayIp',
          });
        if (Array.isArray(attrs.dhcpRanges))
          attrs.dhcpRanges.forEach((text, r) => {
            const range = parseRange(text);
            const f = { ...at, field: 'dhcpRanges' };
            if (!range)
              return push('prefix.range', `${where}: DHCP range ${r + 1} must read "IP - IP"`, f);
            if (!cidrHasHost(cidr, range[0]) || !cidrHasHost(cidr, range[1]))
              push('prefix.range', `${where}: DHCP range ${r + 1} is outside the network`, f);
            if (range[0] > range[1])
              push('prefix.range', `${where}: DHCP range ${r + 1} starts after it ends`, f);
          });
      }
    }
    if (type.nameRule === 'ipv4' && isNamed && !isIp(node.name))
      push('ip.address', `${where} is not an IPv4 address`, { ...at, field: 'name' });
    if (type.nameRule && isNamed) {
      const key = `${node.type}|${node.name.trim()}`;
      if (identityNames.has(key))
        push('node.duplicate-identity', `${type.label} ${node.name} exists twice`, at);
      identityNames.add(key);
    }
  });

  /* ---- relationships ---- */
  const count = (map, key) => {
    const next = (map.get(key) || 0) + 1;
    map.set(key, next);
    return next;
  };
  const perFrom = new Map();
  const cablesOn = new Map();
  const owners = new Map();
  const seen = new Set();
  const rackSlots = new Map();
  const located = new Set();
  const mounted = new Set();
  const parent = new Map();
  const portNames = new Set();

  doc.edges.forEach((edge, i) => {
    const at = { edge: i };
    if (!isObject(edge)) return push('shape.edge', `Relationship ${i + 1} is not an object.`, at);
    const type = edgeType(edge.type);
    if (!type) return push('edge.type', `Unknown relationship type ${inWords(edge.type)}`, at);
    const from = byId.get(edge.from);
    const to = byId.get(edge.to);
    if (!from || !to)
      return push(
        'edge.missing-node',
        `A ${edge.type} relationship points at ${inWords(from ? edge.to : edge.from)}, which does not exist`,
        at,
      );
    const isPort = edge.type === 'has_interface';
    const where = `${called(from)} ${type.label} ${isPort ? nameOf(to) : called(to)}`;
    at.nodeId = from.id;
    if (!type.from.includes(from.type) || !type.to.includes(to.type))
      push(
        'edge.endpoint-type',
        `${where}: a ${kindOf(from)} cannot be "${edge.type}" a ${kindOf(to)}`,
        at,
      );
    if (edge.from === edge.to) push('edge.self', `${where}: a record cannot relate to itself`, at);
    if ('attrs' in edge) checkAttrs(push, where, edge.attrs, type.fields, at);

    const key = edgeKey(edge);
    if (seen.has(key)) push('edge.duplicate', `${where}: recorded twice`, at);
    seen.add(key);
    if (type.maxPerFrom && count(perFrom, `${edge.from}|${edge.type}`) > type.maxPerFrom)
      push('edge.too-many', `${nameOf(from)} already ${type.label} something else`, at);

    switch (edge.type) {
      case 'connected_to':
        checkCustom(push, where, edge, doc, at);
        if ('updatedAt' in edge && !isTimestamp(edge.updatedAt))
          push('shape.timestamp', `${where}: updatedAt must be an ISO-8601 timestamp`, at);
        for (const end of [from, to])
          if (count(cablesOn, end.id) > 1)
            push('port.two-cables', `${called(end)} has two cables; a port takes one`, {
              ...at,
              nodeId: end.id,
            });
        break;
      case 'has_interface': {
        const other = owners.get(to.id);
        if (other && other !== from)
          push(
            'port.two-owners',
            `Port ${nameOf(to)} is on ${nameOf(other)} and on ${nameOf(from)}; it can only be on one`,
            { ...at, nodeId: to.id },
          );
        owners.set(to.id, from);
        const nameKey = `${from.id}|${nameOf(to).trim().toLowerCase()}`;
        if (portNames.has(nameKey))
          push('port.duplicate-name', `${nameOf(from)} has two ports named "${nameOf(to)}"`, at);
        portNames.add(nameKey);
        break;
      }
      case 'assigned_to': {
        const device = to.type === 'device' ? to : byId.get(ownerOf.get(to.id));
        if (!device)
          push('ip.no-device', `${nameOf(from)} is assigned to a port with no device`, at);
        else if (!['static', 'dhcp-reservation'].includes(device.attrs?.ipAssignment))
          push(
            'ip.assignment-mode',
            `${nameOf(device)} has the address ${nameOf(from)}. Release that first, or keep its IP assignment Static or DHCP reservation`,
            { ...at, nodeId: device.id, field: 'ipAssignment' },
          );
        break;
      }
      case 'located_in':
        located.add(from.id);
        if (from.type === 'location') parent.set(from.id, to.id);
        break;
      case 'mounted_in': {
        mounted.add(from.id);
        const unit = edge.attrs?.rackU;
        if (Number.isInteger(unit) && Number.isInteger(to.attrs?.heightU)) {
          if (unit > to.attrs.heightU)
            push(
              'rack.unit-range',
              `${nameOf(from)}: U${unit} is above the top of ${nameOf(to)}`,
              at,
            );
          const slot = `${to.id}|${unit}`;
          const held = rackSlots.get(slot);
          if (held) push('rack.unit-taken', `${nameOf(to)} U${unit} already holds ${held}`, at);
          else rackSlots.set(slot, nameOf(from));
        }
        break;
      }
    }
  });

  for (const id of mounted)
    if (located.has(id))
      push(
        'placement.both',
        `${nameOf(byId.get(id))} is both mounted in a rack and placed in a location; place the rack instead`,
        { nodeId: id },
      );

  for (const node of byId.values())
    if (node.type === 'interface' && !owners.has(node.id))
      push('port.no-owner', `Port ${nameOf(node)} is not on any device`, { nodeId: node.id });

  /* A location may not contain itself, however long the chain. Each loop is reported once. */
  const state = new Map(); // id → 'open' while on the current walk, 'done' once cleared
  for (const start of parent.keys()) {
    const walk = [];
    let current = start;
    while (current !== undefined && !state.has(current)) {
      state.set(current, 'open');
      walk.push(current);
      current = parent.get(current);
    }
    if (current !== undefined && state.get(current) === 'open')
      push('location.cycle', `${nameOf(byId.get(current))} ends up inside itself`, {
        nodeId: current,
      });
    for (const id of walk) state.set(id, 'done');
  }

  return issues;
}
