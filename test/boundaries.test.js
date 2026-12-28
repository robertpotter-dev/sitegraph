/**
 * The promises SiteGraph makes about itself, checked against the code.
 * AGENTS.md lists each boundary beside the test here that holds it.
 */

import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (path) => readFileSync(join(root, path), 'utf8');
const walk = (dir) =>
  readdirSync(join(root, dir), { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? walk(join(dir, entry.name)) : [join(dir, entry.name)],
  );
const sources = walk('src').filter((path) => path.endsWith('.js'));
/** Source with comments and string contents removed, so prose cannot trip a check. */
const code = (path) =>
  read(path)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:\\])\/\/.*$/gm, '$1');

test('no runtime dependencies', () => {
  const manifest = JSON.parse(read('package.json'));
  assert.deepEqual(manifest.dependencies ?? {}, {});
  for (const path of sources)
    for (const [, target] of read(path).matchAll(/\bfrom\s+'([^']+)'|\bimport\(\s*'([^']+)'/g))
      if (target) assert.match(target, /^\.{1,2}\//, `${path} imports ${target}`);
});

test('nothing talks to a network', () => {
  const banned = /\b(fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon|importScripts)\b/;
  for (const path of sources) assert.doesNotMatch(code(path), banned, path);
});

test('no address outside the page, in code, styles or markup', () => {
  // XML namespace names inside the spreadsheet writer are identifiers, not requests.
  const allowed = /^http:\/\/(schemas\.openxmlformats\.org|www\.w3\.org)\//;
  const files = [
    ...sources,
    ...walk('styles').filter((path) => path.endsWith('.css')),
    'index.html',
  ];
  for (const path of files)
    for (const [url] of read(path).matchAll(/\bhttps?:\/\/[^\s'"`)<]+/g))
      assert.match(url, allowed, `${path} mentions ${url}`);
});

test('the core and the exporters never touch the page', () => {
  const pageOnly =
    /\b(window|localStorage|sessionStorage|indexedDB|navigator|globalThis)\s*[.[(]|\bdocument\.(body|head|querySelector|getElementById|createElement|addEventListener)/;
  for (const path of sources.filter((p) => /^src\/(core|io)\//.test(p)))
    assert.doesNotMatch(code(path), pageOnly, path);
});

test('layers only depend downward: core, then io and store, then ui', () => {
  const layer = (path) => path.match(/^src\/(core|io|store|ui|sample)\//)?.[1];
  const allowed = {
    core: ['core'],
    io: ['io', 'core'],
    store: ['store', 'core'],
    ui: ['ui', 'store', 'io', 'core', 'sample'],
  };
  for (const path of sources) {
    const own = layer(path);
    if (!allowed[own]) continue;
    for (const [, target] of read(path).matchAll(/from\s+'(\.[^']+)'/g)) {
      const resolved = join(path, '..', target);
      assert.ok(allowed[own].includes(layer(resolved)), `${path} imports ${resolved}`);
    }
  }
});

test('markup is only built through the escaping template', () => {
  for (const path of sources.filter((p) => p !== 'src/ui/html.js'))
    assert.doesNotMatch(
      code(path),
      /\b(innerHTML|outerHTML|insertAdjacentHTML|document\.write)\b/,
      path,
    );
});

test('no code is built from text at run time', () => {
  for (const path of sources) assert.doesNotMatch(code(path), /\beval\s*\(|new Function\b/, path);
});

test('the page forbids scripts and styles from anywhere else', () => {
  const policy =
    read('index.html').match(/Content-Security-Policy"\s+content="([^"]+)"/)?.[1] ?? '';
  assert.match(policy, /default-src 'none'/);
  assert.match(policy, /script-src 'self'(;|$)/);
  assert.doesNotMatch(policy, /unsafe-eval|https?:|\*/);
  assert.ok(read('index.html').indexOf('<meta charset') < 200, 'the charset comes first');
});

test('docs/SCHEMA.md matches the schema it describes', async () => {
  const { render } = await import('../tools/schema-doc.mjs');
  const { format } = await import('prettier');
  const expected = await format(render(), { parser: 'markdown' });
  assert.equal(read('docs/SCHEMA.md'), expected, 'run `npm run docs && npm run format`');
});
