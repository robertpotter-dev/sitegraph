/** docs/sitegraph.schema.json: the file format as a standard JSON Schema, for other programs. */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { validate } from '../src/core/validate.js';
import { jsonSchema } from '../tools/schema-doc.mjs';
import { everything, sample } from './helpers.js';

const written = readFileSync(new URL('../docs/sitegraph.schema.json', import.meta.url), 'utf8');

const typeOf = (value) =>
  Array.isArray(value)
    ? 'array'
    : value === null
      ? 'null'
      : Number.isInteger(value)
        ? 'integer'
        : typeof value;

/**
 * What a value has against a schema, for the part of JSON Schema that the file uses. A test
 * below fails when the file starts to use a word this does not know.
 * @returns {string[]} where it does not fit
 */
function against(schema, value, root = schema, where = '') {
  const said = [];
  const no = (what) => said.push(`${where || 'the file'} ${what}`);
  const inner = (part, item, at) => said.push(...against(part, item, root, `${where}/${at}`));
  for (const [word, rule] of Object.entries(schema)) {
    switch (word) {
      case '$ref':
        said.push(...against(root.$defs[rule.split('/').at(-1)], value, root, where));
        break;
      case 'type': {
        const kinds = [rule].flat();
        const kind = typeOf(value);
        if (!kinds.includes(kind) && !(kind === 'integer' && kinds.includes('number')))
          no(`is not ${kinds.join(' or ')}`);
        break;
      }
      case 'const':
        if (value !== rule) no(`is not ${rule}`);
        break;
      case 'enum':
        if (!rule.includes(value)) no(`is none of ${rule.join(', ')}`);
        break;
      case 'pattern':
        if (typeof value === 'string' && !new RegExp(rule).test(value)) no('has another form');
        break;
      case 'minLength':
        if (typeof value === 'string' && value.length < rule) no('is too short');
        break;
      case 'minimum':
        if (typeof value === 'number' && value < rule) no('is too low');
        break;
      case 'maximum':
        if (typeof value === 'number' && value > rule) no('is too high');
        break;
      case 'minItems':
        if (Array.isArray(value) && value.length < rule) no('has too few');
        break;
      case 'maxItems':
        if (Array.isArray(value) && value.length > rule) no('has too many');
        break;
      case 'uniqueItems':
        if (Array.isArray(value) && new Set(value).size !== value.length) no('has one twice');
        break;
      case 'items':
        if (Array.isArray(value)) value.forEach((item, at) => inner(rule, item, at));
        break;
      case 'required':
        if (typeOf(value) === 'object')
          for (const key of rule) if (!Object.hasOwn(value, key)) no(`has no ${key}`);
        break;
      case 'properties':
        if (typeOf(value) === 'object')
          for (const [key, part] of Object.entries(rule))
            if (Object.hasOwn(value, key)) inner(part, value[key], key);
        break;
      case 'propertyNames':
        if (typeOf(value) === 'object')
          for (const key of Object.keys(value)) inner(rule, key, `${key} (its name)`);
        break;
      case 'additionalProperties':
        if (typeOf(value) === 'object')
          for (const [key, item] of Object.entries(value)) {
            if (Object.hasOwn(schema.properties ?? {}, key)) continue;
            if (rule === false) no(`has ${key}, which is not known`);
            else inner(rule, item, key);
          }
        break;
      case 'allOf':
        for (const part of rule) said.push(...against(part, value, root, where));
        break;
      case 'if':
        if (!against(rule, value, root).length)
          said.push(...against(schema.then, value, root, where));
        break;
      case 'then':
      case '$schema':
      case '$defs':
      case 'title':
      case 'description':
      case 'format': // an IPv4 address is told from other text by the app only
        break;
      default:
        throw new Error(`This test does not know "${word}" of JSON Schema`);
    }
  }
  return said;
}

test('docs/sitegraph.schema.json is the schema that the app goes by', async () => {
  const { format, resolveConfig } = await import('prettier');
  const filepath = fileURLToPath(new URL('../docs/sitegraph.schema.json', import.meta.url));
  const options = { ...(await resolveConfig(filepath)), filepath };
  const expected = await format(JSON.stringify(jsonSchema()), options);
  assert.equal(written, expected, 'run `npm run docs && npm run format`');
});

test('a site that the app opens fits the schema file', () => {
  const schema = JSON.parse(written);
  for (const [name, doc] of Object.entries({ sample: sample(), everything: everything() })) {
    assert.deepEqual(validate(doc), [], name);
    assert.deepEqual(against(schema, doc), [], name);
  }
});

test('what the app refuses in one record does not fit the schema file either', () => {
  const schema = JSON.parse(written);
  const broken = (change) => {
    const doc = everything();
    change(doc);
    assert.notDeepEqual(validate(doc), [], 'the app refuses it');
    return against(schema, doc).length > 0;
  };
  const one = (doc, type) => doc.nodes.find((node) => node.type === type);
  const tries = {
    'another format': (doc) => (doc.meta.schemaVersion = 4),
    'a site without a name': (doc) => (doc.meta.site.name = ''),
    'a record of no known type': (doc) => (one(doc, 'device').type = 'gadget'),
    'an id that is no slug': (doc) => (one(doc, 'rack').id = 'Rack 1'),
    'a field that does not exist': (doc) => (one(doc, 'device').attrs.colour = 'red'),
    'a field of another type': (doc) => (one(doc, 'device').attrs.did = 5),
    'a VLAN that cannot be': (doc) => (one(doc, 'interface').attrs.accessVlan = 5000),
    'a mode that does not exist': (doc) => (one(doc, 'interface').attrs.portMode = 'hybrid'),
    'a port without a mode': (doc) => delete one(doc, 'interface').attrs.portMode,
    'a time that is none': (doc) => (one(doc, 'device').updatedAt = 'yesterday'),
    'a relationship of no known type': (doc) => (doc.edges[0].type = 'likes'),
    'a cable with an unknown field': (doc) =>
      (doc.edges.find(({ type }) => type === 'connected_to').attrs = { speed: 'fast' }),
    'a role without a label': (doc) => (doc.definitions.roles.kiosk = { extends: 'desktop' }),
  };
  const missed = Object.keys(tries).filter((name) => !broken(tries[name]));
  assert.deepEqual(missed, []);
});
