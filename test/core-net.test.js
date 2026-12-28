import assert from 'node:assert/strict';
import { test } from 'node:test';

import { canonicalMacs, parseVlans, splitMacs, vlansHave } from '../src/core/net.js';

test('a field of MAC addresses is stored in one form', () => {
  assert.equal(canonicalMacs('aa-bb-cc-dd-ee-10'), 'AA:BB:CC:DD:EE:10');
  assert.equal(canonicalMacs('aabb.ccdd.ee10'), 'AA:BB:CC:DD:EE:10');
  for (const between of [', ', ',', ';', ' ', ' / ', '/', '\n'])
    assert.equal(
      canonicalMacs(`AABBCCDDEE10${between}aa:bb:cc:dd:ee:11`),
      'AA:BB:CC:DD:EE:10, AA:BB:CC:DD:EE:11',
    );
  assert.equal(canonicalMacs('AABBCCDDEE10, aa:bb:cc:dd:ee:10'), 'AA:BB:CC:DD:EE:10');
});

test('a MAC field with anything else in it keeps every word', () => {
  for (const written of ['aa:bb:cc:dd:ee:10 (wireless)', 'eth0 aabbccddee10', 'see the label'])
    assert.equal(canonicalMacs(` ${written} `), written);
  // The addresses in it still say which device it is.
  assert.deepEqual(splitMacs('aa:bb:cc:dd:ee:10 (wireless)'), ['AA:BB:CC:DD:EE:10']);
  assert.equal(canonicalMacs(''), '');
});

test('what a trunk allows is read the way people write it', () => {
  const has = (written, id) => vlansHave(parseVlans(written), id);
  for (const written of ['10,20,30-40', '10, 20, 30 - 40', '10 20 30–40', '10;20;30-40']) {
    for (const id of [10, 20, 30, 35, 40]) assert.ok(has(written, id), `${written} has ${id}`);
    for (const id of [1, 11, 29, 41]) assert.ok(!has(written, id), `${written} has no ${id}`);
  }
  for (const written of ['all', 'ALL', 'any']) assert.ok(has(written, 4094), written);
  for (const written of ['', '  ', 'ten', '10,x', '0', '4095', '40-30', '10-', 'all but 10'])
    assert.equal(parseVlans(written), null, written);
  assert.equal(parseVlans(undefined), null);
});
