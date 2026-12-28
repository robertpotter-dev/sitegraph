import assert from 'node:assert/strict';
import { test } from 'node:test';

import { zipStore } from '../src/io/zip.js';
import { filesIn } from './helpers.js';

const string = (data) => new TextDecoder().decode(data);

test('an archive holds the files it was given, under their own names', () => {
  const binary = Uint8Array.from({ length: 1000 }, (_, i) => (i * 7) % 256);
  const files = filesIn(
    zipStore([
      { name: 'a.txt', data: 'plain text' },
      { name: 'folder/ünïcode ✓.txt', data: 'naïve café' },
      { name: 'data.bin', data: binary },
      { name: 'empty', data: '' },
    ]),
  );
  assert.deepEqual([...files.keys()], ['a.txt', 'folder/ünïcode ✓.txt', 'data.bin', 'empty']);
  assert.equal(string(files.get('a.txt')), 'plain text');
  assert.equal(string(files.get('folder/ünïcode ✓.txt')), 'naïve café');
  assert.deepEqual(files.get('data.bin'), binary);
  assert.equal(files.get('empty').length, 0);
});

test('zipStore is deterministic and honours a given date', () => {
  const files = [{ name: 'a.txt', data: 'same' }];
  assert.deepEqual(zipStore(files), zipStore(files));
  assert.notDeepEqual(zipStore(files), zipStore(files, new Date(2024, 5, 1, 12, 30)));
});
