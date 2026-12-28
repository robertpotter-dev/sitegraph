/**
 * A release is a version, its notes and the single file. These hold them together, so that
 * the release workflow has nothing left to find out when a tag arrives.
 */

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { notesFor, versionsIn } from '../tools/release-notes.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const { version } = JSON.parse(read('package.json'));

test('the version in package.json is the newest one the changelog has notes for', () => {
  const changelog = read('docs/CHANGELOG.md');
  assert.match(version, /^\d+\.\d+\.\d+$/);
  assert.equal(versionsIn(changelog)[0], version, 'add its section at the top');
  assert.ok(notesFor(changelog, version), 'and say what it brought');
  assert.equal(JSON.parse(read('package-lock.json')).version, version, 'run npm install');
});

test('the notes of a version are its own section, and nothing of the next one', () => {
  const changelog =
    '# Changelog\n\nNewest first.\n\n## 2.1.0\n\nNew.\n\n### More\n\n- a\n\n## 2.0.0\n\nOld.\n';
  assert.deepEqual(versionsIn(changelog), ['2.1.0', '2.0.0']);
  assert.equal(notesFor(changelog, '2.1.0'), 'New.\n\n### More\n\n- a');
  assert.equal(notesFor(changelog, '2.0.0'), 'Old.');
  assert.equal(notesFor(changelog, '2.0'), null, 'only the whole number counts');
  assert.equal(notesFor('## 3.0.0\n\n## 2.0.0\n\nOld.\n', '3.0.0'), null, 'an empty one is none');
});

test('asking for the notes of a version without any fails, and says what to add', () => {
  const run = () =>
    execFileSync(process.execPath, ['tools/release-notes.mjs', '0.0.1'], {
      cwd: root,
      stdio: 'pipe',
    });
  assert.throws(run, (error) => /Add a section "## 0\.0\.1"/.test(String(error.stderr)));
});

test('the single file says which version it is', () => {
  execFileSync(process.execPath, ['tools/build.mjs'], { cwd: root, stdio: 'pipe' });
  const page = read('dist/sitegraph.html');
  assert.match(page, new RegExp(`<meta name="generator" content="SiteGraph ${version}" />`));
});

test('the release workflow publishes only a tag that is this version, after verify', () => {
  const workflow = read('.github/workflows/release.yml');
  const at = (text) => workflow.indexOf(text);
  assert.ok(at("require('./package.json').version") > 0, 'the tag is compared');
  assert.ok(at('npm run verify') > at("require('./package.json').version"));
  assert.ok(at('gh release create') > at('npm run verify'), 'published last');
  assert.match(workflow, /dist\/sitegraph\.html dist\/SHA256SUMS\.txt/);
});
