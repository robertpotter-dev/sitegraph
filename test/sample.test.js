import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { advisories } from '../src/core/advisories.js';
import { writeDocument } from '../src/core/document.js';
import { index } from '../src/core/graph.js';
import { validate } from '../src/core/validate.js';
import { buildSample } from '../tools/sample.mjs';

const onDisk = () =>
  readFileSync(new URL('../src/sample/prairie-marsh-motors.json', import.meta.url), 'utf8');

test('the sample file is exactly what its generator writes', () => {
  assert.equal(onDisk(), writeDocument(buildSample()), 'run `npm run sample`');
});

test('the sample is a valid site of a realistic size', () => {
  const doc = JSON.parse(onDisk());
  assert.deepEqual(validate(doc), []);
  const idx = index(doc);
  const endpoints = idx.ofType('device').filter((device) => idx.role(device).class === 'endpoint');
  assert.ok(endpoints.length >= 75, `${endpoints.length} endpoints`);
});

test('the sample shows a PC wired through a desk phone', () => {
  const idx = index(JSON.parse(onDisk()));
  const pc = idx.doc.nodes.find((node) => node.name === 'Wayne A. PC');
  const path = idx.pathToGateway(pc.id).map((hop) => hop.device.name);
  assert.deepEqual(path, [
    'Wayne A. PC',
    'Wayne A. Phone',
    'Front Switch',
    'Core Switch',
    'Edge Firewall',
  ]);
  const phone = idx.doc.nodes.find((node) => node.name === 'Wayne A. Phone');
  assert.deepEqual(
    idx.dependentsOf(phone.id).map((device) => device.name),
    ['Wayne A. PC'],
  );
});

test('the sample shows what Checks is for: one thing looks wrong, and a few are missing', () => {
  const found = advisories(index(JSON.parse(onDisk())));
  const messages = found.map(({ message }) => message);
  assert.equal(found.filter(({ needs }) => !needs).length, 1, String(messages));
  assert.ok(found.length > 3 && found.length < 10, String(messages));
});
